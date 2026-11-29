import { BEAT_PRESETS } from './BeatCatalog';
import { loadRecordedBuffer } from './RecordedSounds';
import { makeRecordedArrangements, renderRecordedLoop } from './recordedArrangementCore';

export * from './recordedArrangementCore';
export const LIVE_ARRANGEMENTS = makeRecordedArrangements(BEAT_PRESETS);

export const renderArrangementLoop = renderRecordedLoop.bind(null, loadRecordedBuffer);
