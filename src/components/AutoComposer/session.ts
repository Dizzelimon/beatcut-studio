import { AudioEngine } from '@audio/AudioEngine';
import type { SoundOverride } from '@audio/autocomposer/engine';
import {
  defaultCompositionConfig,
  type CompositionConfig,
  type ComposedSong,
  type Lock,
} from '@audio/autocomposer/types';
import { laneRole } from '@audio/autocomposer/groove';
import type { ComposerRequest } from '@store/composer';
import { useProjectStore } from '@store/useProjectStore';
import type { Take } from '@audio/autocomposer/borrow';
export type { Take } from '@audio/autocomposer/borrow';
export interface Version {
  past: Take[];
  now: Take;
  future: Take[];
}
export const version = (now: Take): Version => ({ past: [], now, future: [] });
export const recent: Take[] = [];
export function remember(t: Take) {
  const i = recent.findIndex((x) => x.song.id === t.song.id);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(t);
  recent.splice(15);
}
const key = 'bc.pc.composer3.settings';
export function preferences(c: CompositionConfig) {
  const {
    reference,
    followTone,
    followForm,
    followGroove,
    guide,
    sourceBeat,
    sourcePatch,
    extend,
    seed,
    title,
    ...other
  } = c;
  try {
    localStorage.setItem(key, JSON.stringify(other));
  } catch {}
}
export function initial(req: ComposerRequest) {
  const { project } = useProjectStore.getState();
  const c = defaultCompositionConfig({
    genre: 'drift_phonk',
    moods: ['dark', 'energetic'],
    durationSeconds: 75,
    mode: 'balanced',
  });
  const files: Record<string, SoundOverride> = {};
  function use(id: string, asset?: string | null, rootMidi?: number) {
    const buffer = asset && AudioEngine.instance.getBuffer(asset);
    if (buffer) files[id] = { buffer, name: project.assets.find((a) => a.id === asset)?.name ?? 'Свой звук', rootMidi };
  }
  if (req.kind === 'melody') {
    const seq = req.sequence;
    Object.assign(c, {
      guide: seq.notes,
      sourcePatch: seq.patch,
      extend: req.extend,
      targetBars: Math.min(256, Math.max(4, seq.bars + (req.extend ? 8 : 0))),
    });
    use('midi:lead', seq.patch.sampleAssetId, seq.patch.sampleRootMidi);
  } else if (req.kind === 'beat') {
    c.sourceBeat = req.pattern;
    c.targetBars = 16;
    req.pattern.lanes.forEach((l, i) => {
      if (!l.muted) use('drum:' + laneRole(l.kind, i), l.assetId);
    });
  } else if (req.kind === 'regular') {
    try {
      Object.assign(c, JSON.parse(localStorage.getItem(key) ?? '{}'));
    } catch {}
  }
  if (req.kind === 'beat' || req.kind === 'melody' || project.tracks.some((t) => t.clips.length)) {
    c.bpm = project.bpm;
    c.timeSignature = project.timeSignature;
    if (req.kind !== 'melody') {
      c.rootNote = project.musicalScale.root;
      c.scaleMode = project.musicalScale.mode;
    }
  }
  if (req.kind === 'beat' && req.starter) {
    Object.assign(c, req.starter, { timeSignature: [4, 4], skipIntro: true, rootNote: 'auto', scaleMode: 'auto' });
  }
  return { c, files };
}
interface Saved {
  id: string;
  song: ComposedSong;
  locks: Lock[];
  clips: { id: string; name: string; rootMidi?: number; rate: number; channels: Float32Array[] }[];
}
async function dbOp<T>(operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('bc-studio-songs', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('favorites', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('favorites', 'readwrite'),
        request = operation(tx.objectStore('favorites'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export const forget = (id: string) => dbOp((s) => s.delete(id));
export function saveFavorite({ song, files, locks }: Take) {
  const data: Saved = {
    id: song.id,
    song,
    locks,
    clips: Object.entries(files).flatMap(([id, f]) =>
      f
        ? [
            {
              id,
              name: f.name,
              rootMidi: f.rootMidi,
              rate: f.buffer.sampleRate,
              channels: Array.from({ length: f.buffer.numberOfChannels }, (_, i) => f.buffer.getChannelData(i).slice()),
            },
          ]
        : [],
    ),
  };
  return dbOp((s) => s.put(data));
}
export async function readFavorite(id: string): Promise<Take> {
  const data: Saved = await dbOp((s) => s.get(id));
  if (!data) throw Error('Этой версии больше нет в избранном.');
  const files: Record<string, SoundOverride> = {};
  for (const c of data.clips) {
    const buffer = AudioEngine.instance.context.createBuffer(c.channels.length, c.channels[0].length, c.rate);
    c.channels.forEach((samples, i) => buffer.getChannelData(i).set(samples));
    files[c.id] = { name: c.name, buffer, rootMidi: c.rootMidi };
  }
  return { song: data.song, locks: data.locks, files };
}
export async function favoriteNames() {
  const pairs: { id: string; name: string; genre: CompositionConfig['genre']; bpm: number; created: number }[] = [];
  await dbOp((s) => {
    const cursor = s.openCursor();
    cursor.onsuccess = () => {
      const r = cursor.result;
      if (!r) return;
      const { id, song }: Saved = r.value;
      pairs.push({
        id,
        name: song.config.title,
        genre: song.config.genre,
        bpm: song.resolvedBpm,
        created: song.createdAt,
      });
      r.continue();
    };
    return cursor;
  });
  return pairs.sort((a, b) => b.created - a.created);
}
