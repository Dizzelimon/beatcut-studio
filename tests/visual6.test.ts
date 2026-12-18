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
