// SPDX-License-Identifier: AGPL-3.0-only
#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <stdexcept>
#include <vector>

namespace playback {
inline constexpr int maxStreams = 64;
inline constexpr int maxBlock = 8192;
inline constexpr size_t budget = 384u * 1024 * 1024;
static_assert(std::atomic<int>::is_always_lock_free && std::atomic<float>::is_always_lock_free);

// All storage is populated before start(). Only the audio thread writes cursor
// and envelope. Controls are sampled at block boundaries.
struct Mixer {
    std::vector<std::vector<float>> stems;
    std::atomic<int> seek{-1}, position{0};
    std::atomic<bool> paused{true};
    std::atomic<float> master{1.f}, wet{1.f}, peak{0.f};
    int cursor = 0, length = 0, loopStart = 0, loopEnd = 0;
    float envelope = 0.f, attenuation = 1.f;
    float release = 1.f / 3840;
    std::atomic<float> reduction{0.f};

    void prepare(int start, int a, int b) {
        if (stems.empty() || stems.size() > maxStreams) throw std::runtime_error("No audio or too many stems");
        length = int(stems.front().size() / 2);
        for (auto& s : stems)
            if (!length || s.size() != size_t(length) * 2) throw std::runtime_error("Stem length mismatch");
        if (a < 0 || b < 0 || b > length || (b && b <= a)) throw std::runtime_error("Invalid loop");
        loopStart = a;
        loopEnd = b;
        position = cursor = clampPosition(start);
        paused = false;
    }

    int clampPosition(int n) const noexcept {
        return loopEnd && n >= loopEnd ? loopStart : std::clamp(n, 0, length);
    }

    // effect processes the stereo block in place. Allocation, decoding, JSON
    // and IPC are deliberately kept outside this function.
    template<class Effect>
    void render(float* l, float* r, int frames, Effect&& effect) noexcept {
        std::fill_n(l, frames, 0.f);
        std::fill_n(r, frames, 0.f);
        const int request = seek.exchange(-1);
        if (request >= 0) {
            cursor = clampPosition(request);
            position = cursor;
            envelope = 0.f;
            attenuation = 1.f;
        }
        if (paused || cursor == length) return;
        int filled = 0;
        while (filled < frames && cursor < length) {
            const int n = std::min(frames - filled, (loopEnd ? loopEnd : length) - cursor);
            for (const auto& s : stems) {
                const auto* data = s.data() + 2 * cursor;
                for (int i = 0; i < n; ++i) {
                    l[filled+i] += data[2*i];
                    r[filled+i] += data[2*i+1];
                }
            }
            cursor += n;
            filled += n;
            if (loopEnd && cursor == loopEnd) cursor = loopStart;
        }
        effect(l, r, filled, wet.load());
        const float target = master.load();
        const float ramp = (target - envelope) / std::min(128, filled);
        float highest = 0;
        for (int i = 0; i < filled; ++i) {
            envelope = i < 128 ? envelope + ramp : target;
            const float a = std::isfinite(l[i]) ? l[i] * envelope : 0.f;
            const float b = std::isfinite(r[i]) ? r[i] * envelope : 0.f;
            // Linked stereo peak protection. Instant attack, 80 ms recovery.
            const float amplitude = std::max(std::abs(a),std::abs(b));
            const float ceiling = amplitude > 1.f ? 1.f / amplitude : 1.f;
            attenuation = std::min(ceiling, attenuation + release * (1.f - attenuation));
            l[i] = std::clamp(a * attenuation, -1.f, 1.f);
            r[i] = std::clamp(b * attenuation, -1.f, 1.f);
            highest = std::max({highest, std::abs(l[i]), std::abs(r[i])});
        }
        envelope = target;
        reduction.store(1.f-attenuation);
        peak.store(std::max(peak.load(), highest));
        position = cursor;
    }
};
}
