import { AudioEngine } from '@audio/AudioEngine';
import { NOTE_NAMES } from '@audio/dsp/MusicTheory';
import { renderSoundForgeBuffer, isTransitionKind } from '../SoundForgeEngine';
import { BANK_LABELS, GENRE_BANK, drumPreset, fxPreset } from '../soundBanks';
import { loadRecordedBuffer } from '@audio/RecordedSounds';
import { chooseIntro, describeIntro, introDrums, introNotes } from './intro';
export { INTRO_PLANS, type IntroId } from './intro';
import { computePeaks } from '@audio/WaveformGenerator';
import {
  clamp,
  createClipDefaults,
  createEmptyProject,
  createId,
  createTrack,
  DEFAULT_TRACK_EQ,
} from '@shared/defaults';
import type { InstrumentNote, InstrumentPatch } from '@shared/types/instrument';
import type {
  BeatPattern,
  MediaAsset,
  NoteName,
  Project,
  ProjectSectionMarker,
  ScaleMode,
  TrackAutomationLane,
} from '@shared/types/project';
import {
  buildArrangement,
  designPatchForRole,
  generateBass,
  generateCounterMelody,
  generateDrums,
  generateHarmonyLayers,
  generateLeadMelody,
  generateTransitions,
} from './generators';
import { blendGenreProfiles, combineMoods, GENRE_PROFILES } from './profiles';
import { detectScaleFromNotes, generateChordProgression, scalePitchClasses } from './theory';
import {
  AUTOCOMPOSER_VERSION,
  SeededRandom,
  type ComposedMidiTrack,
  type ComposedSong,
  type CompositionConfig,
  type DrumRole,
  type EvaluationReport,
  type GenerationProgress,
} from './types';

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function buildFilterSweepAutomation(sections: ComposedSong['sections'], barBeats: number, filtered: boolean): TrackAutomationLane[] {
  const pts: Array<{ beat: number; value: number }> = [];
  for (const s of sections) {
    const startBeat = s.startBar * barBeats;
    const endBeat = (s.startBar + s.bars) * barBeats;
    if (s.type === 'intro') {
      pts.push({ beat: startBeat, value: filtered ? .31 : 1 }, { beat: endBeat, value: filtered ? .78 : 1 });
    } else if (s.type === 'build_up') {
      pts.push({ beat: startBeat, value: 0.45 }, { beat: endBeat, value: 1.0 });
    } else if (s.type === 'drop' || s.type === 'second_drop') {
      pts.push({ beat: startBeat, value: 1.0 });
    } else if (s.type === 'outro') {
      pts.push({ beat: startBeat, value: 0.85 }, { beat: endBeat, value: 0.25 });
    }
  }
  return pts.length >= 2 ? [{ param: 'filterCutoff', enabled: true, points: pts }] : [];
}

/**
 * CompositionEvaluator: оценивает гармоничность, ритм, мелодику, структуру и микс кандидата.
 */
export function evaluateSong(song: ComposedSong): EvaluationReport {
  const pcs = new Set(scalePitchClasses(song.resolvedRoot, song.resolvedScale));
  const lead = song.midiTracks.find((t) => t.role === 'lead' || t.role === 'cowbell');
  const bass = song.midiTracks.find((t) => t.role === 'bass');

  // 1. Harmony & Scale compliance
  let inScale = 0;
  let totalNotes = 0;
  let hugeLeaps = 0;
  const leadNotes = lead?.notes ?? [];
  for (let i = 0; i < leadNotes.length; i++) {
    totalNotes++;
    if (pcs.has(((leadNotes[i].midi % 12) + 12) % 12)) inScale++;
    if (i > 0 && Math.abs(leadNotes[i].midi - leadNotes[i - 1].midi) > 14) hugeLeaps++;
  }
  const harmonyScore = totalNotes > 0 ? clamp(Math.round((inScale / totalNotes) * 100), 50, 100) : 85;

  // 2. Melodic expressiveness (pitch variety + leap balance + breathing room)
  const uniquePitches = new Set(leadNotes.map((n) => n.midi)).size;
  const leapPenalty = totalNotes > 0 ? (hugeLeaps / totalNotes) * 40 : 0;
  const melodyScore = clamp(Math.round(62 + Math.min(28, uniquePitches * 4.5) - leapPenalty + (leadNotes.length > 8 ? 10 : 0)), 45, 100);

  // 3. Rhythm quality (kick/snare presence & density balance)
  const kicks = song.drumHits.filter((h) => h.role === 'kick').length;
  const snares = song.drumHits.filter((h) => h.role === 'snare').length;
  const rhythmScore = song.config.genre === 'ambient'
    ? 88
    : clamp(Math.round(58 + (kicks > 0 ? 18 : 0) + (snares > 0 ? 18 : 0) + (song.drumHits.length > song.totalBars * 4 ? 6 : 0)), 40, 100);

  // 4. Arrangement dynamics (energy contrast across sections)
  const energies = song.sections.map((s) => s.energy);
  const contrast = energies.length > 1 ? Math.max(...energies) - Math.min(...energies) : 0.2;
  const arrangementScore = clamp(Math.round(64 + contrast * 36 + (song.transitions.length > 0 ? 8 : 0)), 50, 100);

  // 5. Mix & Headroom (track separation + bass presence)
  const mixScore = clamp(Math.round(78 + (bass && bass.notes.length > 0 ? 12 : 0) + (song.midiTracks.length >= 3 ? 8 : 0)), 55, 100);

  const genreMatch = clamp(Math.round((rhythmScore * 0.35 + harmonyScore * 0.25 + arrangementScore * 0.4)), 55, 100);
  const overall = Math.round(
    genreMatch * 0.22 + harmonyScore * 0.2 + melodyScore * 0.24 + rhythmScore * 0.16 + arrangementScore * 0.1 + mixScore * 0.08,
  );

  const notes: string[] = [];
  notes.push(`Секций: ${song.sections.length}, переходов: ${song.transitions.length}`);
  notes.push(`Нот мелодии: ${leadNotes.length} (${uniquePitches} уник. высот)`);
  if (contrast > 0.45) notes.push('Хороший динамический контраст между ямами и кульминацией');

  return { overall, genreMatch, harmonyScore, melodyScore, rhythmScore, arrangementScore, mixScore, notes };
}

function buildSingleCandidate(
  config: CompositionConfig,
  seedSalt: string,
  fixedLeadNotes?: InstrumentNote[],
): ComposedSong {
  const rng = new SeededRandom(`${config.seed}:${seedSalt}`);
  const primaryGenre = GENRE_PROFILES[config.genre] ?? GENRE_PROFILES.dubstep;
  const secondaryGenre = config.secondaryGenre ? GENRE_PROFILES[config.secondaryGenre] : undefined;
  const genre = blendGenreProfiles(primaryGenre, secondaryGenre, config.genreBlend);
  const mood = combineMoods(config.moods);

  const resolvedBpm = config.bpm === 'auto'
    ? clamp(Math.round(genre.defaultBpm + mood.tempoBias + rng.range(-4, 4)), genre.bpmRange[0], genre.bpmRange[1])
    : clamp(Math.round(config.bpm), 60, 200);

  const resolvedRoot: NoteName = config.rootNote === 'auto' ? rng.pick(NOTE_NAMES) : config.rootNote;
  const scaleCandidates = Array.from(new Set([...genre.preferredScales, ...mood.scaleBias]));
  const resolvedScale: ScaleMode = config.scaleMode === 'auto' ? rng.pick(scaleCandidates) : config.scaleMode;

  const beatsPerBar = beatsInBar(config.timeSignature);
  const computedBars = config.targetBars
    ? clamp(Math.round(config.targetBars), 4, 256)
    : clamp(Math.round((config.durationSeconds * resolvedBpm) / (60 * beatsPerBar) / 4) * 4 || 16, 8, 256);

  const sections = buildArrangement(computedBars, genre, config, rng.fork('arr'));
  const totalBars = sections.reduce((s, sec) => s + sec.bars, 0);
  const totalBeats = totalBars * beatsPerBar;
  const durationSeconds = (totalBeats * 60) / resolvedBpm;

  const introBars = sections[0]?.bars ?? 1;
  const introId = chooseIntro(config, new SeededRandom(`${config.seed}:intro`), introBars);
  const originalDrums = generateDrums(sections, genre, mood, config, rng.fork('drums'));
  const drumHits = introDrums(introId, introBars, originalDrums, config);
  const chords = generateChordProgression(
    resolvedRoot,
    resolvedScale,
    totalBars,
    config.chordCount,
    genre,
    mood,
    config.harmonicComplexity,
    config.dissonance,
    rng.fork('chords'),
  );

  const leadNotes = fixedLeadNotes
    ? fixedLeadNotes
    : generateLeadMelody(sections, chords, resolvedRoot, resolvedScale, genre, mood, config, rng.fork('lead'));
  const counterNotes = generateCounterMelody(sections, leadNotes, chords, resolvedRoot, resolvedScale, rng.fork('counter'));
  const { chordNotes, arpNotes, padNotes } = generateHarmonyLayers(sections, chords, genre, rng.fork('harm'));
  const { mainBass, responseBass } = generateBass(sections, chords, drumHits, resolvedRoot, resolvedScale, genre, config, rng.fork('bass'));
  const transitions = generateTransitions(sections, config, rng.fork('trans'), introId, beatsPerBar);

  const filterAuto = buildFilterSweepAutomation(sections, beatsPerBar, !!describeIntro(introId).filtered);
  const midiTracks: ComposedMidiTrack[] = [];

  const leadRole = genre.leadRole === 'cowbell' ? 'cowbell' : 'lead';
  if (leadNotes.length > 0) {
    midiTracks.push({
      id: createId('ac_lead'),
      role: leadRole,
      name: leadRole === 'cowbell' ? 'Phonk Cowbell' : `Lead (${genre.label})`,
      trackType: 'melody',
      busGroup: 'synth',
      color: '#3D9BFF',
      patch: designPatchForRole(leadRole, genre, mood, resolvedBpm, rng.fork('p_lead')),
      notes: leadNotes,
      volume: 0.78,
      pan: 0.05,
      sidechainAmount: genre.sidechainDepth * 0.45,
      reverbSend: clamp(genre.reverb * 0.45, 0.1, 0.55),
      delaySend: clamp(config.fxAmount * 0.35, 0.08, 0.45),
      eq: { ...DEFAULT_TRACK_EQ, enabled: true, highPassHz: 160, highMidDb: 1.5 },
      automation: filterAuto,
    });
  }

  if (mainBass.length > 0) {
    midiTracks.push({
      id: createId('ac_bass'),
      role: 'bass',
      name: `Bass (${genre.bassStyle.toUpperCase()})`,
      trackType: 'melody',
      busGroup: 'bass',
      color: '#FF4F5E',
      patch: designPatchForRole('bass', genre, mood, resolvedBpm, rng.fork('p_bass')),
      notes: mainBass,
      volume: 0.86,
      pan: 0,
      sidechainAmount: genre.sidechainDepth,
      reverbSend: 0,
      delaySend: 0,
      eq: { ...DEFAULT_TRACK_EQ, enabled: true, highPassHz: 32, lowDb: 2.0, midDb: -1.0 },
      automation: [],
    });
  }

  if (responseBass.length > 0) {
    midiTracks.push({
      id: createId('ac_bass2'),
      role: 'bass_response',
      name: `Bass Response (${(genre.secondaryBassStyle ?? 'growl').toUpperCase()})`,
      trackType: 'melody',
      busGroup: 'bass',
      color: '#F97316',
      patch: designPatchForRole('bass_response', genre, mood, resolvedBpm, rng.fork('p_bass2')),
      notes: responseBass,
      volume: 0.8,
      pan: 0.08,
      sidechainAmount: genre.sidechainDepth * 0.9,
      reverbSend: 0.08,
      delaySend: 0.06,
      eq: { ...DEFAULT_TRACK_EQ, enabled: true, highPassHz: 85, highMidDb: 2.0 },
      automation: [],
    });
  }

  if (chordNotes.length > 0) {
    midiTracks.push({
      id: createId('ac_chords'),
      role: 'chords',
      name: 'Chords / Harmony',
      trackType: 'melody',
      busGroup: 'synth',
      color: '#A855F7',
      patch: designPatchForRole('chords', genre, mood, resolvedBpm, rng.fork('p_chords')),
      notes: chordNotes,
      volume: 0.62,
      pan: -0.18,
      sidechainAmount: genre.sidechainDepth * 0.65,
      reverbSend: clamp(genre.reverb * 0.55, 0.15, 0.65),
      delaySend: 0.15,
      eq: { ...DEFAULT_TRACK_EQ, enabled: true, highPassHz: 180, midDb: -1.5 },
      automation: filterAuto,
    });
  }

  if (counterNotes.length > 0) {
    midiTracks.push({
      id: createId('ac_counter'),
      role: 'counter',
      name: 'Counter Melody',
      trackType: 'melody',
      busGroup: 'synth',
      color: '#22D3EE',
      patch: designPatchForRole('counter', genre, mood, resolvedBpm, rng.fork('p_counter')),
      notes: counterNotes,
      volume: 0.58,
      pan: 0.24,
      sidechainAmount: genre.sidechainDepth * 0.35,
      reverbSend: clamp(genre.reverb * 0.5, 0.15, 0.6),
      delaySend: 0.3,
      eq: { ...DEFAULT_TRACK_EQ, enabled: true, highPassHz: 260 },
      automation: [],
    });
  }

  if (arpNotes.length > 0) {
    midiTracks.push({
      id: createId('ac_arp'),
      role: 'arp',
      name: 'Arpeggio',
      trackType: 'melody',
      busGroup: 'synth',
      color: '#FBBF24',
      patch: designPatchForRole('arp', genre, mood, resolvedBpm, rng.fork('p_arp')),
      notes: arpNotes,
      volume: 0.54,
      pan: -0.26,
      sidechainAmount: genre.sidechainDepth * 0.5,
      reverbSend: 0.35,
      delaySend: 0.35,
      eq: { ...DEFAULT_TRACK_EQ, enabled: true, highPassHz: 300 },
      automation: [],
    });
  }

  if (padNotes.length > 0) {
    midiTracks.push({
      id: createId('ac_pad'),
      role: 'pad',
      name: 'Atmosphere Pad',
      trackType: 'melody',
      busGroup: 'synth',
      color: '#3DDC97',
      patch: designPatchForRole('pad', genre, mood, resolvedBpm, rng.fork('p_pad')),
      notes: padNotes,
      volume: 0.48,
      pan: 0,
      sidechainAmount: genre.sidechainDepth * 0.75,
      reverbSend: clamp(0.45 + config.atmosphere * 0.45, 0.3, 0.88),
      delaySend: 0.2,
      eq: { ...DEFAULT_TRACK_EQ, enabled: true, highPassHz: 200, highMidDb: -2.0 },
      automation: filterAuto,
    });
  }

  const introVoices = describeIntro(introId).voices;
  for (const [role] of introVoices) {
    if (role !== 'arp' && role !== 'pad' && role !== 'chords' && role !== 'bass' && role !== 'lead') continue;
    if (midiTracks.some((track) => track.role === role || (role === 'lead' && track.role === 'cowbell'))) continue;
    const patchRole = role === 'lead' ? leadRole : role;
    midiTracks.push({
      id: `intro_${role}`, role: patchRole, name: role === 'arp' ? 'Перебор' : role === 'pad' ? 'Атмосферный пэд' : role,
      trackType: 'melody', busGroup: role === 'bass' ? 'bass' : 'synth', color: '#A855F7',
      patch: designPatchForRole(patchRole, genre, mood, resolvedBpm, rng.fork(`intro_${role}`)),
      notes: [], volume: .57, pan: 0, sidechainAmount: 0, reverbSend: 0, delaySend: 0,
      eq: { ...DEFAULT_TRACK_EQ }, automation: filterAuto,
    });
  }
  for (const track of midiTracks) {
    if (!fixedLeadNotes || (track.role !== 'lead' && track.role !== 'cowbell')) {
      track.notes = introNotes(introId, track, introBars, chords, config);
    }
    if (describeIntro(introId).space) {
      track.reverbSend = 0;
      track.delaySend = 0;
      track.patch = { ...track.patch, delay: 0, reverb: 0, releaseMs: Math.min(85, track.patch.releaseMs) };
    }
    if (describeIntro(introId).filtered && track.role === 'bass') track.automation = filterAuto;
  }
  const enabled = new Set(config.enabledInstruments);
  const song: ComposedSong = {
    introId,
    id: createId('song'),
    version: AUTOCOMPOSER_VERSION,
    config,
    resolvedBpm,
    resolvedRoot,
    resolvedScale,
    totalBars,
    totalBeats,
    durationSeconds,
    sections,
    chords,
    drumHits: !enabled.size || enabled.has('drums') ? drumHits : drumHits.filter((hit) => enabled.has(hit.role)),
    transitions,
    midiTracks: midiTracks.filter((track) => track.notes.length > 0 &&
      (!enabled.size || enabled.has(track.role) || (track.role === 'cowbell' && enabled.has('lead')))),
    evaluation: { overall: 0, genreMatch: 0, harmonyScore: 0, melodyScore: 0, rhythmScore: 0, arrangementScore: 0, mixScore: 0, notes: [] },
    createdAt: Date.now(),
  };
  song.evaluation = evaluateSong(song);
  return song;
}

/**
 * CandidateOptimizer: асинхронно генерирует кандидатов, оценивает и выбирает лучший с учётом креативности.
 */
export async function composeSongAsync(
  config: CompositionConfig,
  onProgress?: (p: GenerationProgress) => void,
  signal?: AbortSignal,
  fixedLeadNotes?: InstrumentNote[],
): Promise<ComposedSong> {
  const candidateCount = config.mode === 'fast' ? 1 : config.mode === 'balanced' ? 2 : config.mode === 'pro' ? 4 : 3;
  const stages = [
    'Анализ жанра и настроения…',
    'Формирование структуры и гармонии…',
    'Сочинение ударных, баса и мелодий…',
    'Оптимизация кандидатов и автомикширование…',
  ];

  const candidates: ComposedSong[] = [];
  for (let i = 0; i < candidateCount; i++) {
    if (signal?.aborted) throw new Error('Генерация отменена пользователем.');
    const stageText = stages[Math.min(stages.length - 1, Math.floor((i / candidateCount) * stages.length))];
    onProgress?.({ percent: Math.round(((i + 0.3) / candidateCount) * 85), stage: `${stageText} (вариант ${i + 1}/${candidateCount})` });
    await yieldFrame();
    candidates.push(buildSingleCandidate(config, `cand_${i}`, fixedLeadNotes));
  }

  if (signal?.aborted) throw new Error('Генерация отменена пользователем.');
  onProgress?.({ percent: 94, stage: 'Оценка качества и сборка проекта…' });
  await yieldFrame();

  candidates.sort((a, b) => b.evaluation.overall - a.evaluation.overall);
  const rng = new SeededRandom(`${config.seed}:pick`);
  // Stochastic pick among top 2 in creative/experimental mode to preserve novelty
  const chosen = (config.creativity > 0.65 && candidates.length > 1 && rng.chance(0.3))
    ? candidates[1]
    : candidates[0];

  onProgress?.({ percent: 100, stage: 'Готово!' });
  return chosen;
}

/**
 * VariationEngine: частичная регенерация (ударные / бас / мелодия / аккорды / переходы / тембры) и вариации проекта.
 */
export function regenerateSongPart(
  song: ComposedSong,
  part: 'drums' | 'bass' | 'melody' | 'chords' | 'transitions' | 'sound_design' | 'intro',
  newSeedSalt?: string,
): ComposedSong {
  const regeneration = (song.regeneration ?? 0) + 1;
  const salt = newSeedSalt ?? `regen_${part}_${regeneration}`;
  const config: CompositionConfig = { ...song.config, seed: `${song.config.seed}:${salt}`,
    targetBars: song.totalBars, bpm: song.resolvedBpm, rootNote: song.resolvedRoot, scaleMode: song.resolvedScale,
    intro: part === 'intro' ? undefined : song.introId };
  const introBars = song.sections[0]?.bars ?? 1;
  const introStep = introBars * 16;
  const barBeats = beatsInBar(song.config.timeSignature);
  const introEnd = introBars * barBeats;
  const rng = new SeededRandom(config.seed);
  let introId = part === 'intro' ? chooseIntro(config, rng.fork('intro'), introBars) : song.introId;
  if (part === 'intro' && introId === song.introId) {
    for (let i = 0; i < 12 && introId === song.introId; i++) introId = chooseIntro(config, rng, introBars);
  }
  const fresh = buildSingleCandidate({ ...config, intro: introId }, 'regen');
  const keepsNotes = (track: ComposedMidiTrack): InstrumentNote[] => {
    const replacement = fresh.midiTracks.find((item) => item.role === track.role);
    if (!replacement) return track.notes;
    const from = track.notes.filter((note) => note.startStep < introStep);
    return [...from, ...replacement.notes.filter((note) => note.startStep >= introStep && note.startStep < song.totalBars * 16)];
  };
  const next: ComposedSong = {
    ...song, regeneration, introId, id: createId('song'),
    ...(part === 'intro' ? { config: { ...song.config, intro: introId } } : {}),
    drumHits: part === 'intro' ? introDrums(introId, introBars, song.drumHits, config)
      : part === 'drums' ? [...song.drumHits.filter((hit) => hit.step < introStep),
        ...fresh.drumHits.filter((hit) => hit.step >= introStep && hit.step < song.totalBars * 16)] : song.drumHits,
    chords: part === 'chords' ? fresh.chords.filter((chord) => chord.bar < song.totalBars) : song.chords,
    transitions: part === 'intro'
      ? [...generateTransitions(song.sections, config, rng.fork('fx'), introId, barBeats).filter((event) => event.beat <= introEnd),
        ...song.transitions.filter((event) => event.beat > introEnd)]
      : part === 'transitions' ? generateTransitions(song.sections, config, rng.fork('fx'), introId, barBeats) : song.transitions,
    midiTracks: song.midiTracks.map((track) => {
      if (part === 'intro') return { ...track, notes: introNotes(introId, track, introBars, song.chords, config) };
      if ((part === 'melody' && ['lead', 'cowbell', 'counter'].includes(track.role))
        || (part === 'bass' && ['bass', 'bass_response'].includes(track.role))
        || (part === 'chords' && ['chords', 'pad', 'arp'].includes(track.role))) {
        return { ...track, notes: keepsNotes(track) };
      }
      if (part === 'sound_design') {
        const replacement = fresh.midiTracks.find((item) => item.role === track.role);
        if (replacement) return { ...track, patch: replacement.patch };
      }
      return track;
    }),
  };
  if (part === 'intro') {
    for (const track of fresh.midiTracks) {
      if (next.midiTracks.some((item) => item.role === track.role)) continue;
      const notes = introNotes(introId, { ...track, notes: [] }, introBars, song.chords, config);
      if (notes.length) next.midiTracks.push({ ...track, notes });
    }
  }
  next.evaluation = evaluateSong(next);
  return next;
}

export type ProjectVariationPreset =
  | 'aggressive' | 'calm' | 'melodic' | 'atmospheric' | 'simpler'
  | 'extended' | 'short' | 'loop' | 'alt_drop' | 'alt_intro' | 'alt_outro';

export function buildVariationConfig(base: CompositionConfig, preset: ProjectVariationPreset): CompositionConfig {
  const next: CompositionConfig = { ...base, seed: `${base.seed}_${preset}` };
  switch (preset) {
    case 'aggressive': next.moods = ['aggressive', 'dark']; next.aggression = 0.92; next.intensity = 0.92; break;
    case 'calm': next.moods = ['calm', 'atmospheric']; next.aggression = 0.15; next.intensity = 0.42; break;
    case 'melodic': next.moods = ['emotional', 'melancholic']; next.melodyDensity = 0.85; next.harmonicComplexity = 0.8; break;
    case 'atmospheric': next.moods = ['atmospheric', 'mysterious']; next.atmosphere = 0.92; next.fxAmount = 0.82; break;
    case 'simpler': next.complexity = 0.25; next.melodyDensity = 0.35; break;
    case 'extended': next.durationSeconds = Math.min(600, Math.round(base.durationSeconds * 1.5)); break;
    case 'short': next.durationSeconds = Math.max(20, Math.round(base.durationSeconds * 0.5)); break;
    case 'loop': next.targetBars = 8; next.durationSeconds = 16; break;
    case 'alt_drop': next.creativity = 0.9; next.variation = 0.9; break;
    case 'alt_intro': next.atmosphere = 0.8; break;
    case 'alt_outro': next.transitionIntensity = 0.85; break;
  }
  return next;
}

/**
 * Сценарий №6: анализ пользовательской мелодии -> определение тональности + генерация полного сопровождения.
 */
export async function accompanyMelodyAsync(
  userNotes: InstrumentNote[],
  baseConfig: CompositionConfig,
  onProgress?: (p: GenerationProgress) => void,
): Promise<{ song: ComposedSong; detectedScales: ReturnType<typeof detectScaleFromNotes> }> {
  const detectedScales = detectScaleFromNotes(userNotes);
  const top = detectedScales[0] ?? { root: 'C' as NoteName, mode: 'minor' as ScaleMode, confidence: 0.6 };
  const maxStep = userNotes.reduce((m, n) => Math.max(m, n.startStep + n.lengthSteps), 64);
  const targetBars = Math.max(8, Math.ceil(maxStep / 16));

  const cfg: CompositionConfig = {
    ...baseConfig,
    rootNote: baseConfig.rootNote === 'auto' ? top.root : baseConfig.rootNote,
    scaleMode: baseConfig.scaleMode === 'auto' ? top.mode : baseConfig.scaleMode,
    targetBars,
  };
  const song = await composeSongAsync(cfg, onProgress, undefined, userNotes);
  return { song, detectedScales };
}

/**
 * Сценарий №72: анализ существующего бит-паттерна -> создание баса, гармонии и мелодий под него.
 */
export async function accompanyBeatAsync(
  pattern: BeatPattern,
  bpm: number,
  baseConfig: CompositionConfig,
  onProgress?: (p: GenerationProgress) => void,
): Promise<ComposedSong> {
  const cfg: CompositionConfig = {
    ...baseConfig,
    bpm,
    targetBars: Math.max(16, Math.ceil(pattern.stepCount / 16) * 4),
  };
  return composeSongAsync(cfg, onProgress);
}

const DRUM_ROLES: DrumRole[] = ['kick', 'snare', 'clap', 'hat_closed', 'hat_open', 'perc', 'crash', 'ride'];
const DRUM_NAMES: Record<DrumRole, string> = {
  kick: 'Бочка', snare: 'Снейр', clap: 'Клэп', hat_closed: 'Закрытый хэт',
  hat_open: 'Открытый хэт', perc: 'Перкуссия', crash: 'Крэш', ride: 'Райд',
};

export function transitionKey(event: ComposedSong['transitions'][number]): string {
  return `fx:${event.type}:${event.beat.toFixed(5)}`;
}
function beatsInBar([numerator, denominator]: [number, number]): number {
  return Math.max(1, numerator) * 4 / Math.max(1, denominator);
}

export interface SoundOverride {
  name: string;
  buffer: AudioBuffer;
  rootMidi?: number;
}
export type SoundOverrides = Readonly<Record<string, SoundOverride | undefined>>;
export interface ComposerDecision {
  id: string;
  label: string;
  source: string;
  reason: string;
}
export function explainSong(song: ComposedSong, overrides: SoundOverrides = {}, recordedCowbell = true): ComposerDecision[] {
  const bank = BANK_LABELS[GENRE_BANK[song.config.genre]];
  const intro = describeIntro(song.introId);
  const origin = (id: string, source: string) => overrides[id] ? `Свой файл → ${overrides[id]?.name}` : source;
  const drums = DRUM_ROLES.filter((role) => song.drumHits.some((hit) => hit.role === role));
  return [
    { id: 'intro', label: intro.label, source: GENRE_PROFILES[song.config.genre].label, reason: intro.reason },
    ...drums.map((role): ComposerDecision => ({
      id: `drum:${role}`, label: DRUM_NAMES[role], source: origin(`drum:${role}`,
        `SoundForge → ${bank} → ${drumPreset(song.config.genre, role).name}`),
      reason: role === 'kick' ? 'Задаёт пульс и управляет приглушением баса.' : 'Поддерживает ритм выбранного жанра.',
    })),
    ...song.midiTracks.filter((track) => track.notes.length).map((track): ComposerDecision => ({
      id: `midi:${track.role}`, label: track.name, source: origin(`midi:${track.role}`,
        track.role === 'cowbell' && GENRE_BANK[song.config.genre] === 'phonk' && recordedCowbell
          ? 'Запись CC0 → Roland TR‑808 (Michael Fischer / TidalCycles)'
          : `Синтезатор → ${track.name}, унисон ${track.patch.unison ?? 1}, фильтр ${track.patch.filter}`),
      reason: track.role.startsWith('bass') ? 'Создаёт опору и оставляет место транзиенту бочки.' : 'Задаёт тембр мотива или гармонического слоя.',
    })),
    ...song.transitions.map((event): ComposerDecision => ({
      id: transitionKey(event), label: `Такт ${Math.floor(event.beat / beatsInBar(song.config.timeSignature)) + 1} · ${event.type}`,
      source: origin(transitionKey(event), `SoundForge → ${fxPreset(song.config.genre, event.type).name}`), reason: event.reason,
    })),
  ];
}

function samplePatch(assetId: string, rootMidi: number, cutoffHz = 18000): InstrumentPatch {
  const disabled = { wave: 'off', level: 0, octave: 0, detune: 0 } as const;
  return {
    oscillators: [disabled, disabled], attackMs: 1, decayMs: 3, sustain: 1, releaseMs: 20,
    filter: 'lowpass', cutoffHz, resonance: .68, drive: 0, glideSemitones: 0, volume: .82,
    sampleAssetId: assetId, sampleRootMidi: rootMidi, sampleLevel: 1, sampleLoop: false,
  };
}

export function releaseComposerPreview(project: Project): void {
  for (const asset of project.assets) AudioEngine.instance.removeBuffer(asset.id);
}

/** Барабаны остаются редактируемыми MIDI-партиями, с собственным сэмплом для каждой роли. */
export async function assembleProjectFromSong(song: ComposedSong, overrides: SoundOverrides = {}, signal?: AbortSignal): Promise<Project> {
  const project = createEmptyProject();
  const genre = GENRE_PROFILES[song.config.genre];
  project.name = song.config.title || `${genre.label} Track`;
  project.bpm = song.resolvedBpm;
  project.timeSignature = song.config.timeSignature;
  project.musicalScale = { root: song.resolvedRoot, mode: song.resolvedScale, label: `${song.resolvedRoot} ${song.resolvedScale}` };
  project.masterVolume = .82;
  project.tracks = [];
  project.assets = [];
  const buffers = new Map<string, AudioBuffer>();
  const barBeats = beatsInBar(project.timeSignature);
  const stepBeats = barBeats / 16;
  const stepSeconds = stepBeats * 60 / project.bpm;
  let cowbellRecorded = false;
  const register = (name: string, buffer: AudioBuffer): MediaAsset => {
    const id = createId('ac_ast');
    const item: MediaAsset = { id, name, path: `generated://${id}.wav`, originalPath: `generated://${id}.wav`,
      sourceKind: 'generated', durationSeconds: buffer.duration, sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels, ...computePeaks(buffer, 80) };
    buffers.set(id, buffer);
    project.assets.push(item);
    return item;
  };
  const addMidi = (track: Project['tracks'][number], notes: InstrumentNote[], patch: InstrumentPatch) => {
    for (const section of song.sections) {
      const from = section.startBar * 16;
      const to = (section.startBar + section.bars) * 16;
      const slice = notes.filter((note) => note.startStep >= from && note.startStep < to).map((note) => ({
        ...note, startStep: note.startStep - from, lengthSteps: Math.min(note.lengthSteps, to - note.startStep),
      }));
      if (!slice.length) continue;
      const label = `${track.name} · ${section.label}`;
      const clip = createClipDefaults(patch.sampleAssetId ?? 'midi-virtual', label, section.startBar * barBeats, section.bars * barBeats);
      clip.midiData = { name: label, patch: structuredClone(patch), notes: slice, bars: section.bars, stepBeats };
      track.clips.push(clip);
    }
    if (track.clips.length) project.tracks.push(track);
  };

  let sidechainId: string | null = null;
  for (const role of DRUM_ROLES) {
    signal?.throwIfAborted();
    const hits = song.drumHits.filter((hit) => hit.role === role);
    if (!hits.length) continue;
    const preset = drumPreset(genre.id, role);
    const custom = overrides[`drum:${role}`];
    const buffer = custom?.buffer ?? await renderSoundForgeBuffer(preset);
    signal?.throwIfAborted();
    const asset = register(custom?.name ?? preset.name, buffer);
    const drumTrack = createTrack('beat', DRUM_NAMES[role]);
    drumTrack.color = '#FF7A3D';
    drumTrack.volume = role === 'kick' ? .87 : role === 'snare' || role === 'clap' ? .70 : .52;
    drumTrack.routing = { busGroup: 'drums', reverbSend: 0, delaySend: 0, filterCutoffHz: 20000 };
    const notes = hits.flatMap((hit): InstrumentNote[] =>
      Array.from({ length: hit.roll ?? 1 }, (_, index) => ({
        midi: 60, startStep: Math.min(song.totalBars * 16 - .001, Math.max(0, hit.step + (hit.microShift ?? 0) + index / (hit.roll ?? 1))),
        lengthSteps: hit.roll ? Math.min(buffer.duration / stepSeconds, 1.6 / hit.roll) : buffer.duration / stepSeconds,
        velocity: hit.velocity,
      })));
    addMidi(drumTrack, notes, samplePatch(asset.id, 60));
    if (role === 'kick') sidechainId = drumTrack.id;
  }
  const padAssets = [...project.assets];
  project.jamPads = project.jamPads.map((pad, index) => {
    const asset = padAssets[index];
    return asset ? { ...pad, assetId: asset.id, label: asset.name } : pad;
  });

  for (const item of song.midiTracks) {
    signal?.throwIfAborted();
    if (!item.notes.length) continue;
    const track = createTrack(item.trackType, item.name);
    track.color = item.color;
    track.volume = item.volume;
    track.pan = item.pan;
    track.eq = item.eq;
    track.automation = item.automation;
    track.routing = { busGroup: item.busGroup, reverbSend: item.reverbSend, delaySend: item.delaySend,
      sidechainSourceTrackId: item.sidechainAmount > .05 ? sidechainId : null,
      sidechainAmount: item.sidechainAmount, filterCutoffHz: 20000 };
    let patch = item.patch;
    const custom = overrides[`midi:${item.role}`];
    if (custom) {
      const sample = register(custom.name, custom.buffer);
      patch = samplePatch(sample.id, custom.rootMidi ?? 60);
    } else if (item.role === 'cowbell' && GENRE_BANK[genre.id] === 'phonk') {
      const recorded = await loadRecordedBuffer('tr808-cowbell').catch(() => null);
      signal?.throwIfAborted();
      if (recorded) {
        cowbellRecorded = true;
        const sample = register('Roland TR‑808 · CC0', recorded);
        patch = { ...samplePatch(sample.id, 73, 6500), drive: .42, delay: patch.delay, reverb: patch.reverb };
      }
    }
    addMidi(track, item.notes, patch);
  }

  if (song.transitions.length) {
    const fxTrack = createTrack('meme_sfx', 'Переходы и FX');
    fxTrack.color = '#FFC93D';
    fxTrack.volume = .8;
    fxTrack.routing = { busGroup: 'synth', reverbSend: 0, delaySend: 0, filterCutoffHz: 20000 };
    const fxCache = new Map<string, MediaAsset>();
    for (const transition of song.transitions) {
      signal?.throwIfAborted();
      const preset = fxPreset(genre.id, transition.type);
      const durationMs = Math.round(transition.durationBeats * 60000 / song.resolvedBpm);
      const custom = overrides[transitionKey(transition)];
      const key = `${transition.type}:${durationMs}`;
      let asset = custom ? undefined : fxCache.get(key);
      if (!asset) {
        const buffer = custom?.buffer ?? await renderSoundForgeBuffer({ ...preset,
          decayMs: isTransitionKind(transition.type) ? Math.min(8000, Math.max(80, durationMs)) : preset.decayMs });
        signal?.throwIfAborted();
        asset = register(custom?.name ?? preset.name, buffer);
        if (!custom) fxCache.set(key, asset);
      }
      const clip = createClipDefaults(asset.id, asset.name, transition.beat,
        Math.min(transition.durationBeats, asset.durationSeconds * project.bpm / 60));
      clip.gain = transition.intensity;
      clip.fadeOutBeats = Math.min(.10, clip.durationBeats / 6);
      fxTrack.clips.push(clip);
    }
    project.tracks.push(fxTrack);
  }

  project.sections = song.sections.map((section): ProjectSectionMarker => ({
    id: section.id, label: section.label, beat: section.startBar * barBeats, lengthBeats: section.bars * barBeats,
    color: section.type === 'drop' || section.type === 'second_drop' ? '#FF4F5E' : section.type === 'build_up' ? '#F59E0B' : '#7C5CFF',
  }));
  project.autoComposer = {
    version: song.version, seed: song.config.seed, genre: genre.id, secondaryGenre: song.config.secondaryGenre,
    moods: song.config.moods, bpm: song.resolvedBpm, durationSec: song.durationSeconds,
    energyCurve: song.sections.map((section) => section.energy), generatedAt: song.createdAt,
    introId: song.introId, decisions: explainSong(song, overrides, cowbellRecorded),
  };
  signal?.throwIfAborted();
  for (const [id, buffer] of buffers) AudioEngine.instance.registerBuffer(id, buffer);
  return project;
}
