import { useProjectStore as projects } from '@store/useProjectStore';
import { useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { checkTool, type Request, type Reply } from '../shared/playground';
let rev = 1;
projects.subscribe((s, old) => {
  if (s.project !== old.project) rev++;
});
export const revision = () => rev;
export async function execute(r: Request, signal: AbortSignal): Promise<unknown> {
  const { name, args } = r;
  checkTool(name, args, r.mode);
  signal.throwIfAborted();
  const { project: p } = projects.getState();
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
    dispose?.();
    calls.forEach((c) => c.abort());
  };
}
