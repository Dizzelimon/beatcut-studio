import {
  newVisualLayer,
  visualPreset,
  VISUAL_MAX_LAYERS,
  type VisualType,
  type VisualPresetId,
  type VisualizerKeyframe,
  type VisualizerScene,
} from '@shared/visualizer';
import type { Request } from '../shared/playground';
import type { Project, VideoFilterPreset } from '@shared/types/project';
import { createId } from '@shared/defaults';
import { type Draft, lookup, required } from './editor';
import { excerpt } from './analysis';

export function describe(v?: VisualizerScene) {
  if (!v) return { layers: [], keyframes: [] };
  const { backgroundVideoPath, backgroundVideoName, layers, ...settings } = v;
  return {
    ...settings,
    layers: layers.map(
      ({
        id,
        type,
        name,
        visible,
        x,
        y,
        scale,
        opacity,
        color,
        colorEnd,
        band,
        sensitivity,
        sourceTrackId,
        text,
      }) => ({
        id,
        type,
        name,
        visible,
        x,
        y,
        scale,
        opacity,
        color,
        colorEnd,
        band,
        sensitivity,
        sourceTrackId,
        text,
      }),
    ),
  };
}
let scanning = false;
export async function highlight(p: Project, args: Request['args'], signal: AbortSignal) {
  if (scanning) throw Error('Поиск фрагмента уже идёт');
  const start = Number(args.beat ?? 0),
    length = Number(args.length ?? 8);
  const last = p.tracks
    .filter((t) => !args.trackId || t.id === args.trackId)
    .reduce((end, t) => t.clips.reduce((v, c) => Math.max(v, c.startBeat + c.durationBeats), end), 0);
  const beats = Math.min(Number(args.beats ?? 64), Math.floor(last - start));
  if (beats < length) throw Error('Выбери более короткий отрывок');
  scanning = true;
  try {
    const b = await excerpt(p, { ...args, beats });
    signal.throwIfAborted();
    const n = (b.sampleRate * 60) / p.bpm;
    const channels = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
    const power = Array.from({ length: beats }, (_, j) => {
      let energy = 0,
        attack = 0;
      for (const x of channels)
        for (let k = Math.floor(j * n); k < Math.min(x.length, Math.floor((j + 1) * n)); k += 4) {
          const square = x[k] * x[k];
          energy += square;
          if (k < (j + 0.18) * n) attack += square;
        }
      return Math.sqrt((energy + 0.6 * attack) / n);
    });
    let best = 0,
      index = 0;
    for (let i = 0; i <= beats - length; i++) {
      const window = power.slice(i, i + length),
        mean = window.reduce((s, v) => s + v, 0) / length;
      const score =
        mean +
        0.14 * (Math.max(...window) - Math.min(...window)) +
        0.12 * Math.max(0, window[0] - (power[i - 1] ?? window[0]));
      if (score > best) {
        best = score;
        index = i;
      }
    }
    if (best < 1e-5) throw Error('В этом фрагменте тишина');
    return { beat: start + index, endBeat: start + index + length, beats: length };
  } finally {
    scanning = false;
  }
}
export function video(d: Draft, r: Request) {
  const s = d.getState(),
    p = s.project;
  const {
    revision,
    previewOnly,
    clipId,
    kind,
    presetId,
    action,
    layerId,
    sourceTrackId,
    beat,
    every,
    count,
    filters,
    ...props
  } = r.args;
  if (r.name === 'video_clip' || r.name === 'cut_video') {
    const { clip } = lookup(p, clipId);
    required(
      p.assets.find((a) => a.id === clip.assetId && a.sourceKind === 'video'),
      'видеофайл',
    );
    if (r.name === 'video_clip') {
      s.updateClip(clip.id, { video: { enabled: true, ...clip.video, ...props } });
      return { clipId };
    }
    const ids = [clip.id],
      seq = (filters ?? []) as VideoFilterPreset[];
    let edge = Number(beat ?? clip.startBeat + Number(every));
    if (edge <= clip.startBeat) throw Error('Первая склейка должна быть внутри клипа');
    while (edge < clip.startBeat + clip.durationBeats && ids.length <= Number(count ?? 32)) {
      const parts = s.splitClip(ids[ids.length - 1], edge);
      if (!parts) break;
      ids[ids.length - 1] = parts[0];
      ids.push(parts[1]);
      edge += Number(every);
    }
    if (ids.length === 1) throw Error('В клипе нет места для склейки');
    ids.forEach((id, i) =>
      s.updateClip(id, {
        video: {
          enabled: true,
          ...clip.video,
          zoom: i % 2 ? Number(props.zoom ?? 1.12) : (clip.video?.zoom ?? 1),
          filter: seq.length ? seq[i % seq.length] : clip.video?.filter,
        },
      }),
    );
    return { clips: ids };
  }
  for (const value of [props.background, props.color, props.colorEnd])
    if (value !== undefined && !/^#[0-9a-f]{6}$/i.test(String(value))) throw Error('Нужен цвет #RRGGBB');
  const scene = {
    ...(presetId ? visualPreset(presetId as VisualPresetId) : (p.visualizer ?? visualPreset('empty'))),
  };
  if (r.name === 'visual_scene') Object.assign(scene, props);
  else if (r.name === 'visual_layer') {
    if (sourceTrackId !== undefined && sourceTrackId !== 'master')
      required(
        p.tracks.find((t) => t.id === sourceTrackId),
        'trackId',
      );
    const patch = {
      ...props,
      ...(sourceTrackId !== undefined
        ? { sourceTrackId: sourceTrackId === 'master' ? undefined : String(sourceTrackId) }
        : {}),
    };
    if (action === 'add') {
      if (scene.layers.length >= VISUAL_MAX_LAYERS) throw Error('Максимум 32 слоя');
      scene.layers = [...scene.layers, newVisualLayer(required(kind, 'kind') as VisualType, patch)];
    } else {
      required(
        scene.layers.find((l) => l.id === layerId),
        'layerId',
      );
      scene.layers =
        action === 'remove'
          ? scene.layers.filter((l) => l.id !== layerId)
          : scene.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l));
    }
  } else {
    let frames = [...(scene.keyframes ?? [])];
    const put = (at: number, values: Partial<VisualizerKeyframe>) => {
      const timeSec = (at * 60) / p.bpm;
      const old = frames.find((k) => Math.abs(k.timeSec - timeSec) < 0.00001);
      if (old) frames = frames.filter((k) => k !== old);
      if (action === 'remove') {
        required(old, 'ключевой кадр');
        return;
      }
      frames.push({
        id: old?.id ?? createId('key'),
        zoom: 1,
        rotation: 0,
        bloom: 0,
        glitch: 0,
        shake: 0,
        ...old,
        ...values,
        timeSec,
      });
    };
    if (action === 'pulse') {
      const interval = Number(every ?? 2);
      for (let i = 0; i < Number(count ?? 4); i++) {
        const at = Number(beat) + i * interval;
        if (at > 0.05) put(at - 0.05, { zoom: 1, bloom: 0, shake: 0, glitch: 0, rotation: 0, easing: 'linear' });
        put(at, { zoom: 1.13, bloom: 0.32, easing: 'easeInOut', ...props });
        put(at + Math.min(0.6, interval * 0.7), {
          zoom: 1,
          bloom: 0,
          shake: 0,
          glitch: 0,
          rotation: 0,
          easing: 'linear',
        });
      }
    } else put(Number(beat), props);
    if (frames.length > 4096) throw Error('Слишком много ключевых кадров');
    scene.keyframes = frames.sort((a, b) => a.timeSec - b.timeSec);
  }
  s.setVisualizer(scene);
  return describe(scene);
}
