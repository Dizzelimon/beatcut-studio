import { parseVisualizerScene, VISUAL_IMAGE_BUDGET } from '@shared/visualizer';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { z } from 'zod';
import { createDefaultBeatPattern } from '@audio/BeatMakerEngine';
import { createDefaultJamPads } from '@audio/JamPadsEngine';
import { NOTE_NAMES } from '@audio/dsp/MusicTheory';
import { isInstrumentSequence, type InstrumentSequence } from '@shared/types/instrument';
import type { Project } from '@shared/types/project';

export const MAX_PROJECT_BYTES = 96 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 48 * 1024 * 1024;
export const MAX_AUDIO_SECONDS = 180;
const MAX_JSON_BYTES = VISUAL_IMAGE_BUDGET + 12 * 1024 * 1024;
const MAX_TRACK_BEATS = 1024;

export interface ProjectBundle {
  project: Project;
  files: Map<string, Uint8Array>;
  warnings?: string[];
}

const scalar = z.number().finite();
const key = z.string().min(1).max(120);
const seconds = scalar.min(0).max(14_400);
const beat = scalar.min(0).max(MAX_TRACK_BEATS);
const effect = z.object({
  id: key, presetId: key, enabled: z.boolean(), intensity: scalar.min(0).max(1),
});
const eqSettings = z.object({
  enabled: z.boolean(),
  highPassHz: scalar.min(20).max(320),
  lowDb: scalar.min(-12).max(12),
  lowMidDb: scalar.min(-12).max(12),
  midDb: scalar.min(-12).max(12),
  highMidDb: scalar.min(-12).max(12),
  highDb: scalar.min(-12).max(12),
});
const compressorSettings = z.object({
  enabled: z.boolean(),
  amount: scalar.min(0).max(1),
});
const clipVideo = z.object({
  enabled: z.boolean(),
  muted: z.boolean().optional(),
  opacity: scalar.min(0).max(1).optional(),
  filter: z.enum(['none', 'bw', 'warm', 'cool', 'contrast', 'vivid', 'vignette']).optional(),
  fit: z.enum(['contain', 'cover']).optional(),
  pulseToBeat: z.boolean().optional(),
  zoom: scalar.min(0.5).max(3).optional(),
});
const clip = z.object({
  id: key, assetId: key, name: z.string(), startBeat: beat, durationBeats: beat,
  offsetSeconds: seconds, gain: scalar.min(0).max(2), fadeInBeats: beat, fadeOutBeats: beat,
  loop: z.boolean(), playbackRate: scalar.min(0.25).max(4), pitchSemitones: scalar.min(-24).max(24),
  preservePitch: z.boolean(),
  enjoykinData: z.object({
    autoTuneEnabled: z.boolean(), targetNote: z.string().optional(),
    pitchCurve: z.array(z.object({ beatOffset: scalar, semitone: scalar })).max(2048).optional(),
  }).optional(),
  video: clipVideo.optional(), midiData: z.custom<InstrumentSequence>(isInstrumentSequence).optional(),
  formantPreserve: z.boolean().optional(), pan: scalar.min(-1).max(1).optional(), reverse: z.boolean().optional(),
  mono: z.boolean().optional(), phaseInvert: z.boolean().optional(), muted: z.boolean().optional(), color: z.string().optional(),
  fadeInCurve: z.enum(['linear', 'exp', 'log', 's-curve']).optional(),
  fadeOutCurve: z.enum(['linear', 'exp', 'log', 's-curve']).optional(),
  stretchMode: z.enum(['auto', 'percussive', 'melodic', 'speech', 'resample']).optional(),
});
const track = z.object({
  id: key, name: z.string(), type: z.enum(['video', 'beat', 'melody', 'vocal_enjoykin', 'meme_sfx', 'jam']),
  volume: scalar.min(0).max(2), pan: scalar.min(-1).max(1), muted: z.boolean(), solo: z.boolean(),
  frozenSource: z.object({ id: key, muted: z.boolean(), solo: z.boolean() }).optional(),
  effects: z.array(effect).max(64),
  eq: eqSettings.optional(),
  compressor: compressorSettings.optional(),
  locked: z.boolean().optional(), color: z.string().optional(),
  routing: z.object({
    busGroup: z.enum(['master', 'drums', 'bass', 'vocal', 'synth']),
    reverbSend: scalar.min(0).max(1), delaySend: scalar.min(0).max(1),
    sidechainSourceTrackId: key.nullable().optional(), sidechainAmount: scalar.min(0).max(1).optional(),
    filterCutoffHz: scalar.min(120).max(20000).optional(),
  }).optional(),
  automation: z.array(z.object({
    param: z.enum(['volume', 'pan', 'filterCutoff', 'reverbSend']), enabled: z.boolean(),
    points: z.array(z.object({ beat, value: scalar })).max(8192),
  })).max(16).optional(),
  clips: z.array(clip).max(1024),
});
const step = z.object({ roll: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(), active: z.boolean(), velocity: scalar.min(0).max(1.5) });
const lane = z.object({
  id: key, name: z.string(),
  kind: z.enum(['kick', 'snare', 'hihat', 'clap']).optional(),
  assetId: key.nullable(), gain: scalar.min(0).max(1.5), muted: z.boolean(),
  steps: z.array(step).min(1).max(64),
});
const pattern = z.object({
  id: key, name: z.string(), stepCount: z.number().int().min(1).max(64),
  swing: scalar.min(0).max(0.6).optional(),
  lanes: z.array(lane).max(32),
});
const asset = z.object({
  id: key, name: z.string(), path: z.string(), originalPath: z.string(),
  sourceKind: z.enum(['audio', 'video', 'generated']),
  generatedFile: z.string().optional(), bundledFile: z.string().optional(), starterSample: z.string().optional(),
  instrument: z.custom<InstrumentSequence>(isInstrumentSequence).optional().catch(undefined),
  beatPattern: pattern.optional().catch(undefined),
  durationSeconds: seconds, sampleRate: z.number().int().min(8000).max(192000),
  channels: z.number().int().min(1).max(32), peaks: z.array(scalar).max(120_000), peaksPerSecond: scalar.positive(),
});
const pad = z.object({
  id: key, label: z.string(), assetId: key.nullable(), color: z.string(),
  loopBars: z.number().int().min(1).max(16), group: z.string().nullable(),
  volume: scalar.min(0).max(1.5).optional(),
});
const projectSchema = z.object({
  id: key, name: z.string(), version: z.literal(1), bpm: scalar.min(60).max(200), masterVolume: scalar.min(0).max(1.5).optional(),
  visualizer: z.unknown().optional().transform(parseVisualizerScene),
  timeSignature: z.tuple([z.number().int().min(1).max(16), z.number().int().min(1).max(32)]),
  musicalScale: z.object({ root: z.enum(NOTE_NAMES), mode: z.enum(['major', 'minor', 'harmonic_minor', 'melodic_minor', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'locrian', 'pentatonic_minor', 'blues', 'chromatic']), label: z.string() }),
  tracks: z.array(track).max(128), assets: z.array(asset).max(512),
  sections: z.array(z.object({ id: key, label: z.string(), beat, lengthBeats: beat.optional(), color: z.string().optional() })).max(256).optional(),
  autoComposer: z.object({
    version: z.string(), seed: z.string(), genre: z.string(), secondaryGenre: z.string().optional(),
    moods: z.array(z.string()).max(22), bpm: scalar.min(60).max(200), durationSec: seconds,
    energyCurve: z.array(scalar).max(256), generatedAt: scalar, lockedTrackIds: z.array(key).max(128).optional(),
    introId: key.optional(), decisions: z.array(z.object({ id: key, label: z.string(), source: z.string(), reason: z.string() })).max(512).optional(),
  }).optional().catch(undefined),
  jamPads: z.array(pad).max(32).default([]), beatPatterns: z.array(pattern).max(64).default([]),
});

// Compare with the validated model. Never copy untrusted extra fields into the editor.
function omitted(raw: unknown, checked: unknown): boolean {
  if (raw === checked) return false;
  if (checked === undefined) return true;
  if (!raw || typeof raw !== 'object') return false;
  if (!checked || typeof checked !== 'object') return true;
  if (Array.isArray(raw)) return !Array.isArray(checked) || raw.length !== checked.length ||
    raw.some((item, index) => omitted(item, checked[index]));
  return Object.entries(raw).some(([field, value]) => !Object.hasOwn(checked, field) ||
    omitted(value, (checked as Record<string, unknown>)[field]));
}

export function decodeProject(data: Uint8Array, warnings?: string[]): Project {
  if (data.byteLength > MAX_JSON_BYTES) throw new Error('Файл проекта слишком большой.');
  let parsed: unknown;
  try { parsed = JSON.parse(strFromU8(data)); }
  catch { throw new Error('Файл проекта повреждён.'); }
  const model = projectSchema.safeParse(parsed);
  if (!model.success) throw new Error('Этот проект имеет неподдерживаемый формат или параметры.');
  const project: Project = model.data;
  if (warnings && omitted(parsed, project)) {
    warnings.push('Часть параметров не поддерживается. Сохрани исходный файл и экспортируй копию под другим именем.');
  }
  const clips = project.tracks.flatMap(track => track.clips);
  if (new Set(project.tracks.map(t => t.id)).size !== project.tracks.length ||
      new Set(clips.map(c => c.id)).size !== clips.length) {
    throw new Error('В проекте повторяются идентификаторы дорожек или клипов.');
  }
  if (new Set(project.assets.map((item) => item.id)).size !== project.assets.length) {
    throw new Error('В проекте повторяются идентификаторы звуков.');
  }
  if (!project.jamPads.length) project.jamPads = createDefaultJamPads();
  if (!project.beatPatterns.length) project.beatPatterns = [createDefaultBeatPattern()];
  return project;
}

function leaf(name: string): boolean {
  return !!name && name !== '.' && name !== '..' && !/[\\/:\x00-\x1f]/.test(name);
}

function safeArchivePath(name: string): boolean {
  return !!name && !name.startsWith('/') && name !== '__proto__' && name.split('/').filter((part, index, parts) => part || index !== parts.length - 1).every(leaf);
}

function storedName(assetItem: Project['assets'][number]): string | undefined {
  const name = assetItem.sourceKind === 'generated' ? assetItem.generatedFile : assetItem.bundledFile;
  return name && leaf(name) ? name : undefined;
}

export function readBundle(bytes: Uint8Array, zip: boolean): ProjectBundle {
  const warnings: string[] = [];
  if (!zip) return { project: decodeProject(bytes, warnings), files: new Map(), warnings };
  if (bytes.byteLength > MAX_PROJECT_BYTES) throw new Error('Размер ZIP превышает 96 МБ.');
  const seen = new Set<string>();
  let expanded = 0;
  const entries = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (!safeArchivePath(name) || seen.has(name) || seen.size >= 1024) {
        throw new Error('Некорректная структура ZIP.');
      }
      seen.add(name);
      if (originalSize > (/\.bcut$/i.test(name) ? MAX_JSON_BYTES : MAX_AUDIO_BYTES)) {
        throw new Error('Слишком большой файл внутри ZIP. Сохрани оригинал и перенеси проект частями.');
      }
      expanded += originalSize;
      if (expanded > MAX_PROJECT_BYTES) throw new Error('Распакованный проект превышает 96 МБ.');
      return !name.endsWith('/');
    },
  });

  const paths = Object.keys(entries).filter((name) => /\.bcut$/i.test(name));
  if (paths.length !== 1) throw new Error('В ZIP должен быть один файл проекта .bcut.');
  const path = paths[0];
  const project = decodeProject(entries[path], warnings);
  const folder = path.slice(0, -5) + '_assets/';
  const files = new Map<string, Uint8Array>();
  for (const item of project.assets) {
    const name = storedName(item);
    if (name && Object.hasOwn(entries, folder + name)) files.set(item.id, entries[folder + name]);
  }
  if (Object.keys(entries).length > files.size + 1) {
    warnings.push('В ZIP есть дополнительные файлы. Сохрани оригинал, они не войдут в копию.');
  }
  return { project, files, warnings };
}

export function safeName(name: string): string {
  const clean = name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').trim().replace(/^[. ]+|[. ]+$/g, '').slice(0, 80);
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[.]|$)/i.test(clean) ? `BeatCut-${clean}` : clean || 'BeatCut';
}

export function writeBundle({ project, files }: ProjectBundle): Uint8Array {
  const name = safeName(project.name);
  const folder = name + '_assets/';
  const entries = Object.create(null) as Record<string, Uint8Array>;
  let size = 0;
  const assets = project.assets.map((item, index) => {
    const bytes = files.get(item.id);
    if (!bytes) return item;
    size += bytes.byteLength;
    if (item.sourceKind === 'generated') {
      const generatedFile = `rendered_${index + 1}.wav`;
      entries[folder + generatedFile] = bytes;
      return { ...item, generatedFile };
    }
    const extension = storedName(item)?.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? (item.sourceKind === 'video' ? '.mp4' : '.wav');
    const bundledFile = `imported_${index + 1}${extension}`;
    entries[folder + bundledFile] = bytes;
    return { ...item, path: '', originalPath: '', bundledFile };
  });
  const json = strToU8(JSON.stringify({ ...project, assets }));
  if (size + json.byteLength + 512 * (assets.length + 1) > MAX_PROJECT_BYTES) throw new Error('Проект превышает 96 МБ.');
  entries[name + '.bcut'] = json;
  return zipSync(entries, { level: 0 });
}
