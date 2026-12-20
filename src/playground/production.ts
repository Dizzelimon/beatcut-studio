import type { ComposedSong } from '@audio/autocomposer/types';
import { barWidth } from '@audio/autocomposer/types';
import { clamp, createId } from '@shared/defaults';
import { visualPreset, type VisualAspect, type VisualizerKeyframe } from '@shared/visualizer';
import type { Project } from '@shared/types/project';

// Pick the first loud section rather than a sparse intro for a short mix check.
export function focusRange(song: ComposedSong) {
  const peak = song.sections.reduce((best, s) => (s.energy > best.energy ? s : best));
  const width = barWidth(song.config.timeSignature);
  return { beat: peak.startBar * width, beats: Math.min(12, width * peak.bars) };
}

export function productionScene(song: ComposedSong, generated: Project, aspect: VisualAspect, title?: string) {
  const genre = song.config.genre;
  const scene = visualPreset(
    /phonk|memphis/.test(genre)
      ? 'phonk'
      : /lofi|lo_fi|chill|jazz/.test(genre)
        ? 'lofi'
        : /ambient|cinematic|trance/.test(genre)
          ? 'aurora'
          : /trap|drill|synthwave/.test(genre)
            ? 'street'
            : 'orbit',
  );
  const bass = generated.tracks.find((t) => t.clips.length && t.routing?.busGroup === 'bass');
  const kick = generated.tracks.find((t) => t.clips.length && /бочк|kick/i.test(t.name));
  scene.aspect = aspect;
  scene.fxFlash = 0;
  scene.fxRgbSplit = 0;
  scene.fxScanlines = Math.min(scene.fxScanlines ?? 0, 0.08);
  scene.fxBassZoom = Math.min(scene.fxBassZoom ?? 0, 0.055);
  scene.fxShake = Math.min(scene.fxShake ?? 0, 0.14);
  const heading = title?.trim().slice(0, 40);
  if (heading) scene.title = heading;
  for (const layer of scene.layers) {
    if (aspect === '9:16' && layer.type === 'bars') {
      layer.scale = 0.98;
      layer.count = 42;
      layer.glow = 8;
      layer.sensitivity = 1.05;
    }
    if (layer.type === 'text' && heading) {
      layer.glow = 5;
      layer.audioScale = 0.04;
      layer.textGlitch = false;
      layer.text = heading;
      layer.letterSpacing = 2;
      layer.scale = Math.min(layer.scale, (aspect === '9:16' ? 10 : 14) / heading.length);
    }
    if (layer.type === 'pulse' || layer.type === 'shockwave') layer.sourceTrackId = kick?.id ?? bass?.id;
    if (layer.type === 'bars' || layer.type === 'ring') layer.sourceTrackId = bass?.id;
  }
  const barSeconds = (barWidth(song.config.timeSignature) * 60) / song.resolvedBpm;
  const frames: VisualizerKeyframe[] = [];
  const frame = (timeSec: number, energy: number, punch = false) => {
    const amount = clamp(energy, 0, 1);
    frames.push({
      id: createId('key'),
      timeSec,
      zoom: 1 + amount * 0.065 + (punch ? 0.085 : 0),
      rotation: 0,
      bloom: amount * 0.13 + (punch ? 0.08 : 0),
      glitch: punch && /phonk|dubstep|drill/.test(genre) ? 0.12 : 0,
      shake: punch ? 0.09 : 0,
      easing: 'easeInOut',
    });
  };
  for (const s of song.sections) {
    const start = s.startBar * barSeconds,
      end = (s.startBar + s.bars) * barSeconds;
    const hit = ['drop', 'second_drop', 'climax'].includes(s.type);
    frame(start, s.energy, hit);
    if (hit) frame(start + barSeconds * 0.25, s.energy);
    frame(end - barSeconds * 0.125, s.type === 'outro' ? 0 : s.energy);
  }
  scene.keyframes = frames;
  return scene;
}
