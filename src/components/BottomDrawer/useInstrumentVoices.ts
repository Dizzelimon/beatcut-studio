import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { playLiveNote, sampleVoice } from '@audio/InstrumentEngine';
import type { InstrumentPatch } from '@shared/types/instrument';

import {prepareProgram} from '@audio/dsp/ProgramNode';
import { prepareQuad } from '@audio/QuadEngine';
import { useProjectStore } from '@store/useProjectStore';
import { toast } from '@store/useUIStore';
interface Voice { midi: number; stop?: ReturnType<typeof playLiveNote> }
export function useInstrumentVoices(patch: InstrumentPatch, velocity: number, gain: number, active: boolean, session: number) {
  const latest = useRef({ patch, velocity, gain });
  latest.current = { patch, velocity, gain };
  const voices = useRef(new Map<string, Voice>());
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());

  const refresh = useCallback(() => setPressed(new Set(
    [...voices.current].filter(([id]) => id !== 'preview').map(([, voice]) => voice.midi),
  )), []);
  const release = useCallback((id: string) => {
    voices.current.get(id)?.stop?.();
    voices.current.delete(id);
    if (id !== 'preview') refresh();
  }, [refresh]);
  const releaseAll = useCallback(() => {
    for (const voice of voices.current.values()) voice.stop?.();
    voices.current.clear();
    refresh();
  }, [refresh]);
  const press = useCallback((id: string, midi: number, midiVelocity?: number) => {
    const mode=latest.current.patch.quad?.mode;
    const held=id==='preview'?undefined:Array.from(voices.current.entries()).filter(([k])=>k!=='preview').at(-1)?.[1];
    if(mode==='legato' && held?.stop?.retune && id!=='preview' && !voices.current.has(id)){
      held.stop.retune(midi);
      voices.current.clear();
      voices.current.set(id,{midi,stop:held.stop});
      refresh();return;
    }
    if(mode==='mono'||mode==='legato')releaseAll();
    release(id);
    const voice: Voice = { midi };
    voices.current.set(id, voice);
    if (id !== 'preview') refresh();
    const engine = AudioEngine.instance;
    const start = () => {
      if (voices.current.get(id) !== voice) return;
      const state = latest.current;
      const sample = state.patch.sampleAssetId ? engine.getBuffer(state.patch.sampleAssetId) : undefined;
      const strength = midiVelocity ?? state.velocity;
      const resolved = sampleVoice(state.patch, { midi, velocity: strength }, sample, id => engine.getBuffer(id));
      voice.stop = playLiveNote(engine.context, engine.masterInput, midi, strength,
        { ...resolved.patch, volume: state.patch.volume * state.gain }, id === 'preview' ? .23 : 20, resolved.sample,useProjectStore.getState().project.bpm,mode==="mono"?held?.midi:undefined);
    };
    if(latest.current.patch.program)void engine.resume().then(()=>prepareProgram(engine.context)).then(start).catch(e=>{release(id);toast.error(String(e));});
    else if(latest.current.patch.quad) void engine.resume().then(()=>prepareQuad(engine.context)).then(start).catch(e=>{release(id);toast.error(String(e));});
    else if (engine.context.state === 'running') start();
    else void engine.resume().then(start, () => release(id));
  }, [refresh, release, releaseAll]);

  useEffect(()=>{
    if (patch.program||patch.quad) for(const key of voices.current.values())key.stop?.adjust?.(patch);
  },[patch]);
  useEffect(() => {
    if (!active) return;
    window.addEventListener('blur', releaseAll);
    return () => { window.removeEventListener('blur', releaseAll); releaseAll(); };
  }, [active, session, releaseAll]);
  return { press, release, releaseAll, pressed };
}
