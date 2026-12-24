import test from 'node:test';
import assert from 'node:assert/strict';
import { automationBeats,busPath,busSettings,changeBus,cutoffHz,evaluateAutomationAtBeat,laneValues,latencyPlan,sourceIds } from '../src/shared/mixer';
import {createTrack} from '../src/shared/defaults';
import {useProjectStore as store} from '../src/store/useProjectStore';
import {execute,revision} from '../src/playground/run';

const call=(name:string,args:Record<string,unknown>)=>execute({name,args,client:'Codex',mode:'auto',id:'mix'},new AbortController().signal);
test('Buses reject feedback, protect master, preserve defaults and align lookahead plus shift delay',()=>{
  let mix=changeBus(undefined,'bass',{compress:true,parent:'drums'});
  mix=changeBus(mix,'drums',{compress:true,level:.58});
  assert.deepEqual(busPath(mix,'bass'),['bass','drums','master']);
  assert.throws(()=>changeBus(mix,'drums',{parent:'bass'}),/cycle/);
  assert.throws(()=>changeBus(mix,'master',{parent:'synth'}));
  assert.equal(busSettings(mix,'synth').level,1);
  const a=createTrack('beat'),b=createTrack('melody');
  a.routing={busGroup:'bass',reverbSend:0,delaySend:0};
  b.dsp={enabled:true,shiftMix:.3};
  const plan=latencyPlan(mix,[a,b],48000);
  assert.deepEqual(plan.forTrack(a),{main:127,send:703,pre:991});
  assert.equal(plan.forTrack(b).main,576);
  assert.equal(plan.forTrack(a).main+576,plan.forTrack(b).main+127);
});
test('Automation accepts Hz and normalized lanes, samples exact points and preserves nonlinear contours',()=>{
  const at=(a:number,b:number,t=.5)=>cutoffHz(evaluateAutomationAtBeat([{beat:0,value:a},{beat:1,value:b}],t,'filterCutoff')!);
  assert(Math.abs(at(500,2000)-1000)<.00001);
  assert(Math.abs(at(120,500,0)-120)<1e-6);
  assert.equal(at(0,1,0),150);assert.equal(at(0,1,1),20000);
  for(const curve of ['linear','exponential','smooth','bezier'] as const){
    const points=[{beat:.017,value:0,curve,c1:1,c2:1},{beat:.107,value:1}];
    const l={points,param:'delaySend' as const,enabled:true,links:['pan' as const,'parallelMix' as const]};
    const times=automationBeats([l],.015,.109);
    assert(times.includes(.017)&&times.includes(.107));
    const u=evaluateAutomationAtBeat(points,.0395)!;
    if(curve==='linear')assert(Math.abs(u-.25)<1e-6);
    if(curve==='exponential')assert(u<.05);
    if(curve==='smooth')assert(Math.abs(u-.15625)<1e-6);
    if(curve==='bezier')assert(u>.5);
    assert.equal(laneValues([l],.0395).get('pan'),2*u-1);
    assert.equal(laneValues([l,{param:'pan',enabled:true,points:[{beat:0,value:.28}]}],.0395).get('pan'),.28);
  }
});
test('MCP edits a mixer graph, reuses batch track IDs, validates and undoes the entire graph',async()=>{
  store.getState().newProject();
  const original=store.getState().project,trackId=original.tracks[0].id;
  const steps=[
    {new_track:{type:'beat',name:'Trigger'}},
    {route:{trackId,busGroup:'bass',parallelMix:.2,delayPre:true,sidechainSources:['$0.trackId',original.tracks[1].id],sidechainAmount:.7}},
    {set_bus:{bus:'bass',parent:'drums',compress:true,threshold:-20}},
    {set_returns:{mono:true,reverbReturn:.4}},
    {create_effect_chain:{trackId,effects:[{presetId:'phaser',branch:'B'}]}},
    {automate:{trackId,param:'filterCutoff',points:[{beat:0,value:500,curve:'smooth'},{beat:2,value:8000}],links:['delaySend']}}
  ];
  const batch=(items:unknown[])=>call('batch',{revision:revision(),steps:items});
  await assert.rejects(batch([...steps,{set_bus:{bus:'drums',parent:'bass'}}]),/cycle/);
  assert.equal(store.getState().project,original);
  await batch(steps);
  const p=store.getState().project,t=p.tracks[0];
  assert.equal(t.effects[0].branch,'B');
  assert.deepEqual(sourceIds(t.routing),[p.tracks[2].id,p.tracks[1].id]);
  assert.equal(p.mixer?.mono,true);
  const data=await call('mixer',{}) as {buses:{bass:{parent:string}}};
  assert.equal(data.buses.bass.parent,'drums');
  assert.deepEqual(t.automation?.[0].links,['delaySend']);
  await assert.rejects(call('route',{revision:revision(),trackId,sidechainSources:[trackId]}));
  store.getState().undo();
  assert.equal(store.getState().project,original);
});

import {readChainPreset,applyChain,saveChain} from '../src/shared/chainPreset';
test('Insert file has no track IDs or foreign data, preserves routing, regenerates IDs and rejects invalid imports',()=>{
  const t=createTrack('beat');
  t.effects=[{id:'a',presetId:'phaser',enabled:true,branch:'B',intensity:.4}];
  t.routing={busGroup:'drums',parallelMix:.6,reverbSend:.3,delaySend:0};
  const p=saveChain(t,'Plate');
  assert.equal('id' in p.effects[0],false);
  assert.throws(()=>readChainPreset({...p,parallelMix:Infinity}));
  assert.throws(()=>readChainPreset({...p,effects:Array(33).fill(p.effects[0])}));
  assert.throws(()=>readChainPreset({...p,effects:[{...p.effects[0],branch:'C'}]}));
  assert.throws(()=>applyChain(t,p,[],()=>''),/Unknown/);
  const next=applyChain(t,p,[{id:'phaser'}],()=>'replacement');
  assert.equal(next.effects?.[0].id,'replacement');
  assert.deepEqual(next.routing,t.routing);
});
