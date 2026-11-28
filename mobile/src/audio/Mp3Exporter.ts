import { Mp3Encoder } from '@breezystack/lamejs';

export function encodeMp3(buffer: AudioBuffer): Uint8Array {
  const encoder = new Mp3Encoder(buffer.numberOfChannels, buffer.sampleRate, 320);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
  const frameSize = 1152;
  const frames = channels.map(() => new Int16Array(frameSize));
  const chunks: Uint8Array[] = [];
  for (let start = 0; start < buffer.length; start += frameSize) {
    const count = Math.min(frameSize, buffer.length - start);
    for (let channel = 0; channel < channels.length; channel++) {
      for (let index = 0; index < count; index++) {
        frames[channel][index] = Math.max(-32768, Math.min(32767, Math.round(channels[channel][start + index] * 32768)));
      }
    }
    chunks.push(encoder.encodeBuffer(frames[0].subarray(0, count), frames[1]?.subarray(0, count)));
  }
  chunks.push(encoder.flush());
  const output = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}
