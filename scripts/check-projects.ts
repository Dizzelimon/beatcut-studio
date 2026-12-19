import { readdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { readProjectFiles, writeProjectFiles } from '../electron/ipc/projectFiles';
import { createProjectStore } from '../src/store/useProjectStore';

async function main() {
  const source = process.argv[2];
  if (!source) throw Error('Передай путь к папке с копиями тестовых проектов');
  const dir = await mkdtemp(path.join(tmpdir(), 'beatcut-check-'));
  let files = 0, clips = 0, sounds = 0, notes = 0;
  try {
    for (const name of (await readdir(source)).filter(f => f.endsWith('.bcut'))) {
      const before = await readProjectFiles(path.resolve(source, name));
      const store = createProjectStore(true);
      store.getState().loadProject(before.project, before.filePath);
      const normalized = store.getState().project;
      await writeProjectFiles(path.join(dir, name), before.filePath, normalized, []);
      const saved = await readProjectFiles(path.join(dir, name));
      assert.equal(before.project.bpm, saved.project.bpm);
      assert.equal(before.project.tracks.length, saved.project.tracks.length);
      const a = before.project.tracks.flatMap(t => t.clips), b = saved.project.tracks.flatMap(t => t.clips);
      assert.equal(a.length, b.length);
      for (const [i, c] of a.entries()) {
        assert.equal(c.id, b[i].id);
        assert.deepEqual(c.midiData, b[i].midiData);
        clips++;
        notes += c.midiData?.notes.length ?? 0;
      }
      assert.equal(before.generatedPaths.length, saved.generatedPaths.length);
      for (const original of before.generatedPaths) {
        const copy = saved.generatedPaths.find(g => g.assetId === original.assetId);
        assert(copy);
        assert((await readFile(original.filePath)).equals(await readFile(copy.filePath)));
        sounds++;
      }
      files++;
    }
    assert(files > 0);
    console.log({ files, clips, notes, sounds });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
