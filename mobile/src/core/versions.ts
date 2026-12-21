import { mergeProjectTracks } from '../../../src/shared/mergeProjectTracks';
import type { Project } from '@shared/types/project';
import type { ProjectBundle } from './projectArchive';

export function checkRevision(expected: number, actual: number) {
  if (actual !== expected) throw Error('Проект изменился. Пересчитай вариант и прослушай заново.');
}

export function prepareVersion(current: Project, version: ProjectBundle, chosen?: string[]) {
  if (current.id !== version.project.id) throw Error('Версия от другого проекта.');
  const result = mergeProjectTracks(current, version.project, chosen);
  for (const track of current.tracks) {
    if (!track.locked && !current.autoComposer?.lockedTrackIds?.includes(track.id)) continue;
    if (JSON.stringify(result.tracks.find(t => t.id === track.id)) !== JSON.stringify(track) ||
      current.bpm !== result.bpm || current.timeSignature.join('/') !== result.timeSignature.join('/'))
      throw Error('Дорожка защищена · ' + track.name);
  }
  return result;
}

export function comparisonRange(project: Project, beat: number, endBeat: number) {
  if (endBeat <= beat || (endBeat - beat) * 60 / project.bpm > 30)
    throw Error('Для сравнения выбери петлю длиной до 30 секунд.');
  return { startBeat: beat, endBeat };
}
