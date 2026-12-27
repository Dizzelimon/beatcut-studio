import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, createClipDefaults } from '../src/shared/defaults';
import { frameStep, videoSize, zoomAt } from '../src/shared/videoMotion';
import { videoSegments } from '../src/visualizer/timeline';
import { placePanel } from '../src/shared/workspaceLayout';

test('Workspaces isolate their docks and grid and never write the document, selection or playhead', async () => {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  });
  const { useUIStore: ui } = await import('../src/store/useUIStore');
  const { useProjectStore } = await import('../src/store/useProjectStore');
  const { useTransportStore } = await import('../src/store/useTransportStore');
  const source = useProjectStore.getState();
  const s = ui.getState();
  s.setWorkspace((view) => placePanel(view, 'library', 'floating'));
  s.setDrawerTab('mixer');
  s.setDrawerOpen(true);
  s.setSelection(['kept']);
  useTransportStore.getState().setPosition(11.5);
  const sound = ui.getState().workspace;
  s.openWorkspace('edit');
  assert.equal(ui.getState().videoPanelOpen, true);
  assert.equal(ui.getState().workspace.areas.video, 'top');
  assert.equal(ui.getState().rulerMode, 'time');
  s.setWorkspace((view) => ({ ...view, locked: true }));
  s.setLibraryOpen(false);
  s.setSnapMode('bar');
  s.toggleFocus();
  s.openWorkspace('sound');
  assert.equal(ui.getState().focusTimeline, false);
  assert.equal(ui.getState().workspace, sound);
  assert.equal(ui.getState().drawerTab, 'mixer');
  assert.equal(ui.getState().videoPanelOpen, false);
  assert.equal(ui.getState().snapMode, 'quarter');
  assert.deepEqual(ui.getState().selectedClipIds, ['kept']);
  assert.equal(useTransportStore.getState().positionBeat, 11.5);
  assert.equal(useProjectStore.getState(), source);
  const saved = data.get('beatcut-settings')!;
  assert.ok(saved);
  s.resetUISettings();
  data.set('beatcut-settings', saved);
  await ui.persist.rehydrate();
  s.openWorkspace('edit');
  assert.equal(ui.getState().libraryOpen, false);
  assert.equal(ui.getState().workspace.locked, true);
  assert.equal(ui.getState().snapMode, 'bar');
  s.resetWorkspace();
  assert.equal(ui.getState().workspace.locked, false);
  assert.equal(ui.getState().libraryOpen, true);
  s.openWorkspace('sound');
  assert.deepEqual(ui.getState().workspace, sound);
  s.openWorkspace('edit');
  s.setDrawerTab('instrument');
  assert.equal(ui.getState().workspaceMode, 'sound');
});

test('Frame stepping follows the export grid and does not drift', () => {
  for (const fps of [24, 25, 30, 60]) {
    const bpm = 127;
    let beat = 0;
    for (let i = 0; i < fps; i++) beat = frameStep(beat, bpm, fps, 1);
    assert.ok(Math.abs(beat - bpm / 60) < 1e-8);
    for (let i = 0; i < fps; i++) beat = frameStep(beat, bpm, fps, -1);
    assert.equal(beat, 0);
    assert.equal(frameStep(beat, bpm, fps, -1), 0);
    assert.equal(frameStep(0.01, bpm, fps, -1), 0);
  }
  assert.deepEqual(videoSize('9:16', 1080), { width: 1080, height: 1920 });
  assert.deepEqual(videoSize('16:9', 720), { width: 1280, height: 720 });
  assert.deepEqual(videoSize('1:1'), { width: 1080, height: 1080 });
});

test('Splitting animated video preserves zoom across cuts, excerpts and undo', async () => {
  const { createProjectStore } = await import('../src/store/useProjectStore');
  const store = createProjectStore(true);
  const p = createEmptyProject();
  p.assets.push({
    id: 'v',
    sourceKind: 'video',
    name: 'v',
    path: 'v.wav',
    originalPath: 'v.mov',
    sampleRate: 48000,
    channels: 2,
    durationSeconds: 8,
    peaks: [],
    peaksPerSecond: 10,
  });
  const clip = createClipDefaults('v', 'v', 0, 8);
  clip.video = { enabled: true, zoom: 1, endZoom: 2 };
  p.tracks[0].clips.push(clip);
  store.getState().loadProject(p, null);
  assert.equal(zoomAt(clip.video, 0.5), 1.5);
  assert.ok(store.getState().splitClip(clip.id, 4));
  const parts = videoSegments(store.getState().project, 1, 2);
  assert.deepEqual(
    parts.map((s) => [s.zoom, s.endZoom]),
    [
      [1.25, 1.5],
      [1.5, 1.75],
    ],
  );
  store.getState().undo();
  assert.equal(videoSegments(store.getState().project).length, 1);
});
