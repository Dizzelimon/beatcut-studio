// SPDX-License-Identifier: AGPL-3.0-only
// Exercise the exact device callback and pipe protocol without an audio endpoint.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const exe = path.resolve('runtime/BeatCutAudio.exe');
const vst = fs.readdirSync('fixtures',{recursive:true})
  .find(x => x.endsWith('3BandEQ.vst3') && fs.statSync(path.join('fixtures',x)).isFile());
assert.ok(vst);
const open = {op:'open',driver:'WASAPI',device:'',buffer:256};
const test = frames => ({op:'test',frames});
const start = {op:'start',frame:0,gain:.5};
function run(requests) {
  const input = [];
  for (const {data,...req} of requests) {
    input.push(Buffer.from(JSON.stringify(req)+'\n'));
    if (data) input.push(data);
  }
  const r = spawnSync(exe, ['--offline'], {input:Buffer.concat(input),timeout:30000});
  assert.equal(r.status,0,String(r.error || r.stderr));
  return r.stdout.toString().trim().split(/\r?\n/).map(x=>JSON.parse(x));
}
function stem(index,length=48000,amp=.005) {
  const samples = new Float32Array(length*2);
  for (let i=0;i<length;i++) samples[2*i]=samples[2*i+1]=amp*Math.sin(i*Math.PI/240);
  return {op:'append',index,length,frames:length,data:Buffer.from(samples.buffer)};
}
for (const n of [16,32,64]) {
  const results = run([open,...Array.from({length:n},(_,i)=>stem(i)),start,test(48000)]);
  const last = results.at(-1);
  console.log('Offline PCM mixer',n,last);
  assert.ok(last.ended && last.position===48000);
  assert.ok(Math.abs(last.peak-n*.0025)<.00001);
}
const fx = {...open,plugin:path.resolve('fixtures',vst)};
const first = run([fx,stem(0),start,test(48000)]);
assert.ok(first.at(-1).power>0, JSON.stringify(first));
const index = first[0].params.findIndex(p=>/low/i.test(p.name));
assert.ok(index>=0);
const changed = run([fx,stem(0),start,{op:'param',index,value:.1},test(48000)]);
console.log('VST3 live', first.at(-1),changed.at(-1));
assert.ok(Math.abs(first.at(-1).power-changed.at(-1).power)>.001);
const loop = run([open,stem(0),{...start,a:100,b:512,frame:500},test(32),
  {op:'pause',paused:true},test(100),{op:'seek',frame:333},{op:'pause',paused:false},test(12)]);
assert.equal(loop[3].position,120);
assert.equal(loop[5].power,0);
assert.equal(loop[8].position,345);
assert.match(run([open,stem(0),stem(1,100),start]).at(-1).error,/mismatch/);
console.log('PCM transport, pause, seek, loop, live VST3 and invalid input verified');
