// SPDX-License-Identifier: AGPL-3.0-only
// Cross-platform mixer test. Read interleaved stereo PCM, stem by stem.
#include "mixer.hpp"
#include <chrono>
#include <iostream>

int main(int argc, char** argv) {
    if (argc != 3) return 1;
    const int count = std::stoi(argv[1]), frames = std::stoi(argv[2]);
    if (count < 1 || count > playback::maxStreams || frames < 1
        || size_t(frames)*8*count > playback::budget) return 1;
    playback::Mixer mix;
    for (int i=0; i<count; ++i) {
        auto& stem = mix.stems.emplace_back(2 * frames);
        if (!std::cin.read(reinterpret_cast<char*>(stem.data()), frames*8)) return 2;
    }
    mix.prepare(0,0,0);
    constexpr int block = 512;
    float l[block],r[block];
    using Clock = std::chrono::steady_clock;
    const auto start = Clock::now();
    for (int i=0; i<frames; i+=block) {
        mix.render(l,r,std::min(block,frames-i),[](float*,float*,int,float){});
        for (int j=0; j<std::min(block,frames-i); ++j)
            if (!std::isfinite(l[j]) || !std::isfinite(r[j])) return 3;
    }
    auto elapsed = std::chrono::duration<double,std::milli>(Clock::now()-start).count();
    std::cout << elapsed << std::endl;
    if (mix.position != frames || mix.peak <= .0001f) return 4;
    return 0;
}
