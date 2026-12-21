import { detectSampleRoot } from '@audio/SamplePitch';
import { detectBpmFromBuffer, detectKeyFromBuffer } from '@audio/dsp/AudioAnalyzer';
import { midiToNoteName } from '@audio/dsp/MusicTheory';
import { spectrum } from './dsp/MixAnalysis';

export type SampleProfile = { duration: number; key: string; bpm: number | null; bands: number[] };

export function sampleProfile(b: AudioBuffer): SampleProfile {
  const root = b.duration < 1.6 ? detectSampleRoot(b) : null;
  const key =
    root !== null
      ? midiToNoteName(Math.round(root))
      : b.duration >= 1.6
        ? (detectKeyFromBuffer(b)?.label ?? '')
        : '';
  const bpm = detectBpmFromBuffer(b);
  const bands = Object.values(spectrum(b.getChannelData(0), b.sampleRate, 8).bands);
  return { duration: b.duration, key, bpm, bands };
}

export function distance(a: SampleProfile, b: SampleProfile) {
  const tempo = a.bpm && b.bpm ? Math.abs(a.bpm - b.bpm) / 140 : 0;
  return (
    Math.abs(Math.log((a.duration + 0.12) / (b.duration + 0.12))) * 0.21 +
    tempo +
    a.bands.reduce((n, x, i) => n + Math.abs(x - b.bands[i]), 0)
  );
}
