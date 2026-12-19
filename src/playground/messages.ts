import { create } from 'zustand';
import { createId } from '@shared/defaults';
import { useProjectStore } from '@store/useProjectStore';
import type { Client, Request } from '../shared/playground';

export type TaskState = 'pending' | 'working' | 'done' | 'declined' | 'cancelled';
export interface ProducerTask {
  id: string;
  client: Client;
  query: string;
  style: string;
  revision: number;
  created: number;
  clipIds: string[];
  trackId?: string;
  range?: { from: number; to: number };
  status: TaskState;
  replies: string[];
}
export const inbox = create<{ tasks: ProducerTask[] }>(() => ({ tasks: [] }));
useProjectStore.subscribe((next, prev) => {
  if (prev.session !== next.session) inbox.setState({ tasks: [] });
});
export function sendTask(data: Omit<ProducerTask, 'id' | 'status' | 'replies' | 'created'>) {
  const item: ProducerTask = { ...data, id: createId('job'), created: Date.now(), status: 'pending', replies: [] };
  const tasks = inbox.getState().tasks;
  if (tasks.length >= 40 && !tasks.some((t) => !active(t))) throw Error('Закрой одну из 40 активных задач');
  const older = tasks.slice();
  if (older.length >= 40)
    older.splice(
      older.findIndex((t) => !active(t)),
      1,
    );
  inbox.setState({ tasks: [item, ...older] });
  return item;
}
const active = (t: ProducerTask) => t.status === 'pending' || t.status === 'working';
export function replyTask(id: string, client: Client, status: Exclude<TaskState, 'pending'>, message: string) {
  const tasks = inbox.getState().tasks;
  const item = tasks.find((t) => t.id === id && t.client === client);
  if (!item || !active(item) || !message.trim()) throw Error('Задача уже закрыта или недоступна');
  inbox.setState({
    tasks: tasks.map((t) =>
      t !== item ? t : { ...item, status, replies: [...item.replies, message.trim().slice(0, 1200)].slice(-8) },
    ),
  });
  return { delivered: true };
}
export async function messaging(r: Request, signal: AbortSignal) {
  signal.throwIfAborted();
  const { args, client } = r;
  if (r.name === 'producer_reply')
    return replyTask(
      String(args.requestId),
      client,
      args.status as 'working' | 'done' | 'declined',
      String(args.message),
    );
  const list = () =>
    inbox
      .getState()
      .tasks.filter((t) => t.client === client && (args.includeDone || active(t)))
      .slice()
      .reverse();
  const wait = Number(args.waitSeconds ?? 0);
  if (!wait || list().length) return list();
  const session = useProjectStore.getState().session;
  return new Promise<ProducerTask[]>((resolve, reject) => {
    function finish(error = false) {
      clearTimeout(timer);
      off();
      signal.removeEventListener('abort', cancel);
      if (error) reject(Error('Запрос отменён'));
      else resolve(list());
    }
    function cancel() {
      finish(true);
    }
    const timer = setTimeout(() => finish(), wait * 1000);
    const off = inbox.subscribe(() => {
      if (useProjectStore.getState().session !== session) cancel();
      else if (list().length) finish();
    });
    signal.addEventListener('abort', cancel, { once: true });
  });
}
