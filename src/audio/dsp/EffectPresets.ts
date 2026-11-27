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
  { id: 'echo_delay', name: 'Повтор-эхо', shortDesc: 'Ритмичный хвост повторов', color: '#7C5CFF', defaultIntensity: 0.45 },
  { id: 'sidechain_pump', name: 'Сайдчейн-кач', shortDesc: 'Пульсация громкости под бит', color: '#3DDC97', defaultIntensity: 0.7 },
  { id: 'phonk_drive', name: 'Мем-перегруз', shortDesc: 'Агрессивный драйв / фонк', color: '#FF4F5E', defaultIntensity: 0.55 },
  { id: 'underwater', name: 'Под водой', shortDesc: 'Приглушённый звук за стеной', color: '#38BDF8', defaultIntensity: 0.7 },
  { id: 'chorus_wide', name: 'Хор / Объём', shortDesc: 'Делает голос шире и плотнее', color: '#FF4FA3', defaultIntensity: 0.6 },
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

function makeReverbImpulse(ctx: BaseAudioContext, durationSec = 2.4, decay = 2.8): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * durationSec);
  const impulse = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, decay);
      const noise = Math.random() * 2 - 1;
      lp = lp * 0.62 + noise * 0.38;
      data[i] = lp * env;
    }
  }
  return impulse;
}

function createDryWetProcessor(
  ctx: BaseAudioContext,
  wireWet: (wetInput: GainNode, wetOutput: GainNode) => {
    onIntensity?: (v: number) => void;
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

function makeEchoDelay(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  return createDryWetProcessor(ctx, (wetIn, wetOut) => {
    const delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.28;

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
      onDispose: () => {
        delay.disconnect();
        fb.disconnect();
        damp.disconnect();
      },
    };
  });
}

function makeSidechainPump(ctx: BaseAudioContext, _fx: TrackEffect): EffectProcessor {
  const input = ctx.createGain();
  const duck = ctx.createGain();
  const output = ctx.createGain();

  const lfo = ctx.createOscillator();
  lfo.type = 'sawtooth';
  lfo.frequency.value = 2.0;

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
    const delay = ctx.createDelay(0.1);
    delay.delayTime.value = 0.02;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 1.6;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.004;

    lfo.connect(lfoGain);
    lfoGain.connect(delay.delayTime);
    wetIn.connect(delay);
    delay.connect(wetOut);
    lfo.start(0);

    return {
      onIntensity: (v) => setParam(ctx, lfoGain.gain, 0.001 + v * 0.006),
      onDispose: () => {
        try {
          lfo.stop();
        } catch {
          /* ignore */
        }
        lfo.disconnect();
        lfoGain.disconnect();
        delay.disconnect();
      },
    };
  });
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
}
