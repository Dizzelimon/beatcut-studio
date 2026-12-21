import { saveVersion } from '../services/projectService';
import { create } from 'zustand';
import {
  useProjectStore as projects,
  createProjectStore,
  pinnedTakeBuffers,
  pruneBuffersFromState,
} from '@store/useProjectStore';
import { useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { AudioEngine } from '@audio/AudioEngine';
import { renderProjectToBuffer } from '@audio/WavExporter';
import { transportPlay, transportPause, transportStop, transportSeek } from '../services/audioRuntime';
import type { Request, Client } from '../shared/playground';
import type { Project } from '@shared/types/project';
import { createId } from '@shared/defaults';
import { makeEdit, required, buffer } from './editor';
type Item = { id: string; client: Client; text: string; done?: boolean };
type Pending = { request: Request; before: Project; after: Project; choose: (answer: boolean) => void };
type Take = { id: string; client: Client; name: string; project: Project; sourceRevision: number };
interface Session {
  takes: Take[];
  log: string[];
  board: Item[];
  locks: Record<string, { client: Client; until: number }>;
  pending?: Pending;
  busy?: string;
  history: { client: Client; name: string; before: Project; after: Project }[];
}
const fresh = (): Session => ({ takes: [], log: [], board: [], locks: {}, history: [] });
export const room = create<Session>(fresh);
const active = new Set<AbortController>();
export function stopAll() {
  for (const ac of active) ac.abort();
  room.getState().pending?.choose(false);
  AudioEngine.instance.stopPreview();
  transportStop();
}
projects.subscribe((s, old) => {
  if (s.session !== old.session) {
    for (const ac of active) ac.abort();
    room.getState().pending?.choose(false);
    room.setState(fresh(), true);
  }
});
room.subscribe((s, old) => {
  if (s.takes === old.takes) return;
  pinnedTakeBuffers.clear();
  for (const take of s.takes) for (const asset of take.project.assets) pinnedTakeBuffers.add(asset.id);
});
export function dropTake(id: string) {
  if (room.getState().busy) throw Error('Дождись завершения текущего действия');
  room.setState((s) => ({ takes: s.takes.filter((t) => t.id !== id) }));
  const { project, past, future } = projects.getState();
  pruneBuffersFromState(project, past, future);
}
export function findTake(id: unknown) {
  return required(
    room.getState().takes.find((t) => t.id === id),
    'версию',
  );
}
export function listTakes(id: unknown) {
  const list = id === undefined ? room.getState().takes : [findTake(id)];
  return list.map(({ project: p, ...meta }) => ({
    ...meta,
    bpm: p.bpm,
    tracks: p.tracks.map((t) => ({
      id: t.id,
      name: t.name,
      clips:
        id === undefined
          ? t.clips.length
          : t.clips.slice(0, 128).map((c) => ({ id: c.id, name: c.name, startBeat: c.startBeat })),
    })),
    assets: id === undefined ? undefined : p.assets.slice(-128).map((a) => ({ id: a.id, name: a.name })),
  }));
}
export function mergeTake(p: Project, id: unknown, ids?: string[]): Project {
  const source = findTake(id).project;
  if (!ids) return source;
  if (!ids.length || new Set(ids).size !== ids.length) throw Error('Выбери дорожки для объединения');
  if (p.bpm !== source.bpm || p.timeSignature.join('/') !== source.timeSignature.join('/'))
    throw Error('Для объединения дорожек нужен одинаковый темп и размер');
  const chosen = ids.map((tid) =>
    required(
      source.tracks.find((t) => t.id === tid),
      'trackId',
    ),
  );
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
export function team() {
  const { log, board, locks } = room.getState();
  return { log, board, locks: Object.fromEntries(Object.entries(locks).filter(([, l]) => l.until > Date.now())) };
}
function record(text: string) {
  room.setState((s) => ({ log: [new Date().toLocaleTimeString() + ' · ' + text, ...s.log].slice(0, 40) }));
}
export function cooperate({ client, args }: Request) {
  const { board, locks } = team(),
    action = args.action;
  if (action === 'task' || action === 'note') {
    const item = {
      id: createId('msg'),
      text: required(String(args.text ?? '').trim(), 'text'),
      client,
      ...(action === 'task' ? { done: false } : {}),
    };
    room.setState({ board: [item, ...board].slice(0, 32) });
  } else if (action === 'done') {
    required(
      board.find((i) => i.id === args.id && i.done !== undefined),
      'задачу',
    );
    room.setState({ board: board.map((i) => (i.id === args.id ? { ...i, done: true } : i)) });
  } else {
    const t = required(
      projects.getState().project.tracks.find((x) => x.id === args.trackId),
      'trackId',
    );
    if (locks[t.id] && locks[t.id].client !== client) throw Error('Дорожка занята');
    if (action === 'reserve') locks[t.id] = { client, until: Date.now() + 300000 };
    else delete locks[t.id];
    room.setState({ locks });
  }
  record(client + ' · ' + action);
  return team();
}
export async function play({ args }: Request) {
  const store = useTransportStore.getState(),
    beat = Number(args.beat ?? 0);
  switch (args.action) {
    case 'play':
      if (args.beat !== undefined) transportSeek(beat);
      await transportPlay();
      break;
    case 'stop':
      transportStop();
      AudioEngine.instance.stopPreview();
      break;
    case 'pause':
      transportPause();
      break;
    case 'seek':
      transportSeek(Number(required(args.beat, 'beat')));
      break;
    case 'loop': {
      const endBeat = Number(required(args.endBeat, 'endBeat'));
      if (endBeat - beat < 0.25) throw Error('Петля короче четверти доли');
      store.setLoop({ enabled: true, startBeat: beat, endBeat });
      break;
    }
    case 'clear_loop':
      store.setLoop({ ...store.loop, enabled: false });
      break;
    case 'preview_asset': {
      const b = buffer(projects.getState().project, args.assetId, 600);
      await AudioEngine.instance.previewAudio(b, undefined, { offset: 0, duration: Math.min(b.duration, 12) });
      break;
    }
  }
  return { status: useTransportStore.getState().status };
}
export async function audition(p: Project, signal?: AbortSignal, at?: number, beats = 12) {
  const starts = p.tracks.flatMap((t) => t.clips.filter((c) => !c.muted).map((c) => c.startBeat));
  if (!starts.length) return false;
  const startBeat = at ?? Math.min(...starts);
  const audio = await renderProjectToBuffer(p, {
    normalize: 'lufs14',
    tailSeconds: 0,
    range: { startBeat, endBeat: startBeat + beats },
  });
  signal?.throwIfAborted();
  transportPause();
  return AudioEngine.instance.previewAudio(audio);
}
export function approve(request: Request, before: Project, after: Project, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((ok, fail) => {
    const cancel = () => choose(false);
    function choose(answer: boolean) {
      signal.removeEventListener('abort', cancel);
      if (room.getState().pending?.request !== request) return;
      room.setState({ pending: undefined });
      AudioEngine.instance.stopPreview();
      if (answer) ok();
      else fail(Error('Действие отменено'));
    }
    room.setState({ pending: { request, before, after, choose } });
    signal.addEventListener('abort', cancel, { once: true });
  });
}
function protectedTracks(p: Project, next: Project, client: Client) {
  const locks = team().locks;
  for (const t of p.tracks) {
    if (!(t.locked || (locks[t.id] && locks[t.id].client !== client))) continue;
    const changed = next.tracks.find((x) => x.id === t.id);
    if (changed !== t && JSON.stringify(changed) !== JSON.stringify(t))
      throw Error('Дорожка защищена · ' + t.name);
  }
}
export async function transaction(request: Request, signal: AbortSignal, revision: () => number) {
  const { client, name, args } = request;
  if (room.getState().busy) throw Error('Студия занята, повтори после завершения операции');
  if (args.revision !== revision()) throw Error('Версия проекта изменилась. Сначала вызови project.');
  const { takeName, fromTakeId, ...fields } = args;
  if (fromTakeId !== undefined && !takeName) throw Error('Укажи название нового варианта в takeName');
  if (takeName !== undefined && (!String(takeName).trim() || args.previewOnly))
    throw Error('Укажи имя варианта и отключи previewOnly');
  if (takeName && room.getState().takes.length >= 6)
    throw Error('Шесть вариантов уже заняты. Удали ненужный в студии.');
  const before = fromTakeId ? findTake(fromTakeId).project : projects.getState().project,
    draft = createProjectStore(true);
  draft.setState({ project: before });
  const ac = new AbortController(),
    cancel = () => ac.abort();
  active.add(ac);
  signal.addEventListener('abort', cancel, { once: true });
  room.setState({ busy: client + ' · ' + name });
  let committed = false;
  try {
    signal.throwIfAborted();
    let result: unknown = {};
    if (name === 'restore') {
      const last = room.getState().history[0];
      if (!last || last.client !== client || last.after !== before)
        throw Error('Нет подходящей правки. Используй историю студии.');
      draft.setState({ project: last.before });
    } else if (name === 'apply_take') {
      draft.setState({ project: mergeTake(before, args.takeId, args.trackIds as string[] | undefined) });
    } else result = await makeEdit(draft, { ...request, args: fields }, ac.signal);
    ac.signal.throwIfAborted();
    const after = draft.getState().project;
    if (after === before) throw Error('Изменений нет');
    protectedTracks(before, after, client);
    if (args.revision !== revision()) throw Error('Проект изменился во время подготовки');
    if (args.previewOnly) {
      return { preview: await audition(after, ac.signal), committed: false, revision: revision() };
    }
    if (!takeName && (request.mode === 'assist' || name === 'apply_take'))
      await approve(request, before, after, ac.signal);
    ac.signal.throwIfAborted();
    if (args.revision !== revision()) throw Error('Изменения устарели, обнови проект');
    protectedTracks(before, after, client);
    for (const a of after.assets)
      if (!before.assets.includes(a) && a.sourceKind === 'generated' && !AudioEngine.instance.getBuffer(a.id))
        throw Error('Звук больше недоступен');
    if (typeof window !== 'undefined' && window.bcut?.versions) {
      try {
        await saveVersion(
          takeName ? after : before,
          takeName ? 'take' : 'before',
          takeName ? String(takeName) : 'До правки · ' + name,
          client,
        );
      } catch {
        throw Error('Не удалось сохранить копию. Проверь папку версий и доступность звуков. Проект не изменён.');
      }
      ac.signal.throwIfAborted();
      if (args.revision !== revision()) throw Error('Во время записи копии проект изменился. Обнови данные.');
      protectedTracks(before, after, client);
    }
    if (takeName) {
      const take = {
        id: createId('take'),
        name: String(takeName).trim(),
        client,
        project: after,
        sourceRevision: revision(),
      };
      room.setState((s) => ({ takes: [take, ...s.takes] }));
      committed = true;
      record(client + ' · вариант «' + take.name + '»');
      return { takeId: take.id, revision: revision(), committed: false, result };
    }
    projects.getState().commitDraft(before, after);
    committed = true;
    room.setState((s) => ({
      history:
        name === 'restore' ? s.history.slice(1) : [{ client, name, before, after }, ...s.history].slice(0, 12),
    }));
    useUIStore.getState().setWelcomeOpen(false);
    record(client + ' · ' + name);
    return { revision: revision(), committed: true, result };
  } catch (e) {
    record(client + ' · ' + name + ' · отменено');
    throw e;
  } finally {
    if (!committed && name !== 'restore' && name !== 'apply_take')
      for (const a of draft.getState().project.assets)
        if (!before.assets.some((x) => x.id === a.id)) AudioEngine.instance.removeBuffer(a.id);
    signal.removeEventListener('abort', cancel);
    active.delete(ac);
    room.setState({ busy: undefined });
  }
}
