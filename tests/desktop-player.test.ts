import test from 'node:test';
import assert from 'node:assert/strict';
import { frameNumber, maxPCMBytes, playerCommand, validDevice } from '../src/shared/player';
import { playbackPlan } from '../src/audio/playbackCache';
import { createClipDefaults, createEmptyProject, createTrack } from '../src/shared/defaults';

const loop = {enabled:false,startBeat:2,endBeat:8};
function project(count=2,beats=4) {
  const p = createEmptyProject();
  p.bpm = 120;
  p.tracks = Array.from({length:count},()=>{
    const track = createTrack('melody');
    track.clips = [createClipDefaults('test','test',0,beats)];
    return track;
  });
  return p;
}

test('PCM cache sizes follow actual device clocks, mute, solo, and transport loops',()=>{
  const p = project(3);
  p.tracks[0].muted=true;
  const plan = playbackPlan(p,{...loop,enabled:true},48000,false)!;
  assert.equal(plan.frames,192000);
  assert.equal(plan.a,48000);
  assert.equal(plan.b,192000);
  assert.deepEqual(plan.groups.flatMap(g=>[...g]),p.tracks.slice(1).map(t=>t.id));
  p.tracks[2].solo=true;
  const solo = playbackPlan(p,loop,44100,false)!;
  assert.equal(solo.frame(9),88200);
  assert.deepEqual([...solo.groups[0]],[p.tracks[2].id]);
  p.tracks[2].clips[0].muted=true;
  assert.equal(playbackPlan(p,loop,48000,false),null);
});
test('Long songs bundle stems to a bounded size and nonlinear buses keep one intact master',()=>{
  const p=project(100,256);
  const plan=playbackPlan(p,loop,48000,false)!;
  assert.ok(plan.groups.length*plan.frames*8 <= maxPCMBytes);
  assert.equal(new Set(plan.groups.flatMap(g=>[...g])).size,100);
  assert.equal(playbackPlan(p,loop,48000,true)?.groups.length,1);
  p.mixer={buses:{drums:{compress:true}}};
  assert.equal(playbackPlan(p,loop,48000,false)?.groups.length,1);
  assert.equal(playbackPlan(project(1,5000),loop,96000,false),null);
  assert.equal(playbackPlan(project(80),loop,44100,false)?.groups.length,4);
});
test('Only bounded device controls cross the renderer interface',()=>{
  assert.equal(validDevice({driver:'WASAPI',device:'',buffer:512}),true);
  assert.equal(validDevice({driver:'ASIO',device:'',buffer:17}),false);
  assert.throws(()=>playerCommand({op:'gain',value:NaN}));
  assert.throws(()=>playerCommand({op:'param',index:-1,value:.1}));
  assert.throws(()=>playerCommand({op:'test'} as never));
  assert.throws(()=>frameNumber(-1));
  assert.throws(()=>frameNumber(Infinity));
  assert.deepEqual(playerCommand({op:'seek',frame:10,extra:'unused'} as never),{op:'seek',frame:10});
});
