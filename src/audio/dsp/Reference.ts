import {pulse} from './pulse';
import {fft} from './fft';
import {energyToLufs,makePreFilter,makeRlbFilter} from './LufsMeter';
import {peak4x} from './TruePeak';
import {NOTE_NAMES,MAJOR_PROFILE,MINOR_PROFILE} from './AudioAnalyzer';

const edges=[20,60,120,350,2000,6000,16000];
const round=(v:number)=>Math.round(v*100)/100;
const db=(p:number)=>10*Math.log10(Math.max(1e-12,p));
const mean=(a:number[])=>a.reduce((s,v)=>s+v,0)/Math.max(1,a.length);
const dot=(a:number[],b:number[])=>a.reduce((s,v,i)=>s+v*b[i],0);
const cosine=(a:number[],b:number[])=>dot(a,b)/(Math.sqrt(dot(a,a)*dot(b,b))||1);
const center=(v:number[])=>{const m=mean(v);return v.map(x=>x-m);};
function tonal(chroma:number[]){
  const scores=[MAJOR_PROFILE,MINOR_PROFILE].flatMap((profile,index)=>NOTE_NAMES.map((n,i)=>({
    name:n+(index?' minor':' major'),
    score:cosine(center(chroma),center(profile.map((_,j)=>profile[(j+12-i)%12])))
  }))).sort((a,b)=>b.score-a.score);
  const confidence=round(Math.min(1,Math.max(0,scores[0].score)*(scores[0].score-scores[1].score)*4));
  return {key:confidence>=.08?scores[0].name:null,keyConfidence:confidence};
}
function rhythm(flux:number[],duration:number,levels:number[]){
  // A 10 ms RMS window can beat against a low steady tone. Require a rise
  // across longer windows as well, so phase alone cannot create a trigger.
  const envelope=flux.slice();
  const span=6;
  for(let i=0;i<flux.length;i++){
    if(i<span||i+span>levels.length){flux[i]=0;continue;}
    const before=mean(levels.slice(i-span,i));
    const after=mean(levels.slice(i,i+span));
    if(after<before*1.22)flux[i]=0;
  }
  const threshold=mean(flux)*1.5;
  const hits:number[]=[];
  for(let i=1;i<flux.length-1;i++){
    if(flux[i]<=Math.max(threshold,.0001)||flux[i]<flux[i-1]||flux[i]<=flux[i+1])continue;
    const prev=hits.at(-1);
    if(prev===undefined||i-prev>=7)hits.push(i);
    else if(flux[i]>flux[prev])hits[hits.length-1]=i;
  }
  const bpm=hits.length>=3?pulse(envelope,100,120)||null:null;
  return {hits,bpm,eventsPerSecond:round(hits.length/duration)};
}
function spatial(l:number,r:number,cross:number){
  const sum=l+r;
  return {correlation:l*r>1e-24?round(cross/Math.sqrt(l*r)):null,
    widthPct:sum>1e-12?round(100*Math.sqrt(Math.max(0,(sum-2*cross)/(2*sum)))):null};
}
function sections(frames:number[][],dt:number,duration:number,bpm:number|null){
  // Detect persistent changes in energy and spectral shape across adjacent windows.
  const span=Math.max(2,Math.round(1.5/dt));
  function profile(a:number,b:number){
    const sum=Array(6).fill(0) as number[];
    for(let j=a;j<b;j++)frames[j].forEach((v,i)=>sum[i]+=v/(b-a));
    return {shape:sum.map(Math.sqrt),low:db(sum[0]+sum[1]),level:db(mean(sum)*6)};
  }
  const candidates=[];
  for(let i=span;i<=frames.length-span;i++){
    const a=profile(i-span,i),b=profile(i,i+span);
    const jump=b.level-a.level;
    const strength=Math.abs(Math.max(-70,b.level)-Math.max(-70,a.level))+16*(1-cosine(a.shape,b.shape));
    if(strength>5&&Math.max(a.level,b.level)>-65)
      candidates.push({i,strength,drop:jump>=3&&b.low-a.low>=5&&b.low>-48});
  }
  const boundaries=[{i:0,drop:false}];
  for(const c of candidates.sort((a,b)=>b.strength-a.strength)){
    if(boundaries.every(x=>Math.abs(x.i-c.i)*dt>=2.5))boundaries.push(c);
  }
  boundaries.sort((a,b)=>a.i-b.i);
  const result=boundaries.map(({i,drop},k)=>{
    const end=boundaries[k+1]?.i??frames.length;
    return {start:round(i*dt),end:round(Math.min(duration,end*dt)),drop,levelDb:round(profile(i,end).level)};
  });
  // Fraction of non-silent windows recurring later with similar spectral and energy contours.
  const bar=bpm?240/bpm:2,size=Math.max(2,Math.round(bar/dt)),patterns:number[][]=[];
  for(let k=0;k*bar+bar<=duration+.001;k++){
    const i=Math.round(k*bar/dt);
    const p=frames.slice(i,i+size).flat().map(Math.sqrt);
    if(dot(p,p)>1e-6)patterns.push(p);
  }
  const repeats=patterns.filter((p,i)=>patterns.slice(0,i).some(q=>cosine(p,q)>.93)).length;
  return {sections:result,repeatFraction:patterns.length>1?round(repeats/(patterns.length-1)):null};
}

export function inspectPCM(left:Float32Array,right:Float32Array,sr:number){
  const length=left.length,duration=length/sr;
  if(duration<.4||duration>300.001||right.length!==length||sr<32000||sr>96000)throw Error('Expected 0.4–300 seconds of stereo PCM');
  const filters=[0,1].map(()=>{const a=makePreFilter(sr),b=makeRlbFilter(sr);return (x:number)=>b.process(a.process(x));});
  let ll=0,rr=0,lr=0,prev=0;
  const weighted:number[]=[],flux:number[]=[],energy:number[]=[],trace=[];
  const block=Math.round(sr/100);
  for(let start=0;start<length;start+=block){
    let x=0,y=0,c=0,w=0,lo=1,hi=-1;
    const end=Math.min(start+block,length);
    for(let j=start;j<end;j++){
      const l=left[j],r=right[j];
      x+=l*l;y+=r*r;c+=l*r;lo=Math.min(lo,l,r);hi=Math.max(hi,l,r);
      w+=filters[0](l)**2+filters[1](r)**2;
    }
    const rms=(x+y)/(2*(end-start));
    if(!Number.isFinite(rms))throw Error('Invalid PCM');
    ll+=x;rr+=y;lr+=c;
    weighted.push(w/block);
    const level=Math.sqrt(rms);
    energy.push(rms);flux.push(Math.max(0,level-prev));prev=level;
    trace.push({lo,hi,rmsDb:round(db(rms)),correlation:spatial(x,y,c).correlation});
  }
  const windows:number[]=[],short:{time:number;lufs:number}[]=[];
  for(let i=40;i<=weighted.length;i+=10){
    const e=mean(weighted.slice(i-40,i));
    if(energyToLufs(e)>-70)windows.push(e);
    if(i>=300&&i%50===0)short.push({time:i/100,lufs:round(energyToLufs(mean(weighted.slice(i-300,i))))});
  }
  const gate=energyToLufs(mean(windows))-10;
  const integrated=energyToLufs(mean(windows.filter(e=>energyToLufs(e)>=gate)));
  const levels=windows.map(energyToLufs).sort((a,b)=>a-b);
  const percentile=(q:number)=>levels[Math.floor(levels.length*q)]??-70;
  const rmsDb=db((ll+rr)/(2*length)),truePeakDb=db(Math.max(peak4x(left),peak4x(right))**2);
  const {hits,bpm,eventsPerSecond}=rhythm(flux,duration,energy);
  const N=8192,real=new Float64Array(N),imag=new Float64Array(N);
  const hann=Float64Array.from(real,(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(N-1)));
  const band=edges.slice(1).map(()=>({l:0,r:0,c:0}));
  const chroma=Array(12).fill(0),bass=new Float64Array(N),kick=new Float64Array(N);
  const spectrogram:number[][]=[],frames:number[][]=[];
  const count=Math.ceil(duration*10),dt=duration/count;
  let hit=0;
  for(let f=0;f<count;f++){
    const sec=(f+.5)*dt,offset=Math.round(sec*sr)-N/2;
    while(hit<hits.length&&hits[hit]<100*sec-10)hit++;
    const onset=hits[hit]<=100*sec+2;
    for(let i=0;i<N;i++){real[i]=(left[offset+i]??0)*hann[i];imag[i]=(right[offset+i]??0)*hann[i];}
    // One complex FFT recovers both real spectra, retaining relative phase.
    fft(real,imag);
    const power=band.map(()=>0),bins=Array(48).fill(0);
    let b=0;
    for(let i=1;i<N/2;i++){
      const hz=i*sr/N;
      if(hz<20)continue;
      while(hz>=edges[b+1])b++;
      if(b>=band.length)break;
      const x=(real[i]+real[N-i])/2,y=(imag[i]-imag[N-i])/2,
        u=(imag[i]+imag[N-i])/2,v=(real[N-i]-real[i])/2;
      const scale=16/(3*N*N),l=scale*(x*x+y*y),r=scale*(u*u+v*v),p=(l+r)/2;
      band[b].l+=l;band[b].r+=r;band[b].c+=scale*(x*u+y*v);
      power[b]+=p;bins[Math.min(47,Math.floor(48*Math.log(hz/20)/Math.log(800)))]+=p;
      if(hz>=30&&hz<=160)(onset?kick:bass)[i]+=p;
      if(hz>=90&&hz<=3000&&p>1e-9)chroma[Math.round(69+12*Math.log2(hz/440))%12]+=Math.sqrt(p);
    }
    frames.push(power);spectrogram.push(bins.map((x:number)=>Math.round(db(x))));
  }
  const strongest=(a:Float64Array)=>{
    const peak=Math.max(...a);
    return peak>Math.max(1e-8,.0001*(ll+rr)/length*count)?round(a.indexOf(peak)*sr/N):null;
  };
  return {duration:round(duration),integratedLufs:round(integrated),shortTerm:short,truePeakDb:round(truePeakDb),rmsDb:round(rmsDb),
    crestDb:round(truePeakDb-rmsDb),rangeDb:round(percentile(.95)-percentile(.1)),...spatial(ll,rr,lr),
    bpm,eventsPerSecond,...tonal(chroma),bassHz:strongest(bass),kickHz:strongest(kick),...sections(frames,dt,duration,bpm),
    bands:band.map(({l,r,c},i)=>({hz:edges[i]+'–'+edges[i+1],db:round(db((l+r)/(2*count))),...spatial(l,r,c)})),
    trace,spectrogram};
}
export type Report=ReturnType<typeof inspectPCM>;
export function compare(a:Report,b:Report){
  if(Math.min(a.integratedLufs,b.integratedLufs)<=-70)throw Error('Cannot loudness-match silence');
  const target=Math.min(...[a,b].map(x=>x.integratedLufs-Math.max(0,x.truePeakDb+1)));
  const delta=(x:number|null,y:number|null)=>x===null||y===null?null:round(y-x);
  return {targetLufs:round(target),gainA:round(target-a.integratedLufs),gainB:round(target-b.integratedLufs),
    lufsDelta:delta(a.integratedLufs,b.integratedLufs),crestDelta:delta(a.crestDb,b.crestDb),rangeDelta:delta(a.rangeDb,b.rangeDb),
    widthDeltaPctPoints:delta(a.widthPct,b.widthPct),correlationDelta:delta(a.correlation,b.correlation),
    bands:a.bands.map((x,i)=>{
      const y=b.bands[i];
      return {hz:x.hz,matchedDb:Math.min(x.db,y.db)<-100?null:round(y.db-x.db+a.integratedLufs-b.integratedLufs),
        widthDeltaPctPoints:delta(x.widthPct,y.widthPct),correlationDelta:delta(x.correlation,y.correlation)};
    })};
}
