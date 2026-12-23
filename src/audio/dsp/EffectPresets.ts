import { clamp } from '@shared/defaults';
import type { TrackEffect } from '@shared/types/project';
import { registerEffectPreset, type EffectProcessor } from './EffectChainPlaceholder';

export interface EffectPresetMeta {
  id: string;
  name: string;
  shortDesc: string;
  color: string;
  defaultIntensity: number;
}

export const EFFECT_PRESETS: EffectPresetMeta[] = [
  { id: 'bass_boost', name: 'Басс-буст', shortDesc: 'Жирный качающий низ', color: '#FF7A3D', defaultIntensity: 0.65 },
  { id: 'reverb_hall', name: 'Эхо стадиона', shortDesc: 'Объём и реверб (Slowed vibe)', color: '#3D9BFF', defaultIntensity: 0.55 },
  { id: 'telephone', name: 'Из телефона', shortDesc: 'Эффект рации / старого радио', color: '#FFC93D', defaultIntensity: 0.8 },
  { id: 'echo_delay', name: 'Повтор-эхо', shortDesc: 'Ритмичный хвост повторов в темпе трека', color: '#7C5CFF', defaultIntensity: 0.45 },
  { id: 'sidechain_pump', name: 'Сайдчейн-кач', shortDesc: 'Пульсация громкости под бит (BPM)', color: '#3DDC97', defaultIntensity: 0.7 },
  { id: 'phonk_drive', name: 'Насыщение', shortDesc: 'Агрессивный драйв / фонк', color: '#FF4F5E', defaultIntensity: 0.55 },
  { id: 'underwater', name: 'Под водой', shortDesc: 'Приглушённый звук за стеной', color: '#38BDF8', defaultIntensity: 0.7 },
  { id: 'chorus_wide', name: 'Хор / Объём', shortDesc: 'Стерео-ширина и плотность голоса', color: '#FF4FA3', defaultIntensity: 0.6 },
  { id: 'vocal_bright', name: 'Яркий вокал', shortDesc: 'Чёткость и воздух для голоса', color: '#F472B6', defaultIntensity: 0.65 },
  { id: 'lofi_vinyl', name: 'Лоу-фай / Винил', shortDesc: 'Тёплое винтажное звучание', color: '#FBBF24', defaultIntensity: 0.6 },
  { id: 'ping_pong', name: 'Ping Pong', shortDesc: 'Эхо поочерёдно слева и справа', color: '#58C3AC', defaultIntensity: 0.48 },
  { id: 'tape_echo', name: 'Tape Delay', shortDesc: 'Ленточное эхо с модуляцией и насыщением', color: '#58C3AC', defaultIntensity: 0.48 },
  { id: 'haas', name: 'Haas', shortDesc: 'Микрозадержка правого канала', color: '#58C3AC', defaultIntensity: 0.48 },
  { id: 'phaser', name: 'Phaser', shortDesc: 'Шесть фазовых фильтров с LFO', color: '#58C3AC', defaultIntensity: 0.48 },
  { id: 'flanger', name: 'Flanger', shortDesc: 'Модулируемая задержка с обратной связью', color: '#58C3AC', defaultIntensity: 0.48 },
  { id: 'reverse_hall', name: 'Reverse Reverb', shortDesc: 'Нарастающий хвост свёрточного ревербератора', color: '#58C3AC', defaultIntensity: 0.48 },
  { id: 'split_drive', name: 'Split Drive', shortDesc: 'Перегруз верхней полосы выше 130 Гц', color: '#58C3AC', defaultIntensity: 0.48 },
];

function isOffline(ctx: BaseAudioContext): boolean {
  return typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
}

function setParam(ctx: BaseAudioContext, param: AudioParam, value: number): void {
  if (isOffline(ctx)) {
    param.value = value;
  } else {
    param.setTargetAtTime(value, ctx.currentTime, 0.015);
  }
}

function makeDistortionCurve(amount: number): NonNullable<WaveShaperNode['curve']> {
  const n = 2048;
  const curve = new Float32Array(n);
  const k = Math.max(1, amount);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve as NonNullable<WaveShaperNode['curve']>;
}

const impulseChannelCache = new Map<string, [Float32Array, Float32Array]>();

function makeReverbImpulse(ctx: BaseAudioContext, durationSec = 2.4, decay = 2.8): AudioBuffer {
  const sr = ctx.sampleRate;
  const key = `${sr}:${durationSec}:${decay}`;
  let channels = impulseChannelCache.get(key);
  const len = Math.floor(sr * durationSec);

  if (!channels) {
    const ch0 = new Float32Array(len);
    const ch1 = new Float32Array(len);
    for (const data of [ch0, ch1]) {
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const noise = Math.random() * 2 - 1;
        lp = lp * 0.62 + noise * 0.38;
        data[i] = lp * env;
      }
    }
    channels = [ch0, ch1];
    impulseChannelCache.set(key, channels);
  }

  const impulse = ctx.createBuffer(2, len, sr);
  impulse.copyToChannel(channels[0] as Float32Array<ArrayBuffer>, 0);
  impulse.copyToChannel(channels[1] as Float32Array<ArrayBuffer>, 1);
  return impulse;
}

function createDryWetProcessor(
  ctx: BaseAudioContext,
  wireWet: (wetInput: GainNode, wetOutput: GainNode) => {
    onIntensity?: (v: number) => void;
    onBpm?: (bpm: number) => void;
    onDispose?: () => void;
  },
  options?: { wetOnlyMix?: boolean },
): EffectProcessor {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wetIn = ctx.createGain();
  const wetOut = ctx.createGain();

  input.connect(dry);
  dry.connect(output);
  input.connect(wetIn);
  wetOut.connect(output);

  const hooks = wireWet(wetIn, wetOut);
  let intensity = 0.5;
  let bypassed = false;

  const applyMix = (): void => {
    const v = bypassed ? 0 : intensity;
    if (options?.wetOnlyMix) {
      setParam(ctx, dry.gain, 1 - v);
      setParam(ctx, wetOut.gain, v);
    } else {
      setParam(ctx, dry.gain, 1 - v * 0.45);
      setParam(ctx, wetOut.gain, v);
    }
    hooks.onIntensity?.(v);
  };

  applyMix();

  return {
    input,
    output,
    setIntensity(v: number) {
      intensity = clamp(v, 0, 1);
      applyMix();
    },
    setBypassed(b: boolean) {
      bypassed = b;
      applyMix();
    },
    setBpm(bpm: number) {
      hooks.onBpm?.(bpm);
    },
    dispose() {
      hooks.onDispose?.();
      input.disconnect();
      dry.disconnect();
      wetIn.disconnect();
      wetOut.disconnect();
      output.disconnect();
    },
  };
}

function makeBassBoost(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(
    ctx,
    (wetIn, wetOut) => {
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'lowshelf';
      shelf.frequency.value = 105;
      shelf.gain.value = 14;

      const subSat = ctx.createWaveShaper();
      subSat.curve = makeDistortionCurve(2.2);

      const trim = ctx.createGain();
      trim.gain.value = 0.85;

      wetIn.connect(shelf);
      shelf.connect(subSat);
      subSat.connect(trim);
      trim.connect(wetOut);

      return {
        onIntensity: (v) => setParam(ctx, shelf.gain, v * 16),
        onDispose: () => {
          shelf.disconnect();
          subSat.disconnect();
          trim.disconnect();
        },
      };
    },
    { wetOnlyMix: true },
  );
}

function makeReverbHall(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(ctx, (wetIn, wetOut) => {
    const conv = ctx.createConvolver();
    conv.buffer = makeReverbImpulse(ctx, 2.6, 2.5);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 160;

    wetIn.connect(hp);
    hp.connect(conv);
    conv.connect(wetOut);

    return {
      onDispose: () => {
        hp.disconnect();
        conv.disconnect();
      },
    };
  });
}

function makeTelephone(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(
    ctx,
    (wetIn, wetOut) => {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 460;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      lp.Q.value = 2.2;

      const grit = ctx.createWaveShaper();
      grit.curve = makeDistortionCurve(3.5);

      const makeup = ctx.createGain();
      makeup.gain.value = 1.25;

      wetIn.connect(hp);
      hp.connect(lp);
      lp.connect(grit);
      grit.connect(makeup);
      makeup.connect(wetOut);

      return {
        onDispose: () => {
          hp.disconnect();
          lp.disconnect();
          grit.disconnect();
          makeup.disconnect();
        },
      };
    },
    { wetOnlyMix: true },
  );
}

function makeEchoDelay(ctx: BaseAudioContext, _fx: TrackEffect, initialBpm: number): EffectProcessor {
  return createDryWetProcessor(ctx, (wetIn, wetOut) => {
    const delay = ctx.createDelay(1.5);
    delay.delayTime.value = clamp((60 / initialBpm) * 0.75, 0.08, 1.45); // dotted 1/8th

    const fb = ctx.createGain();
    fb.gain.value = 0.42;

    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 3200;

    wetIn.connect(delay);
    delay.connect(damp);
    damp.connect(fb);
    fb.connect(delay);
    damp.connect(wetOut);

    return {
      onIntensity: (v) => setParam(ctx, fb.gain, 0.2 + v * 0.52),
      onBpm: (bpm) => setParam(ctx, delay.delayTime, clamp((60 / bpm) * 0.75, 0.08, 1.45)),
      onDispose: () => {
        delay.disconnect();
        fb.disconnect();
        damp.disconnect();
      },
    };
  });
}

function makeSidechainPump(ctx: BaseAudioContext, _fx: TrackEffect, initialBpm: number): EffectProcessor {
  const input = ctx.createGain();
  const duck = ctx.createGain();
  const output = ctx.createGain();

  const lfo = ctx.createOscillator();
  lfo.type = 'sawtooth';
  lfo.frequency.value = clamp(initialBpm / 60, 0.5, 6);

  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.35;

  lfo.connect(lfoDepth);
  lfoDepth.connect(duck.gain);
  input.connect(duck);
  duck.connect(output);
  lfo.start(0);

  let intensity = 0.7;
  let bypassed = false;

  const update = (): void => {
    const depth = bypassed ? 0 : intensity * 0.85;
    setParam(ctx, duck.gain, 1 - depth * 0.5);
    setParam(ctx, lfoDepth.gain, depth * 0.5);
  };
  update();

  return {
    input,
    output,
    setIntensity(v) {
      intensity = clamp(v, 0, 1);
      update();
    },
    setBypassed(b) {
      bypassed = b;
      update();
    },
    setBpm(bpm) {
      setParam(ctx, lfo.frequency, clamp(bpm / 60, 0.5, 6));
    },
    dispose() {
      try {
        lfo.stop();
      } catch {
        /* уже остановлен */
      }
      lfo.disconnect();
      lfoDepth.disconnect();
      input.disconnect();
      duck.disconnect();
      output.disconnect();
    },
  };
}

function makePhonkDrive(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(
    ctx,
    (wetIn, wetOut) => {
      const pre = ctx.createGain();
      pre.gain.value = 3.5;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(8);
      shaper.oversample = '2x';

      const post = ctx.createGain();
      post.gain.value = 0.55;

      wetIn.connect(pre);
      pre.connect(shaper);
      shaper.connect(post);
      post.connect(wetOut);

      return {
        onIntensity: (v) => setParam(ctx, pre.gain, 1.5 + v * 7),
        onDispose: () => {
          pre.disconnect();
          shaper.disconnect();
          post.disconnect();
        },
      };
    },
    { wetOnlyMix: true },
  );
}

function makeUnderwater(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(
    ctx,
    (wetIn, wetOut) => {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      lp.Q.value = 3.2;

      wetIn.connect(lp);
      lp.connect(wetOut);

      return {
        onIntensity: (v) => setParam(ctx, lp.frequency, 1600 - v * 1300),
        onDispose: () => lp.disconnect(),
      };
    },
    { wetOnlyMix: true },
  );
}

function makeChorusWide(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(ctx, (wetIn, wetOut) => {
    const delayL = ctx.createDelay(0.1);
    delayL.delayTime.value = 0.017;
    const delayR = ctx.createDelay(0.1);
    delayR.delayTime.value = 0.024;

    const panL = ctx.createStereoPanner();
    panL.pan.value = -0.85;
    const panR = ctx.createStereoPanner();
    panR.pan.value = 0.85;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 1.35;

    const lfoGainL = ctx.createGain();
    lfoGainL.gain.value = 0.004;
    const lfoGainR = ctx.createGain();
    lfoGainR.gain.value = -0.004;

    lfo.connect(lfoGainL);
    lfo.connect(lfoGainR);
    lfoGainL.connect(delayL.delayTime);
    lfoGainR.connect(delayR.delayTime);

    wetIn.connect(delayL);
    wetIn.connect(delayR);
    delayL.connect(panL);
    delayR.connect(panR);
    panL.connect(wetOut);
    panR.connect(wetOut);
    lfo.start(0);

    return {
      onIntensity: (v) => {
        setParam(ctx, lfoGainL.gain, 0.001 + v * 0.0055);
        setParam(ctx, lfoGainR.gain, -(0.001 + v * 0.0055));
      },
      onDispose: () => {
        try {
          lfo.stop();
        } catch {
          /* ignore */
        }
        lfo.disconnect();
        lfoGainL.disconnect();
        lfoGainR.disconnect();
        delayL.disconnect();
        delayR.disconnect();
        panL.disconnect();
        panR.disconnect();
      },
    };
  });
}

function makeVocalBright(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(
    ctx,
    (wetIn, wetOut) => {
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 110;

      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 3400;
      presence.Q.value = 1.1;
      presence.gain.value = 5.5;

      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 9000;
      air.gain.value = 4.5;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.006;
      comp.release.value = 0.12;

      const makeup = ctx.createGain();
      makeup.gain.value = 1.25;

      wetIn.connect(hpf).connect(presence).connect(air).connect(comp).connect(makeup).connect(wetOut);

      return {
        onIntensity: (v) => {
          setParam(ctx, presence.gain, v * 7.5);
          setParam(ctx, air.gain, v * 6.5);
        },
        onDispose: () => {
          hpf.disconnect();
          presence.disconnect();
          air.disconnect();
          comp.disconnect();
          makeup.disconnect();
        },
      };
    },
    { wetOnlyMix: true },
  );
}

function makeLofiVinyl(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(
    ctx,
    (wetIn, wetOut) => {
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 150;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3900;
      lp.Q.value = 0.9;

      const sat = ctx.createWaveShaper();
      sat.curve = makeDistortionCurve(2.8);

      wetIn.connect(hpf).connect(sat).connect(lp).connect(wetOut);

      return {
        onIntensity: (v) => setParam(ctx, lp.frequency, 7000 - v * 4600),
        onDispose: () => {
          hpf.disconnect();
          sat.disconnect();
          lp.disconnect();
        },
      };
    },
    { wetOnlyMix: true },
  );
}

function pingPong(ctx: BaseAudioContext, _fx: TrackEffect, bpm:number) {
  return createDryWetProcessor(ctx,(input,out)=>{
    const mono=ctx.createGain(), left=ctx.createDelay(1.5), right=ctx.createDelay(1.5);
    mono.channelCountMode='explicit'; mono.channelCount=1;
    const merge=ctx.createChannelMerger(2),fb=ctx.createGain(),damp=ctx.createBiquadFilter();
    damp.frequency.value=4700;
    input.connect(mono).connect(left);
    left.connect(merge,0,0); left.connect(right);
    right.connect(merge,0,1); right.connect(damp).connect(fb).connect(left);
    merge.connect(out);
    const setTime=(tempo:number)=>{
      for(const tap of [left,right]) setParam(ctx,tap.delayTime,30/clamp(tempo,60,200));
    };
    setTime(bpm);
    return {onBpm:setTime,onIntensity:v=>setParam(ctx,fb.gain,.15+.46*v),
      onDispose:()=>[mono,left,right,merge,fb,damp].forEach(n=>n.disconnect())};
  });
}
function tapeEcho(ctx: BaseAudioContext,_fx:TrackEffect,bpm:number) {
  return createDryWetProcessor(ctx,(input,out)=>{
    const delay=ctx.createDelay(1.5),feedback=ctx.createGain(),tone=ctx.createBiquadFilter();
    const lfo=ctx.createOscillator(),depth=ctx.createGain(),sat=ctx.createWaveShaper();
    const curve=new Float32Array(2049);
    for(let i=0;i<curve.length;i++)curve[i]=.67*Math.tanh(1.5*(i/1024-1));
    sat.curve=curve;sat.oversample='2x';
    tone.frequency.value=3100; tone.Q.value=-3;
    lfo.frequency.value=.63;depth.gain.value=.0018;
    lfo.connect(depth).connect(delay.delayTime);lfo.start();
    input.connect(delay).connect(tone).connect(sat).connect(out);
    sat.connect(feedback).connect(delay);
    const setTime=(tempo:number)=>setParam(ctx,delay.delayTime,45/clamp(tempo,60,200));
    setTime(bpm);
    return {onBpm:setTime,onIntensity:v=>setParam(ctx,feedback.gain,.24+.46*v),
      onDispose:()=>{lfo.stop();[delay,feedback,tone,lfo,depth,sat].forEach(n=>n.disconnect());}};
  });
}
function haas(ctx:BaseAudioContext){
  return createDryWetProcessor(ctx,(input,out)=>{
    const splitter=ctx.createChannelSplitter(2),join=ctx.createChannelMerger(2),delay=ctx.createDelay(.04);
    input.channelCountMode='explicit';input.channelCount=2;
    input.connect(splitter);splitter.connect(join,0,0);
    splitter.connect(delay,1,0);delay.connect(join,0,1);join.connect(out);
    return {onIntensity:v=>setParam(ctx,delay.delayTime,.004+.021*v),
      onDispose:()=>[splitter,join,delay].forEach(n=>n.disconnect())};
  },{wetOnlyMix:true});
}
function swept(ctx:BaseAudioContext,fx:TrackEffect){
  return createDryWetProcessor(ctx,(input,out)=>{
    const lfo=ctx.createOscillator(),depth=ctx.createGain(),nodes:AudioNode[]=[lfo,depth];
    lfo.connect(depth);lfo.start();
    if(fx.presetId==='phaser'){
      let tail:AudioNode=input;
      depth.gain.value=1450;
      for(const f of [320,480,750,1130,1700,2600]){
        const ap=ctx.createBiquadFilter();
        ap.type='allpass';ap.frequency.value=f;ap.Q.value=.7;
        depth.connect(ap.detune);tail.connect(ap);tail=ap;nodes.push(ap);
      }
      tail.connect(out);
    }else{
      const delay=ctx.createDelay(.016),fb=ctx.createGain();
      delay.delayTime.value=.0032;depth.gain.value=.0026;fb.gain.value=.42;
      depth.connect(delay.delayTime);input.connect(delay).connect(out);delay.connect(fb).connect(delay);
      nodes.push(delay,fb);
    }
    return {onIntensity:v=>setParam(ctx,lfo.frequency,.09+.48*v),
      onDispose:()=>{lfo.stop();nodes.forEach(n=>n.disconnect());}};
  });
}
function reverseHall(ctx:BaseAudioContext){
  return createDryWetProcessor(ctx,(input,out)=>{
    const conv=ctx.createConvolver(),ir=makeReverbImpulse(ctx,1.3,1.9);
    for(let i=0;i<ir.numberOfChannels;i++)ir.getChannelData(i).reverse();
    conv.buffer=ir;input.connect(conv).connect(out);
    return {onDispose:()=>conv.disconnect()};
  });
}
function splitDrive(ctx:BaseAudioContext){
  // Add only the nonlinear residual. The original waveform stays phase aligned
  // at all mix values, including frequencies below the crossover.
  return createDryWetProcessor(ctx,(input,out)=>{
    const nodes:AudioNode[]=[];
    input.connect(out);
    let tail:AudioNode=input;
    for(let i=0;i<2;i++){
      const f=ctx.createBiquadFilter();f.type='highpass';f.frequency.value=130;
      f.Q.value=-3.0103;tail.connect(f);nodes.push(f);tail=f;
    }
    const shaper=ctx.createWaveShaper(),curve=new Float32Array(4097);
    for(let i=0;i<curve.length;i++){
      const x=i/2048-1;
      curve[i]=.42*Math.tanh(6*x)-x;
    }
    shaper.curve=curve;shaper.oversample='4x';
    tail.connect(shaper).connect(out);nodes.push(shaper);
    return {onDispose:()=>nodes.forEach(n=>n.disconnect())};
  },{wetOnlyMix:true});
}

let registered = false;

export function registerAllEffectPresets(): void {
  if (registered) return;
  registered = true;
  registerEffectPreset('split_drive', splitDrive);
  registerEffectPreset('reverse_hall', reverseHall);
  registerEffectPreset('flanger', swept);
  registerEffectPreset('phaser', swept);
  registerEffectPreset('haas', haas);
  registerEffectPreset('tape_echo', tapeEcho);
  registerEffectPreset('ping_pong', pingPong);
  registerEffectPreset('bass_boost', makeBassBoost);
  registerEffectPreset('reverb_hall', makeReverbHall);
  registerEffectPreset('telephone', makeTelephone);
  registerEffectPreset('echo_delay', makeEchoDelay);
  registerEffectPreset('sidechain_pump', makeSidechainPump);
  registerEffectPreset('phonk_drive', makePhonkDrive);
  registerEffectPreset('underwater', makeUnderwater);
  registerEffectPreset('chorus_wide', makeChorusWide);
  registerEffectPreset('vocal_bright', makeVocalBright);
  registerEffectPreset('lofi_vinyl', makeLofiVinyl);
}
