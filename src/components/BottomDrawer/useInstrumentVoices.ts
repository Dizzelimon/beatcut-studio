import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { playLiveNote } from '@audio/InstrumentEngine';
import type { InstrumentPatch } from '@shared/types/instrument';

interface Voice { midi: number; stop?: (quickFadeSeconds?: number) => void }
export function useInstrumentVoices(patch: InstrumentPatch, velocity: number, gain: number, active: boolean, session: number) {
  const latest = useRef({ patch, velocity, gain });
  latest.current = { patch, velocity, gain };
  const voices = useRef(new Map<string, Voice>());
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());

  const refresh = useCallback(() => setPressed(new Set(
    [...voices.current].filter(([id]) => id !== 'preview').map(([, voice]) => voice.midi),
  )), []);
  const release = useCallback((id: string, quickFadeSeconds?: number) => {
    voices.current.get(id)?.stop?.(quickFadeSeconds);
    voices.current.delete(id);
    if (id !== 'preview') refresh();
  }, [refresh]);
  const releaseAll = useCallback(() => {
    for (const voice of voices.current.values()) voice.stop?.(0.03);
    voices.current.clear();
    refresh();
  }, [refresh]);
  const press = useCallback((id: string, midi: number) => {
    release(id, id === 'piano' || id === 'preview' ? 0.025 : undefined);
    const voice: Voice = { midi };
    voices.current.set(id, voice);
    if (id !== 'preview') refresh();
    const engine = AudioEngine.instance;
    const start = () => {
      if (voices.current.get(id) !== voice) return;
      const state = latest.current;
      const sample = state.patch.sampleAssetId ? engine.getBuffer(state.patch.sampleAssetId) : undefined;
      voice.stop = playLiveNote(engine.context, engine.masterInput, midi, state.velocity,
        { ...state.patch, volume: state.patch.volume * state.gain }, id === 'preview' ? .23 : 20, sample);
    };
    if (engine.context.state === 'running') start();
    else void engine.resume().then(start, () => release(id));
  }, [refresh, release]);

  useEffect(() => {
    if (!active) return;
    window.addEventListener('blur', releaseAll);
    return () => { window.removeEventListener('blur', releaseAll); releaseAll(); };
  }, [active, session, releaseAll]);
  return { press, release, releaseAll, pressed };
}
