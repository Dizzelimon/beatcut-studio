import type { Project } from './types/project';

export function mergeProjectTracks(p: Project, source: Project, ids?: string[]): Project {
  if (!ids) return source;
  if (!ids.length || new Set(ids).size !== ids.length) throw Error('Выбери дорожки для объединения');
  if (p.bpm !== source.bpm || p.timeSignature.join('/') !== source.timeSignature.join('/'))
    throw Error('Для объединения дорожек нужен одинаковый темп и размер');
  const chosen = ids.map(tid => {
    const track = source.tracks.find(t => t.id === tid);
    if (!track) throw Error('Проверь trackId');
    return track;
  });
  const tracks = [...p.tracks];
  for (const track of chosen) {
    const idx = tracks.findIndex((t) => t.id === track.id);
    if (idx === -1) tracks.push(track);
    else tracks[idx] = track;
  }
  const clips = new Set<string>(),
    assets = new Set<string>();
  for (const t of tracks) {
    const trigger = t.routing?.sidechainSourceTrackId;
    if (t.frozenSource && !tracks.some((x) => x.id === t.frozenSource?.id))
      throw Error('Добавь оригинал замороженной дорожки');
    if (trigger && !tracks.some((x) => x.id === trigger))
      throw Error('Добавь дорожку, которая управляет сайдчейном');
    for (const c of t.clips) {
      if (clips.has(c.id)) throw Error('Этот клип перенесён. Выбери обе дорожки.');
      clips.add(c.id);
      assets.add(c.assetId);
      if (c.midiData) {
        const patch = c.midiData.patch;
        if (patch.sampleAssetId) assets.add(patch.sampleAssetId);
        for (const z of patch.zones ?? []) assets.add(z.assetId);
        for (const n of c.midiData.notes) if (n.sampleVariantId) assets.add(n.sampleVariantId);
      }
    }
  }
  const extra = source.assets.filter((a) => assets.has(a.id) && !p.assets.some((old) => old.id === a.id));
  return { ...p, tracks, assets: [...p.assets, ...extra] };
}
