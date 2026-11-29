import assert from 'node:assert/strict';
import test from 'node:test';
import { newVisualLayer, visualPreset } from '../src/shared/visualizer';
import { strToU8 } from 'fflate';
import { BEAT_PRESETS } from '../mobile/src/audio/BeatCatalog';
import { INSTRUMENT_PRESETS } from '../mobile/src/audio/InstrumentEngine';
import { EFFECT_PRESETS } from '../mobile/src/audio/dsp/EffectPresets';
import { decodeProject, readBundle, writeBundle } from '../mobile/src/core/projectArchive';
import { nextClip, resizeClip } from '../mobile/src/core/projectEdits';
import { EDITOR_DEFAULTS, readPreferences } from '../mobile/src/core/editorPreferences';
import { MOBILE_TEMPLATES } from '../mobile/src/core/templates';
import { createDefaultBeatPattern } from '../mobile/src/audio/BeatMakerEngine';
import { createDefaultJamPads } from '../mobile/src/audio/JamPadsEngine';
import { MOOD_PRESETS, createClipDefaults, createEmptyProject, createTrack } from '../mobile/src/shared/defaults';

test('mobile nextClip and resizeClip preserve split fade-in and clamp left edge', () => {
  const clip = {
    ...createClipDefaults('ast_1', 'Vocal', 2, 8),
    fadeInBeats: 4,
    fadeOutBeats: 1,
    playbackRate: 1,
  };
  const tail = nextClip(clip, 3.5, 120, 12);
  assert.equal(tail.startBeat, 3.5);
  assert.equal(tail.durationBeats, 6.5);
  assert.equal(tail.fadeInBeats, 2.5);

  const pastZero = resizeClip(clip, 'move', -10, 120);
  assert.equal(pastZero.startBeat, 0);
});

test('mobile archive ZIP round-trip preserves new EQ, compressor, video, swing, pad volume, and pattern metadata', () => {
  const project = createEmptyProject('RoundTrip');
  const beatPattern = { ...createDefaultBeatPattern(), swing: 0.28 };
  const track = {
    ...createTrack('vocal_enjoykin', 'Вокал'),
    eq: { enabled: true, highPassHz: 110, lowDb: -1, lowMidDb: -2, midDb: 2, highMidDb: 3, highDb: 1.5 },
    compressor: { enabled: true, amount: 0.55 },
  };
  const clip = {
    ...createClipDefaults('ast_beat', 'Бит-паттерн', 0, 8),
    video: {
      enabled: true,
      muted: false,
      opacity: 0.9,
      filter: 'warm' as const,
      fit: 'cover' as const,
      pulseToBeat: true,
      zoom: 1.1,
    },
  };
  track.clips.push(clip);
  project.tracks = [track];
  project.beatPatterns = [beatPattern];
  project.jamPads = createDefaultJamPads().map((pad, idx) => (idx === 0 ? { ...pad, volume: 0.72 } : pad));
  project.assets = [
    {
      id: 'ast_beat',
      name: 'Бит-паттерн',
      path: 'generated://ast_beat',
      originalPath: '',
      sourceKind: 'generated',
      beatPattern,
      durationSeconds: 4,
      sampleRate: 44100,
      channels: 2,
      peaks: [0.5, 0.8],
      peaksPerSecond: 10,
    },
  ];

  const files = new Map<string, Uint8Array>([['ast_beat', new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0])]]);
  const zipped = writeBundle({ project, files });
  const unpacked = readBundle(zipped, true);

  assert.equal(unpacked.project.tracks[0].eq?.highPassHz, 110);
  assert.equal(unpacked.project.tracks[0].compressor?.amount, 0.55);
  assert.equal(unpacked.project.tracks[0].clips[0].video?.filter, 'warm');
  assert.equal(unpacked.project.tracks[0].clips[0].video?.pulseToBeat, true);
  assert.equal(unpacked.project.beatPatterns[0].swing, 0.28);
  assert.equal(unpacked.project.jamPads[0].volume, 0.72);
  assert.equal(unpacked.project.assets[0].beatPattern?.swing, 0.28);
  assert.deepEqual(unpacked.files.get('ast_beat'), files.get('ast_beat'));
});

test('mobile project archive preserves desktop visualizers, embedded images and freehand paths', () => {
  const project = createEmptyProject('Desktop to Android');
  const path = newVisualLayer('path', { contours: [{ points: [{ x: -.3, y: .1 }, { x: .2, y: -.3 }], closed: true }] });
  const photo = newVisualLayer('image', { image: 'data:image/png;base64,AAAB' });
  const badImage = newVisualLayer('image', { image: 'https://example.invalid/image.png' });
  const scene = { ...visualPreset('orbit'), aspect: '9:16' as const, layers: [photo, badImage, path] };
  project.visualizer = scene;
  const reopened = readBundle(writeBundle({ project, files: new Map() }), true).project;
  assert.equal(reopened.visualizer?.aspect, '9:16');
  assert.equal(reopened.visualizer?.layers[0].image, photo.image);
  assert.equal(reopened.visualizer?.layers[1].image, undefined);
  assert.deepEqual(reopened.visualizer?.layers[2].contours, path.contours);
});

test('decodeProject accepts legacy v1 project JSON without optional new fields', () => {
  const legacy = {
    id: 'prj_legacy',
    name: 'Legacy Beat',
    version: 1,
    bpm: 120,
    timeSignature: [4, 4],
    musicalScale: { root: 'A', mode: 'minor', label: 'Минор' },
    tracks: [
      {
        id: 'trk_1',
        name: 'Биты',
        type: 'beat',
        volume: 1,
        pan: 0,
        muted: false,
        solo: false,
        effects: [],
        clips: [],
      },
    ],
    assets: [],
  };
  const decoded = decodeProject(strToU8(JSON.stringify(legacy)));
  assert.equal(decoded.id, 'prj_legacy');
  assert.ok(decoded.jamPads.length > 0);
  assert.ok(decoded.beatPatterns.length > 0);
});

test('mobile templates reference valid beat, synth, scale, and effect presets', () => {
  assert.ok(MOBILE_TEMPLATES.length >= 3);
  for (const tpl of MOBILE_TEMPLATES) {
    assert.ok(tpl.bpm >= 60 && tpl.bpm <= 200);
    assert.ok(MOOD_PRESETS[tpl.scaleIndex], `Missing scaleIndex ${tpl.scaleIndex}`);
    assert.ok(BEAT_PRESETS.some((p) => p.id === tpl.presetId), `Missing beat preset ${tpl.presetId}`);
    assert.ok(INSTRUMENT_PRESETS[tpl.synthPresetIndex], `Missing synthPresetIndex ${tpl.synthPresetIndex}`);
    if (tpl.addEffectId) {
      assert.ok(EFFECT_PRESETS.some((fx) => fx.id === tpl.addEffectId), `Missing effect ${tpl.addEffectId}`);
    }
  }
});

test('readPreferences returns safe defaults without storage and includes new 0.4.0 fields', () => {
  const prefs = readPreferences();
  assert.equal(prefs.exportNormalize, EDITOR_DEFAULTS.exportNormalize);
  assert.equal(prefs.beginnerGuide, true);
  assert.equal(prefs.theme, 'studio');
  assert.equal(prefs.accent, '#8a70ff');
});

test('Android update only selects a newer stable mobile APK', async () => {
  const { findAndroidUpdate } = await import('../mobile/src/core/androidUpdates');
  const release = (tag: string, apk: string, prerelease = false) => ({
    tag_name: tag, draft: false, prerelease, assets: [{ name: apk, browser_download_url: 'https://example.org/bogus.apk' }],
  });
  const feed = [
    release('v9.1.0', 'BeatCut-Studio-9.1.0-Setup-x64.exe'),
    release('mobile-v7.0.0', 'beatcut-mobile-7.0.0.apk', true),
    release('mobile-v6.0.0', 'wrong-asset.apk'),
    release('mobile-v0.9.0', 'beatcut-mobile-0.9.0.apk'),
    release('mobile-v0.10.0', 'beatcut-mobile-0.10.0.apk'),
    release('mobile-v1.2.3/other', 'beatcut-mobile-1.2.3/other.apk'),
  ];
  assert.deepEqual(findAndroidUpdate(feed, '0.5.0'), {
    version: '0.10.0',
    notes: 'https://github.com/Dizzelimon/beatcut-studio/releases/tag/mobile-v0.10.0',
    apk: 'https://github.com/Dizzelimon/beatcut-studio/releases/download/mobile-v0.10.0/beatcut-mobile-0.10.0.apk',
  });
  assert.equal(findAndroidUpdate(feed, '0.10.0'), null);
  assert.equal(findAndroidUpdate({ status: 503 }, '0.5.0'), null);
});
