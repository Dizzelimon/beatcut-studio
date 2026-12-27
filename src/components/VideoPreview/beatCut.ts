import { detectBeatCutPointsSeconds } from '@audio/dsp/SmartStudioTools';
import { AudioEngine } from '@audio/AudioEngine';
import { useProjectStore, findClipInProject } from '@store/useProjectStore';
import { toast } from '@store/useUIStore';
import type { AudioClip, VideoFilterPreset } from '@shared/types/project';

export function runAutoBeatCut(clipId: string) {
  const store = useProjectStore.getState();
  const curProject = store.project;
  const found = findClipInProject(curProject, clipId);
  if (!found || found.track.locked || found.track.muted) return;
  const targetVideo = found.clip;
  const byId = new Map(curProject.assets.map((a) => [a.id, a]));
  // Find best audio clip for beat detection (prefer non-video music track, fallback to video's own audio)
  let beatClip: AudioClip | null = null;
  for (const tr of curProject.tracks) {
    if (tr.muted) continue;
    for (const c of tr.clips) {
      const a = byId.get(c.assetId);
      if (
        a &&
        a.sourceKind !== 'video' &&
        !c.muted &&
        AudioEngine.instance.hasBuffer(a.id) &&
        c.startBeat < targetVideo.startBeat + targetVideo.durationBeats &&
        c.startBeat + c.durationBeats > targetVideo.startBeat
      ) {
        if (!beatClip || c.durationBeats > beatClip.durationBeats) beatClip = c;
      }
    }
  }
  const sourceClip = beatClip ?? targetVideo;
  const audioBuf = AudioEngine.instance.getBuffer(sourceClip.assetId);
  if (!audioBuf) {
    toast.error('Аудио для анализа ритма ещё не загружено.');
    return;
  }

  const cutSecs = detectBeatCutPointsSeconds(audioBuf, 0.55, 1.45);
  const spb = 60 / curProject.bpm;
  const cutBeats = cutSecs
    .map((sec) => sourceClip.startBeat + (sec - sourceClip.offsetSeconds) / (spb * (sourceClip.playbackRate || 1)))
    .filter(
      (b) =>
        b > targetVideo.startBeat + 0.35 &&
        b < targetVideo.startBeat + targetVideo.durationBeats - 0.35 &&
        b >= sourceClip.startBeat &&
        b < sourceClip.startBeat + sourceClip.durationBeats,
    )
    .slice(0, 48);

  if (cutBeats.length === 0) {
    toast.info('Сильных ударов ритма в пределах видеоклипа не найдено.');
    return;
  }

  const zooms = [1.0, 1.14, 1.06, 1.22];
  const filters: VideoFilterPreset[] = ['none', 'vivid', 'contrast', 'none'];
  let curId = targetVideo.id;
  const createdIds: string[] = [curId];

  store.batchEdits(() => {
    for (const b of cutBeats) {
      const res = store.splitClip(curId, b);
      if (!res) break;
      curId = res[1];
      createdIds.push(curId);
    }
    createdIds.forEach((cid, i) => {
      store.updateClip(cid, {
        video: {
          enabled: true,
          ...(targetVideo.video ?? {}),
          pulseToBeat: true,
          zoom: zooms[i % zooms.length],
          endZoom: undefined,
          filter:
            targetVideo.video?.filter && targetVideo.video.filter !== 'none'
              ? targetVideo.video.filter
              : filters[i % filters.length],
        },
      });
    });
  });

  toast.success(`Авто-монтаж под бит: склеек с динамическим зумом — ${createdIds.length - 1}.`);
}
