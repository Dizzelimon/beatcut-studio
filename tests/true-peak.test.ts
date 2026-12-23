import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limitTruePeak, peak4x } from '../src/audio/dsp/TruePeak';
import { measureBufferLufs } from '../src/audio/dsp/LufsMeter';
import { checkTool } from '../src/shared/playground';

function audio(channels:Float32Array[],sampleRate=48000){
  return {length:channels[0].length,numberOfChannels:channels.length,sampleRate,getChannelData:(c:number)=>channels[c]} as AudioBuffer;
}
test('Peak detection distinguishes intersample overs from PCM peaks',()=>{
  const x=Float32Array.from({length:24000},(_,i)=>1.15*Math.sin(Math.PI*(i+.5)/2)*Math.min(1,i/64,(23999-i)/64));
  const result=measureBufferLufs(audio([x]));
  assert(result.samplePeakDb< -1.7);
  assert(result.truePeakDb>1.1 && result.truePeakDb<1.3);
  assert.equal(peak4x(new Float32Array(500)),0);
});
test('Stereo-linked limiter catches transients at both ends, restores level and preserves alignment',()=>{
  for(const sr of [44100,48000]){
    const x=Float32Array.from({length:sr},(_,i)=>.15*Math.sin(i*.17));
    x[0]=1.7;x[1000]=-2;x[sr-1]=1.2;
    const y=x.map(s=>-.5*s),original=x.slice();
    limitTruePeak(audio([x,y],sr),-2,45);
    assert(peak4x(x)<=10**(-2/20));
    assert(Math.abs(x[0])>.2 && Math.abs(x[1000])>.4);
    assert(x.every((s,i)=>s*-.5===y[i]));
    assert(Math.abs(x[sr-1000]-original[sr-1000])<.001);
  }
});
test('True peak export keeps quiet audio unboosted and rejects invalid settings',()=>{
  const x=Float32Array.from([0,.1,.2,-.25]),y=x.slice();
  limitTruePeak(audio([x]));assert.deepEqual(x,y);
  x[1]=NaN;limitTruePeak(audio([x]));assert.equal(x[1],0);
  assert.throws(()=>limitTruePeak(audio([x]),1));
  assert.throws(()=>checkTool('export_audio',{format:'wav',normalize:'truepeak',ceilingDb:-15},'auto'));
  checkTool('export_audio',{format:'wav',normalize:'truepeak',ceilingDb:-3,limiterReleaseMs:95},'auto');
});
