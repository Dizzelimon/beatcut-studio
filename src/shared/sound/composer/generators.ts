import { clamp } from '@shared/defaults';
import type { InstrumentNote, InstrumentPatch } from '@shared/types/instrument';
import type { NoteName, ScaleMode } from '@shared/types/project';
import { GENRE_BANK } from '../soundBanks';
import { describeIntro, type IntroId } from './intro';
import { degreeToMidi, snapToScale } from './theory';
import type {
  BassStyle,
  ChordEvent,
  CompositionConfig,
  CompositionSection,
  DrumHit,
  GenreProfile,
  MoodEffect,
  SectionType,
  SeededRandom,
  TransitionEvent,
} from './types';

const SECTION_LABELS: Record<SectionType, string> = {
  intro: 'Intro',
  verse: 'Verse',
  main_theme: 'Main Theme',
  build_up: 'Build-Up',
  pre_drop: 'Pre-Drop',
  drop: 'Drop 1',
  breakdown: 'Breakdown',
  bridge: 'Bridge',
  interlude: 'Interlude',
  climax: 'Climax',
  second_drop: 'Drop 2',
  outro: 'Outro',
};

const SECTION_BASE_ENERGY: Record<SectionType, number> = {
  intro: 0.25,
  verse: 0.52,
  main_theme: 0.78,
  build_up: 0.72,
  pre_drop: 0.35,
  drop: 0.96,
  breakdown: 0.38,
  bridge: 0.58,
  interlude: 0.42,
  climax: 0.95,
  second_drop: 1.0,
  outro: 0.22,
};

/**
 * ArrangementEngine: строит структуру композиции под точную длительность и энергетическую кривую.
 */
export function buildArrangement(
  totalBars: number,
  genre: GenreProfile,
  config: CompositionConfig,
  rng: SeededRandom,
): CompositionSection[] {
  const safeBars = Math.max(4, totalBars);
  let template: SectionType[];

  if (safeBars <= 12) {
    template = genre.hasDrop ? ['intro', 'drop', 'outro'] : ['intro', 'main_theme', 'outro'];
  } else if (safeBars <= 24) {
    template = genre.hasDrop ? ['intro', 'build_up', 'drop', 'outro'] : ['intro', 'verse', 'main_theme', 'outro'];
  } else if (safeBars <= 48) {
    template = genre.hasDrop
      ? ['intro', 'verse', 'build_up', 'drop', 'breakdown', 'second_drop', 'outro']
      : ['intro', 'verse', 'main_theme', 'bridge', 'climax', 'outro'];
  } else {
    template = [...genre.typicalStructure];
    if (safeBars >= 80 && genre.hasDrop) {
      template.splice(template.length - 1, 0, 'bridge', 'build_up', 'climax');
    }
  }

  // Allocate bars proportionally (prefer multiples of 4 or 8, except pre_drop which is 1-2 bars)
  const weights = template.map((t) => {
    if (t === 'pre_drop') return 0.25;
    if (t === 'drop' || t === 'second_drop' || t === 'main_theme' || t === 'climax') return 2.0;
    if (t === 'verse' || t === 'breakdown' || t === 'build_up') return 1.25;
    return 1.0;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  const sections: CompositionSection[] = [];
  let cursor = 0;

  for (let i = 0; i < template.length; i++) {
    const type = template[i];
    const remaining = safeBars - cursor;
    if (remaining <= 0) break;

    let bars: number;
    if (i === template.length - 1) {
      bars = remaining;
    } else if (type === 'pre_drop') {
      bars = Math.min(remaining - (template.length - 1 - i), safeBars >= 32 ? 2 : 1);
    } else {
      const raw = (weights[i] / totalWeight) * safeBars;
      const maxBars = remaining - (template.length - 1 - i);
      const preferred = type === 'intro' && safeBars >= 12 ? 4 : Math.round(raw / 4) * 4 || 2;
      bars = Math.min(maxBars, Math.max(1, preferred));
    }

    const customEnergy = config.customEnergyCurve?.[i];
    const baseEnergy = customEnergy !== undefined
      ? clamp(customEnergy, 0.1, 1.0)
      : clamp(SECTION_BASE_ENERGY[type] * (0.78 + config.intensity * 0.28) + rng.range(-0.04, 0.04), 0.12, 1.0);

    const isDrop = type === 'drop' || type === 'second_drop' || type === 'climax';
    const isIntroOutro = type === 'intro' || type === 'outro';
    const isBreak = type === 'breakdown' || type === 'pre_drop' || type === 'interlude';

    sections.push({
      id: `sec_${i}_${type}`,
      type,
      label: SECTION_LABELS[type],
      startBar: cursor,
      bars,
      energy: baseEnergy,
      hasDrums: genre.rhythmFeel === 'ambient' ? baseEnergy > 0.65 : (!isIntroOutro || (type === 'intro' && bars >= 8 && baseEnergy > 0.32)) && type !== 'pre_drop',
      hasBass: !isIntroOutro && type !== 'pre_drop' && (baseEnergy >= 0.42 || isDrop),
      hasLead: type !== 'pre_drop' && (isDrop || type === 'main_theme' || type === 'verse' || type === 'bridge' || (type === 'intro' && rng.chance(0.4))),
      hasCounter: (type === 'second_drop' || type === 'climax' || type === 'bridge' || (type === 'main_theme' && config.complexity > 0.45)),
      hasChords: !isDrop || genre.chordComplexity > 0.45 || type === 'second_drop',
      hasArp: (type === 'build_up' || type === 'second_drop' || type === 'climax' || (genre.leadRole === 'arp' && !isBreak)),
      hasPad: isIntroOutro || isBreak || type === 'build_up' || config.atmosphere > 0.35,
      isSecondClimax: type === 'second_drop' || type === 'climax',
    });

    cursor += bars;
  }

  return sections;
}

/**
 * DrumPatternGenerator: иерархическая генерация ударных (доля -> такт -> 4-тактовая фраза -> сбивка секции).
 */
export function generateDrums(
  sections: CompositionSection[],
  genre: GenreProfile,
  mood: MoodEffect,
  config: CompositionConfig,
  rng: SeededRandom,
): DrumHit[] {
  const hits: DrumHit[] = [];
  const density = clamp(genre.drumDensity + mood.densityDelta * 0.5 + (config.intensity - 0.5) * 0.3, 0.1, 1);
  const sync = clamp(genre.syncopation * 0.6 + config.syncopation * 0.4, 0, 1);
  const hum = clamp(config.humanization, 0, 1);

  // Build 1-bar core groove pattern based on genre rhythmFeel
  const baseKick = new Set<number>();
  const baseSnare = new Set<number>();
  const baseHat = new Set<number>();

  switch (genre.rhythmFeel) {
    case 'halftime':
      baseKick.add(0);
      if (rng.chance(0.65)) baseKick.add(rng.pick([6, 10, 14]));
      if (rng.chance(0.45 * sync)) baseKick.add(3);
      baseSnare.add(8);
      for (let s = 0; s < 16; s += 2) baseHat.add(s);
      break;
    case 'four_on_floor':
    case 'psy':
      for (const s of [0, 4, 8, 12]) baseKick.add(s);
      baseSnare.add(4);
      baseSnare.add(12);
      for (let s = 0; s < 16; s += genre.rhythmFeel === 'psy' ? 1 : 2) {
        if (s % 4 === 2 || rng.chance(density * 0.8)) baseHat.add(s);
      }
      break;
    case 'breakbeat':
      baseKick.add(0);
      baseKick.add(10);
      if (rng.chance(0.5)) baseKick.add(rng.pick([6, 14]));
      baseSnare.add(4);
      baseSnare.add(12);
      for (let s = 0; s < 16; s += 2) baseHat.add(s);
      break;
    case 'drill':
      baseKick.add(0);
      baseKick.add(rng.pick([6, 7, 10]));
      if (rng.chance(0.6)) baseKick.add(14);
      baseSnare.add(8); // signature drill snare on beat 3 & sometimes offbeat 14
      if (rng.chance(0.65)) baseSnare.add(14);
      for (const s of [0, 3, 6, 8, 11, 14]) baseHat.add(s); // 3-3-2 drill bounce
      break;
    case 'trap':
    case 'phonk':
      baseKick.add(0);
      baseKick.add(rng.pick([6, 7, 10]));
      if (rng.chance(0.55)) baseKick.add(rng.pick([3, 13, 14]));
      baseSnare.add(genre.rhythmFeel === 'phonk' && rng.chance(0.4) ? 4 : 8);
      if (genre.rhythmFeel === 'phonk' && baseSnare.has(4)) baseSnare.add(12);
      for (let s = 0; s < 16; s += 2) baseHat.add(s);
      break;
    case 'garage':
      baseKick.add(0);
      baseKick.add(10);
      baseSnare.add(4);
      baseSnare.add(12);
      for (const s of [2, 6, 7, 10, 14, 15]) baseHat.add(s);
      break;
    case 'boom_bap':
      baseKick.add(0);
      baseKick.add(rng.pick([7, 9, 10]));
      baseSnare.add(4);
      baseSnare.add(12);
      for (let s = 0; s < 16; s += 2) baseHat.add(s);
      break;
    case 'ambient':
      baseKick.add(0);
      baseHat.add(8);
      break;
  }

  for (const sec of sections) {
    if (!sec.hasDrums && sec.type !== 'build_up') continue;

    for (let barOffset = 0; barOffset < sec.bars; barOffset++) {
      const absBar = sec.startBar + barOffset;
      const barStep = absBar * 16;
      const isLastBarOfSec = barOffset === sec.bars - 1;
      const isFourthBar = (barOffset + 1) % 4 === 0;
      const isBuildUp = sec.type === 'build_up';

      // Crash on bar 0 of high-energy sections
      if (barOffset === 0 && (sec.type === 'drop' || sec.type === 'second_drop' || sec.type === 'climax' || sec.type === 'main_theme')) {
        hits.push({ role: 'crash', step: barStep, velocity: 0.85 * sec.energy });
      }

      // Build-up accelerating snare roll
      if (isBuildUp) {
        const progress = (barOffset + 1) / Math.max(1, sec.bars);
        const stepDiv = progress > 0.75 ? 1 : progress > 0.45 ? 2 : 4;
        for (let s = 0; s < 16; s += stepDiv) {
          const vel = clamp(0.35 + progress * 0.6 + (s / 16) * 0.12, 0.3, 1);
          hits.push({ role: 'snare', step: barStep + s, velocity: vel, roll: progress > 0.85 && s >= 12 ? 2 : 1 });
        }
        if (barOffset < sec.bars - 1) {
          for (let s = 0; s < 16; s += 4) hits.push({ role: 'kick', step: barStep + s, velocity: 0.75 });
        }
        continue;
      }

      const velScale = clamp(0.62 + sec.energy * 0.38, 0.45, 1.0);
      const jitter = () => (hum > 0.05 ? rng.range(-0.08, 0.08) * hum : 0);

      for (let s = 0; s < 16; s++) {
        // Kick with 4-bar phrase variation
        const kickHere = baseKick.has(s) || (isFourthBar && s === 14 && rng.chance(0.55 * sync)) || (sec.isSecondClimax && s === 6 && rng.chance(0.35));
        if (kickHere && !(isLastBarOfSec && s >= 12 && rng.chance(0.5))) {
          hits.push({
            role: 'kick',
            step: barStep + s,
            velocity: clamp((s === 0 ? 0.96 : 0.82 + rng.range(-0.08, 0.08)) * velScale, 0.35, 1),
            microShift: s === 0 ? 0 : jitter(),
          });
        }

        // Snare + Clap layer + Ghost notes
        if (baseSnare.has(s)) {
          hits.push({
            role: 'snare',
            step: barStep + s,
            velocity: clamp((0.92 + rng.range(-0.06, 0.05)) * velScale, 0.4, 1),
            microShift: jitter(),
          });
          if (sec.energy > 0.65 && rng.chance(0.75)) {
            hits.push({ role: 'clap', step: barStep + s, velocity: clamp(0.72 * velScale, 0.3, 0.95) });
          }
        } else if ((genre.rhythmFeel === 'breakbeat' || genre.rhythmFeel === 'boom_bap' || genre.rhythmFeel === 'garage') && (s === 7 || s === 9 || s === 15) && rng.chance(0.38 * density)) {
          // Ghost snare
          hits.push({ role: 'snare', step: barStep + s, velocity: clamp(0.32 * velScale, 0.18, 0.48), microShift: jitter() });
        }

        // Hi-hats + Rolls / Open hat
        if (baseHat.has(s) || (sec.energy > 0.7 && s % 2 === 1 && rng.chance(density * 0.42))) {
          const isOpen = (s === 2 || s === 10 || s === 14) && rng.chance(0.22 * sec.energy);
          const isRoll = !isOpen && (genre.rhythmFeel === 'trap' || genre.rhythmFeel === 'drill' || genre.rhythmFeel === 'phonk') && (s === 14 || s === 15 || s === 6) && rng.chance(0.28 * density);
          hits.push({
            role: isOpen ? 'hat_open' : 'hat_closed',
            step: barStep + s,
            velocity: clamp((s % 4 === 0 ? 0.72 : 0.46 + rng.range(-0.1, 0.12)) * velScale, 0.2, 0.92),
            microShift: (s % 2 === 1 ? genre.swing * 0.4 : 0) + jitter(),
            roll: isRoll ? rng.pick([2, 3]) : 1,
          });
        }

        // Percussion accents
        if ((s === 3 || s === 11 || s === 13) && sec.energy > 0.6 && rng.chance(0.22 * density)) {
          hits.push({ role: 'perc', step: barStep + s, velocity: clamp(0.55 * velScale, 0.25, 0.8) });
        }
      }

      // Section-end drum fill (last 4 steps)
      if (isLastBarOfSec && sec.bars >= 4 && rng.chance(0.75 * config.transitionIntensity)) {
        for (const s of [12, 13, 14, 15]) {
          hits.push({ role: s % 2 === 0 ? 'snare' : 'perc', step: barStep + s, velocity: clamp(0.55 + (s - 12) * 0.12, 0.5, 0.98) });
        }
      }
    }
  }

  return hits;
}

type ContourShape = 'arch' | 'ascending' | 'descending' | 'wave' | 'step' | 'contrasting';

interface MotifNote {
  degreeOffset: number;
  step: number;
  length: number;
  velocity: number;
}

/**
 * MotifGenerator: создаёт запоминающийся 1-2 тактовый музыкальный мотив с контуром и паузами.
 */
function createMotif(
  motifBars: number,
  density: number,
  syncopation: number,
  noteLenMult: number,
  rng: SeededRandom,
): { contour: ContourShape; notes: MotifNote[] } {
  const contour = rng.pick<ContourShape>(['arch', 'ascending', 'descending', 'wave', 'step', 'contrasting']);
  const totalSteps = motifBars * 16;
  const notes: MotifNote[] = [];

  let step = rng.chance(0.8) ? 0 : 2;
  let deg = rng.pick([0, 2, 4]);
  const targetSteps = Math.max(3, Math.round(totalSteps * (0.28 + density * 0.42)));

  let placed = 0;
  while (step < totalSteps && placed < targetSteps) {
    const progress = step / totalSteps;
    // Contour target bias
    let targetDeg = 2;
    if (contour === 'arch') targetDeg = Math.round(Math.sin(progress * Math.PI) * 5);
    else if (contour === 'ascending') targetDeg = Math.round(progress * 6);
    else if (contour === 'descending') targetDeg = Math.round((1 - progress) * 6);
    else if (contour === 'wave') targetDeg = Math.round(Math.sin(progress * Math.PI * 2) * 3 + 2);
    else if (contour === 'step') targetDeg = Math.floor(progress * 4) * 2;
    else targetDeg = progress < 0.5 ? 1 : 5;

    // Stepwise motion preferred (musicality) with occasional expressive leap
    const delta = targetDeg - deg;
    const stepMove = rng.chance(0.76)
      ? clamp(delta, -2, 2) + rng.pick([-1, 0, 1])
      : rng.pick([-4, -3, 3, 4]);
    deg = clamp(deg + stepMove, -2, 9);

    const baseLen = rng.weightedPick([
      { item: 1, weight: density * 0.8 },
      { item: 2, weight: 1.4 },
      { item: 3, weight: 0.7 + syncopation * 0.6 },
      { item: 4, weight: 1.0 * noteLenMult },
      { item: 6, weight: 0.4 * noteLenMult },
    ]);
    const length = Math.max(1, Math.min(totalSteps - step, Math.round(baseLen * clamp(noteLenMult, 0.7, 1.5))));
    const vel = clamp(step % 4 === 0 ? rng.range(0.78, 0.94) : rng.range(0.6, 0.82), 0.35, 0.98);

    notes.push({ degreeOffset: deg, step, length, velocity: vel });
    placed++;

    // Intentional musical rests (breathing room)
    const rest = rng.chance(0.32 - density * 0.14) ? rng.pick([1, 2, 4]) : 0;
    step += length + rest;
  }

  return { contour, notes };
}

/**
 * MelodyGenerator: развивает мотив через повторение, секвенцию, вопрос-ответ, вариацию и кульминацию.
 */
export function generateLeadMelody(
  sections: CompositionSection[],
  chords: ChordEvent[],
  root: NoteName,
  mode: ScaleMode,
  genre: GenreProfile,
  mood: MoodEffect,
  config: CompositionConfig,
  rng: SeededRandom,
): InstrumentNote[] {
  const density = clamp(config.melodyDensity + mood.densityDelta * 0.35, 0.2, 0.95);
  const motifBars = genre.leadRole === 'cowbell' ? 2 : rng.pick([1, 2]);
  const mainMotif = createMotif(motifBars, density, config.syncopation, mood.noteLengthMult, rng);
  const altMotif = createMotif(motifBars, clamp(density + 0.12, 0.25, 0.95), config.syncopation, mood.noteLengthMult, rng);

  const baseOctave = genre.leadRole === 'cowbell' ? 5 : genre.leadRole === 'bell' ? 5 : 4;
  const out: InstrumentNote[] = [];

  const chordAtBar = (bar: number): ChordEvent | undefined =>
    chords.find((c) => bar >= c.bar && bar < c.bar + c.durationBars) ?? chords[bar % Math.max(1, chords.length)];

  for (const sec of sections) {
    if (!sec.hasLead) continue;
    const isAltTheme = sec.type === 'bridge' || sec.type === 'second_drop' || sec.type === 'climax';
    const activeMotif = isAltTheme && rng.chance(0.55 + config.variation * 0.35) ? altMotif : mainMotif;
    const motifSteps = motifBars * 16;

    for (let barOff = 0; barOff < sec.bars; barOff += motifBars) {
      const phraseIndex = Math.floor(barOff / motifBars);
      const isAnswer = phraseIndex % 2 === 1; // Call & Response
      const isClimaxPhrase = sec.isSecondClimax && phraseIndex >= 2;
      const absBar = sec.startBar + barOff;
      const chord = chordAtBar(absBar);
      const chordDeg = chord?.degree ?? 0;

      for (let i = 0; i < activeMotif.notes.length; i++) {
        const mn = activeMotif.notes[i];
        const absStep = absBar * 16 + mn.step;
        const secEndStep = (sec.startBar + sec.bars) * 16;
        if (absStep >= secEndStep) continue;

        let deg = chordDeg + mn.degreeOffset;
        // Question/Answer cadence: end of answer resolves toward tonic or fifth
        if (isAnswer && i === activeMotif.notes.length - 1) {
          deg = rng.pick([0, 4, 7]);
        } else if (isAnswer && rng.chance(0.35 * config.variation)) {
          deg += rng.pick([-1, 1, 2]);
        }
        // Octave lift on second drop / climax
        const oct = baseOctave + (isClimaxPhrase && rng.chance(0.55) ? 1 : 0);
        let midi = degreeToMidi(root, mode, deg, oct);
        midi = clamp(snapToScale(midi, root, mode), 48, 88);

        // Occasional ornamentation (passing note) on high creativity
        const maxLen = Math.min(mn.length, secEndStep - absStep, motifSteps - mn.step);
        if (maxLen >= 2 && rng.chance(0.14 * config.creativity)) {
          out.push({ midi, startStep: absStep, lengthSteps: 1, velocity: clamp(mn.velocity * sec.energy, 0.25, 0.98) });
          const nextMidi = clamp(snapToScale(midi + rng.pick([-2, 2]), root, mode), 48, 88);
          out.push({ midi: nextMidi, startStep: absStep + 1, lengthSteps: maxLen - 1, velocity: clamp(mn.velocity * 0.88 * sec.energy, 0.25, 0.95) });
        } else {
          out.push({
            midi,
            startStep: absStep,
            lengthSteps: Math.max(1, maxLen),
            velocity: clamp(mn.velocity * (0.72 + sec.energy * 0.28), 0.25, 0.98),
          });
        }
      }
    }
  }

  return out;
}

/**
 * CounterMelodyGenerator: отвечает основной мелодии в паузах и в другом регистре (без конфликта).
 */
export function generateCounterMelody(
  sections: CompositionSection[],
  leadNotes: InstrumentNote[],
  chords: ChordEvent[],
  root: NoteName,
  mode: ScaleMode,
  rng: SeededRandom,
): InstrumentNote[] {
  const occupied = new Set<number>();
  for (const n of leadNotes) {
    for (let s = n.startStep; s < n.startStep + n.lengthSteps; s++) occupied.add(s);
  }
  const out: InstrumentNote[] = [];

  for (const sec of sections) {
    if (!sec.hasCounter) continue;
    for (let bar = sec.startBar; bar < sec.startBar + sec.bars; bar++) {
      const chord = chords.find((c) => bar >= c.bar && bar < c.bar + c.durationBars) ?? chords[0];
      const baseStep = bar * 16;
      for (let s = 0; s < 16; s += 2) {
        const abs = baseStep + s;
        // Play primarily in the breathing room of the main lead
        if (occupied.has(abs) && rng.chance(0.75)) continue;
        if (!rng.chance(0.45 * sec.energy)) continue;
        const deg = (chord?.degree ?? 0) + rng.pick([0, 2, 4, 6]);
        const midi = clamp(degreeToMidi(root, mode, deg, 5), 60, 92);
        out.push({ midi, startStep: abs, lengthSteps: rng.pick([2, 3, 4]), velocity: clamp(0.55 * sec.energy, 0.25, 0.78) });
        s += 2;
      }
    }
  }
  return out;
}

/**
 * Генерирует аккордовую партию, арпеджио и атмосферный пэд.
 */
export function generateHarmonyLayers(
  sections: CompositionSection[],
  chords: ChordEvent[],
  genre: GenreProfile,
  rng: SeededRandom,
): { chordNotes: InstrumentNote[]; arpNotes: InstrumentNote[]; padNotes: InstrumentNote[] } {
  const chordNotes: InstrumentNote[] = [];
  const arpNotes: InstrumentNote[] = [];
  const padNotes: InstrumentNote[] = [];

  const arpPattern = rng.pick<'up' | 'down' | 'updown' | 'bounce'>(['up', 'down', 'updown', 'bounce']);

  for (const sec of sections) {
    const secStart = sec.startBar;
    const secEnd = sec.startBar + sec.bars;

    for (const ch of chords) {
      const overlapStart = Math.max(secStart, ch.bar);
      const overlapEnd = Math.min(secEnd, ch.bar + ch.durationBars);
      if (overlapEnd <= overlapStart) continue;

      const startStep = overlapStart * 16;
      const totalSteps = (overlapEnd - overlapStart) * 16;

      if (sec.hasPad) {
        for (const midi of ch.notes) {
          padNotes.push({ midi, startStep, lengthSteps: totalSteps, velocity: clamp(0.42 * (0.6 + sec.energy * 0.4), 0.22, 0.65) });
        }
      }

      if (sec.hasChords) {
        // Rhythmic chord comping by genre
        const stepGrid = genre.rhythmFeel === 'four_on_floor' ? 4 : genre.rhythmFeel === 'halftime' ? 8 : 8;
        for (let s = 0; s < totalSteps; s += stepGrid) {
          const hitLen = genre.rhythmFeel === 'four_on_floor' ? 2 : Math.min(stepGrid - 1, 6);
          for (const midi of ch.notes) {
            chordNotes.push({
              midi,
              startStep: startStep + s,
              lengthSteps: Math.max(1, Math.min(hitLen, totalSteps - s)),
              velocity: clamp((s === 0 ? 0.68 : 0.54) * sec.energy, 0.25, 0.8),
            });
          }
        }
      }

      if (sec.hasArp && ch.notes.length >= 2) {
        const pool = [...ch.notes, ch.notes[0] + 12];
        const stepSize = genre.defaultBpm >= 150 ? 2 : 1;
        let idx = 0;
        for (let s = 0; s < totalSteps; s += stepSize) {
          let noteMidi: number;
          if (arpPattern === 'up') noteMidi = pool[idx % pool.length];
          else if (arpPattern === 'down') noteMidi = pool[(pool.length - 1) - (idx % pool.length)];
          else if (arpPattern === 'updown') {
            const cycle = Math.max(1, pool.length * 2 - 2);
            const p = idx % cycle;
            noteMidi = pool[p < pool.length ? p : cycle - p];
          } else {
            noteMidi = pool[idx % 2 === 0 ? 0 : ((idx >> 1) % (pool.length - 1)) + 1];
          }
          arpNotes.push({
            midi: clamp(noteMidi + 12, 54, 92),
            startStep: startStep + s,
            lengthSteps: stepSize,
            velocity: clamp((s % 4 === 0 ? 0.72 : 0.48) * sec.energy, 0.22, 0.82),
          });
          idx++;
        }
      }
    }
  }

  return { chordNotes, arpNotes, padNotes };
}

/**
 * BassGenerator: генерирует основную басовую партию + ответный бас (Call & Response для Dubstep/Neurofunk).
 */
export function generateBass(
  sections: CompositionSection[],
  chords: ChordEvent[],
  drumHits: DrumHit[],
  root: NoteName,
  mode: ScaleMode,
  genre: GenreProfile,
  config: CompositionConfig,
  rng: SeededRandom,
): { mainBass: InstrumentNote[]; responseBass: InstrumentNote[] } {
  const mainBass: InstrumentNote[] = [];
  const responseBass: InstrumentNote[] = [];
  const kickSteps = new Set(drumHits.filter((h) => h.role === 'kick').map((h) => h.step));
  const useDualBass = Boolean(genre.secondaryBassStyle && (genre.bassStyle === 'wobble' || genre.bassStyle === 'growl' || genre.id === 'neurofunk'));

  for (const sec of sections) {
    if (!sec.hasBass) continue;

    for (let bar = sec.startBar; bar < sec.startBar + sec.bars; bar++) {
      const chord = chords.find((c) => bar >= c.bar && bar < c.bar + c.durationBars) ?? chords[0];
      const baseMidi = clamp(chord?.bassMidi ?? degreeToMidi(root, mode, 0, 2), 28, 50);
      const barStep = bar * 16;
      const isResponseBar = useDualBass && ((bar - sec.startBar) % 2 === 1);

      if (genre.bassStyle === 'rolling' || genre.bassStyle === 'acid') {
        // 16th-note rolling bass with sidechain gap on kick
        for (let s = 0; s < 16; s += 2) {
          const abs = barStep + s;
          if (kickSteps.has(abs) && genre.sidechainDepth > 0.65 && rng.chance(0.5)) continue;
          const octJump = (s === 6 || s === 14) && rng.chance(0.45) ? 12 : 0;
          const passing = s === 14 && rng.chance(0.35) ? rng.pick([-2, 2, 5]) : 0;
          const midi = clamp(snapToScale(baseMidi + octJump + passing, root, mode), 28, 60);
          mainBass.push({ midi, startStep: abs, lengthSteps: 2, velocity: clamp(0.84 * sec.energy, 0.45, 0.96) });
        }
      } else if (genre.bassStyle === 'wobble' || genre.bassStyle === 'growl' || genre.bassStyle === 'fm') {
        // Rhythmic Dubstep/Brostep bass phrases with Call & Response between two bass timbres
        const pattern = sec.isSecondClimax
          ? [0, 3, 6, 8, 11, 14]
          : [0, 4, 6, 10, 12];
        for (let i = 0; i < pattern.length; i++) {
          const s = pattern[i];
          const nextS = pattern[i + 1] ?? 16;
          const len = Math.max(1, Math.min(nextS - s, rng.pick([2, 3, 4])));
          const target = isResponseBar && i % 2 === 1 ? responseBass : mainBass;
          const pitchVar = i === pattern.length - 1 ? rng.pick([0, 1, 3, 7, 12]) : (i % 2 === 1 ? rng.pick([0, 3, 5]) : 0);
          const midi = clamp(snapToScale(baseMidi + pitchVar, root, mode), 28, 56);
          target.push({ midi, startStep: barStep + s, lengthSteps: len, velocity: clamp(0.92 * sec.energy, 0.5, 1.0) });
        }
      } else if (genre.bassStyle === '808' || genre.bassStyle === 'distorted') {
        // 808 follows kicks + octave glide slides (Trap / Drill / Phonk)
        const barKicks = [];
        for (let s = 0; s < 16; s++) if (kickSteps.has(barStep + s)) barKicks.push(s);
        const triggers = barKicks.length > 0 ? barKicks : [0, 6, 10];
        for (let i = 0; i < triggers.length; i++) {
          const s = triggers[i];
          const nextS = triggers[i + 1] ?? 16;
          const len = Math.max(2, Math.min(8, nextS - s));
          const isSlide = (genre.rhythmFeel === 'drill' || genre.rhythmFeel === 'trap' || genre.rhythmFeel === 'phonk') && i === triggers.length - 1 && rng.chance(0.55);
          const midi = clamp(baseMidi + (isSlide ? 12 : 0), 28, 56);
          mainBass.push({ midi, startStep: barStep + s, lengthSteps: len, velocity: clamp(0.92 * sec.energy, 0.5, 1.0) });
        }
      } else {
        // Sub / Reese / Pluck / Synth bass
        const stepDiv = genre.bassStyle === 'sub' || genre.bassStyle === 'reese' ? 8 : 4;
        for (let s = 0; s < 16; s += stepDiv) {
          if (s > 0 && rng.chance(0.25 * (1 - config.intensity))) continue;
          const midi = clamp(baseMidi + (s === 12 && rng.chance(0.4) ? 7 : 0), 28, 52);
          mainBass.push({ midi, startStep: barStep + s, lengthSteps: stepDiv, velocity: clamp(0.84 * sec.energy, 0.4, 0.95) });
        }
      }
    }
  }

  return { mainBass, responseBass };
}

/**
 * TransitionGenerator: создаёт Riser, Downlifter, Impact и Reverse Cymbal на стыках секций.
 */
export function generateTransitions(
  sections: CompositionSection[],
  config: CompositionConfig,
  rng: SeededRandom,
  intro: IntroId,
  barBeats: number,
): TransitionEvent[] {
  const out: TransitionEvent[] = [];
  if (config.fxAmount <= 0) return out;
  const bank = GENRE_BANK[config.genre];
  const plan = describeIntro(intro);
  const introEnd = (sections[0]?.bars ?? 0) * barBeats;
  const quiet = config.moods.some((mood) => mood === 'calm' || mood === 'relaxing');
  const type: TransitionEvent['type'] = intro === 'wash_breath_cut'
    ? (bank === 'club' ? 'breath' : 'wash')
    : intro === 'filtered_bass' && bank === 'bass' ? 'noise_sweep' : 'air_hiss';
  if (plan.voices.some(([role]) => role === 'texture') || (type === 'noise_sweep' && config.transitionIntensity > 0)) {
    const limit = Math.max(0, introEnd - (plan.space ? barBeats / 2 : .1));
    const durationBeats = Math.min(limit, type === 'breath' ? barBeats / 2 : type === 'wash' ? barBeats * 1.4 : barBeats);
    if (durationBeats >= .25) out.push({ type, beat: 0, durationBeats, intensity: .26 * config.fxAmount,
      reason: 'Тихий фон поддерживает вступление и заканчивается до входа основной части.' });
  }
  if (config.transitionIntensity <= 0) return out;
  for (let i = 1; i < sections.length; i++) {
    const prev = sections[i - 1];
    const curr = sections[i];
    const boundary = curr.startBar * barBeats;
    const jump = curr.energy - prev.energy;
    const drop = curr.type === 'drop' || curr.type === 'second_drop' || curr.type === 'climax';
    const weight = config.transitionIntensity * config.fxAmount;
    if (drop && bank === 'bass' && !quiet) {
      out.push({ type: 'impact', beat: boundary, durationBeats: Math.min(barBeats, curr.bars * barBeats),
        intensity: .55 * weight, reason: 'Короткий низкий акцент подчёркивает вход дропа.' });
    } else if (jump > .15 && !(i === 1 && plan.space) && rng.chance(.48 + weight * .46)) {
      const kind = bank === 'club' ? rng.pick(['breath', 'swoosh', 'noise_sweep'] as const)
        : bank === 'bass' || bank === 'breaks' ? rng.pick(['noise_sweep', 'riser', 'whoosh'] as const)
        : bank === 'lofi' || bank === 'cinema' ? 'wash' : bank === 'trap' ? 'breath' : 'swoosh';
      const length = Math.min(barBeats * (kind === 'swoosh' ? .18 : kind === 'breath' ? .34 : .75), prev.bars * barBeats);
      out.push({ type: kind, beat: boundary - length, durationBeats: length, intensity: .45 * weight,
        reason: 'Подводка заканчивается на границе более плотной секции.' });
    } else if (jump < -.19 || (prev.type === 'drop' && curr.type === 'breakdown')) {
      const kind = bank === 'bass' || bank === 'breaks' ? rng.pick(['downlifter', 'downlifter', 'faller'] as const)
        : bank === 'lofi' ? 'noise_tail' : bank === 'trap' ? 'downsweep' : bank === 'phonk' ? 'white_noise_decay' : 'wash';
      const length = Math.min(barBeats * (kind === 'downlifter' ? 2 : kind === 'downsweep' ? .25 : .85), curr.bars * barBeats);
      out.push({ type: kind, beat: boundary, durationBeats: length, intensity: .4 * weight,
        reason: 'Затухание оставляет место более тихой следующей секции.' });
    }
  }
  return out.sort((a, b) => a.beat - b.beat);
}

/**
 * SoundDesignEngine: настраивает реальный InstrumentPatch встроенного синтезатора BeatCut под роль, жанр и настроение.
 */
export function designPatchForRole(
  role: 'lead' | 'counter' | 'chords' | 'arp' | 'pad' | 'bass' | 'bass_response' | 'cowbell',
  genre: GenreProfile,
  mood: MoodEffect,
  bpm: number,
  rng: SeededRandom,
): InstrumentPatch {
  const bright = clamp(0.55 + mood.brightnessDelta, 0.15, 0.98);
  const drive = clamp(genre.drive + mood.driveDelta * 0.5, 0, 0.95);
  const rev = clamp(genre.reverb + mood.reverbDelta * 0.5, 0, 0.9);
  const lfoQuarterHz = bpm / 60;

  const base: InstrumentPatch = {
    oscillators: [
      { wave: 'sawtooth', level: 0.8, octave: 0, detune: -6 },
      { wave: 'square', level: 0.35, octave: 0, detune: 6 },
    ],
    attackMs: 10, decayMs: 180, sustain: 0.65, releaseMs: 180,
    filter: 'lowpass', cutoffHz: Math.round(1800 + bright * 6500), resonance: 2.2,
    drive: drive * 0.4, glideSemitones: 0, volume: 0.78,
    sampleAssetId: null, sampleRootMidi: 60, sampleLevel: 0, sampleLoop: false,
    unison: 3, unisonDetune: 14, filterEnv: 0.35, subLevel: 0, noiseLevel: 0,
    fmAmount: 0, fmRatio: 2, chorus: 0.25, delay: 0.2, reverb: rev * 0.5,
    lfoRateHz: 0, lfoDepth: 0, lfoTarget: 'filter', portamentoMs: 0, arpMode: 'off', arpRate: 1,
  };

  if ((genre.id === 'lofi_hiphop' || genre.id === 'chillout') && (role === 'chords' || role === 'arp' || role === 'lead')) {
    return { ...base, oscillators: [{ wave: 'sine', level: .73, octave: 0, detune: 0 },
      { wave: 'triangle', level: .20, octave: 1, detune: 2 }],
      attackMs: 7, decayMs: 690, sustain: .27, releaseMs: 260, cutoffHz: 2350, resonance: .84,
      fmAmount: .13, fmRatio: 3, chorus: .24, drive: .11, delay: .10, unison: 1 };
  }

  if (role === 'cowbell') {
    return {
      ...base,
      oscillators: [
        { wave: 'square', level: 0.9, octave: 0, detune: 0 },
        { wave: 'square', level: 0.72, octave: 0, detune: 580 }, // classic 808 metallic ratio (~1.48x)
      ],
      attackMs: 2, decayMs: 135, sustain: 0.08, releaseMs: 120,
      filter: 'bandpass', cutoffHz: 2450, resonance: 3.4,
      drive: clamp(0.55 + drive * 0.4, 0.4, 0.95),
      unison: 1, fmAmount: 0.35, fmRatio: 1.48, chorus: 0.15, delay: 0.18, reverb: 0.24,
      portamentoMs: 22,
    };
  }

  if (role === 'bass' || role === 'bass_response') {
    const style: BassStyle = role === 'bass_response' && genre.secondaryBassStyle ? genre.secondaryBassStyle : genre.bassStyle;
    if (style === 'wobble' || style === 'growl') {
      const rateMult = role === 'bass_response' ? rng.pick([2, 3]) : rng.pick([1, 1.5, 2]);
      return {
        ...base,
        oscillators: [
          { wave: 'sawtooth', level: 0.92, octave: 0, detune: -8 },
          { wave: 'square', level: 0.65, octave: -1, detune: 8 },
        ],
        attackMs: 6, decayMs: 240, sustain: 0.85, releaseMs: 120,
        filter: style === 'growl' ? 'bandpass' : 'lowpass',
        cutoffHz: style === 'growl' ? 1150 : 950,
        resonance: style === 'growl' ? 8.5 : 6.2,
        drive: clamp(0.65 + drive * 0.3, 0.5, 0.96),
        unison: 3, unisonDetune: 18, subLevel: 0.65,
        fmAmount: style === 'growl' ? 0.72 : 0.35, fmRatio: style === 'growl' ? 3 : 2,
        lfoRateHz: clamp(lfoQuarterHz * rateMult, 1, 16),
        lfoDepth: style === 'growl' ? 0.88 : 0.78,
        lfoTarget: 'filter',
        portamentoMs: 35, chorus: 0.12, delay: 0.05, reverb: 0.06,
      };
    }
    if (style === '808' || style === 'distorted') {
      return {
        ...base,
        oscillators: [
          { wave: 'sine', level: 1.0, octave: 0, detune: 0 },
          { wave: 'triangle', level: style === 'distorted' ? 0.55 : 0.25, octave: 0, detune: 0 },
        ],
        attackMs: 3, decayMs: 520, sustain: 0.55, releaseMs: 260,
        filter: 'lowpass', cutoffHz: style === 'distorted' ? 1400 : 520, resonance: 1.5,
        drive: style === 'distorted' ? clamp(0.7 + drive * 0.25, 0.6, 0.95) : 0.28,
        unison: 1, subLevel: 0.7, portamentoMs: 85, chorus: 0, delay: 0, reverb: 0,
      };
    }
    if (style === 'reese') {
      return {
        ...base,
        oscillators: [
          { wave: 'sawtooth', level: 0.88, octave: 0, detune: -18 },
          { wave: 'sawtooth', level: 0.88, octave: 0, detune: 18 },
        ],
        attackMs: 18, decayMs: 300, sustain: 0.88, releaseMs: 220,
        filter: 'lowpass', cutoffHz: 780, resonance: 3.2,
        drive: clamp(0.45 + drive * 0.35, 0.3, 0.85),
        unison: 4, unisonDetune: 24, subLevel: 0.55, portamentoMs: 60, chorus: 0.18, delay: 0, reverb: 0.05,
      };
    }
    // sub / rolling / acid / pluck / synth
    return {
      ...base,
      oscillators: [
        { wave: style === 'sub' ? 'sine' : 'sawtooth', level: 0.95, octave: 0, detune: 0 },
        { wave: style === 'sub' ? 'off' : 'square', level: 0.4, octave: -1, detune: 4 },
      ],
      attackMs: 4, decayMs: style === 'pluck' ? 140 : 220, sustain: style === 'pluck' ? 0.22 : 0.7, releaseMs: 110,
      filter: 'lowpass', cutoffHz: style === 'sub' ? 280 : style === 'acid' ? 1600 : 1100,
      resonance: style === 'acid' ? 10 : 2.8,
      drive: style === 'acid' ? 0.65 : drive * 0.35,
      unison: 1, subLevel: 0.5, filterEnv: style === 'acid' || style === 'pluck' ? 0.75 : 0.3,
      chorus: 0, delay: 0, reverb: 0,
    };
  }

  if (role === 'pad') {
    return {
      ...base,
      oscillators: [
        { wave: 'sawtooth', level: 0.65, octave: 0, detune: -14 },
        { wave: 'triangle', level: 0.65, octave: 1, detune: 14 },
      ],
      attackMs: 360, decayMs: 520, sustain: 0.82, releaseMs: 900,
      filter: 'lowpass', cutoffHz: Math.round(1200 + bright * 2800), resonance: 1.4,
      drive: 0.08, unison: 5, unisonDetune: 26, chorus: 0.65, delay: 0.35, reverb: clamp(0.55 + rev * 0.35, 0.4, 0.92),
    };
  }

  if (role === 'chords') {
    return {
      ...base,
      oscillators: [
        { wave: genre.leadRole === 'piano' ? 'triangle' : 'sawtooth', level: 0.72, octave: 0, detune: -8 },
        { wave: 'sine', level: 0.48, octave: 0, detune: 8 },
      ],
      attackMs: 14, decayMs: 280, sustain: 0.55, releaseMs: 340,
      filter: 'lowpass', cutoffHz: Math.round(1600 + bright * 4200), resonance: 1.6,
      drive: drive * 0.2, unison: 4, unisonDetune: 18, chorus: 0.4, delay: 0.25, reverb: clamp(rev * 0.65, 0.15, 0.75),
    };
  }

  if (role === 'arp' || role === 'counter') {
    return {
      ...base,
      oscillators: [
        { wave: role === 'arp' ? 'sawtooth' : 'triangle', level: 0.75, octave: 0, detune: -5 },
        { wave: 'sine', level: 0.5, octave: 1, detune: 5 },
      ],
      attackMs: 4, decayMs: 140, sustain: 0.22, releaseMs: 180,
      filter: 'lowpass', cutoffHz: Math.round(2400 + bright * 5800), resonance: 3.0,
      drive: drive * 0.25, unison: 2, unisonDetune: 10, filterEnv: 0.6,
      chorus: 0.35, delay: 0.42, reverb: clamp(rev * 0.6, 0.2, 0.75),
    };
  }

  // Lead role
  return {
    ...base,
    oscillators: [
      { wave: genre.leadRole === 'bell' || genre.leadRole === 'piano' ? 'triangle' : 'sawtooth', level: 0.85, octave: 0, detune: -9 },
      { wave: genre.leadRole === 'bell' ? 'sine' : 'square', level: 0.48, octave: genre.leadRole === 'bell' ? 1 : 0, detune: 9 },
    ],
    attackMs: genre.leadRole === 'strings' ? 140 : 6,
    decayMs: genre.leadRole === 'pluck' || genre.leadRole === 'bell' ? 190 : 320,
    sustain: genre.leadRole === 'pluck' ? 0.18 : 0.68,
    releaseMs: 240,
    cutoffHz: Math.round(2200 + bright * 6800),
    fmAmount: genre.leadRole === 'bell' ? 0.52 : genre.leadRole === 'acid' ? 0.25 : 0.08,
    fmRatio: genre.leadRole === 'bell' ? 3.5 : 2,
    unison: genre.leadRole === 'synth_lead' ? 4 : 2,
    unisonDetune: 16,
    portamentoMs: genre.leadRole === 'synth_lead' ? 32 : 0,
    chorus: 0.3, delay: 0.3, reverb: clamp(rev * 0.55, 0.15, 0.72),
  };
}
