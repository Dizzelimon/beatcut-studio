import { createProjectStore, findClipInProject } from '@store/useProjectStore';
import { createClipDefaults } from '@shared/defaults';
import type {
  Project,
  AutomationParam,
  AutomationPoint,
  TrackType,
  TrackRoutingSettings,
  MediaAsset,
} from '@shared/types/project';
import { AudioEngine } from '@audio/AudioEngine';
import { EFFECT_PRESETS } from '@audio/dsp/EffectPresets';
import type { Request } from '../shared/playground';
export type Draft = ReturnType<typeof createProjectStore>;
export function required<T>(v: T | undefined | null, label: string): T {
  if (v === undefined || v === null || v === '') throw Error('Проверь ' + label);
  return v;
}
export function lookup(p: Project, id: unknown) {
  return required(findClipInProject(p, String(id)), 'clipId');
}
export function buffer(p: Project, id: unknown, cap = 180) {
  const asset = required(
    p.assets.find((a) => a.id === id),
    'assetId',
  );
  if (asset.durationSeconds > cap) throw Error('Выбери звук до ' + cap + ' с');
  return required(AudioEngine.instance.getBuffer(asset.id), 'доступность звука');
}
export function place(d: Draft, a: MediaAsset, trackId: string, beat = 0) {
  const s = d.getState(),
    c = createClipDefaults(a.id, a.name, beat, (a.durationSeconds * s.project.bpm) / 60);
  if (a.sourceKind === 'video') c.video = { enabled: true };
  s.addClip(trackId, c);
  return c;
}
export async function makeEdit(draft: Draft, r: Request, signal: AbortSignal) {
  const s = draft.getState(),
    p = s.project;
  const { revision, previewOnly, clipId, trackId, assetId, action, presetId, effectId, beat, ...props } = r.args;
  const pos = Number(beat ?? 0),
    t = p.tracks.find((t) => t.id === trackId);
  if (trackId !== undefined) required(t, 'trackId');
  const tid = trackId as string;
  switch (r.name) {
    case 'song_settings':
      if (props.name) s.setProjectName(String(props.name));
      if (props.bpm) s.setBpm(Number(props.bpm));
      if (props.masterVolume !== undefined) s.setMasterVolume(Number(props.masterVolume));
      break;
    case 'new_track':
      return { trackId: s.addTrack(props.type as TrackType, props.name as string | undefined) };
    case 'track':
      s.updateTrack(tid, props);
      break;
    case 'eq':
      s.updateTrackEq(tid, { enabled: true, ...props });
      break;
    case 'compress':
      s.updateTrackCompressor(tid, { enabled: true, ...props });
      break;
    case 'route': {
      const routing = props as Partial<TrackRoutingSettings>;
      if (routing.sidechainSourceTrackId !== undefined) {
        if (routing.sidechainSourceTrackId)
          required(
            p.tracks.find((x) => x.id === routing.sidechainSourceTrackId && x !== t),
            'sidechainSourceTrackId',
          );
        routing.sidechainSourceTrackId = routing.sidechainSourceTrackId || null;
      }
      s.updateTrackRouting(tid, routing);
      break;
    }
    case 'automate': {
      const param = props.param as AutomationParam,
        points = props.points as AutomationPoint[];
      const [lo, hi] = { pan: [-1, 1], volume: [0, 1.5], filterCutoff: [120, 20000], reverbSend: [0, 1] }[param];
      if (points.some((x) => x.value < lo || x.value > hi)) throw Error('Значение вне диапазона ' + lo + '…' + hi);
      s.setTrackAutomation(tid, param, points, props.enabled !== false);
      break;
    }
    case 'effect': {
      if (action === 'add') {
        const fx = required(
          EFFECT_PRESETS.find((f) => f.id === presetId),
          'presetId',
        );
        return { effectId: s.addTrackEffect(tid, fx.id, Number(props.intensity ?? fx.defaultIntensity)) };
      }
      required(
        t?.effects.find((x) => x.id === effectId),
        'effectId',
      );
      if (action === 'remove') s.removeTrackEffect(tid, String(effectId));
      else s.updateTrackEffect(tid, String(effectId), props);
      break;
    }
    case 'put_sample':
      return {
        clipId: place(
          draft,
          required(
            p.assets.find((x) => x.id === assetId),
            'assetId',
          ),
          tid,
          pos,
        ).id,
      };
    case 'clip': {
      const c = lookup(p, clipId).clip;
      if (tid) s.moveClips([{ clipId: c.id, trackId: tid, startBeat: c.startBeat }]);
      s.updateClip(c.id, props);
      break;
    }
    case 'cut': {
      const c = lookup(p, clipId).clip;
      if (action === 'remove') s.removeClips([c.id]);
      else if (action === 'duplicate') return { clipIds: s.duplicateClips([c.id]) };
      else {
        const b = Number(required(beat, 'beat'));
        if (b <= c.startBeat || b >= c.startBeat + c.durationBeats) throw Error('Поставь точку внутри клипа');
        if (action === 'split') return { clipIds: required(s.splitClip(c.id, b), 'точку разреза') };
        if (action === 'left') s.trimClipLeft(c.id, b);
        else s.trimClipRight(c.id, b);
      }
      break;
    }
    default:
      signal.throwIfAborted();
      return (await import('./music')).makeMusic(draft, r, signal);
  }
  return {};
}
