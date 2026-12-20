import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import {createTrack, createEmptyProject, createClipDefaults } from '../src/shared/defaults';
import { planStems, soloStem } from '../src/audio/stems';
import { StemArchive } from '../electron/ipc/stemArchive';
import { encodeWav16 } from '../src/audio/WavExporter';

function song() {
  const p = createEmptyProject('Тест');
  p.bpm = 120;
  p.tracks.push(createTrack('melody'));
  const [a, b, c] = p.tracks;
  for (const t of [a, b]) t.routing = { busGroup: 'drums', reverbSend: 0, delaySend: 0 };
  a.clips.push(createClipDefaults('k', 'kick', 2, 2));
  b.clips.push(createClipDefaults('s', 'snare', 1, 1));
  c.clips.push(createClipDefaults('b', 'bass', 2, 4));
  c.routing = { busGroup: 'bass', reverbSend: 0.1, delaySend: 0, sidechainSourceTrackId: a.id };
  return p;
}
test('Stems share their origin, keep group routing and sidechain inputs, and respect mute/solo', () => {
  const p = song();
  const { parts, setup } = planStems(p, 'groups', 48000);
  assert.deepEqual(
    parts.map((t) => t.name),
    ['Ударные', 'Бас'],
  );
  assert.equal(setup.startBeat, 0);
  assert.equal(setup.endBeat, 6);
  assert.equal(setup.tailSeconds, 1.5);
  const bass = soloStem(p, parts[1].ids);
  assert.deepEqual(
    bass.tracks.filter((t) => t.solo).map((t) => t.id),
    [p.tracks[2].id],
  );
  assert.equal(bass.tracks[2].routing?.sidechainSourceTrackId, bass.tracks[0].id);
  assert.ok(!bass.tracks[0].muted && !p.tracks[2].solo);
  p.tracks[2].muted = true;
  assert.equal(planStems(p, 'tracks', 44100).parts.length, 2);
  p.tracks[0].solo = true;
  assert.equal(planStems(p, 'tracks', 44100).parts.length, 1);
  assert.throws(() => planStems(p, 'tracks', 44100, { enabled: true, startBeat: 0, endBeat: 1 }), /Нет дорожек/);
});
test('Stems ZIP matches loop length, contains no filesystem paths and keeps duplicate names distinct', async (t) => {
  const p = song(),
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bc-stems-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'tracks.zip');
  const { setup, bytes } = planStems(p, 'tracks', 44100, { enabled: true, startBeat: 2, endBeat: 3 });
  assert.equal(setup.count, 2);
  assert.equal(bytes, 22050 * 4 + 44);
  const wave = encodeWav16(
    {
      length: 22050,
      numberOfChannels: 2,
      sampleRate: 44100,
      getChannelData: () => new Float32Array(22050).fill(0.25),
    } as AudioBuffer,
    false,
  );
  const archive = await StemArchive.open(file, setup);
  for (let i = 0; i < 2; i++) await archive.add('../Тест:*', wave);
  assert.equal(await archive.finish(), 2);
  const zip = unzipSync(await fs.readFile(file));
  const metadata = JSON.parse(new TextDecoder().decode(zip['BeatCut.json']));
  assert.equal(metadata.tailSeconds, 0);
  assert.equal(metadata.files.length, 2);
  assert.notEqual(metadata.files[0], metadata.files[1]);
  for (const name of metadata.files) {
    assert.doesNotMatch(name, /[/:*]|\.\./);
    assert.deepEqual(zip[name], wave);
  }
  assert.deepEqual(await fs.readdir(dir), ['tracks.zip']);
});
test('An aborted, corrupted or incomplete WAV set cannot replace an existing ZIP', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bc-stems-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'old.zip');
  await fs.writeFile(file, 'old');
  const { setup, bytes } = planStems(song(), 'tracks', 44100);
  const archive = await StemArchive.open(file, setup);
  await assert.rejects(archive.add('test', new Uint8Array(bytes)));
  await assert.rejects(archive.finish());
  await archive.cancel();
  await assert.rejects(archive.finish());
  assert.equal(await fs.readFile(file, 'utf8'), 'old');
  assert.deepEqual(await fs.readdir(dir), ['old.zip']);
});
