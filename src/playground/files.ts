import type { Request } from '../shared/playground';
import type { Draft } from './editor';
import { required } from './editor';
import { AudioEngine } from '@audio/AudioEngine';
import { addSound } from './music';

type AudioInput = { relativePath: string; trackId?: string; beat?: number };
export async function importAudio(draft: Draft, request: Request, signal: AbortSignal) {
  const inputs = request.name === 'import_audio_batch' ? request.args.files as AudioInput[] : [request.args as AudioInput];
  if (!inputs.length) throw Error('Specify at least one audio file');
  const studio = required(window.bcut?.studio, 'Desktop audio folder');
  let decodedBytes = 0;
  let sourceBytes = 0;
  const results = [];
  for (const { relativePath, trackId, beat } of inputs) {
    signal.throwIfAborted();
    if (trackId !== undefined) required(draft.getState().project.tracks.find(t => t.id === trackId), 'trackId');
    const file = await studio.readAudio(request.client, relativePath);
    signal.throwIfAborted();
    sourceBytes += file.bytes.byteLength;
    if (sourceBytes > 128 * 1024 * 1024) throw Error('Import exceeds 128 MiB source budget');
    const audio = await AudioEngine.instance.decode(file.bytes);
    signal.throwIfAborted();
    decodedBytes += audio.length * audio.numberOfChannels * 4;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0 || audio.duration > 300 ||
        audio.numberOfChannels > 2 || decodedBytes > 128 * 1024 * 1024)
      throw Error('Import exceeds five minutes, stereo or 128 MiB decoded audio budget');
    // Snapshots write PCM WAV into the project's own assets directory upon saving.
    results.push(addSound(draft, audio, file.name, trackId, beat ?? 0));
  }
  return request.name === 'import_audio_batch' ? { files: results } : results[0];
}
