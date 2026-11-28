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

let registered = false;

export function registerAllEffectPresets(): void {
  if (registered) return;
  registered = true;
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
