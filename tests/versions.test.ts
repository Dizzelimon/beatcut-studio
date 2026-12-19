import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { VersionStore } from '../electron/ipc/versionStore';
import { createEmptyProject } from '../src/shared/defaults';
import { writeProjectFiles, readProjectFiles } from '../electron/ipc/projectFiles';

test('Named takes survive restart and retention, including their own generated audio', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bc-history-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const archive = new VersionStore(dir);
  const p = createEmptyProject();
  p.assets.push({
    id: 'a',
    sourceKind: 'generated',
    originalPath: '',
    path: '',
    durationSeconds: 1,
    sampleRate: 44100,
    name: 'kick',
    peaks: [],
    peaksPerSecond: 50,
    channels: 1,
  });
  const g = [{ assetId: 'a', wav: new Uint8Array(64).fill(22) }];
  const draft = await archive.save(p, g, 'take', 'Ночь', 'Codex');
  const another = await archive.save({ ...p, id: '../other' }, g, 'auto', 'Игровой', 'Local');
  const original = await archive.save(p, g, 'manual', 'Резерв', 'Local');
  for (let i = 0; i < 22; i++) await archive.save({ ...p, bpm: 100 + i }, g, 'auto', 'Копия', 'Local');
  const restarted = new VersionStore(dir);
  assert.equal((await restarted.list()).length, 23);
  assert.equal((await restarted.read(another.id)).project.id, '../other');
  assert.equal((await restarted.list()).filter((x) => x.kind === 'auto' && x.projectId === p.id).at(-1)?.bpm, 102);
  await restarted.remove(original.id);
  const restored = await restarted.read(draft.id);
  assert.deepEqual(new Uint8Array(await fs.readFile(restored.generatedPaths[0].filePath)), g[0].wav);
  await assert.rejects(restarted.remove('../'));
  await assert.rejects(restarted.read('..'));
  await assert.rejects(restarted.save(p, [], 'take', 'Без звука', 'Codex'));
  assert.equal((await restarted.list()).length, 22);
});
test('Version history ignores damaged entries and a failed snapshot never replaces a good one', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bc-history-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const s = new VersionStore(dir),
    p = createEmptyProject();
  for (let i = 0; i < 31; i++) await s.save(p, [], 'before', String(i), 'Local');
  const rows = await s.list();
  assert.equal(rows.length, 30);
  assert.equal(rows.at(-1)?.name, '1');
  await fs.writeFile(path.join(dir, rows[0].id, 'version.json'), '{');
  assert.equal((await s.list()).length, 29);
  await assert.rejects(s.read(rows[0].id));
  const bad = { ...p };
  Object.assign(bad, { loop: bad });
  await assert.rejects(s.save(bad, [], 'manual', 'Тест', 'Local'));
  assert((await fs.readdir(dir)).every((f) => !f.endsWith('.part')));
  assert.equal((await s.read(rows[1].id)).project.name, p.name);
});
test('Bundled video and visualizer background resolve next to the moved project', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bc-bundle-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'Cut.bcut'),
    p = createEmptyProject();
  p.assets.push({
    id: 'v',
    sourceKind: 'video',
    originalPath: '',
    path: '',
    bundledFile: 'imported_1.mp4',
    durationSeconds: 1,
    sampleRate: 44100,
    name: 'video',
    peaks: [],
    peaksPerSecond: 50,
    channels: 1,
  });
  Object.assign(p, { visualizer: { bundledBackground: 'background.mp4' } });
  await writeProjectFiles(file, null, p, []);
  const { project } = await readProjectFiles(file);
  assert.equal(project.assets[0].originalPath, path.join(dir, 'Cut_assets', 'imported_1.mp4'));
  assert.equal(project.visualizer?.backgroundVideoPath, path.join(dir, 'Cut_assets', 'background.mp4'));
});
