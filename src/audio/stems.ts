import type { Project, TrackBusGroup } from '@shared/types/project';
import type { StemSetup } from '@shared/types/ipc';
import type { LoopRegion } from '@shared/types/audio';
const groups: Record<TrackBusGroup, string> = {
  master: 'Без группы',
  drums: 'Ударные',
  bass: 'Бас',
  vocal: 'Вокал',
  synth: 'Синтезаторы',
};

export function planStems(
  project: Project,
  mode: StemSetup['mode'],
  sampleRate: StemSetup['sampleRate'],
  loop?: LoopRegion,
) {
  const solo = project.tracks.some((t) => t.solo);
  if (loop && (!loop.enabled || !(loop.startBeat >= 0 && loop.startBeat < loop.endBeat)))
    throw Error('Сначала включи петлю на таймлайне.');
  const startBeat = loop?.startBeat ?? 0;
  let endBeat = loop?.endBeat ?? 0;
  const parts = new Map<string, { name: string; ids: string[] }>();
  for (const t of project.tracks) {
    if (solo ? !t.solo : t.muted) continue;
    const clips = t.clips.filter(
      (c) =>
        !c.muted &&
        c.gain > 0 &&
        c.startBeat + c.durationBeats > startBeat &&
        (!loop || c.startBeat < loop.endBeat),
    );
    if (!clips.length) continue;
    if (!loop) for (const clip of clips) endBeat = Math.max(endBeat, clip.startBeat + clip.durationBeats);
    const group = t.routing?.busGroup ?? 'master';
    const key = mode === 'groups' ? group : t.id;
    const part = parts.get(key) ?? { name: mode === 'groups' ? groups[group] : t.name, ids: [] as string[] };
    part.ids.push(t.id);
    parts.set(key, part);
  }
  if (!parts.size) throw Error('Нет дорожек со звуком. Проверь петлю, Mute и Solo.');
  const tailSeconds = loop ? 0 : 1.5;
  const setup: StemSetup = {
    name: project.name,
    count: parts.size,
    bpm: project.bpm,
    startBeat,
    endBeat,
    sampleRate,
    mode,
    tailSeconds,
  };
  const bytes = Math.ceil(((endBeat - startBeat) * (60 / project.bpm) + tailSeconds) * sampleRate) * 4 + 44;
  if (!Number.isFinite(bytes) || bytes > 256 * 1024 * 1024)
    throw Error('Файл WAV слишком большой. Экспортируй частями через петлю.');
  return { parts: [...parts.values()], setup, bytes };
}

// Keep non-solo tracks as sidechain triggers. The exporter only sends the selected group to the master.
export function soloStem(p: Project, ids: string[]): Project {
  return { ...p, tracks: p.tracks.map((t) => ({ ...t, solo: ids.includes(t.id) })) };
}
