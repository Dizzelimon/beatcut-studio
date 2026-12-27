import { create } from 'zustand';
import { playbackPlan, PlaybackCache } from '@audio/playbackCache';
import { validDevice, type Control, type DeviceOptions, type Opened, type Reading } from '@shared/player';
import { useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { useTransportStore } from '@store/useTransportStore';
import { toast } from '@store/useUIStore';
import { t } from '../i18n';

type Settings = DeviceOptions & { enabled:boolean; exact:boolean };
type State = {
  settings:Settings;
  effect:string | null;
  phase:'idle' | 'preparing' | 'playing' | 'paused';
  progress:number;
  streams:number;
  opened?:Opened;
  meter?:Reading;
  wet:number;
  error:string;
};
const key = 'beatcut.audio.player.v1';
function settings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (validDevice(saved)) return { driver:saved.driver,device:saved.device,buffer:saved.buffer,
      enabled:saved.enabled===true, exact:saved.exact===true };
  } catch { /* Start with Web Audio if storage is unavailable. */ }
  return { enabled:false, driver:'WASAPI', device:'', buffer:512, exact:false };
}
export const usePlayback = create<State>(()=>({
  settings:settings(), effect:null, phase:'idle', progress:0, streams:0, wet:1, error:'',
}));
const set = usePlayback.setState;
const state = usePlayback.getState;
const transport = useTransportStore.getState;
const cache = new PlaybackCache();

type Active = {
  id:string;
  cancel:AbortController;
  requested:number;
  revision:number;
  plan?:NonNullable<ReturnType<typeof playbackPlan>>;
  timer?:ReturnType<typeof setTimeout>;
  fallback:(beat:number)=>void;
};
let current: Active | undefined;

export function configurePlayer(change:Partial<Settings>, effect = state().effect) {
  closeNative();
  cache.clear();
  const next = {...state().settings,...change};
  if (!validDevice(next)) return;
  set({settings:next, effect, error:''});
  try { localStorage.setItem(key,JSON.stringify(next)); } catch { /* session only */ }
}

let visualizers = 0;
export function attachLiveVisualizer() {
  visualizers++;
  handOffToWeb();
  return () => { visualizers--; };
}

export function wantsLiveInput() {
  const s = useStage2Store.getState();
  return visualizers > 0 || s.jamOnly || s.beatMakerLive || s.jamRecording ||
    Object.values(s.padStates).some(v => v !== 'idle') || transport().metronomeEnabled;
}
export function nativeActive() { return !!current; }

export function closeNative(clearCache = false) {
  if (clearCache) cache.clear();
  const session = current;
  if (!session) return;
  current = undefined;
  session.cancel.abort();
  clearTimeout(session.timer);
  void window.bcut.player?.close(session.id).catch(()=>{});
  set({phase:'idle',progress:0,opened:undefined,meter:undefined,streams:0,wet:1});
  transport().setStatus('stopped');
}

function fail(session:Active, reason:unknown) {
  if (current !== session) return;
  const paused = state().phase === 'paused';
  const position = transport().positionBeat;
  closeNative();
  const detail = reason instanceof Error ? reason.message.slice(0,200) : String(reason);
  set({error:detail});
  toast.error(t('JUCE недоступен. Включён Web Audio.')+' '+detail);
  if (!paused) session.fallback(position);
}

export function handOffToWeb() {
  const session = current;
  if (!session) return;
  const playing = state().phase !== 'paused';
  const position = transport().positionBeat;
  closeNative(true);
  if (playing) {
    toast.info(t('Продолжаю в Web Audio, чтобы сразу слышать правки.'));
    session.fallback(position);
  }
}

export function controlNative(change:Control) {
  const session = current;
  if (!session || state().phase === 'preparing') return;
  if (change.op === 'wet') set({wet:change.value});
  if (change.op === 'param') {
    const opened = state().opened;
    if (opened) set({opened:{...opened,params:opened.params.map((p,i)=>
      i === change.index ? {...p,value:change.value} : p)}});
  }
  void window.bcut.player!.control(session.id,change).catch(e=>fail(session,e));
}

export function pauseNative() {
  if (!current) return;
  if (state().phase === 'preparing') { closeNative(); return; }
  set({phase:'paused'});
  transport().setStatus('paused');
  controlNative({op:'pause',paused:true});
}
export function seekNative(beat:number) {
  const session = current;
  if (!session) return;
  session.requested = beat;
  session.revision++;
  if (session.plan) controlNative({op:'seek',frame:session.plan.frame(beat)});
}

async function poll(session:Active) {
  if (current !== session || !session.plan) return;
  try {
    const revision = session.revision;
    const meter = await window.bcut.player!.control(session.id,{op:'status'});
    if (current !== session) return;
    if (revision === session.revision && state().phase === 'playing') {
      if (meter.ended) {
        closeNative();
        transport().setPosition(0);
        return;
      }
      transport().setPosition(meter.position / session.plan.framesPerBeat);
      set({meter});
    }
    session.timer = setTimeout(()=>void poll(session),state().phase==='paused' ? 200 : 40);
  } catch (e) { fail(session,e); }
}

// The regular transport remains the only clock for live instruments. Native
// playback owns the timeline exclusively from the start of preparation.
export async function playNative(beat:number, fallback:Active['fallback']) {
  if (current) {
    if (state().phase === 'paused') {
      controlNative({op:'pause',paused:false});
      set({phase:'playing'});
      transport().setStatus('playing');
    }
    return true;
  }
  const {settings, effect} = state();
  const api = window.bcut?.player;
  if (!settings.enabled || !api || wantsLiveInput()) return false;
  const project = useProjectStore.getState().project;
  if (!project.tracks.some(t=>t.clips.length)) return false;
  const session:Active = {id:crypto.randomUUID(), cancel:new AbortController(), requested:beat, revision:0, fallback};
  current = session;
  const signal = session.cancel.signal;
  set({phase:'preparing',progress:0,error:''});
  transport().setStatus('playing');
  try {
    const opened = await api.open(session.id,settings,!!effect);
    signal.throwIfAborted();
    const plan = playbackPlan(project,transport().loop,opened.rate,settings.exact);
    if (!plan) throw Error(t('Проверь длительность, слышимые дорожки и частоту устройства.'));
    session.plan = plan;
    set({opened,streams:plan.groups.length});
    await cache.send(project,plan,api,session.id,signal,progress=>set({progress}));
    signal.throwIfAborted();
    const revision = session.revision;
    const gain = () => useProjectStore.getState().project.masterVolume ?? 1;
    const initial = gain();
    await api.start(session.id,{frame:plan.frame(session.requested),gain:initial,a:plan.a,b:plan.b});
    signal.throwIfAborted();
    set({phase:'playing'});
    if (revision !== session.revision) seekNative(session.requested);
    if (initial !== gain()) controlNative({op:'gain',value:gain()});
    void poll(session);
  } catch (e) { fail(session,e); }
  return true;
}
