import { ARRANGEMENT_SECTIONS, renderArrangementLoop, type ArrangementLayer, type LoopVariation, type RecordedArrangement } from './RecordedSounds';

export interface ArrangementPart {
  layer: ArrangementLayer;
  variation: LoopVariation;
}

export function partId({ layer, variation }: ArrangementPart): string {
  return `${layer}:${variation}`;
}

export async function renderArrangementPreview(kit: RecordedArrangement): Promise<AudioBuffer> {
  const chunks = new Map<string, AudioBuffer>();
  const seconds = 480 / kit.preset.bpm;
  const total = ARRANGEMENT_SECTIONS.reduce((sum, section) => sum + section.repeats * seconds, 0);
  const sampleRate = 44_100;
  const context = new OfflineAudioContext(2, Math.ceil(total * sampleRate), sampleRate);
  const master = context.createGain();
  master.gain.value = 0.75;
  master.connect(context.destination);
  let start = 0;
  for (const { parts, repeats } of ARRANGEMENT_SECTIONS) {
    for (const part of parts) {
      const key = partId(part);
      if (!chunks.has(key)) {
        chunks.set(key, await renderArrangementLoop(kit, part.layer, part.variation, kit.preset.bpm, 4));
      }
      for (let repeat = 0; repeat < repeats; repeat++) {
        const node = context.createBufferSource();
        node.buffer = chunks.get(key)!;
        node.connect(master);
        node.start(start + repeat * seconds);
      }
    }
    start += repeats * seconds;
  }
  return context.startRendering();
}
