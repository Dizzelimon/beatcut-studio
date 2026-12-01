const WORKLET_CODE = `
class BeatCutProProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'drive', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'sidechainGain', defaultValue: 1, minValue: 0.05, maxValue: 1, automationRate: 'a-rate' }
    ];
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !output) return true;
    const drive = parameters.drive[0];
    const sc = parameters.sidechainGain;
    const k = 1 + drive * 8;
    const invNorm = drive > 0.01 ? 1 / Math.tanh(k) : 1;
    for (let ch = 0; ch < output.length; ch++) {
      const inp = input[ch] || input[0];
      const out = output[ch];
      if (!inp) continue;
      for (let i = 0; i < out.length; i++) {
        const g = sc.length > 1 ? sc[i] : sc[0];
        let s = inp[i] * g;
        if (drive > 0.01) s = Math.tanh(s * k) * invNorm;
        out[i] = s;
      }
    }
    return true;
  }
}
registerProcessor('beatcut-pro-processor', BeatCutProProcessor);
`;

const registeredContexts = new WeakSet<BaseAudioContext>();
const pendingContexts = new WeakMap<BaseAudioContext, Promise<boolean>>();

export async function ensureProWorkletLoaded(ctx: BaseAudioContext): Promise<boolean> {
  if (typeof AudioWorkletNode === 'undefined' || !ctx.audioWorklet) return false;
  if (registeredContexts.has(ctx)) return true;
  const existing = pendingContexts.get(ctx);
  if (existing) return existing;

  const task = (async () => {
    try {
      const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(url);
        registeredContexts.add(ctx);
        return true;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      return false;
    }
  })();

  pendingContexts.set(ctx, task);
  return task;
}

export function isProWorkletReady(ctx: BaseAudioContext): boolean {
  return registeredContexts.has(ctx);
}
