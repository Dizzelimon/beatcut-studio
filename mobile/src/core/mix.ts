import type { Project, Track } from '@shared/types/project';
import { createClipDefaults, createTrack } from '@shared/defaults';

export function checkFreeze(p: Project, t: Track) {
  if (t.locked || !t.clips.length || t.muted || t.frozenSource || p.tracks.some(x => x.frozenSource?.id === t.id))
    throw Error('Выбери активную незаблокированную дорожку со звуком.');
  if (t.routing?.sidechainSourceTrackId || p.tracks.some(x => x.routing?.sidechainSourceTrackId === t.id))
    throw Error('Сначала отключи сайдчейн этой дорожки.');
  if (t.clips.some(c => (c.startBeat + c.durationBeats) * 60 / p.bpm > 120))
    throw Error('На телефоне можно заморозить до 120 секунд от начала проекта.');
}

export function frozenTracks(project: Project, source: Track, assetId: string, duration: number) {
  checkFreeze(project, source);
  const copy = createTrack(source.type, ('❄ ' + source.name).slice(0, 80));
  copy.frozenSource = { id: source.id, muted: source.muted, solo: source.solo };
  copy.solo = source.solo;
  copy.clips = [createClipDefaults(assetId, copy.name, 0, duration * project.bpm / 60)];
  return project.tracks.flatMap(track => track.id === source.id ? [{ ...track, muted: true, solo: false }, copy] : [track]);
}

export function thawedTracks(project: Project, copy: Track) {
  const saved = copy.frozenSource;
  if (!saved || copy.locked || !project.tracks.some(t => t.id === saved.id && !t.locked))
    throw Error('Исходник отсутствует или дорожка заблокирована.');
  return project.tracks.filter(t => t.id !== copy.id).map(t => t.id === saved.id
    ? { ...t, muted: saved.muted, solo: saved.solo } : t);
}

// Match the quieter RMS, with common headroom to avoid clipping either take.
export function matchLevels(a: AudioBuffer, b: AudioBuffer) {
  const levels = [a, b].map(buffer => {
    let peak = 0, power = 0;
    const stereo = [];
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      let sum = 0;
      for (const x of buffer.getChannelData(ch)) { peak = Math.max(peak, Math.abs(x)); sum += x * x; }
      stereo.push(Math.sqrt(sum / buffer.length));
      power += sum;
    }
    return { buffer, peak, rms: Math.sqrt(power / (buffer.numberOfChannels * buffer.length)), stereo };
  });
  const target = Math.min(...levels.map(({ rms, peak }) => rms * Math.min(1, .98 / peak)));
  if (!(target > 1e-6)) throw Error('На этом отрезке тишина. Выбери другую петлю.');
  return levels.map(({ buffer, rms, stereo }) => {
    const gain = target / rms;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const samples = buffer.getChannelData(ch);
      for (let i = 0; i < samples.length; i++) samples[i] *= gain;
    }
    return { buffer, db: stereo.map(x => (20 * Math.log10(Math.max(1e-6, x))).toFixed(1)) };
  });
}
