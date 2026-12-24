import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizedFX,orderedLane,type NativeFX} from '../src/shared/nativeFX';
import {execute,revision} from '../src/playground/run';
import {useProjectStore as store} from '../src/store/useProjectStore';
const fx:NativeFX={id:'a'.repeat(64),digest:'b'.repeat(64),name:'Gain',format:'CLAP',
  params:[{id:2,name:'Gain',locked:false,value:.5},{id:3,name:'Level',locked:true,value:.1}],state:{component:'12ff'}};
test('Plug-in data rejects bad chunks, nonfinite automation and duplicate points',()=>{
  assert.throws(()=>normalizedFX({...fx,state:{component:'../'}}));
  assert.throws(()=>orderedLane([{beat:1,value:0},{beat:1,value:1}]));
  assert.throws(()=>orderedLane([{beat:1,value:NaN}]));
  assert.throws(()=>normalizedFX({...fx,params:[...fx.params,...fx.params]}));
  assert.deepEqual(normalizedFX(JSON.parse(JSON.stringify(fx))),fx);
});
test('MCP edits offline parameters with undo, redo, revision and lock checks without loading binaries',async()=>{
  store.getState().newProject();
  const trackId=store.getState().project.tracks[0].id;
  store.getState().updateTrack(trackId,{nativeFX:fx});
  const call=(name:string,args={})=>execute({client:'Codex',mode:'auto',name,id:'fx',args:{trackId,...args}},new AbortController().signal);
  const old=revision();
  await call('set_plugin_parameter',{revision:old,paramId:2,value:.9});
  await assert.rejects(call('set_plugin_parameter',{revision:old,paramId:2,value:0}));
  await assert.rejects(call('set_plugin_parameter',{revision:revision(),paramId:3,value:0}));
  await assert.rejects(call('load_plugin',{revision:revision(),pluginId:fx.id,path:'untrusted'}));
  await call('automate_plugin',{revision:revision(),paramId:2,points:[{beat:4,value:.9},{beat:0,value:0}]});
  const read=()=>store.getState().project.tracks[0].nativeFX!.params[0];
  assert.equal(read().points?.[0].beat,0);
  assert(!JSON.stringify(await call('inspect')).includes('12ff'));
  store.getState().undo();assert.equal(read().points,undefined);
  store.getState().undo();assert.equal(read().value,.5);
  store.getState().redo();assert.equal(read().value,.9);
});
