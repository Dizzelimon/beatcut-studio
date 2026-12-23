import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AudioFolders, MAX_IMPORT_BYTES } from '../electron/playground/audioFolder';
import { execute, revision } from '../src/playground/run';
import { checkTool, type Request } from '../src/shared/playground';
import { resolveBatchArgs } from '../src/shared/batch';
import { useProjectStore as store } from '../src/store/useProjectStore';

const call = (name: string, args: Request['args'], mode: Request['mode'] = 'auto') =>
  execute({ id: 'mcp-stage1', client: 'Codex', mode, name, args }, new AbortController().signal);

test('Large batches reference new tracks and MIDI clips, dry-run, rollback and undo atomically', async () => {
  store.getState().newProject();
  const prior = store.getState().project;
  const rev = revision();
  const steps = [
    { new_track: { type: 'melody', name: 'Lead' } },
    { write_midi: { trackId: '$0.trackId', bars: 1, notes: [{ midi: 60, velocity: 0.9, startStep: 0, lengthSteps: 4 }] } },
    { synth: { clipId: '$1.clipId', oscillator: { wave: 'square' }, unison: 4 } },
    ...Array.from({ length: 497 }, (_, i) => ({ track: { trackId: '$0.trackId', pan: i % 2 ? 0.3 : -0.3 } })),
  ];
  const preview = await call('batch', { revision: rev, steps, dryRun: true }) as { dryRun: boolean; committed: boolean };
  assert(preview.dryRun && !preview.committed);
  assert.equal(store.getState().project, prior);
  assert.equal(revision(), rev);
  await assert.rejects(call('batch', { revision: rev, steps: [...steps.slice(0, 3), { clip: { clipId: '$50.clipId', gain: 1 } }] }), /forward/);
  assert.equal(store.getState().project, prior);
  await assert.rejects(call('batch', { revision: rev, steps, maxOperations: 499 }), /limit/);
  const result = await call('batch', { revision: rev, steps }) as { committed: boolean; result: { results: { trackId: string }[] } };
  assert(result.committed);
  const lead = store.getState().project.tracks.find(t => t.id === result.result.results[0].trackId)!;
  assert.equal(lead.clips[0].midiData?.patch.oscillators[0].wave, 'square');
  assert.equal(lead.clips[0].midiData?.patch.unison, 4);
  assert.equal(store.getState().past.length, 1);
  store.getState().undo();
  assert.equal(store.getState().project, prior);
  store.getState().redo();
  assert.equal(store.getState().project.tracks.at(-1)?.name, 'Lead');
  const thousand = Array.from({ length: 1000 }, (_, i) => ({ track: { trackId: lead.id, pan: i % 2 ? 1 : -1 } }));
  await call('batch', { revision: revision(), dryRun: true, steps: thousand, maxOperations: 1000 });
  const beforeThousand = store.getState().project;
  await call('batch', { revision: revision(), steps: thousand, maxOperations: 1000 });
  assert.equal(store.getState().project.tracks.at(-1)?.pan, 1);
  store.getState().undo();
  assert.equal(store.getState().project, beforeThousand);
  assert.throws(() => checkTool('batch', { revision: revision(), steps: [...thousand, ...thousand], maxOperations: 1000 }, 'auto'));
  assert.throws(() => checkTool('batch', { revision: revision(), steps, dryRun: true, takeName: 'draft' }, 'auto'));
  assert.throws(() => checkTool('batch', { revision: revision(), steps: [], dryRun: true }, 'auto'));
});

test('Reference resolution preserves unrelated strings and rejects missing or non-ID results', () => {
  assert.deepEqual(resolveBatchArgs({ name: '$0.clipId', clipId: '$0.clipIds.1' }, [{ clipIds: ['a', 'b'] }]), { name: '$0.clipId', clipId: 'b' });
  assert.throws(() => resolveBatchArgs({ clipId: '$0.clipId' }, [{ clipId: 3 }]));
  assert.throws(() => resolveBatchArgs({ clipId: '$0.constructor' }, [{}]));
});

test('Audio folder grants are per client, bounded, and reject traversal, symlinks, unsupported files and revoked requests', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'beatcut-audio-test-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'allowed');
  await fs.mkdir(root);
  await fs.mkdir(path.join(root, 'nested'));
  await fs.writeFile(path.join(root, 'nested', 'a.wav'), 'RIFFTEST');
  await fs.writeFile(path.join(root, 'a.txt'), 'unapproved');
  await fs.writeFile(path.join(temp, 'other.wav'), 'outside');
  const access = new AudioFolders();
  await assert.rejects(access.read('Codex', 'nested/a.wav'), /Authorize/);
  await access.grant('Codex', root);
  assert.deepEqual((await access.read('Codex', 'nested/a.wav')).bytes, new Uint8Array(Buffer.from('RIFFTEST')));
  await assert.rejects(access.read('Antigravity', 'nested/a.wav'), /Authorize/);
  for (const bad of ['../other.wav', 'nested/../a.wav', path.join(temp, 'other.wav'), 'a.txt', 'C:/other.wav', 'nested\\a.wav'])
    await assert.rejects(access.read('Codex', bad));
  // Junctions work on Windows without elevated symlink privileges.
  await fs.symlink(temp, path.join(root, 'outside'), 'junction');
  await assert.rejects(access.read('Codex', 'outside/other.wav'), /outside/);
  const large = await fs.open(path.join(root, 'large.wav'), 'w');
  await large.truncate(MAX_IMPORT_BYTES + 1);
  await large.close();
  await assert.rejects(access.read('Codex', 'large.wav'), /64 MiB/);
  const epoch = access.epoch;
  access.clear();
  await assert.rejects(access.read('Codex', 'nested/a.wav'), /Authorize/);
  await assert.rejects(access.grant('Codex', root, epoch), /revoked/);
});

test('Instrument clips and insert chains expose actual parameters, validate atomically, and presets round-trip', async () => {
  const { INSTRUMENT_PRESETS } = await import('../src/audio/InstrumentEngine');
  const { EFFECT_PRESETS } = await import('../src/audio/dsp/EffectPresets');
  const { portablePreset, parseInstrumentPreset } = await import('../src/shared/instrumentPreset');
  store.getState().newProject();
  const trackId = store.getState().project.tracks[0].id;
  const before = store.getState().project;
  const edit = (name: string, args: Request['args']) => call(name, { revision: revision(), ...args });
  const result = await edit('batch', { steps: [
    { create_instrument: { trackId, name: 'Razor', bars: 1, patch: { oscillator: { wave: 'square' }, cutoffHz: 1200 } } },
    { notes: { clipId: '$0.clipId', action: 'add', notes: [{ midi: 36, velocity: 0.9, startStep: 0, lengthSteps: 4 }] } },
    { update_instrument: { clipId: '$0.clipId', unison: 3 } },
    { create_effect_chain: { trackId, effects: [{ presetId: EFFECT_PRESETS[0].id, intensity: 0.7 }, { presetId: EFFECT_PRESETS[1].id, enabled: false }] } },
  ] }) as { result: { results: { clipId: string }[] } };
  const id = result.result.results[0].clipId;
  const info = await call('get_instrument_parameters', { clipId: id }) as { patch: import('../src/shared/types/instrument').InstrumentPatch };
  assert.equal(info.patch.oscillators[0].wave, 'square');
  assert.equal(info.patch.unison, 3);
  assert.equal(store.getState().project.tracks[0].effects[1].enabled, false);
  const preset = portablePreset('Razor', info.patch);
  assert.deepEqual(parseInstrumentPreset(JSON.parse(JSON.stringify(preset))), preset);
  assert.throws(() => portablePreset('Bad', { ...info.patch, volume: Infinity }));
  assert.throws(() => portablePreset('Sample dependency', { ...info.patch, sampleAssetId: 'ast-other' }));
  for (const p of INSTRUMENT_PRESETS) {
    if (!p.patch.sampleAssetId && !p.patch.zones?.length) assert.doesNotThrow(() => portablePreset(p.name, p.patch), p.name);
  }
  const created = store.getState().project;
  await assert.rejects(edit('update_effect_chain', { trackId, effects: [{ presetId: 'nonexistent' }] }));
  assert.equal(store.getState().project, created);
  await edit('update_effect_chain', { trackId, effects: [{ presetId: EFFECT_PRESETS[1].id }] });
  assert.equal(store.getState().project.tracks[0].effects[0].presetId, EFFECT_PRESETS[1].id);
  store.getState().undo();
  assert.equal(store.getState().project, created);
  store.getState().undo();
  assert.equal(store.getState().project, before);
});

test('Quad MCP merges partial edits, round trips the matrix and restores classic state on Undo',async()=>{
  store.getState().newProject();
  const trackId=store.getState().project.tracks[0].id;
  const edit=(name:string,args:Request['args'])=>call(name,{revision:revision(),...args});
  const {result}=await edit('create_instrument',{trackId,patch:{quad:{quality:'2x',osc3Level:.33,osc3Wave:'pulse'}}}) as {result:{clipId:string}};
  const clipId=result.clipId;
  const read=()=>store.getState().project.tracks[0].clips[0].midiData!.patch;
  const routes=[{source:'macro4',target:'osc3Pulse',depth:.4}];
  await edit('update_instrument',{clipId,quad:{routes,macro4:.1}});
  assert.equal(read().quad?.osc3Wave,'pulse');
  assert.deepEqual(read().quad?.routes,routes);
  await assert.rejects(edit('update_instrument',{clipId,quad:{transfer:[.2]}}));
  await edit('update_instrument',{clipId,classic:true});
  assert.equal(read().quad,undefined);
  store.getState().undo();
  assert.equal(read().quad?.macro4,.1);
  store.getState().redo();
  assert.equal(read().quad,undefined);
});

test('Track DSP edits are atomic, inspectable, reversible, validated and respect locked tracks',async()=>{
  store.getState().newProject();
  const prior=store.getState().project,trackId=prior.tracks[0].id;
  const get=()=>store.getState().project.tracks[0].dsp;
  await call('batch',{revision:revision(),steps:[
    {track_dsp:{trackId,settings:{gate:'expander',shape:[0,1]}}},
    {track_dsp:{trackId,settings:{width:125},enabled:false}},
  ]});
  const inspected=await call('inspect',{trackId}) as {effectiveDSP:Record<string,unknown>};
  assert.equal(inspected.effectiveDSP.width,125);
  assert.equal(inspected.effectiveDSP.gate,'expander');
  assert.equal(get()?.enabled,false);
  store.getState().undo();
  assert.equal(store.getState().project,prior);
  store.getState().redo();
  const change=(settings:object)=>call('track_dsp',{revision:revision(),trackId,settings});
  for(const q of [{shape:[0]},{width:201},{grainFeedback:1},{script:'test'}])await assert.rejects(change(q));
  assert.equal(get()?.width,125);
  await call('track_dsp',{revision:revision(),trackId,reset:true,settings:{clipper:true}});
  assert.deepEqual(get(),{enabled:true,clipper:true});
  store.getState().updateTrack(trackId,{locked:true});
  await assert.rejects(change({width:0}));
  assert.equal(get()?.width,undefined);
});

test('DSP programs support validation, parameter updates, preset transfer, bypass, rollback and undo',async()=>{
  const {portablePreset,parseInstrumentPreset}=await import('../src/shared/instrumentPreset');
  const {readProgramPreset}=await import('../src/shared/dspProgram');
  store.getState().newProject();
  const prior=store.getState().project,trackId=prior.tracks[0].id;
  const formula={source:'lp(saw(hz), cutoff)',oversampling:2,parameters:[{name:'cutoff',min:30,max:8000,default:1200}]};
  const check=await call('validate_dsp',{...formula,kind:'instrument'},'observer') as {cost:number};
  assert(check.cost>0);
  const steps=[
    {create_dsp_instrument:{trackId,instrumentName:'Glass',...formula,notes:[{midi:60,velocity:.8,startStep:0,lengthSteps:4}]}},
    {update_dsp_program:{clipId:'$0.clipId',values:[{name:'cutoff',value:400}]}},
    {create_dsp_effect:{trackId,effectName:'Drive',source:'tanh(input*3)'}},
    {update_dsp_program:{trackId,enabled:false}},
  ];
  const batch=(s:unknown[])=>call('batch',{revision:revision(),steps:s});
  await assert.rejects(batch([...steps,{update_dsp_program:{trackId,source:'import(x)'}}]),/DSP/);
  assert.equal(store.getState().project,prior);
  await batch(steps);
  const t=store.getState().project.tracks[0],c=t.clips[0],p=c.midiData!.patch;
  assert.equal(t.programFX?.source,'tanh(input*3)');
  assert(t.bypassProgramFX);
  assert.equal(p.program?.parameters[0].value,400);
  const preset=JSON.parse(JSON.stringify(portablePreset('Glass',p)));
  assert.deepEqual(parseInstrumentPreset(preset).patch.program,p.program);
  const fx={kind:'effect',schema:'BeatCut.dsp.v1',program:t.programFX};
  assert.deepEqual(readProgramPreset(JSON.parse(JSON.stringify(fx))),fx);
  assert.throws(()=>readProgramPreset({...fx,kind:'instrument'}));
  preset.patch.program.source='alert(1)';
  assert.throws(()=>parseInstrumentPreset(preset));
  await assert.rejects(call('update_dsp_program',{revision:revision(),clipId:c.id,values:[{name:'cutoff',value:9000}]}));
  await assert.rejects(call('update_dsp_program',{revision:revision(),clipId:c.id,trackId,source:'1'}));
  store.getState().undo();
  assert.equal(store.getState().project,prior);
});
