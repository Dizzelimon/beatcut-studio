import type { Project } from '@shared/types/project';
import type { LoopRegion } from '@shared/types/audio';
import { busNames } from '@shared/mixer';
import { maxPacket, maxPCMBytes, type NativePlayer } from '@shared/player';
import { renderProjectToBuffer } from './WavExporter';

export function playbackPlan(project: Project, loop: LoopRegion, rate: number, exact: boolean) {
  const solo = project.tracks.some(t => t.solo);
  let end = 0;
  const inputs = project.tracks.filter(t => {
    if (!(solo ? t.solo : !t.muted)) return false;
    let active = false;
    for (const clip of t.clips) if (!clip.muted) {
      end = Math.max(end, clip.startBeat + clip.durationBeats);
      active = true;
    }
    return active;
  });
  const looping = loop.enabled && loop.startBeat >= 0 && loop.endBeat - loop.startBeat >= .5;
  if (!inputs.length || !end || !Number.isFinite(rate) || rate < 8000 || rate > 96000) return null;
  if (looping) end = Math.max(end, loop.endBeat);
  const framesPerBeat = 60 * rate / project.bpm;
  const frames = Math.ceil(end * (60 / project.bpm) * rate);
  const capacity = Math.floor(maxPCMBytes / (8 * frames));
  if (!Number.isFinite(frames) || frames < 1 || capacity < 1) return null;
  // Nonlinear shared buses must process the combined signal once.
  const combined = exact || busNames.some(n => project.mixer?.buses?.[n]?.compress);
  // Every additional render duplicates the return effects. Bound the number
  // of passes even on short projects and leave room for an instant replay.
  const replayBudget = 96 * 1024 * 1024;
  const passes = Math.max(2, Math.floor(replayBudget / (8 * frames)));
  const count = combined ? 1 : Math.min(inputs.length, capacity, passes, 4);
  const groups = Array.from({ length:count }, () => new Set<string>());
  // Spread dense synth and sample lanes across the render workers.
  inputs.forEach((t,i) => groups[i % count].add(t.id));
  const frame = (beat:number) => Math.min(frames,Math.max(0, Math.round(beat * framesPerBeat)));
  return { groups, frames, end, frame, framesPerBeat, rate,
    a: looping ? frame(loop.startBeat) : 0, b: looping ? frame(loop.endBeat) : 0 };
}

type Plan = NonNullable<ReturnType<typeof playbackPlan>>;

// A single bounded snapshot, discarded on edits. No generated audio is
// inserted into project assets, written to disk, or included in undo history.
export class PlaybackCache {
  private snapshot?: { tracks:Project['tracks']; mixer:Project['mixer']; bpm:number;
    assets:Project['assets']; rate:number; end:number; count:number; buffers:AudioBuffer[] };

  clear() { this.snapshot = undefined; }

  async send(project:Project, plan:Plan, api:Pick<NativePlayer,'append'>, id:string,
             signal:AbortSignal, update:(progress:number)=>void) {
    const {tracks,mixer,bpm,assets} = project;
    const {rate,end,groups,frames} = plan;
    const count = groups.length;
    const cached = this.snapshot;
    const reuse = cached && cached.tracks === tracks && cached.mixer === mixer && cached.bpm === bpm
      && cached.assets === assets && cached.end === end && cached.rate === rate && cached.count === count;
    if (!reuse) this.clear();
    const buffers = reuse ? cached.buffers : [];
    const retain = frames * 8 * count <= 96 * 1024 * 1024;
    const progress = Array(count).fill(0);
    const report = (i:number, value:number) => {
      if (signal.aborted) return;
      progress[i] = value;
      update(progress.reduce((a,b)=>a+b,0)/count);
    };
    const prepare = async (index:number) => {
      signal.throwIfAborted();
      return buffers[index] ?? renderProjectToBuffer(project,{
        range:{startBeat:0,endBeat:end}, normalize:'off', tailSeconds:0,
      },{
        signal, progress:r=>report(index,.9*r),
        playback:{rate,inputs:groups[index],beforeMaster:count>1},
      });
    };
    async function send(index:number, buffer:AudioBuffer) {
      signal.throwIfAborted();
      if (buffer.length !== frames) throw Error('PCM duration mismatch');
      if (retain) buffers[index] = buffer;
      const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
      for (let offset=0; offset<frames; offset+=maxPacket) {
        signal.throwIfAborted();
        const size = Math.min(maxPacket, frames-offset);
        const pcm = new Float32Array(2*size);
        for (let i=0; i<size; i++) {
          pcm[2*i] = left[offset+i];
          pcm[2*i+1] = right[offset+i];
        }
        await api.append(id,index,frames,pcm);
      }
      signal.throwIfAborted();
      report(index,1);
    }
    const parallel = frames * 16 <= 96 * 1024 * 1024 ? 2 : 1;
    for (let i=0; i<count; i+=parallel) {
      const tasks = groups.slice(i,i+parallel).map((_,offset)=>prepare(i+offset));
      const batch = await Promise.all(tasks);
      for (let j=0; j<batch.length; j++) await send(i+j,batch[j]);
    }
    if (retain) this.snapshot = {tracks,mixer,bpm,assets,rate,end,count,buffers};
  }
}
