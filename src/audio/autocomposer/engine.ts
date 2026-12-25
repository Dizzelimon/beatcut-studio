import { dialogue, phrasing } from './dialogue';
import { NOTE_NAMES } from '@audio/dsp/MusicTheory';
import { clamp, createId, DEFAULT_TRACK_EQ } from '@shared/defaults';
import { designPatchForRole, generateTransitions } from '@shared/sound/composer/generators';
import { chooseIntro, introDrums, introNotes, describeIntro, type IntroId } from '@shared/sound/composer/intro';
import { buildVariationConfig as variation, type ProjectVariationPreset } from '@shared/sound/composer/engine';
import type { InstrumentNote, InstrumentPatch } from '@shared/types/instrument';
import type { BeatPattern } from '@shared/types/project';
import {
  AUTOCOMPOSER_VERSION,
  barWidth,
  SeededRandom,
  type CompositionConfig,
  type ComposedSong,
  type ComposedMidiTrack,
  type GenreProfile,
  type GenerationProgress,
  type Lock,
  type Part,
  type CompositionSection,
} from './types';
import { blendGenreProfiles, GENRE_PROFILES, combineMoods } from './profiles';
import { detectScaleFromNotes, phraseHarmony } from './theory';
import { buildArrangement } from './form';
import { bassParts, generateDrums } from './groove';
import { harmonyParts, leadParts } from './phrases';
import { perform, shortlist } from './performance';
import { fitBass } from './voiceLeading';
import { evaluateSong } from './evaluate';
export { evaluateSong };
export { INTRO_PLANS, type IntroId } from '@shared/sound/composer/intro';
export {
  releaseComposerPreview,
  type SoundOverrides,
  type SoundOverride,
  type ProjectVariationPreset,
} from '@shared/sound/composer/engine';
export { assembleProjectFromSong } from './assemble';

type Role = ComposedMidiTrack['role'];
export function group(role: Role): Lock {
  return role.startsWith('bass') ? 'bass' : ['lead', 'cowbell', 'counter'].includes(role) ? 'melody' : 'chords';
}
const roles: Record<Role, [string, string, number, number]> = {
  lead: ['Мелодия', '#549FFF', 0.66, 0.03],
  cowbell: ['Ковбелл', '#549FFF', 0.8, 0.04],
  counter: ['Ответ', '#4ECDB3', 0.44, 0.29],
  bass: ['Бас', '#ff6456', 0.72, 0],
  bass_response: ['Ответ баса', '#ED934C', 0.55, 0.06],
  pad: ['Атмосфера', '#56D2A0', 0.28, 0],
  chords: ['Аккорды', '#A27BF5', 0.47, -0.15],
  arp: ['Перебор', '#F6BB54', 0.47, -0.23],
  fx_synth: ['Синтезатор', '#DCB449', 0.54, 0],
};
function profile(c: CompositionConfig) {
  return blendGenreProfiles(
    GENRE_PROFILES[c.genre],
    c.secondaryGenre ? GENRE_PROFILES[c.secondaryGenre] : undefined,
    c.genreBlend,
  );
}
function sound(
  role: Role,
  g: GenreProfile,
  c: CompositionConfig,
  bpm: number,
  rng: SeededRandom,
): InstrumentPatch {
  if (c.sourcePatch && role === 'lead') return structuredClone(c.sourcePatch);
  const p = designPatchForRole(role === 'fx_synth' ? 'arp' : role, g, combineMoods(c.moods), bpm, rng);
  const energy = c.aggression - 0.5,
    tone = c.reference && c.followTone ? (c.reference.air - 0.5) * (c.toneWeight ?? 1) : 0;
  const bright = rng.range(0.71, 1.29) * (1 + energy * 0.62 + tone * 0.52),
    bass = role.startsWith('bass');
  return {
    ...p,
    cutoffHz: clamp(Math.round(p.cutoffHz * bright), 100, 17500),
    decayMs: Math.round(p.decayMs * rng.range(0.79, 1.31)),
    drive: clamp(p.drive + rng.range(-0.08, 0.08) + energy * 0.36, 0, 0.94),
    unisonDetune: rng.int(8, 24),
    portamentoMs: bass ? 0 : p.portamentoMs,
    releaseMs: Math.round(p.releaseMs * rng.range(0.7, 1.23) * (bass ? 0.47 : 1)),
    fmAmount: clamp((p.fmAmount ?? 0) * rng.range(0.65, 1.38), 0, 1),
    subLevel: bass
      ? clamp(
          (p.subLevel ?? 0) *
            (0.62 +
              energy * 0.42 +
              (c.followTone && c.reference ? c.reference.low * 0.36 * (c.toneWeight ?? 1) : 0)),
          0,
          0.62,
        )
      : 0,
    oscillators: [
      p.oscillators[0],
      {
        ...p.oscillators[1],
        level: p.oscillators[1].level * rng.range(0.58, 1.14),
        detune: p.oscillators[1].detune + (bass ? 0 : rng.int(-6, 6)),
      },
    ],
  };
}
function automation(
  role: Role,
  sections: CompositionSection[],
  width: number,
  id: IntroId,
): ComposedMidiTrack['automation'] {
  const points: { beat: number; value: number }[] = [];
  for (const s of sections) {
    const from = s.startBar * width,
      to = (s.startBar + s.bars) * width;
    if (s.type === 'intro' && describeIntro(id).filtered)
      points.push({ beat: from, value: 0.18 }, { beat: to, value: 1 });
    if (s.type === 'build_up' && !role.startsWith('bass'))
      points.push(
        { beat: Math.max(0, from - 0.05), value: 1 },
        { beat: from, value: 0.32 },
        { beat: to, value: 1 },
      );
    if (s.type === 'outro') points.push({ beat: from, value: 1 }, { beat: to, value: 0.16 });
  }
  return points.length
    ? [{ param: 'filterCutoff', points: points.sort((a, b) => a.beat - b.beat), enabled: true }]
    : [];
}
function trackFor(role: Role, notes: InstrumentNote[], song: ComposedSong, rng: SeededRandom): ComposedMidiTrack {
  const c = song.config,
    g = profile(c),
    [name, color, volume, pan] = roles[role],
    bass = group(role) === 'bass';
  const style = role === 'bass' ? g.bassStyle : role === 'bass_response' ? g.secondaryBassStyle : undefined,
    wet = clamp(c.fxAmount * 1.65, 0, 1);
  return {
    id: createId('ac'),
    name: style ? name + ' · ' + style.toUpperCase() : name,
    role,
    color,
    pan,
    volume: bass
      ? volume * (style === 'distorted' ? 0.4 : style === '808' ? 0.6 : style === 'sub' ? 0.75 : 0.63)
      : volume,
    trackType: 'melody',
    patch: sound(role, g, c, song.resolvedBpm, rng),
    notes,
    busGroup: bass ? 'bass' : 'synth',
    sidechainAmount: g.sidechainDepth * (bass ? 1 : 0.42),
    reverbSend: bass ? 0 : wet * (role === 'pad' ? 0.53 : g.reverb * 0.63),
    delaySend: bass ? 0 : wet * (role === 'cowbell' ? 0.22 : 0.1),
    eq: {
      ...DEFAULT_TRACK_EQ,
      enabled: true,
      highPassHz: bass ? (role === 'bass_response' ? 83 : 28) : role === 'pad' ? 196 : 120,
      highMidDb: role === 'cowbell' ? -0.8 : 0,
      lowDb: bass ? -0.5 : 0,
    },
    automation: automation(role, song.sections, barWidth(c.timeSignature), song.introId),
  };
}
function introLength(s: ComposedSong) {
  return s.sections[0]?.type === 'intro' ? s.sections[0].bars : 0;
}
function introTracks(s: ComposedSong, id: IntroId, rng: SeededRandom) {
  const n = introLength(s),
    c = s.config;
  if (!n) return s.midiTracks;
  const tracks = s.midiTracks.slice();
  for (const [role] of describeIntro(id).voices) {
    if (role === 'drums' || role === 'texture') continue;
    const target = role === 'lead' && profile(c).leadRole === 'cowbell' ? 'cowbell' : role;
    if (!tracks.some((t) => t.role === target)) tracks.push(trackFor(target, [], s, rng.fork(target)));
  }
  return tracks.map((t) => ({
    ...t,
    notes: introNotes(id, t, n, s.chords, c),
    automation: automation(t.role, s.sections, barWidth(c.timeSignature), id),
  }));
}
function allowed(c: CompositionConfig, role: Role) {
  return (
    !((c.noBass && group(role) === 'bass') || (c.noLead && group(role) === 'melody')) &&
    (!c.enabledInstruments.length ||
      c.enabledInstruments.includes(role) ||
      (role === 'cowbell' && c.enabledInstruments.includes('lead')))
  );
}
function transitions(s: ComposedSong, rng: SeededRandom) {
  const width = barWidth(s.config.timeSignature);
  if (s.config.loop) return [];
  const events = generateTransitions(s.sections, s.config, rng, introLength(s) ? s.introId : 'solo_riff', width);
  return events
    .filter((e) => e.beat < s.totalBeats)
    .map((e) => ({ ...e, durationBeats: Math.min(e.durationBeats, s.totalBeats - e.beat) }));
}
function finalize(s: ComposedSong, freshBass?: (step: number) => boolean) {
  s.midiTracks = s.midiTracks.filter((t) => allowed(s.config, t.role) && t.notes.length > 0);
  const enabled = s.config.enabledInstruments;
  if (s.config.noDrums) s.drumHits = [];
  if (enabled.length && !enabled.includes('drums'))
    s.drumHits = s.drumHits.filter((h) => enabled.includes(h.role));
  if (freshBass) fitBass(s, freshBass);
  s.evaluation = evaluateSong(s);
  return s;
}
function candidate(c: CompositionConfig, salt: string): ComposedSong {
  const rng = new SeededRandom(c.seed + ':' + salt),
    g = profile(c),
    m = combineMoods(c.moods);
  const bpm =
    c.bpm === 'auto'
      ? clamp(Math.round(g.defaultBpm + m.tempoBias + rng.range(-4, 4)), ...g.bpmRange)
      : clamp(Math.round(c.bpm), 60, 200);
  const root = c.rootNote === 'auto' ? rng.pick(NOTE_NAMES) : c.rootNote;
  const matching = m.scaleBias.filter((scale) => g.preferredScales.includes(scale));
  const mode = c.scaleMode === 'auto' ? rng.pick([...g.preferredScales, ...matching, ...matching]) : c.scaleMode;
  const width = barWidth(c.timeSignature);
  const bars = clamp(
    c.targetBars
      ? Math.round(c.targetBars)
      : Math.max(8, Math.round((c.durationSeconds * bpm) / (60 * width * 4)) * 4),
    4,
    256,
  );
  const sections = buildArrangement(bars, g, c, rng.fork('form')),
    intro = sections[0].type === 'intro' ? sections[0].bars : 0;
  const proposed = chooseIntro(c, new SeededRandom(c.seed + ':intro'), intro);
  const introId = describeIntro(proposed).voices.some(
    ([v, time]) => time === 0 && (v === 'drums' ? !c.noDrums : v === 'texture' ? c.fxAmount > 0 : allowed(c, v)),
  )
    ? proposed
    : 'soft_arpeggio';
  const chords = phraseHarmony(sections, root, mode, g, m, c, rng.fork('harmony'), c.guide);
  const drums = generateDrums(sections, g, m, c, rng.fork('drums'));
  const song: ComposedSong = {
    id: createId('song'),
    version: AUTOCOMPOSER_VERSION,
    createdAt: Date.now(),
    config: c,
    sections,
    chords,
    resolvedRoot: root,
    resolvedBpm: bpm,
    resolvedScale: mode,
    totalBars: bars,
    totalBeats: bars * width,
    durationSeconds: (bars * width * 60) / bpm,
    introId,
    drumHits: intro ? introDrums(introId, intro, drums, c) : drums,
    midiTracks: [],
    transitions: [],
    evaluation: {
      overall: 0,
      harmonyScore: 0,
      arrangementScore: 0,
      rhythmScore: 0,
      genreMatch: 0,
      melodyScore: 0,
      mixScore: 0,
      notes: [],
    },
  };
  const { lead } = leadParts(song, g, rng.fork('motif')),
    melody: Role = g.leadRole === 'cowbell' && !c.guide ? 'cowbell' : 'lead';
  const parts: Partial<Record<Role, InstrumentNote[]>> = {
    [melody]: lead,
    ...bassParts(song, g, rng.fork('bass')),
    ...harmonyParts(song, g, rng.fork('layers')),
  };
  for (const role of Object.keys(parts) as Role[])
    if (parts[role]?.length) song.midiTracks.push(trackFor(role, parts[role]!, song, rng.fork('patch-' + role)));
  perform(song, g, rng.fork('player'));
  const shape = phrasing(song, g);
  const main = song.midiTracks.find((t) => t.role === melody);
  if (main && allowed(c, melody)) {
    const answers = dialogue(song, main.notes, g, rng.fork('dialogue'));
    if (answers.length) song.midiTracks.push(trackFor('counter', answers, song, rng.fork('patch-counter')));
  }
  song.drumHits = shape.drums(song.drumHits);
  song.midiTracks = song.midiTracks.map((t) => ({ ...t, notes: shape.notes(t.role, t.notes) }));
  song.midiTracks = introTracks(song, introId, rng);
  song.transitions = transitions(song, rng.fork('fx'));
  return finalize(song, () => true);
}
type Progress = (p: GenerationProgress) => void;
export async function composeSongAsync(
  config: CompositionConfig,
  progress?: Progress,
  signal?: AbortSignal,
  fixedLead?: InstrumentNote[],
  finalists?: ComposedSong[],
) {
  const c = { ...config, guide: fixedLead ?? config.guide };
  if (c.guide?.length) {
    const bars = Math.ceil(c.guide.reduce((m, n) => Math.max(m, n.startStep + n.lengthSteps), 0) / 16);
    if (bars > 256 || (bars === 256 && c.extend))
      throw Error('Для продолжения оставь место в пределах 256 тактов.');
    const key = detectScaleFromNotes(c.guide)[0];
    if (c.rootNote === 'auto') c.rootNote = key.root;
    if (c.scaleMode === 'auto') c.scaleMode = key.mode;
    c.targetBars = Math.min(256, Math.max(c.targetBars ?? 8, bars + (c.extend ? 8 : 0)));
    c.noLead = false;
  }
  if (c.sourceBeat) c.noDrums = false;
  const count = { fast: 1, balanced: 2, creative: 3, pro: (c.targetBars ?? 0) > 128 ? 10 : 20, experimental: 4 }[
    c.mode
  ];
  let shared = c;
  const options: ComposedSong[] = [];
  for (let i = 0; i < count; i++) {
    signal?.throwIfAborted();
    progress?.({
      stage: 'Собираю фразы и ритм · ' + (i + 1) + ' из ' + count,
      percent: Math.round(((i + 0.35) * 90) / count),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    const v = candidate(
      i && c.mode === 'pro' ? { ...shared, seed: c.seed + '-p' + i } : c,
      c.mode + ':candidate-' + i,
    );
    options.push(v);
    if (i === 0 && c.mode === 'pro')
      shared = {
        ...c,
        bpm: v.resolvedBpm,
        rootNote: v.resolvedRoot,
        scaleMode: v.resolvedScale,
        targetBars: v.totalBars,
      };
  }
  options.sort((a, b) => b.evaluation.overall - a.evaluation.overall);
  const pick = new SeededRandom(c.seed + ':choice'),
    rank =
      c.mode === 'experimental'
        ? pick.int(0, count - 1)
        : c.mode !== 'pro' && count > 1 && pick.chance(c.creativity * (c.mode === 'creative' ? 0.68 : 0.16))
          ? 1
          : 0;
  if (finalists) finalists.push(...shortlist(options));
  const song = options[rank];
  if (!song.midiTracks.length && !song.drumHits.length) throw Error('Все партии отключены. Включи хотя бы одну.');
  progress?.({ stage: 'Готово', percent: 100 });
  return song;
}
export async function accompanyMelodyAsync(notes: InstrumentNote[], base: CompositionConfig, progress?: Progress) {
  if (!notes.length) throw Error('Сначала поставь ноты.');
  return {
    song: await composeSongAsync({ ...base, guide: notes }, progress),
    detectedScales: detectScaleFromNotes(notes),
  };
}
export function accompanyBeatAsync(
  pattern: BeatPattern,
  bpm: number,
  base: CompositionConfig,
  progress?: Progress,
) {
  return composeSongAsync(
    {
      ...base,
      bpm,
      skipIntro: true,
      sourceBeat: pattern,
      noDrums: false,
      targetBars: base.targetBars ?? Math.max(16, Math.ceil(pattern.stepCount / 16) * 4),
    },
    progress,
  );
}
export function buildVariationConfig(c: CompositionConfig, preset: ProjectVariationPreset): CompositionConfig {
  const result = { ...c, ...variation(c, preset) };
  if (preset === 'loop') {
    result.loop = true;
    result.skipIntro = true;
  }
  if (preset === 'extended' || preset === 'short') {
    result.loop = false;
    result.targetBars = undefined;
  }
  return result;
}
export function regenerateSongPart(
  song: ComposedSong,
  part: Part,
  salt?: string,
  locks: Lock[] = [],
  sectionId?: string,
): ComposedSong {
  if (part !== 'intro' && part !== 'sound_design' && locks.includes(part)) return song;
  const regeneration = (song.regeneration ?? 0) + 1,
    c = song.config,
    g = profile(c),
    rng = new SeededRandom(c.seed + ':' + (salt ?? part + regeneration));
  const next = { ...song, id: createId('song'), regeneration },
    sec = song.sections.find((s) => s.id === sectionId);
  if (sectionId && !sec) return song;
  const from = (sec?.startBar ?? introLength(song)) * 16,
    to = sec ? from + sec.bars * 16 : song.totalBars * 16;
  const selected = (step: number) => step >= from && step < to;
  const merge = <T>(old: T[], fresh: T[], pos: (v: T) => number) =>
    [...old.filter((v) => !selected(pos(v))), ...fresh.filter((v) => selected(pos(v)))].sort(
      (a, b) => pos(a) - pos(b),
    );
  const width = barWidth(c.timeSignature),
    mood = combineMoods(c.moods);
  if (part === 'intro') {
    const bars = introLength(song);
    if (!bars || locks.length) return song;
    const cfg = { ...c, intro: undefined };
    for (let i = 0; i < 32 && next.introId === song.introId; i++) next.introId = chooseIntro(cfg, rng, bars);
    next.config = { ...c, intro: next.introId };
    next.midiTracks = introTracks(next, next.introId, rng);
    next.drumHits = introDrums(next.introId, bars, song.drumHits, c);
    next.transitions = [
      ...transitions(next, rng).filter((e) => e.beat < bars * width),
      ...song.transitions.filter((e) => e.beat >= bars * width),
    ];
  } else if (part === 'drums') {
    if (c.sourceBeat) return song;
    next.drumHits = merge(
      song.drumHits,
      phrasing(next, g).drums(generateDrums(song.sections, g, mood, c, rng)),
      (h) => h.step,
    );
  } else if (part === 'transitions') {
    const events = transitions(song, rng);
    next.transitions = sec ? merge(song.transitions, events, (e) => (e.beat * 16) / width) : events;
  } else if (part === 'sound_design') {
    next.midiTracks = song.midiTracks.map((t) =>
      locks.includes(group(t.role)) ? t : { ...t, patch: sound(t.role, g, c, song.resolvedBpm, rng.fork(t.role)) },
    );
  } else {
    if (sec?.type === 'intro') return song;
    if (part === 'chords') {
      const fixed = song.midiTracks.find((t) => t.role === 'lead' || t.role === 'cowbell')?.notes;
      next.chords = merge(
        song.chords,
        phraseHarmony(song.sections, song.resolvedRoot, song.resolvedScale, g, mood, c, rng, fixed),
        (ch) => ch.bar * 16,
      );
    }
    const parts: Partial<Record<Role, InstrumentNote[]>> =
      part === 'bass'
        ? bassParts(next, g, rng)
        : part === 'chords'
          ? harmonyParts(next, g, rng)
          : leadParts(next, g, rng);
    const shape = phrasing(next, g);
    if (parts.lead) parts.counter = dialogue(next, parts.lead, g, rng.fork('dialogue'));
    const tracks = song.midiTracks.slice();
    if (parts.counter?.length && !tracks.some((t) => t.role === 'counter'))
      tracks.push(trackFor('counter', [], next, rng.fork('patch-counter')));
    next.midiTracks = tracks.map((t) =>
      group(t.role) !== part
        ? t
        : {
            ...t,
            notes: merge(
              t.notes,
              shape.notes(t.role, parts[t.role === 'cowbell' ? 'lead' : t.role] ?? []),
              (n) => n.startStep,
            ),
          },
    );
  }
  return finalize(next, part === 'bass' ? selected : undefined);
}

// Keep the selected loop verbatim as the opening. The rest grows from its accents and contour.
export function expandIdea(idea: ComposedSong, locks: Lock[] = []): ComposedSong {
  if (!idea.config.loop || idea.totalBars !== 8) throw Error('Для развития нужна петля в восемь тактов.');
  const c: CompositionConfig = {
    ...idea.config,
    loop: false,
    targetBars: 40,
    skipIntro: true,
    bpm: idea.resolvedBpm,
    rootNote: idea.resolvedRoot,
    scaleMode: idea.resolvedScale,
  };
  const g = profile(c),
    m = combineMoods(c.moods),
    rng = new SeededRandom(c.seed + ':arrange');
  const width = barWidth(c.timeSignature),
    lead = idea.midiTracks.find((t) => t.role === 'lead' || t.role === 'cowbell');
  const sections = buildArrangement(
    32,
    g,
    { ...c, guide: undefined, sourceBeat: undefined },
    rng.fork('structure'),
  ).map((s) => ({ ...s, id: 'extended_' + s.id, startBar: s.startBar + 8 }));
  const next: ComposedSong = {
    ...idea,
    id: createId('song'),
    config: c,
    createdAt: Date.now(),
    totalBars: 40,
    totalBeats: 40 * width,
    durationSeconds: (40 * width * 60) / idea.resolvedBpm,
    sections: [...idea.sections.map((s) => ({ ...s, label: 'Тема' })), ...sections],
    chords: [
      ...idea.chords,
      ...phraseHarmony(sections, idea.resolvedRoot, idea.resolvedScale, g, m, c, rng.fork('chords')),
    ],
  };
  const copy = (role: Lock) => locks.includes(role);
  const tile = <T>(arr: T[], shift: (item: T, n: number) => T) =>
    Array.from({ length: 5 }, (_, i) => arr.map((item) => shift(item, i * 128))).flat();
  if (copy('chords')) next.chords = tile(idea.chords, (ch, n) => ({ ...ch, bar: ch.bar + n / 16 }));
  const shape = phrasing(next, g);
  next.drumHits = copy('drums')
    ? tile(idea.drumHits, (h, n) => ({ ...h, step: h.step + n }))
    : [
        ...idea.drumHits,
        ...shape.drums(generateDrums(sections, g, m, { ...c, sourceBeat: undefined }, rng.fork('beat'))),
      ];
  const [first, rest] = [lead?.notes ?? [], { ...next, sections }];
  const melodic = leadParts({ ...rest, config: { ...c, guide: first, extend: true } }, g, rng.fork('melody'));
  const parts: Partial<Record<Role, InstrumentNote[]>> = {
    ...harmonyParts(rest, g, rng.fork('harmony')),
    ...bassParts(rest, g, rng.fork('bass')),
    [lead?.role ?? 'lead']: melodic.lead.filter((n) => n.startStep >= 128),
    counter: dialogue(rest, melodic.lead, g, rng.fork('dialogue')),
  };
  const roles = new Set([...idea.midiTracks.map((t) => t.role), ...(Object.keys(parts) as Role[])]);
  next.midiTracks = [...roles].map((role) => {
    const t = idea.midiTracks.find((t) => t.role === role) ?? trackFor(role, [], next, rng.fork(role));
    const notes = copy(group(role))
      ? tile(t.notes, (n, shift) => ({ ...n, startStep: n.startStep + shift }))
      : [...t.notes, ...shape.notes(role, parts[role] ?? [])];
    return { ...t, notes, automation: automation(role, next.sections, width, next.introId) };
  });
  next.transitions = copy('transitions')
    ? []
    : transitions(next, rng.fork('fx')).filter((e) => e.beat >= 8 * width);
  return finalize(next, copy('bass') ? undefined : step => step >= 128);
}
