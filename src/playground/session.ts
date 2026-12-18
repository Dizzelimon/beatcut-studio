import { create } from 'zustand';
import { useProjectStore as projects, createProjectStore } from '@store/useProjectStore';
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
interface Session {
  log: string[];
  board: Item[];
  locks: Record<string, { client: Client; until: number }>;
  pending?: Pending;
  busy?: string;
  history: { client: Client; name: string; before: Project; after: Project }[];
}
const fresh = (): Session => ({ log: [], board: [], locks: {}, history: [] });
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
export async function audition(p: Project, signal?: AbortSignal, at?: number) {
  const starts = p.tracks.flatMap((t) => t.clips.filter((c) => !c.muted).map((c) => c.startBeat));
  if (!starts.length) return false;
  const startBeat = at ?? Math.min(...starts);
  const audio = await renderProjectToBuffer(p, {
    normalize: 'lufs14',
    tailSeconds: 0,
    range: { startBeat, endBeat: startBeat + 12 },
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
    if (next.tracks.find((x) => x.id === t.id) === t) continue;
    if (t.locked || (locks[t.id] && locks[t.id].client !== client)) throw Error('Дорожка защищена · ' + t.name);
  }
}
export async function transaction(request: Request, signal: AbortSignal, revision: () => number) {
  const { client, name, args } = request;
  if (room.getState().busy) throw Error('Студия занята, повтори после завершения операции');
  if (args.revision !== revision()) throw Error('Версия проекта изменилась. Сначала вызови project.');
  const before = projects.getState().project,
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
    } else result = await makeEdit(draft, request, ac.signal);
    ac.signal.throwIfAborted();
    const after = draft.getState().project;
    if (after === before) throw Error('Изменений нет');
    protectedTracks(before, after, client);
    if (args.previewOnly) {
      return { preview: await audition(after, ac.signal), committed: false, revision: revision() };
    }
    if (request.mode === 'assist') await approve(request, before, after, ac.signal);
    ac.signal.throwIfAborted();
    if (args.revision !== revision()) throw Error('Изменения устарели, обнови проект');
    protectedTracks(before, after, client);
    for (const a of after.assets)
      if (!before.assets.includes(a) && a.sourceKind === 'generated' && !AudioEngine.instance.getBuffer(a.id))
        throw Error('Звук больше недоступен');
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
    if (!committed && name !== 'restore')
      for (const a of draft.getState().project.assets)
        if (!before.assets.some((x) => x.id === a.id)) AudioEngine.instance.removeBuffer(a.id);
    signal.removeEventListener('abort', cancel);
    active.delete(ac);
    room.setState({ busy: undefined });
  }
}
