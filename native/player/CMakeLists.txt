cmake_minimum_required(VERSION 3.22)
project(BeatCutAudio LANGUAGES C CXX)
set(JUCE_MODULES_ONLY ON CACHE BOOL "" FORCE)
add_subdirectory(../sdk/juce juce EXCLUDE_FROM_ALL)
add_executable(BeatCutAudio main.cpp)
target_compile_features(BeatCutAudio PRIVATE cxx_std_20)
target_compile_definitions(BeatCutAudio PRIVATE JUCE_ASIO=1 JUCE_WASAPI=1
    JUCE_PLUGINHOST_VST3=1 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0
    JUCE_STANDALONE_APPLICATION=1 JUCE_GLOBAL_MODULE_SETTINGS_INCLUDED=1 NOMINMAX WIN32_LEAN_AND_MEAN)
target_include_directories(BeatCutAudio PRIVATE ../sdk/json/single_include)
target_compile_options(BeatCutAudio PRIVATE /utf-8 /bigobj /MP2)
target_link_libraries(BeatCutAudio PRIVATE juce::juce_audio_devices juce::juce_audio_processors_headless)
set_property(TARGET BeatCutAudio PROPERTY MSVC_RUNTIME_LIBRARY MultiThreaded)
