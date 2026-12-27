import { zoomAt } from '../shared/videoMotion';
import type { Project } from '@shared/types/project';
import type { VideoExportSegment } from '@shared/types/ipc';
export function videoSegments(project: Project, from = 0, duration = Infinity): VideoExportSegment[] {
  const seconds = 60 / project.bpm;
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  const parts: VideoExportSegment[] = [];
  for (const t of project.tracks) {
    if (t.muted) continue;
    for (const c of t.clips) {
      const a = assets.get(c.assetId);
      if (!a?.originalPath || a.sourceKind !== 'video' || c.video?.enabled === false) continue;
      const start = c.startBeat * seconds;
      const left = Math.max(from, start),
        right = Math.min(from + duration, start + c.durationBeats * seconds);
      if (right - left < 0.001) continue;
      parts.push({
        filePath: a.originalPath,
        startSeconds: left - from,
        durationSeconds: right - left,
        offsetSeconds: c.offsetSeconds + (left - start) * c.playbackRate,
        playbackRate: c.playbackRate,
        filter: c.video?.filter ?? 'none',
        fit: c.video?.fit ?? 'contain',
        opacity: c.video?.opacity ?? 1,
        zoom: zoomAt(c.video, (left - start) / (c.durationBeats * seconds)),
        ...(c.video?.endZoom != null ? {
          endZoom: zoomAt(c.video, (right - start) / (c.durationBeats * seconds)),
        } : {}),
        ...(c.video?.pulseToBeat ? { pulseSeconds: seconds, phaseSeconds: left } : {}),
      });
    }
  }
  return parts;
}
