import type { Provider } from './openRouter';
import { z } from 'zod';
import { createClipDefaults, createEmptyProject, createTrack } from '@shared/defaults';
import type { Project } from '@shared/types/project';
import type { InstrumentNote, InstrumentPatch } from '@shared/types/instrument';
import { INSTRUMENT_PRESETS } from '@audio/InstrumentEngine';
import { createDefaultBeatPattern } from '@audio/BeatMakerEngine';
import { createDefaultJamPads } from '@audio/JamPadsEngine';

const events = z.array(z.tuple([
  z.int().min(0).max(127), z.int().min(0).max(127), z.int().min(1).max(16), z.int().min(1).max(127),
])).min(1).max(128);
const batch = z.strictObject({ kick: events, hats: events, bass: events, cowbell: events });
const names = { kick: 'Kick', hats: 'Hi-hat', bass: '808', cowbell: 'Cowbell' };
type Part = keyof typeof names;

// Only notes come from the model. Patches are local, portable and do not reference source assets.
function patch(part: Part): InstrumentPatch {
  const base = structuredClone(INSTRUMENT_PRESETS[0].patch);
  const preset = (name: string) => structuredClone(INSTRUMENT_PRESETS.find(p => p.name === name)!.patch);
  if (part === 'bass') return preset('808 · глубокий');
  if (part === 'kick') return { ...preset('808 · фонк-удар'), sustain: 0, decayMs: 155, releaseMs: 50, glideSemitones: 24 };
  if (part === 'hats') return {
    ...base, attackMs: 1, decayMs: 52, sustain: 0, releaseMs: 24, noiseLevel: .6,
    filter: 'highpass', cutoffHz: 5800, chorus: 0, reverb: 0, volume: .58,
    oscillators: [{ wave: 'square', level: .04, octave: 2, detune: 0 }, { wave: 'off', level: 0, octave: 0, detune: 0 }],
  };
  return {
    ...base, attackMs: 1, decayMs: 160, sustain: .04, releaseMs: 80, filter: 'bandpass',
    cutoffHz: 1750, drive: .35, fmAmount: .12, fmRatio: 1.48, volume: .45, chorus: 0,
    oscillators: [{ wave: 'square', level: .55, octave: 0, detune: 0 }, { wave: 'square', level: .4, octave: 0, detune: 685 }],
  };
}

export interface RouterDraft {
  project: Project;
  sourceId: string;
  revision: number;
  model: string;
  provider?: Provider;
  created: number;
  edit: number;
}

export function buildDraft(args: string, bpm: number, model: string, sourceId: string, revision: number, provider: Provider = 'OpenRouter'): RouterDraft {
  if (args.length > 65536 || !Number.isInteger(bpm) || bpm < 60 || bpm > 200) throw Error('format');
  const parsed = batch.safeParse(JSON.parse(args));
  if (!parsed.success) throw Error('format');
  const project = createEmptyProject(provider + ' · 8 × ' + bpm);
  project.bpm = bpm;
  project.beatPatterns = [createDefaultBeatPattern()];
  project.jamPads = createDefaultJamPads();
  const bars = new Set<number>();
  project.tracks = (Object.keys(names) as Part[]).map(part => {
    const name = names[part];
    const track = createTrack(part === 'kick' || part === 'hats' ? 'beat' : 'melody', name);
    const clip = createClipDefaults('midi-virtual', name, 0, 32);
    const steps = new Set<number>();
    const notes = parsed.data[part].map(([startStep, midi, lengthSteps, strength]) => {
      if (steps.has(startStep) || startStep + lengthSteps > 128) throw Error('format');
      steps.add(startStep);
      bars.add(Math.floor(startStep / 16));
      return { midi, startStep, lengthSteps, velocity: strength / 127 };
    }).sort((a, b) => a.startStep - b.startStep);
    clip.midiData = { name, patch: patch(part), notes, bars: 8, stepBeats: .25 };
    track.clips = [clip];
    return track;
  });
  if (bars.size !== 8 || project.id === sourceId) throw Error('format');
  return { project, sourceId, revision, provider, created: Date.now(), model, edit: 0 };
}

export function editDraft(draft: RouterDraft, track: number, index: number, changes: Partial<InstrumentNote>) {
  const project = structuredClone(draft.project);
  const notes = project.tracks[track].clips[0].midiData!.notes;
  const n = { ...notes[index], ...changes };
  if (![n.midi, n.lengthSteps, n.startStep].every(Number.isInteger) || n.midi < 0 || n.midi > 127 ||
    n.lengthSteps < 1 || n.lengthSteps > 16 || n.startStep < 0 || n.startStep + n.lengthSteps > 128 ||
    !(n.velocity > 0 && n.velocity <= 1) || notes.some((m, i) => i !== index && m.startStep === n.startStep))
    throw Error('note');
  notes[index] = n;
  notes.sort((a, b) => a.startStep - b.startStep);
  return { ...draft, project, edit: draft.edit + 1 };
}
