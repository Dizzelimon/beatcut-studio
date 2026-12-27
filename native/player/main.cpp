// SPDX-License-Identifier: AGPL-3.0-only
// Standalone Windows PCM player. stdin: JSON lines plus interleaved stereo
// float32 payloads. stdout: one JSON line per request. EOF releases the device.
#include "mixer.hpp"
#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_audio_processors_headless/juce_audio_processors_headless.h>
#include <nlohmann/json.hpp>
#include <chrono>
#include <iostream>
#include <future>
#include <thread>
#include <io.h>
#include <fcntl.h>

using Json = nlohmann::json;
using namespace playback;
using Clock = std::chrono::steady_clock;
using Type = juce::AudioIODeviceType;
using Device = juce::AudioIODevice;
using Mode = juce::WASAPIDeviceMode;

static void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}
static std::unique_ptr<Type> driver(bool asio, bool lowLatency = false) {
    std::unique_ptr<Type> t(asio ? Type::createAudioIODeviceType_ASIO()
        : Type::createAudioIODeviceType_WASAPI(lowLatency ? Mode::sharedLowLatency : Mode::shared));
    require(bool(t), "Driver unavailable");
    t->scanForDevices();
    return t;
}

class Player final : public juce::AudioIODeviceCallback {
    std::unique_ptr<Type> type;
    std::unique_ptr<Device> device;
    juce::AudioPluginFormatManager formats;
    std::unique_ptr<juce::AudioPluginInstance> fx;
    juce::MidiBuffer midi;
    std::array<float, maxBlock> dryL{}, dryR{};
    Mixer mixer;
    bool testing, opened = false, started = false;
    size_t reserved = 0, streamFrames = 0;
    int block = 512;
    double rate = 48000;
    std::atomic<bool> failed{false};
    std::atomic<float> load{0};
    std::atomic<int> overruns{0};

    void openDevice(const Json& q, bool lowLatency) {
        const bool asio = q.at("driver") == "ASIO";
        type = driver(asio, lowLatency);
        const auto names = type->getDeviceNames(false);
        const auto wanted = juce::String::fromUTF8(q.at("device").get<std::string>().c_str());
        const int index = wanted.isEmpty() ? type->getDefaultDeviceIndex(false) : names.indexOf(wanted);
        require(index >= 0 && index < names.size(), "Output device not found");
        device.reset(type->createDevice(names[index], {}));
        require(bool(device), "Cannot create audio device");
        const auto sizes = device->getAvailableBufferSizes();
        int n = device->getDefaultBufferSize();
        for (auto v : sizes)
            if (v > 0 && (n <= 0 || std::abs(block-v) < std::abs(block-n))) n = v;
        juce::BigInteger stereo;
        stereo.setRange(0, 2, true);
        // The driver chooses its current sample rate. Render at exactly that rate.
        const auto error = device->open({}, stereo, 0, n);
        if (error.isNotEmpty()) throw std::runtime_error(error.toStdString());
        rate = device->getCurrentSampleRate();
        block = device->getCurrentBufferSizeSamples();
        require(device->getActiveOutputChannels().countNumberOfSetBits() == 2, "Stereo output required");
    }

    Json loadEffect(const std::string& path) {
        auto format = std::make_unique<juce::VST3PluginFormatHeadless>();
        juce::OwnedArray<juce::PluginDescription> found;
        format->findAllTypesForFile(found, juce::String::fromUTF8(path.c_str()));
        require(!found.isEmpty(), "VST3 not found");
        formats.addFormat(std::move(format));
        juce::String error;
        fx = formats.createPluginInstance(*found[0], rate, block, error);
        if (!fx) throw std::runtime_error(error.toStdString());
        fx->disableNonMainBuses();
        require(fx->getTotalNumInputChannels() == 2 && fx->getTotalNumOutputChannels() == 2,
                "A stereo VST3 effect is required");
        fx->setRateAndBufferSizeDetails(rate, block);
        fx->prepareToPlay(rate, block);
        midi.ensureSize(4096);
        Json params = Json::array();
        for (auto* p : fx->getParameters()) {
            if (params.size() == 128) break;
            params.push_back({{"name",p->getName(64).toStdString()},{"value",p->getValue()}});
        }
        return params;
    }

    void process(float* l, float* r, int n) noexcept {
        juce::ScopedNoDenormals noDenormals;
        mixer.render(l, r, n, [this](float* left, float* right, int count, float mix) {
            if (!fx) return;
            std::copy_n(left, count, dryL.data());
            std::copy_n(right, count, dryR.data());
            float* channels[] = { left, right };
            juce::AudioBuffer<float> buffer(channels, 2, count);
            midi.clear();
            fx->processBlock(buffer, midi);
            for (int i = 0; i < count; ++i) {
                left[i] = dryL[i] + mix * (left[i] - dryL[i]);
                right[i] = dryR[i] + mix * (right[i] - dryR[i]);
            }
        });
    }

    void audioDeviceIOCallbackWithContext(const float* const*, int, float* const* outputs,
                                           int channels, int n, const juce::AudioIODeviceCallbackContext&) override {
        const auto start = Clock::now();
        if (channels != 2 || !outputs[0] || !outputs[1] || failed) {
            for (int i=0; i<channels; ++i) if (outputs[i]) std::fill_n(outputs[i],n,0.f);
            failed = true;
            return;
        }
        for (int i=0; i<n; i+=block)
            process(outputs[0]+i, outputs[1]+i, std::min(n-i,block));
        const auto cost = std::chrono::duration<double>(Clock::now()-start).count();
        const float fraction = float(cost * rate / std::max(n,1));
        if (fraction > 1) ++overruns;
        load.store(load.load() * .94f + fraction * .06f);
    }
    void audioDeviceStopped() override { failed = true; }
    void audioDeviceError(const juce::String&) override { failed = true; }
    void audioDeviceAboutToStart(Device* d) override {
        if (d->getCurrentSampleRate() != rate) failed = true;
    }

    Json status() {
        require(!failed && (!device || device->isPlaying()), "Audio device stopped");
        auto position = mixer.position.load();
        return {{"position",position}, {"ended",position == mixer.length},
                {"reduction",20 * std::log10(std::max(.00001f, 1.f - mixer.reduction.load()))},
                {"peak",mixer.peak.exchange(0)}, {"load",load.load()},
                {"late",overruns.load()}, {"xruns",device ? device->getXRunCount() : -1}};
    }

public:
    explicit Player(bool test) : testing(test) {}
    ~Player() override {
        if (device) { device->stop(); device->close(); }
        if (fx) fx->releaseResources();
    }

    Json run(const Json& q, std::vector<float>& data) {
        const auto op = q.at("op").get<std::string>();
        if (op == "devices") {
            Json choices = Json::array();
            auto backend = driver(q.at("driver") == "ASIO");
            for (const auto& name : backend->getDeviceNames(false))
                choices.push_back(name.toStdString());
            return {{"devices",choices}};
        }
        if (op == "open") {
            require(!opened, "Already open");
            block = q.at("buffer").get<int>();
            require(block >= 32 && block <= maxBlock, "Invalid block size");
            if (!testing) {
                try { openDevice(q, q.at("driver") == "WASAPI"); }
                catch (...) {
                    if (q.at("driver") != "WASAPI") throw;
                    device.reset();
                    type.reset();
                    openDevice(q, false);
                }
            }
            require(rate >= 8000 && rate <= 192000 && block > 0 && block <= maxBlock, "Unsupported device format");
            Json params = Json::array();
            if (q.contains("plugin")) params = loadEffect(q.at("plugin").get<std::string>());
            opened = true;
            return {{"block",block},{"rate",rate},{"name",device ? device->getName().toStdString() : "offline"},
                    {"params",params}};
        }
        require(opened, "Open a device first");
        if (op == "append") {
            const size_t index = q.at("index").get<size_t>();
            require(!started && index < maxStreams && !data.empty(), "Invalid stream");
            if (index == mixer.stems.size()) mixer.stems.emplace_back();
            require(index + 1 == mixer.stems.size(), "Send stems in order");
            auto& target = mixer.stems.back();
            auto frames = q.at("length").get<size_t>();
            require(frames > 0 && frames <= budget / 8 && (!streamFrames || frames == streamFrames), "Stem length mismatch");
            streamFrames = frames;
            if (target.empty()) {
                reserved += frames*8;
                require(reserved <= budget, "Audio cache limit");
                target.reserve(frames*2);
            }
            require(target.size() + data.size() <= frames*2, "Overlong stream");
            target.insert(target.end(), data.begin(), data.end());
            return {{"samples",target.size()}};
        }
        if (op == "start") {
            require(!started, "Already started");
            mixer.master = std::clamp(q.at("gain").get<float>(),0.f,1.5f);
            require(!mixer.stems.empty() && mixer.stems.front().size()==streamFrames*2, "Incomplete stream");
            mixer.release = float(1.0 / (.08 * rate));
            mixer.prepare(q.at("frame").get<int>(), q.value("a",0), q.value("b",0));
            started = true;
            if (device) device->start(this);
            return {{"started",true}};
        }
        require(started, "Not playing");
        if (op == "seek") mixer.seek = mixer.clampPosition(q.at("frame").get<int>());
        else if (op == "pause") mixer.paused = q.at("paused").get<bool>();
        else if (op == "gain") mixer.master = std::clamp(q.at("value").get<float>(),0.f,1.5f);
        else if (op == "wet") mixer.wet = std::clamp(q.at("value").get<float>(),0.f,1.f);
        else if (op == "param") {
            int i = q.at("index").get<int>();
            require(fx && i >= 0 && i < fx->getParameters().size(), "Invalid parameter");
            fx->getParameters()[i]->setValueNotifyingHost(std::clamp(q.at("value").get<float>(),0.f,1.f));
        } else if (op == "test" && testing) {
            int frames = q.at("frames").get<int>();
            require(frames > 0 && frames <= 48000*60, "Test duration");
            double power = 0;
            std::array<float,maxBlock> l{},r{};
            float* outputs[] = {l.data(),r.data()};
            auto begin = Clock::now();
            for (int i=0; i<frames; i+=block) {
                auto n = std::min(frames-i,block);
                audioDeviceIOCallbackWithContext(nullptr,0,outputs,2,n,{});
                for (int j=0; j<n; ++j) power += l[j]*l[j] + r[j]*r[j];
            }
            const double ms = std::chrono::duration<double,std::milli>(Clock::now()-begin).count();
            auto out = status();
            out["ms"] = ms;
            out["power"] = power;
            return out;
        } else require(op == "status", "Unknown operation");
        return status();
    }
};

int main(int argc, char** argv) {
    _setmode(_fileno(stdin), _O_BINARY);
    juce::ScopedJuceInitialiser_GUI init;
    Player player(argc == 2 && std::string(argv[1]) == "--offline");
    auto* loop = juce::MessageManager::getInstance();
    // Keep COM, driver and plug-in calls on the message thread even while
    // blocked on a pipe. Backpressure limits the queue to one request.
    std::thread input([&] {
        std::string line;
        while (std::getline(std::cin, line)) {
            try {
                auto q = Json::parse(line);
                std::vector<float> data;
                if (q.at("op") == "append") {
                    const size_t n = q.at("frames").get<size_t>();
                    require(n > 0 && n <= 262144, "Invalid packet");
                    data.resize(2*n);
                    require(bool(std::cin.read(reinterpret_cast<char*>(data.data()), data.size()*sizeof(float))), "Truncated audio");
                }
                std::promise<Json> reply;
                auto future = reply.get_future();
                if (!loop->callAsync([&] {
                    try { reply.set_value(player.run(q,data)); }
                    catch (...) { reply.set_exception(std::current_exception()); }
                })) break;
                std::cout << future.get().dump() << std::endl;
            } catch (const std::exception& e) {
                std::cout << Json({{"error",e.what()}}).dump(-1,' ',false,Json::error_handler_t::replace) << std::endl;
                break;
            }
        }
        loop->stopDispatchLoop();
    });
    loop->runDispatchLoop();
    input.join();
    return 0;
}
