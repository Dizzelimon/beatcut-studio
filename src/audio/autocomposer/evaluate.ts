import { motifStats } from './dialogue';
import { clamp } from '@shared/defaults';
import { chordAt, chordTone, scalePitchClasses } from './theory';
import { GENRE_PROFILES } from './profiles';
import type { ComposedSong, EvaluationReport } from './types';
import { collisionCount } from './voiceLeading';
const score = (n: number) => Math.round(clamp(n, 0, 100));
export function evaluateSong(song: ComposedSong): EvaluationReport {
  const scale = new Set(scalePitchClasses(song.resolvedRoot, song.resolvedScale)),
    genre = GENRE_PROFILES[song.config.genre];
  const lead = song.midiTracks.find((t) => ['cowbell', 'lead'].includes(t.role))?.notes ?? [],
    bass = song.midiTracks.filter(t => t.role === 'bass' || t.role === 'bass_response').flatMap(t => t.notes);
  const notes: string[] = [],
    pitched = song.midiTracks.flatMap((t) => t.notes);
  const accented = lead.filter((n) => n.startStep % 4 === 0 || n.lengthSteps >= 3.5);
  const dissonant = accented.filter((n) => !chordTone(n.midi, chordAt(song.chords, Math.floor(n.startStep / 16))));
  const clashes = collisionCount(lead, bass),
    outside = pitched.filter((n) => !scale.has(n.midi % 12));
  const harmonyScore = score(
    97 -
      (120 * outside.length) / Math.max(1, pitched.length) -
      (30 * dissonant.length) / Math.max(1, accented.length) -
      (65 * clashes) / Math.max(1, lead.length),
  );
  let repeated = 0,
    jumps = 0;
  const phrases = new Map<number, number[]>();
  for (const [i, n] of lead.entries()) {
    if (i && n.midi === lead[i - 1].midi) repeated++;
    if (i && Math.abs(n.midi - lead[i - 1].midi) > 12) jumps++;
    const b = Math.floor(n.startStep / 16),
      line = phrases.get(b) ?? [];
    line.push(Math.round(n.startStep % 16));
    phrases.set(b, line);
  }
  const lines = Array.from(phrases.values(), (line) => line.join('.')),
    novelty = new Set(lines).size / Math.max(1, lines.length);
  const motif = motifStats(lead);
  const penalty = song.config.guide?.length
    ? 0
    : Math.min(22, motif.runs * 3 + motif.overlap * 0.65 + (motif.bars >= 8 && !motif.echoes ? 4 : 0));
  const melodyScore = lead.length
    ? score(
        97 -
          penalty -
          85 * Math.max(0, repeated / lead.length - 0.22) -
          (96 * jumps) / lead.length -
          (lines.length > 6 ? 32 * Math.abs(novelty - 0.42) : 0),
      )
    : genre.rhythmFeel === 'ambient' || song.config.noLead
      ? 88
      : 70;
  const unique = new Set(song.drumHits.map((h) => h.role + ':' + h.step)),
    hits = song.drumHits.length;
  const expected =
    genre.rhythmFeel === 'halftime' ||
    ['drill', 'trap'].includes(genre.rhythmFeel) ||
    ['phonk', 'memphis_phonk'].includes(genre.id)
      ? [8]
      : [4, 12];
  const snare = song.drumHits.filter((h) => h.role === 'snare' && h.velocity > 0.5),
    accuracy = snare.filter((h) => expected.includes(h.step % 16)).length / Math.max(1, snare.length);
  const rhythmScore = hits
    ? score(
        68 +
          accuracy * 20 +
          Math.min(10, (song.drumHits.filter((h) => h.role === 'kick').length / song.totalBars) * 6) -
          93 * (1 - unique.size / hits),
      )
    : song.config.noDrums || genre.rhythmFeel === 'ambient'
      ? 87
      : 40;
  const density = new Float32Array(song.totalBars),
    simultaneous = new Map<number, number>();
  const add = (step: number, power: number) => {
    density[Math.floor(step / 16)] += power;
    const t = Math.round(step);
    simultaneous.set(t, (simultaneous.get(t) ?? 0) + power);
  };
  for (const h of song.drumHits) add(h.step, h.velocity);
  for (const t of song.midiTracks) for (const n of t.notes) add(n.startStep, n.velocity * t.volume);
  const max = Math.max(...density, 0),
    min = Math.min(...density),
    average = density.reduce((a, b) => a + b, 0) / density.length,
    difference = (max - min) / Math.max(1, max);
  const arrangementScore = score(
    94 -
      38 * Math.abs(difference - (song.config.loop ? 0.32 : 0.83)) -
      (28 * density.filter((x) => x === 0).length) / density.length,
  );
  const muted = song.midiTracks.filter((t) => t.volume <= 0.001).length,
    impact = Math.max(0, ...simultaneous.values());
  const mixScore = score(
    95 -
      (60 * muted) / Math.max(1, song.midiTracks.length) -
      5 * Math.max(0, average - 17) -
      8 * Math.max(0, impact - 2.7),
  );
  const genreMatch = score(0.48 * rhythmScore + 0.26 * arrangementScore + 0.26 * melodyScore);
  if (motif.runs >= 2 && !song.config.guide?.length)
    notes.push('Повторяется контур нескольких тактов. Добавь ответ или измени окончание.');
  if (outside.length)
    notes.push('Проверь такт ' + (1 + Math.floor(outside[0].startStep / 16)) + '. Есть ноты вне выбранного лада.');
  if (lead.length && repeated / lead.length > 0.45)
    notes.push('Много одинаковых нот. Попробуй другую концовку фразы.');
  if (clashes > 2) notes.push('Бас и мелодия часто расходятся на полтона. Сравни с другим басом.');
  if (impact > 3.9) notes.push('Несколько громких ударов совпадают. Проверь баланс ударных.');
  if (muted) notes.push('У части инструментов нулевая громкость.');
  if (!notes.length) notes.push('Послушай тему и её возвращение. Для проверки громкости нажми «Проверить звук».');
  const overall = score(
    0.24 * melodyScore +
      0.19 * rhythmScore +
      0.22 * harmonyScore +
      0.16 * arrangementScore +
      0.14 * mixScore +
      0.05 * genreMatch,
  );
  return { overall, genreMatch, melodyScore, rhythmScore, harmonyScore, arrangementScore, mixScore, notes };
}
