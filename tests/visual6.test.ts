import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVisualizerScene, visualPreset, evaluateVisualizerKeyframes } from '../src/shared/visualizer';
test('scene round trip preserves per-track routing, WebGL and interpolated keyframes', () => {
  const scene = visualPreset('orbit');
  scene.layers[0].sourceTrackId = 'trk_bass';
  scene.webglFx = true;
  scene.fxBloom = 0.37;
  scene.keyframes = [2, 0].map((timeSec, i) => ({
    timeSec,
    id: 'key' + i,
    zoom: 1 + timeSec * 0.25,
    rotation: 0,
    bloom: 0.2,
    shake: 0.1,
    glitch: 0.05,
    easing: 'linear',
  }));
  const back = parseVisualizerScene(JSON.parse(JSON.stringify(scene)))!;
  assert.equal(back.layers[0].sourceTrackId, 'trk_bass');
  assert.equal(back.webglFx, true);
  assert.equal(back.fxBloom, 0.37);
  assert.deepEqual(back.keyframes, scene.keyframes.slice().reverse());
  assert.equal(evaluateVisualizerKeyframes(back.keyframes, 1)?.zoom, 1.25);
});
test('invalid keys cannot produce NaNs or duplicate ids', () => {
  const v = parseVisualizerScene({
    ...visualPreset('empty'),
    keyframes: [
      null,
      { id: 'k', timeSec: 1, zoom: -9 },
      { id: 'k', timeSec: 2, shake: Infinity },
      { timeSec: NaN },
    ],
  })!;
  assert.equal(v.keyframes?.length, 2);
  assert.equal(v.keyframes?.[0].zoom, 0.6);
  assert.equal(v.keyframes?.[1].shake, 0);
  assert.notEqual(v.keyframes?.[0].id, v.keyframes?.[1].id);
});
import { execute, revision } from '../src/playground/run';
import { useProjectStore as store } from '../src/store/useProjectStore';
import { createClipDefaults } from '../src/shared/defaults';
import { videoSegments } from '../src/visualizer/timeline';
test('MCP edits a video as one undo and routes a vertical scene without exposing paths', async () => {
  const p = structuredClone(store.getState().project);
  p.bpm = 120;
  p.assets.push({
    id: 'm',
    name: 'source',
    sourceKind: 'video',
    path: '',
    originalPath: 'source.mp4',
    durationSeconds: 5,
    channels: 2,
    sampleRate: 44100,
    peaks: [],
    peaksPerSecond: 50,
  });
  const c = createClipDefaults('m', 'source', 0, 8);
  p.tracks[0].clips.push(c);
  store.setState({ project: p });
  const edit = (name: string, a: Record<string, unknown>) =>
    execute(
      { name, id: 'op', client: 'Antigravity', mode: 'auto', args: { ...a, revision: revision() } },
      new AbortController().signal,
    );
  await edit('cut_video', { clipId: c.id, every: 2, filters: ['warm', 'cool'] });
  const segs = videoSegments(store.getState().project, 0.25, 2.4);
  assert.deepEqual(
    segs.map((s) => s.startSeconds),
    [0, 0.75, 1.75],
  );
  assert.deepEqual(
    segs.map((s) => s.offsetSeconds),
    [0.25, 1, 2],
  );
  assert.equal(segs[1].filter, 'cool');
  store.getState().undo();
  assert.equal(store.getState().project.tracks[0].clips.length, 1);
  await edit('visual_scene', { presetId: 'orbit', aspect: '9:16' });
  await edit('visual_layer', { action: 'add', kind: 'text', text: 'BeatCut', sourceTrackId: p.tracks[0].id });
  await edit('visual_key', { beat: 4, action: 'pulse', count: 3 });
  const scene = store.getState().project.visualizer!;
  assert.equal(scene.aspect, '9:16');
  assert.equal(scene.layers.at(-1)?.sourceTrackId, p.tracks[0].id);
  assert.equal(scene.keyframes?.length, 9);
  await assert.rejects(edit('visual_layer', { action: 'add', kind: 'text', sourceTrackId: 'lost' }));
});
