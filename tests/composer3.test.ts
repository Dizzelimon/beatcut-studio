import test from 'node:test';
import assert from 'node:assert/strict';
import { composeSongAsync, group, regenerateSongPart } from '../src/audio/autocomposer/engine';
import { borrowBass, editSection, previewRange, addAnswer } from '../src/audio/autocomposer/edit';
import { listen, transcribe, tappedBeat } from '../src/audio/autocomposer/listen';
import {
  defaultCompositionConfig,
  type ComposedSong,
  type CompositionConfig,
} from '../src/audio/autocomposer/types';
import { GENRE_LIST, parseCompositionPrompt } from '../src/audio/autocomposer/profiles';
import { scalePitchClasses } from '../src/audio/autocomposer/theory';
import { portamentoFrom } from '../src/audio/InstrumentEngine';
const make = (c: Partial<CompositionConfig> = {}) =>
  composeSongAsync(
    defaultCompositionConfig({ targetBars: 48, genre: 'drift_phonk', seed: 'studio', mode: 'fast', ...c }),
  );
function valid(s: ComposedSong) {
  let end = 0;
  for (const sec of s.sections) {
    assert.ok(sec.bars > 0);
    assert.equal(sec.startBar, end);
    end += sec.bars;
  }
  assert.equal(end, s.totalBars);
  assert.equal(
    s.chords.reduce((n, c) => n + c.durationBars, 0),
    s.totalBars,
  );
  assert.ok(s.drumHits.every((n) => n.step >= 0 && n.step < end * 16));
  assert.ok(s.transitions.every((n) => n.beat >= 0 && n.beat + n.durationBeats <= s.totalBeats + 0.00001));
  const scale = scalePitchClasses(s.resolvedRoot, s.resolvedScale);
  for (const t of s.midiTracks)
    for (const n of t.notes) {
      assert.ok(
        n.startStep >= 0 && n.lengthSteps > 0 && n.startStep + n.lengthSteps <= 16 * end + 0.00001,
        s.config.genre + ' · ' + t.role + ' · ' + JSON.stringify(n),
      );
      assert.ok(n.velocity > 0 && n.velocity <= 1);
      assert.ok(scale.includes(n.midi % 12), s.config.genre + ' ' + t.role + ' ' + n.midi);
      if (n.slideTo !== undefined) assert.ok(scale.includes(n.slideTo % 12));
    }
}
test('41 styles produce bounded eight-bar cycles with no extra transitions', async () => {
  for (const g of GENRE_LIST) {
    const s = await make({ genre: g.id, loop: true, targetBars: 8 });
    valid(s);
    assert.equal(s.sections.length, 1);
    assert.equal(s.transitions.length, 0);
    assert.equal(s.totalBeats, 32);
  }
});
test('Seed fixes the score, chords, phrases and groove across runs', async () => {
  const a = await make(),
    b = await make();
  for (const key of ['chords', 'drumHits', 'transitions', 'evaluation'] as const) assert.deepEqual(a[key], b[key]);
  assert.deepEqual(
    a.midiTracks.map((t) => t.notes),
    b.midiTracks.map((t) => t.notes),
  );
});
test('Lengths and fractional beat meters preserve section coverage', async () => {
  for (const targetBars of [4, 5, 7, 8, 11, 12, 16, 19, 20, 24, 25, 27, 28, 47, 56, 95, 96, 129, 255, 256]) {
    const s = await make({ targetBars, timeSignature: [7, 8], drops: 2 });
    valid(s);
    assert.equal(s.totalBeats, 3.5 * targetBars);
  }
});
test('Russian prompt parses two genres, key, time, drops and exclusions', () => {
  const c = parseCompositionPrompt(
    'Дрифт-фонк с элементами техно 150 bpm, 1:30, два дропа, без интро, без баса, F# минор',
  );
  assert.equal(c.genre, 'drift_phonk');
  assert.equal(c.secondaryGenre, 'techno');
  assert.equal(c.bpm, 150);
  assert.equal(c.durationSeconds, 90);
  assert.equal(c.rootNote, 'F#');
  assert.equal(c.drops, 2);
  assert.ok(c.skipIntro && c.noBass);
});
test('Generated arrangement respects disabled tracks and no drops', async () => {
  const s = await make({ noDrums: true, noBass: true, noLead: true, skipIntro: true, drops: 0, fxAmount: 0 });
  assert.deepEqual(s.drumHits, []);
  assert.deepEqual(s.transitions, []);
  assert.ok(s.midiTracks.every((t) => group(t.role) === 'chords'));
  assert.ok(!s.sections.some((t) => t.type === 'intro' || t.type.includes('drop')));
});
const guide = [60, 64, 67, 65].map((midi, i) => ({ midi, startStep: i * 4, lengthSteps: 3, velocity: 0.85 }));
test('Piano Roll continuation retains original notes and adds a new phrase', async () => {
  const s = await make({ targetBars: 4, guide, extend: true });
  const notes = s.midiTracks.find((t) => t.role === 'lead')!.notes;
  assert.deepEqual(notes.slice(0, 4), guide);
  assert.ok(notes.length > 5);
  assert.ok(notes.slice(4).every((n) => n.startStep >= 16));
});
test('Beat input keeps precise strikes, roll, swing and velocity', async () => {
  const pattern = tappedBeat([0, 375, 1000, 1500], 120);
  pattern.swing = 0.22;
  pattern.lanes[0].steps[3].roll = 3;
  const s = await make({ sourceBeat: pattern, targetBars: 8 });
  assert.deepEqual(
    s.drumHits.slice(0, 4).map((h) => h.step),
    [0, 3, 8, 12],
  );
  assert.equal(s.drumHits[1].roll, 3);
  assert.equal(s.drumHits[1].microShift, 0.11);
  assert.equal(s.drumHits[1].velocity, 0.85);
  assert.equal(s.drumHits.length, 32);
});
test('Section edits keep locked voices, preserve undo source and crop the silence', async () => {
  const s = await make(),
    copy = structuredClone(s),
    sec = s.sections.find((t) => t.type === 'drop')!;
  const next = editSection(s, sec.id, 'vocal', ['bass']);
  assert.deepEqual(s, copy);
  assert.deepEqual(
    next.midiTracks.filter((t) => group(t.role) === 'bass'),
    s.midiTracks.filter((t) => group(t.role) === 'bass'),
  );
  assert.ok(
    next.midiTracks
      .filter((t) => group(t.role) === 'melody')
      .every((t) =>
        t.notes.every((n) => n.startStep < sec.startBar * 16 || n.startStep >= (sec.startBar + sec.bars) * 16),
      ),
  );
  const gap = editSection(s, sec.id, 'pause'),
    to = (sec.startBar + sec.bars) * 16;
  assert.ok(
    gap.midiTracks.every((t) =>
      t.notes.every((n) => n.startStep >= to || n.startStep + n.lengthSteps <= to - 8 + 0.0001),
    ),
  );
  assert.throws(() => editSection(s, sec.id, 'remove', ['bass']));
  assert.equal(regenerateSongPart(s, 'bass', 'another', ['bass']), s);
});
test('Section-only regeneration does not change other bars', async () => {
  const s = await make(),
    sec = s.sections.find((t) => t.type === 'drop')!;
  const n = regenerateSongPart(s, 'melody', 'yes', [], sec.id);
  const elsewhere = (x: ComposedSong) =>
    x.midiTracks.flatMap((t) =>
      t.notes.filter((n) => n.startStep < sec.startBar * 16 || n.startStep >= (sec.startBar + sec.bars) * 16),
    );
  assert.deepEqual(elsewhere(n), elsewhere(s));
  assert.notDeepEqual(n.midiTracks, s.midiTracks);
});
test('Move, copy, resize and remove rebase notes, chords, hits and transitions', async () => {
  const s = await make(),
    sec = s.sections[2];
  for (const k of ['left', 'right', 'duplicate', 'double', 'half', 'remove'] as const)
    valid(editSection(s, sec.id, k));
});
test('Borrowed bass is mapped to new chords. Other parties remain intact', async () => {
  const a = await make(),
    b = await make({ seed: 'studio2', rootNote: a.resolvedRoot, scaleMode: a.resolvedScale });
  const c = borrowBass(a, b);
  valid(c);
  const rest = (s: ComposedSong) => s.midiTracks.filter((t) => group(t.role) !== 'bass');
  assert.deepEqual(rest(c), rest(a));
  assert.deepEqual(c.drumHits, a.drumHits);
});
test('Answers fill only vacant last beats', () => {
  const cut = guide.slice(0, 3);
  assert.equal(addAnswer(cut, 0, 16).length, 5);
  assert.equal(addAnswer(guide, 0, 16), guide);
});
test('Transport ranges include exact transition and drop boundaries', async () => {
  const s = await make(),
    d = s.sections.find((t) => t.type === 'drop')!;
  assert.equal(previewRange(s, 'drop').startBeat, d.startBar * 4);
  assert.equal(previewRange(s, 'part', d.id).endBeat, (d.startBar + d.bars) * 4);
  assert.equal(previewRange(s, 'turn').startBeat, d.startBar * 4 - 8);
  assert.equal(previewRange(s, 'full').enabled, false);
});
test('808 slides stay in scale, legato links only adjacent notes', async () => {
  const s = await make({ genre: 'trap', aggression: 1 });
  valid(s);
  const b = s.midiTracks.find((t) => t.role === 'bass')!;
  assert.ok(b.notes.some((n) => n.slideTo !== undefined));
  const patch = { ...b.patch, portamentoMs: 100 };
  assert.equal(portamentoFrom(guide, guide[1], patch), 60);
  assert.equal(portamentoFrom(guide, guide[0], patch), undefined);
});
function signal(seconds: number, f: (t: number) => number) {
  const sampleRate = 22050,
    data = Float32Array.from({ length: Math.round(sampleRate * seconds) }, (_, i) => f(i / sampleRate));
  return {
    sampleRate,
    numberOfChannels: 1,
    length: data.length,
    duration: seconds,
    getChannelData: () => data,
  } as unknown as AudioBuffer;
}
test('Detects tempo without trusting the prior, extracts energy and rejects silence', () => {
  const result = listen(
    signal(12, (t) => Math.sin(2 * Math.PI * 114 * t) * Math.exp(-32 * (t % 0.5))),
    136,
  );
  assert.equal(result.bpm, 120);
  assert.equal(result.reference.energy.length, 16);
  assert.equal(result.reference.rhythm.length, 16);
  assert.throws(() => listen(signal(2, () => 0)));
});
test('YIN transcribes a line after leading silence', () => {
  const n = transcribe(
    signal(2, (t) => (t < 0.2 ? 0 : 0.35 * Math.sin(2 * Math.PI * (t < 1 ? 220 : 329.63) * t))),
    120,
  );
  assert.deepEqual(
    n.map((v) => v.midi),
    [57, 64],
  );
  assert.equal(n[0].startStep, 0);
  assert.throws(() =>
    transcribe(
      signal(1, () => 0),
      120,
    ),
  );
});
test('An aborted composition stops before another candidate is generated', async () => {
  const c = new AbortController();
  await assert.rejects(
    composeSongAsync(defaultCompositionConfig(), () => c.abort(), c.signal),
    { name: 'AbortError' },
  );
});
test('Expand an eight-bar idea without overwriting its arrangement or locked rhythm', async () => {
  const { expandIdea } = await import('../src/audio/autocomposer/engine');
  const idea = await make({ targetBars: 8, loop: true });
  const full = expandIdea(idea, ['drums']);
  valid(full);
  assert.equal(full.totalBars, 40);
  assert.equal(idea.totalBars, 8);
  assert.deepEqual(
    full.drumHits.filter((h) => h.step < 128),
    idea.drumHits,
  );
  assert.deepEqual(
    full.drumHits.filter((h) => h.step >= 128 && h.step < 256).map((h) => ({ ...h, step: h.step - 128 })),
    idea.drumHits,
  );
  for (const t of idea.midiTracks)
    assert.deepEqual(
      full.midiTracks.find((other) => other.role === t.role)?.notes.filter((n) => n.startStep < 128),
      t.notes,
    );
});
test('Evaluation detects collapsed accents and muted instruments', async () => {
  const { evaluateSong } = await import('../src/audio/autocomposer/evaluate');
  const song = await make({ genre: 'house' });
  const broken = evaluateSong({
    ...song,
    drumHits: song.drumHits.map((n) => ({ ...n, step: 16 * Math.floor(n.step / 16) })),
    midiTracks: song.midiTracks.map((t) => ({ ...t, volume: 0 })),
  });
  assert.ok(broken.rhythmScore < song.evaluation.rhythmScore);
  assert.ok(broken.mixScore < song.evaluation.mixScore);
});
test('Responses leave room for the played line in every genre, including legato and swing', async () => {
  let replied = 0;
  for (const { id: genre } of GENRE_LIST) {
    const song = await make({ genre, dialogue: 1, breath: 1, humanization: 1 });
    valid(song);
    const main = song.midiTracks.filter((t) => t.role === 'lead' || t.role === 'cowbell').flatMap((t) => t.notes);
    const reply = song.midiTracks.find((t) => t.role === 'counter');
    if (!reply) continue;
    replied++;
    for (const n of reply.notes)
      assert.ok(
        !main.some((m) => m.startStep < n.startStep + n.lengthSteps && n.startStep < m.startStep + m.lengthSteps),
        genre,
      );
  }
  assert.ok(replied >= 20);
  const noReply = await make({ dialogue: 0 });
  assert.ok(!noReply.midiTracks.some((t) => t.role === 'counter'));
  assert.ok(!regenerateSongPart(noReply, 'melody').midiTracks.some((t) => t.role === 'counter'));
});
test('Drop gaps survive part regeneration and never erase a user pattern or MIDI guide', async () => {
  const song = await make({ breath: 1, drops: 2 });
  const boundary = song.sections.find((s) => s.type === 'drop')!.startBar * 16;
  for (const candidate of [song, regenerateSongPart(song, 'drums'), regenerateSongPart(song, 'bass')]) {
    assert.ok(!candidate.drumHits.some((h) => h.step >= boundary - 2 && h.step < boundary));
    assert.ok(
      !candidate.midiTracks
        .filter((t) => t.role.startsWith('bass'))
        .flatMap((t) => t.notes)
        .some((n) => n.startStep < boundary && n.startStep + n.lengthSteps > boundary - 2),
    );
  }
  const input = tappedBeat([0, 375, 1000, 1875], 120);
  const supplied = await make({ guide, extend: true, sourceBeat: input, breath: 1, dialogue: 1, drops: 2 });
  assert.deepEqual(supplied.midiTracks.find((t) => t.role === 'lead')!.notes.slice(0, 4), guide);
  assert.equal(supplied.drumHits.length, 48 * 4);
});
test('Reference follows onset density independently of energy. Zero weight restores the original groove', async () => {
  const { reference } = listen(
    signal(16, (t) => Math.sin(2 * Math.PI * 320 * t) * Math.exp(-55 * (t % (t < 8 ? 1 : 0.125)))),
  );
  assert.equal(reference.density?.length, 16);
  assert.ok(reference.density![1] < reference.density![12]);
  const a = await make({ reference, followForm: true, densityWeight: 0 });
  const b = await make({ reference, followForm: true, densityWeight: 1 });
  assert.ok(a.drumHits.length > b.drumHits.length);
  const core = (song: ComposedSong) => song.drumHits.filter((h) => ['kick', 'snare', 'clap'].includes(h.role));
  assert.deepEqual(core(a), core(b));
  assert.equal(parseCompositionPrompt('диалог инструментов, без паузы').dialogue, 1);
  assert.equal(parseCompositionPrompt('без ответов, пауза перед дропом').breath, 1);
  assert.equal(parseCompositionPrompt('без ответов, без паузы').breath, 0);
});

test('Preview advice includes both stereo channels, including opposite-polarity low end', async () => {
  const { describePreview } = await import('../src/components/AutoComposer/preview');
  const bass = signal(1, (t) => 0.3 * Math.sin(2 * Math.PI * 60 * t));
  const high = signal(1, (t) => 0.3 * Math.sin(2 * Math.PI * 2000 * t));
  const silence = signal(1, () => 0);
  const inverse = signal(1, (t) => -0.3 * Math.sin(2 * Math.PI * 60 * t));
  const stereo = (l: AudioBuffer, r: AudioBuffer) => describePreview({
    ...l, numberOfChannels: 2, getChannelData: (i: number) => (i ? r : l).getChannelData(0),
  });
  assert.match(describePreview(bass), /Много низких/);
  assert.match(stereo(silence, bass), /Много низких/);
  assert.equal(stereo(silence, bass), stereo(bass, silence));
  assert.match(stereo(bass, inverse), /Много низких/);
  assert.match(stereo(silence, silence), /слишком тихий/);
  assert.match(stereo(silence, high), /перегрузок в отрывке нет/);
  assert.equal(stereo(high, bass), stereo(bass, high));
  assert.doesNotMatch(stereo(bass, high), /Много низких/);
});
