import { messaging } from './messages';
import { useProjectStore as projects } from '@store/useProjectStore';
import { useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { checkTool, type Request, type Reply } from '../shared/playground';
import { catalog } from './music';
import { approve, room, team, transaction, cooperate, play, findTake, listTakes, audition } from './session';
import { lookup, required } from './editor';
let rev = 1;
projects.subscribe((s, old) => {
  if (s.project !== old.project) rev++;
});
export const revision = () => rev;
export async function execute(r: Request, signal: AbortSignal): Promise<unknown> {
  const { name, args } = r;
  const tool = checkTool(name, args, r.mode);
  signal.throwIfAborted();
  const { project: p } = projects.getState();
  if (name === 'analyze' || name === 'analyze_asset') return (await import('./analysis')).analyze(p, r, signal);
  if (name === 'producer_inbox' || name === 'producer_reply') return messaging(r, signal);
  if (name === 'measure_take') {
    const { analyze } = await import('./analysis');
    const take = findTake(args.takeId);
    const before = await analyze(p, r, signal);
    signal.throwIfAborted();
    const after = await analyze(take.project, r, signal);
    if (projects.getState().project !== p) throw Error('Проект изменился во время сравнения');
    return { before, after };
  }
  if (name === 'takes') return listTakes(args.takeId);
  if (name === 'listen_take') {
    if (room.getState().busy) throw Error('Студия занята');
    room.setState({ busy: 'Прослушивание' });
    try {
      return {
        playing: await audition(
          args.takeId ? findTake(args.takeId).project : p,
          signal,
          Number(args.beat ?? 0),
          Number(args.beats ?? 12),
        ),
      };
    } finally {
      room.setState({ busy: undefined });
    }
  }
  if (name === 'scene_info') return (await import('./video')).describe(p.visualizer);
  if (name === 'highlight') return (await import('./video')).highlight(p, args, signal);
  if (name === 'catalog') return catalog(p, args);
  if (tool.access === 'save') {
    if (room.getState().busy) throw Error('Студия занята');
    room.setState({ busy: 'Экспорт' });
    try {
      await approve(r, p, p, signal);
      if (projects.getState().project !== p) throw Error('Проект изменился');
      signal.throwIfAborted();
      return await (await import('./output')).writeExport(p, r, signal);
    } finally {
      room.setState({ busy: undefined });
    }
  }
  if (tool.access === 'edit') return transaction(r, signal, revision);
  if (name === 'team') return team();
  if (name === 'collaborate') return cooperate(r);
  if (name === 'playback') return play(r);
  if (name === 'inspect') {
    if (args.clipId) {
      const c = lookup(p, args.clipId).clip,
        n = Number(args.offset ?? 0);
      return { ...c, midiData: c.midiData && { ...c.midiData, notes: c.midiData.notes.slice(n, n + 256) } };
    }
    const { clips, ...track } = required(
      p.tracks.find((t) => t.id === args.trackId),
      'trackId',
    );
    return { ...track, count: clips.length };
  }
  if (name === 'project')
    return {
      revision: rev,
      name: p.name,
      bpm: p.bpm,
      key: p.musicalScale,
      timeSignature: p.timeSignature,
      sections: p.sections,
      tracks: p.tracks.map(({ id, name, type, clips, volume, muted, solo, locked, pan }) => ({
        id,
        name,
        type,
        count: clips.length,
        volume,
        muted,
        solo,
        locked,
        pan,
      })),
      selection: useUIStore.getState().selectedClipIds,
    };
  if (name === 'clips') {
    const from = Number(args.offset ?? 0);
    return p.tracks
      .filter((t) => !args.trackId || t.id === args.trackId)
      .flatMap((t) =>
        t.clips.map(({ id, name, assetId, startBeat, durationBeats, midiData }) => ({
          trackId: t.id,
          id,
          name,
          assetId,
          startBeat,
          durationBeats,
          notes: midiData?.notes.length,
        })),
      )
      .slice(from, from + Number(args.limit ?? 50));
  }
  if (name === 'transport') {
    const { positionBeat, status, loop } = useTransportStore.getState();
    return { positionBeat, status, loop };
  }
  throw Error('Неизвестный инструмент');
}
export function installPlayground() {
  const calls = new Map<string, AbortController>();
  const unsubscribe = projects.subscribe((s, old) => {
    if (s.session === old.session) return;
    calls.forEach((c) => c.abort());
    void window.bcut.studio?.configure(false, 'observer').catch(() => undefined);
  });
  const dispose = window.bcut.studio?.handle(
    async (req): Promise<Reply> => {
      const ac = new AbortController();
      calls.set(req.id, ac);
      try {
        return { ok: true, data: await execute(req, ac.signal) };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      } finally {
        calls.delete(req.id);
      }
    },
    (id) => calls.get(id)?.abort(),
  );
  return () => {
    unsubscribe();
    dispose?.();
    calls.forEach((c) => c.abort());
  };
}
