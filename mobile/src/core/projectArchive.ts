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
const MAX_JSON_BYTES = 12 * 1024 * 1024;
const MAX_TRACK_BEATS = 1024;

export interface ProjectBundle {
  project: Project;
  files: Map<string, Uint8Array>;
}

const scalar = z.number().finite();
const key = z.string().min(1).max(120);
const seconds = scalar.min(0).max(14_400);
const beat = scalar.min(0).max(MAX_TRACK_BEATS);
const effect = z.object({
  id: key, presetId: key, enabled: z.boolean(), intensity: scalar.min(0).max(1),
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
});
const track = z.object({
  id: key, name: z.string(), type: z.enum(['beat', 'melody', 'vocal_enjoykin', 'meme_sfx', 'jam']),
  volume: scalar.min(0).max(2), pan: scalar.min(-1).max(1), muted: z.boolean(), solo: z.boolean(),
  effects: z.array(effect).max(64), clips: z.array(clip).max(1024),
});
const asset = z.object({
  id: key, name: z.string(), path: z.string(), originalPath: z.string(),
  sourceKind: z.enum(['audio', 'video', 'generated']),
  generatedFile: z.string().optional(), bundledFile: z.string().optional(), starterSample: z.string().optional(),
  instrument: z.custom<InstrumentSequence>(isInstrumentSequence).optional().catch(undefined),
  durationSeconds: seconds, sampleRate: z.number().int().min(8000).max(192000),
  channels: z.number().int().min(1).max(32), peaks: z.array(scalar).max(120_000), peaksPerSecond: scalar.positive(),
});
const pad = z.object({
  id: key, label: z.string(), assetId: key.nullable(), color: z.string(),
  loopBars: z.number().int().min(1).max(16), group: z.string().nullable(),
});
const step = z.object({ active: z.boolean(), velocity: scalar.min(0).max(1.5) });
const lane = z.object({
  id: key, name: z.string(), assetId: key.nullable(), gain: scalar.min(0).max(1.5), muted: z.boolean(),
  steps: z.array(step).min(1).max(64),
});
const pattern = z.object({
  id: key, name: z.string(), stepCount: z.number().int().min(1).max(64), lanes: z.array(lane).max(32),
});
const projectSchema = z.object({
  id: key, name: z.string(), version: z.literal(1), bpm: scalar.min(60).max(200), masterVolume: scalar.min(0).max(1.5).optional(),
  timeSignature: z.tuple([z.number().int().min(1).max(16), z.number().int().min(1).max(32)]),
  musicalScale: z.object({ root: z.enum(NOTE_NAMES), mode: z.enum(['major', 'minor', 'phrygian', 'pentatonic_minor']), label: z.string() }),
  tracks: z.array(track).max(128), assets: z.array(asset).max(512),
  jamPads: z.array(pad).max(32).default([]), beatPatterns: z.array(pattern).max(64).default([]),
});

export function decodeProject(data: Uint8Array): Project {
  if (data.byteLength > MAX_JSON_BYTES) throw new Error('Файл проекта слишком большой.');
  let parsed: unknown;
  try { parsed = JSON.parse(strFromU8(data)); }
  catch { throw new Error('Файл проекта повреждён.'); }
  const model = projectSchema.safeParse(parsed);
  if (!model.success) throw new Error('Этот проект имеет неподдерживаемый формат или параметры.');
  const project: Project = model.data;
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

function storedName(asset: Project['assets'][number]): string | undefined {
  const name = asset.sourceKind === 'generated' ? asset.generatedFile : asset.bundledFile;
  return name && leaf(name) ? name : undefined;
}

export function readBundle(bytes: Uint8Array, zip: boolean): ProjectBundle {
  if (!zip) return { project: decodeProject(bytes), files: new Map() };
  if (bytes.byteLength > MAX_PROJECT_BYTES) throw new Error('Размер ZIP превышает 96 МБ.');
  const seen = new Set<string>();
  let expanded = 0;
  const entries = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (!safeArchivePath(name) || seen.has(name) || seen.size >= 1024) {
        throw new Error('Некорректная структура ZIP.');
      }
      seen.add(name);
      expanded += originalSize;
      if (expanded > MAX_PROJECT_BYTES) throw new Error('Распакованный проект превышает 96 МБ.');
      return !name.endsWith('/');
    },
  });

  const paths = Object.keys(entries).filter((name) => /\.bcut$/i.test(name));
  if (paths.length !== 1) throw new Error('В ZIP должен быть один файл проекта .bcut.');
  const path = paths[0];
  const project = decodeProject(entries[path]);
  const folder = path.slice(0, -5) + '_assets/';
  const files = new Map<string, Uint8Array>();
  for (const asset of project.assets) {
    const name = storedName(asset);
    if (name && Object.hasOwn(entries, folder + name)) files.set(asset.id, entries[folder + name]);
  }
  return { project, files };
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
  const assets = project.assets.map((asset, index) => {
    const bytes = files.get(asset.id);
    if (!bytes) return asset;
    size += bytes.byteLength;
    if (asset.sourceKind === 'generated') {
      const generatedFile = `rendered_${index + 1}.wav`;
      entries[folder + generatedFile] = bytes;
      return { ...asset, generatedFile };
    }
    const extension = storedName(asset)?.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? (asset.sourceKind === 'video' ? '.mp4' : '.wav');
    const bundledFile = `imported_${index + 1}${extension}`;
    entries[folder + bundledFile] = bytes;
    return { ...asset, path: '', originalPath: '', bundledFile };
  });
  const json = strToU8(JSON.stringify({ ...project, assets }));
  if (size + json.byteLength + 512 * (assets.length + 1) > MAX_PROJECT_BYTES) throw new Error('Проект превышает 96 МБ.');
  entries[name + '.bcut'] = json;
  return zipSync(entries, { level: 0 });
}
