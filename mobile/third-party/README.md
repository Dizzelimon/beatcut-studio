# MP3 encoder

BeatCut uses @breezystack/lamejs 1.2.7 without changes. The dependency is licensed under LGPL-3.0.

The corresponding source is in lamejs-1.2.7-source.zip and is available upstream at <https://github.com/shijinyu/lamejs/tree/1fb0ef5fa177413107e2e107d054a9b994e3f79c>. The licence is in lamejs-LICENSE.

To rebuild with modifications to the encoder, build that source and replace the installed encoder package, then rebuild BeatCut using the commands in the project README. The encoder is kept in a separate lazy-loaded browser module.
