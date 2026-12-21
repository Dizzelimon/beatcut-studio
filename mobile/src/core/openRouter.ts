import { buildDraft } from './routerDraft';

export interface RouterStatus {
  connected: boolean; models: string[]; busy: boolean; checked: number;
  job: string; error: string; notes: string; retry: number;
}

export interface RouterBridge {
  status(includeNotes: boolean): string;
  connect(oauth: boolean): void;
  keys(): void;
  billing?(): void;
  check(): void;
  disconnect(): void;
  compose(id: string, model: string, prompt: string, bpm: number): boolean;
  cancel(): void;
}

export const directModels = {
  Gemini: 'gemini-3.1-flash-lite',
  Groq: 'openai/gpt-oss-120b',
} as const;
export type Provider = 'OpenRouter' | keyof typeof directModels;
declare global {
  interface Window { BeatCutRouter?: RouterBridge; BeatCutGemini?: RouterBridge; BeatCutGroq?: RouterBridge }
}

export function readRouter(bridge: RouterBridge, includeNotes = false, provider: Provider = 'OpenRouter'): RouterStatus {
  const state = JSON.parse(bridge.status(includeNotes)) as RouterStatus;
  state.models = state.models.filter(id => provider !== 'OpenRouter' ? id === directModels[provider]
    : id === 'openrouter/free' || /^[\w-]+\/[\w.-]+:free$/.test(id));
  return state;
}

export async function requestDraft(bridge: RouterBridge, model: string, prompt: string, bpm: number,
  sourceId: string, revision: number, signal: AbortSignal, provider: Provider = 'OpenRouter') {
  const state = readRouter(bridge, false, provider);
  if (provider !== 'OpenRouter' && !state.checked) throw Error('tools');
  if (!state.connected || !state.models.includes(model) || state.busy || state.retry > 0) throw Error('unavailable');
  if (!prompt.trim() || prompt.length > 1200 || !Number.isInteger(bpm) || bpm < 60 || bpm > 200) throw Error('invalid');
  const id = crypto.randomUUID();
  signal.throwIfAborted();
  if (!bridge.compose(id, model, prompt.trim(), bpm)) throw Error('unavailable');
  const cancel = () => { if (readRouter(bridge, false, provider).job === id) bridge.cancel(); };
  signal.addEventListener('abort', cancel, { once: true });
  const start = performance.now();
  try {
    while (!signal.aborted) {
      const reply = readRouter(bridge, true, provider);
      if (reply.job !== id) throw Error('stale');
      if (!reply.busy) {
        if (reply.error) throw Error(reply.error);
        try { return buildDraft(reply.notes, bpm, model, sourceId, revision, provider); }
        catch { throw Error('format'); }
      }
      if (performance.now() - start > 95000) { cancel(); throw Error('timeout'); }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw Error('cancelled');
  } finally { signal.removeEventListener('abort', cancel); }
}
