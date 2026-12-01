import { AudioEngine } from '@audio/AudioEngine';
import { NOTE_NAMES } from '@audio/dsp/MusicTheory';
import { synthesizeSoundForge, type SoundForgeParams } from '@audio/dsp/SoundForgeEngine';
import { buildPeaks } from '@audio/WaveformGenerator';
import {
  clamp,
  createClipDefaults,
  createEmptyProject,
  createId,
  createTrack,
  DEFAULT_TRACK_EQ,
} from '@shared/defaults';
import type { InstrumentNote } from '@shared/types/instrument';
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

function buildFilterSweepAutomation(sections: ComposedSong['sections']): TrackAutomationLane[] {
  const pts: Array<{ beat: number; value: number }> = [];
  for (const s of sections) {
    const startBeat = s.startBar * 4;
    const endBeat = (s.startBar + s.bars) * 4;
    if (s.type === 'intro') {
      pts.push({ beat: startBeat, value: 0.38 }, { beat: endBeat, value: 0.82 });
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

  const beatsPerBar = config.timeSignature[0] || 4;
  const computedBars = config.targetBars
    ? clamp(Math.round(config.targetBars), 4, 256)
    : clamp(Math.round((config.durationSeconds * resolvedBpm) / (60 * beatsPerBar) / 4) * 4 || 16, 8, 256);

  const sections = buildArrangement(computedBars, genre, config, rng.fork('arr'));
  const totalBars = sections.reduce((s, sec) => s + sec.bars, 0);
  const totalBeats = totalBars * beatsPerBar;
  const durationSeconds = (totalBeats * 60) / resolvedBpm;

  const drumHits = generateDrums(sections, genre, mood, config, rng.fork('drums'));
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
  const transitions = generateTransitions(sections, config, rng.fork('trans'));

  const filterAuto = buildFilterSweepAutomation(sections);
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

  const song: ComposedSong = {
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
    drumHits,
    transitions,
    midiTracks,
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
  part: 'drums' | 'bass' | 'melody' | 'chords' | 'transitions' | 'sound_design',
  newSeedSalt?: string,
): ComposedSong {
  const salt = newSeedSalt ?? `regen_${Date.now().toString(36)}`;
  const fresh = buildSingleCandidate({ ...song.config, seed: `${song.config.seed}:${salt}` }, 'regen');
  const next: ComposedSong = {
    ...song,
    id: createId('song'),
    drumHits: part === 'drums' ? fresh.drumHits : song.drumHits,
    chords: part === 'chords' ? fresh.chords : song.chords,
    transitions: part === 'transitions' ? fresh.transitions : song.transitions,
    midiTracks: song.midiTracks.map((t) => {
      if (part === 'melody' && (t.role === 'lead' || t.role === 'cowbell' || t.role === 'counter')) {
        const repl = fresh.midiTracks.find((f) => f.role === t.role);
        return repl ? { ...t, notes: repl.notes } : t;
      }
      if (part === 'bass' && (t.role === 'bass' || t.role === 'bass_response')) {
        const repl = fresh.midiTracks.find((f) => f.role === t.role);
        return repl ? { ...t, notes: repl.notes } : t;
      }
      if (part === 'chords' && (t.role === 'chords' || t.role === 'pad' || t.role === 'arp')) {
        const repl = fresh.midiTracks.find((f) => f.role === t.role);
        return repl ? { ...t, notes: repl.notes } : t;
      }
      if (part === 'sound_design') {
        const repl = fresh.midiTracks.find((f) => f.role === t.role);
        return repl ? { ...t, patch: repl.patch } : t;
      }
      return t;
    }),
  };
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

// Procedural drum & FX synthesis via BeatCut's own SoundForgeEngine (100% local, zero external files)
const DRUM_FORGE_PARAMS: Record<DrumRole, Partial<SoundForgeParams>> = {
  kick: { type: 'kick', pitchHz: 56, decayMs: 320, punch: 0.82, drive: 0.45, toneHz: 3200, noiseMix: 0.08 },
  snare: { type: 'snare', pitchHz: 190, decayMs: 210, punch: 0.68, drive: 0.35, toneHz: 7200, noiseMix: 0.65 },
  clap: { type: 'clap', pitchHz: 240, decayMs: 220, punch: 0.6, drive: 0.3, toneHz: 6800, noiseMix: 0.72 },
  hat_closed: { type: 'hihat', pitchHz: 340, decayMs: 65, punch: 0.4, drive: 0.15, toneHz: 11500, noiseMix: 0.92 },
  hat_open: { type: 'hihat', pitchHz: 340, decayMs: 320, punch: 0.35, drive: 0.15, toneHz: 10500, noiseMix: 0.9 },
  perc: { type: 'perc', pitchHz: 420, decayMs: 140, punch: 0.72, drive: 0.25, toneHz: 5400, noiseMix: 0.28 },
  crash: { type: 'fx_riser', pitchHz: 620, decayMs: 1100, punch: 0.3, drive: 0.2, toneHz: 9600, noiseMix: 0.95 },
  ride: { type: 'hihat', pitchHz: 520, decayMs: 260, punch: 0.3, drive: 0.1, toneHz: 9800, noiseMix: 0.82 },
};

function makeDefaultForge(partial: Partial<SoundForgeParams>): SoundForgeParams {
  return {
    type: partial.type ?? 'kick',
    pitchHz: partial.pitchHz ?? 60,
    decayMs: partial.decayMs ?? 250,
    punch: partial.punch ?? 0.6,
    drive: partial.drive ?? 0.3,
    toneHz: partial.toneHz ?? 6000,
    resonance: partial.resonance ?? 1.5,
    noiseMix: partial.noiseMix ?? 0.2,
    fmAmount: partial.fmAmount ?? 0.1,
    bitcrush: partial.bitcrush ?? 0,
    stereoWidth: partial.stereoWidth ?? 0.2,
    reverb: partial.reverb ?? 0.08,
    volume: partial.volume ?? 0.9,
  };
}

function mixBufferInto(destL: Float32Array, destR: Float32Array, src: AudioBuffer, offsetFrames: number, gain: number): void {
  const sL = src.getChannelData(0);
  const sR = src.numberOfChannels > 1 ? src.getChannelData(1) : sL;
  const maxLen = Math.min(src.length, destL.length - offsetFrames);
  if (offsetFrames < 0 || maxLen <= 0) return;
  for (let i = 0; i < maxLen; i++) {
    destL[offsetFrames + i] += sL[i] * gain;
    destR[offsetFrames + i] += sR[i] * gain;
  }
}

function registerAssetBuffer(name: string, buffer: AudioBuffer): MediaAsset {
  const id = createId('ac_ast');
  AudioEngine.instance.registerBuffer(id, buffer);
  return {
    id,
    name,
    path: `generated://${id}.wav`,
    originalPath: `generated://${id}.wav`,
    sourceKind: 'generated',
    durationSeconds: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    peaks: buildPeaks(buffer, 80),
    peaksPerSecond: 80,
  };
}

/**
 * ProjectAssembler + AutoMix: преобразует ComposedSong в полноценный редактируемый проект BeatCut Studio.
 */
export async function assembleProjectFromSong(song: ComposedSong): Promise<Project> {
  const project = createEmptyProject();
  project.name = song.config.title || `${GENRE_PROFILES[song.config.genre]?.label ?? 'AI'} Track`;
  project.bpm = song.resolvedBpm;
  project.timeSignature = song.config.timeSignature;
  project.musicalScale = {
    root: song.resolvedRoot,
    mode: song.resolvedScale,
    label: `${song.resolvedRoot} ${song.resolvedScale}`,
  };
  project.tracks = [];
  project.assets = [];

  const sr = 44100;
  const spb = 60 / song.resolvedBpm;
  const stepSec = spb / 4;
  const genre = GENRE_PROFILES[song.config.genre] ?? GENRE_PROFILES.dubstep;

  // 1. Synthesize local procedural Drum Kit & FX Kit via SoundForgeEngine and register for JumpPads
  const drumBuffers = new Map<DrumRole, AudioBuffer>();
  const drumRoles: DrumRole[] = ['kick', 'snare', 'clap', 'hat_closed', 'hat_open', 'perc', 'crash'];
  for (const role of drumRoles) {
    const p = makeDefaultForge({
      ...DRUM_FORGE_PARAMS[role],
      drive: clamp((DRUM_FORGE_PARAMS[role].drive ?? 0.3) + genre.drive * 0.25, 0.05, 0.9),
    });
    const buf = await synthesizeSoundForge(p, sr);
    drumBuffers.set(role, buf);
    const asset = registerAssetBuffer(`AC ${role.toUpperCase()}`, buf);
    project.assets.push(asset);
  }

  // Populate JumpPads with generated kit so JumpPad works immediately with this song
  project.jamPads = project.jamPads.map((pad, idx) => {
    const a = project.assets[idx % Math.max(1, project.assets.length)];
    return a ? { ...pad, label: a.name.replace(/^AC /, ''), assetId: a.id } : pad;
  });

  // 2. Render Drum Track section-by-section into crisp editable AudioClips (also keeps kick track ID for Sidechain!)
  const drumTrack = createTrack('beat', `Ударные (${genre.label})`);
  drumTrack.color = '#FF7A3D';
  drumTrack.volume = 0.88;
  drumTrack.routing = { busGroup: 'drums', reverbSend: 0.08, delaySend: 0, filterCutoffHz: 20000 };
  drumTrack.eq = { ...DEFAULT_TRACK_EQ, enabled: true, highPassHz: 28, lowDb: 1.5, highMidDb: 1.0 };

  for (const sec of song.sections) {
    const secStartStep = sec.startBar * 16;
    const secEndStep = (sec.startBar + sec.bars) * 16;
    const secHits = song.drumHits.filter((h) => h.step >= secStartStep && h.step < secEndStep);
    if (secHits.length === 0) continue;

    const secDurSec = sec.bars * 4 * spb;
    const frames = Math.max(256, Math.ceil((secDurSec + 0.6) * sr));
    const offline = new OfflineAudioContext(2, frames, sr);
    const buf = offline.createBuffer(2, frames, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);

    for (const hit of secHits) {
      const sample = drumBuffers.get(hit.role);
      if (!sample) continue;
      const relStep = hit.step - secStartStep + (hit.microShift ?? 0);
      const roll = hit.roll ?? 1;
      for (let r = 0; r < roll; r++) {
        const framePos = Math.max(0, Math.round((relStep + r / roll) * stepSec * sr));
        mixBufferInto(L, R, sample, framePos, hit.velocity * 0.78);
      }
    }
    // Soft-clip drum bus to prevent digital clipping
    for (let i = 0; i < frames; i++) {
      L[i] = Math.tanh(L[i] * 1.1);
      R[i] = Math.tanh(R[i] * 1.1);
    }

    const drumAsset = registerAssetBuffer(`Drums · ${sec.label}`, buf);
    project.assets.push(drumAsset);
    const clip = createClipDefaults(drumAsset.id, `Drums · ${sec.label}`, sec.startBar * 4, sec.bars * 4);
    drumTrack.clips.push(clip);
  }
  project.tracks.push(drumTrack);

  // 3. Create live editable MIDI tracks for Bass, Lead, Cowbell, Chords, Counter, Arp, Pad
  for (const mt of song.midiTracks) {
    const track = createTrack(mt.trackType, mt.name);
    track.color = mt.color;
    track.volume = mt.volume;
    track.pan = mt.pan;
    track.eq = mt.eq;
    track.automation = mt.automation;
    track.routing = {
      busGroup: mt.busGroup,
      reverbSend: mt.reverbSend,
      delaySend: mt.delaySend,
      sidechainSourceTrackId: mt.sidechainAmount > 0.05 ? drumTrack.id : null,
      sidechainAmount: mt.sidechainAmount,
      filterCutoffHz: 20000,
    };

    // Split MIDI track into section-aligned editable MIDI clips (double-click opens Piano Roll & Synth!)
    for (const sec of song.sections) {
      const secStartStep = sec.startBar * 16;
      const secEndStep = (sec.startBar + sec.bars) * 16;
      const secNotes = mt.notes
        .filter((n) => n.startStep >= secStartStep && n.startStep < secEndStep)
        .map((n) => ({
          ...n,
          startStep: n.startStep - secStartStep,
          lengthSteps: Math.min(n.lengthSteps, secEndStep - n.startStep),
        }));
      if (secNotes.length === 0) continue;

      const clip = createClipDefaults('midi-virtual', `${mt.name} · ${sec.label}`, sec.startBar * 4, sec.bars * 4);
      clip.midiData = {
        name: `${mt.name} (${sec.label})`,
        patch: structuredClone(mt.patch),
        notes: secNotes,
        bars: sec.bars,
      };
      track.clips.push(clip);
    }
    if (track.clips.length > 0) project.tracks.push(track);
  }

  // 4. Create FX / Transitions Track (Riser, Impact, Downlifter, Reverse Cymbal)
  if (song.transitions.length > 0) {
    const fxTrack = createTrack('meme_sfx', 'Переходы и FX');
    fxTrack.color = '#FFC93D';
    fxTrack.volume = 0.68;
    fxTrack.routing = { busGroup: 'synth', reverbSend: 0.45, delaySend: 0.25, filterCutoffHz: 20000 };

    const riserBuf = await synthesizeSoundForge(makeDefaultForge({ type: 'fx_riser', pitchHz: 220, decayMs: 2200, noiseMix: 0.85, toneHz: 8500 }), sr);
    const impactBuf = await synthesizeSoundForge(makeDefaultForge({ type: 'kick', pitchHz: 42, decayMs: 900, punch: 0.9, drive: 0.65, reverb: 0.45 }), sr);
    const riserAsset = registerAssetBuffer('FX Riser', riserBuf);
    const impactAsset = registerAssetBuffer('FX Impact', impactBuf);
    project.assets.push(riserAsset, impactAsset);

    for (const tr of song.transitions) {
      const useImpact = tr.type === 'impact' || tr.type === 'downlifter';
      const asset = useImpact ? impactAsset : riserAsset;
      const clip = createClipDefaults(asset.id, tr.type.toUpperCase(), tr.beat, tr.durationBeats);
      clip.gain = clamp(tr.intensity, 0.35, 1.0);
      clip.fadeInBeats = tr.type === 'riser' || tr.type === 'reverse_cymbal' ? tr.durationBeats * 0.75 : 0;
      clip.fadeOutBeats = useImpact ? tr.durationBeats * 0.6 : 0.25;
      fxTrack.clips.push(clip);
    }
    project.tracks.push(fxTrack);
  }

  // 5. Save Section Markers & AutoComposer metadata into project
  const sectionMarkers: ProjectSectionMarker[] = song.sections.map((s) => ({
    id: s.id,
    label: s.label,
    beat: s.startBar * 4,
    lengthBeats: s.bars * 4,
    color: s.type === 'drop' || s.type === 'second_drop' ? '#FF4F5E' : s.type === 'build_up' ? '#F59E0B' : '#7C5CFF',
  }));
  project.sections = sectionMarkers;
  project.autoComposer = {
    version: song.version,
    seed: song.config.seed,
    genre: song.config.genre,
    secondaryGenre: song.config.secondaryGenre,
    moods: song.config.moods,
    bpm: song.resolvedBpm,
    durationSec: Math.round(song.durationSeconds),
    energyCurve: song.sections.map((s) => Number(s.energy.toFixed(2))),
    generatedAt: song.createdAt,
  };

  return project;
}
