// Fixed processor shipped with the editor. Patch data never contains executable code.
const tau = 2*Math.PI;
const clip = (x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
const fract = x=>x-Math.floor(x);
const sine = x=>Math.sin(tau*x);
function lookup(a,x,wrap=true){
  const u=x*(wrap?a.length:a.length-1), i=Math.floor(u);
  return a[i]+((a[i+1]??(wrap?a[0]:a[i]))-a[i])*(u-i);
}
function blep(p,d){
  if(p<d){const x=p/d;return 2*x-x*x-1;}
  if(p>1-d){const x=(p-1)/d;return x*x+2*x+1;}
  return 0;
}
function wave(type,p,d,pw,table){
  switch(type){
    case 'table':return table?lookup(table,p):sine(p);
    case 'sine':return sine(p);
    case 'triangle':return 1-4*Math.abs(p-.5);
    case 'pulse':return (p<pw?1:-1)+blep(p,d)-blep(fract(p-pw),d);
    default:return 2*p-1-blep(p,d);
  }
}
// Windowed sinc low pass, shared by voices of equal quality. Only compute retained output samples.
const kernels=new Map();
function decimator(n){
  if(kernels.has(n))return kernels.get(n);
  const a=new Float64Array(16*n+1);
  let sum=0;
  for(let i=0;i<a.length;i++){
    const t=i-8*n, w=tau*i/(16*n);
    a[i]=(t?Math.sin(.9*Math.PI*t/n)/(Math.PI*t):.9/n)*(.42-.5*Math.cos(w)+.08*Math.cos(2*w));
    sum+=a[i];
  }
  for(let i=0;i<a.length;i++)a[i]/=sum;
  kernels.set(n,a);return a;
}
class Filter {
  constructor(type,sr){
    this.type=type;this.sr=sr;this.z=new Float64Array(6);
    // Defer the long delay until the first active block of a scheduled voice.
    this.pos=0;
  }
  tune(f,r){
    if(this.type==='off')return;
    if(this.type==='comb'&&!this.delay)this.delay=new Float32Array(Math.ceil(this.sr/30)+2);
    f=clip(f,30,this.sr*.43);
    this.g=Math.tan(Math.PI*f/this.sr);
    this.k=1/(.55+r);
    this.res=r/18;
    this.lag=this.sr/f;
    if(this.type==='formant')this.g2=Math.tan(Math.PI*Math.min(f*2.7/this.sr,.43));
  }
  step(x){
    const z=this.z,g=this.g,k=this.k;
    switch(this.type){
      case 'off':return x;
      case 'comb':{
        const a=this.delay,i=this.pos,t=(i+a.length-this.lag)%a.length,j=Math.floor(t);
        const y=a[j]+(a[(j+1)%a.length]-a[j])*(t-j);
        a[i]=Math.tanh(x+y*this.res*.98);this.pos=(i+1)%a.length;
        return .6*(x+y);
      }
      case 'acid':
      case 'ladder':{
        const acid=this.type==='acid', b=g/(1+g);
        let y=Math.tanh((acid?1.8:1)*x-this.res*(acid?4.6:4.3)*z[3]);
        for(let i=0;i<4;i++){const v=(y-z[i])*b;y=v+z[i];z[i]=y+v;}
        return acid?Math.tanh(1.7*(y-.28*z[0])):y;
      }
      default:{
        const high=(x-(k+g)*z[0]-z[1])/(1+g*(k+g));
        const band=g*high+z[0],low=g*band+z[1];
        z[0]=g*high+band;z[1]=g*band+low;
        switch(this.type){
          case 'highpass':return high;
          case 'bandpass':return band*k;
          case 'notch':return low+high;
          case 'svf':return low+.5*band*k;
          case 'formant':{
            const h=this.g2,q=.14+.25*k;
            const hp=(x-(q+h)*z[2]-z[3])/(1+h*(q+h)),bp=h*hp+z[2];
            z[2]=h*hp+bp;z[3]+=2*h*bp;
            return band*k+.7*bp*q;
          }
          default:return low;
        }
      }
    }
  }
}
class Color {
  constructor(q,sr,n){
    this.q=q;this.gain=1+q.amount*24;
    this.trim=q.compensate==='on'?1/Math.sqrt(this.gain):1;
    this.low=0;this.dc=0;this.last=0;this.tick=0;
    this.split=1-Math.exp(-tau*q.protectHz/sr);
    this.hp=1-Math.exp(-tau*12/sr);
    this.hold=n*(2+Math.floor(q.amount*46));
    this.steps=2**Math.round(15-13*q.amount);
  }
  step(x,mix){
    const q=this.q;
    if(q.distortion==='off'||mix===0)return x;
    this.low+=this.split*(x-this.low);
    const dry=x-this.low,u=dry*this.gain;
    let wet;
    switch(q.distortion){
      case 'soft':wet=Math.tanh(u);break;
      case 'hard':wet=clip(u,-1,1);break;
      case 'tube':wet=Math.tanh(u+.42)-Math.tanh(.42);break;
      case 'tape':this.last+=.28*(Math.tanh(u+.1*this.last)-this.last);wet=this.last;break;
      case 'diode':wet=u>0?1-Math.exp(-u):-.3*(1-Math.exp(2*u));break;
      case 'fold':wet=2/Math.PI*Math.asin(Math.sin(u));break;
      case 'curve':wet=lookup(q.transfer,clip(.5+.5*u),false);break;
      case 'fuzz':wet=Math.sign(u)*(1-Math.exp(-Math.abs(u)*4));break;
      case 'crush':wet=Math.round(dry*this.steps)/this.steps;break;
      case 'reduce':if(this.tick++%this.hold===0)this.last=dry;wet=this.last;break;
    }
    if(q.distortion!=='crush'&&q.distortion!=='reduce')wet*=this.trim;
    this.dc+=this.hp*(wet-this.dc);
    return x+mix*(wet-this.dc-dry);
  }
}
function adsr(t,a,d,s){
  if(t<a)return t/a;
  return s+(1-s)*Math.max(0,1-(t-a)/d);
}
function random(i){
  let x=Math.imul(i+13,0x45d9f3b);
  x=Math.imul(x^(x>>>16),0x45d9f3b);
  return (x^(x>>>16))/2147483648;
}
function lfo(shape,t,curve,i){
  const p=fract(t),k=Math.floor(t)+i*701;
  switch(shape){
    case 'triangle':return 1-4*Math.abs(p-.5);
    case 'saw':return 2*p-1;
    case 'square':return p<.5?1:-1;
    case 'hold':return random(k);
    case 'random':return random(k)*(1-p)+random(k+1)*p;
    case 'curve':return lookup(curve,p);
    default:return sine(p);
  }
}
class QuadVoice extends AudioWorkletProcessor {
  constructor({processorOptions:o}){
    super();
    this.o=o;this.next=0;
    const {q,p,note}=o;
    this.start=Math.round(o.start*sampleRate);
    this.gate=o.gate;this.release=o.release;
    this.n=parseInt(q.quality,10);
    this.sr=sampleRate*this.n;
    this.sinc=decimator(this.n);
    this.ptr=0;this.sub=0;this.rng=1234567;
    this.channels=[0,1].map(()=>({a:new Filter(q.filterA,this.sr),b:new Filter(q.filterB,this.sr),
      color:new Color(q,this.sr,this.n),ring:new Float32Array(this.sinc.length)}));
    this.envs=[[Math.max(1,p.attackMs)/1000,Math.max(1,p.decayMs)/1000,p.sustain,o.release]];
    this.lfos=[];this.osc=[];
    this.src={velocity:note.velocity,key:(note.midi-60)/60};
    this.mod={};this.smooth={};
    for(const r of q.routes){this.mod[r.target]=0;this.smooth[r.target]=0;}
    this.targets=Object.keys(this.mod);
    for(let i=1;i<=4;i++){
      const e='env'+i,l='lfo'+i,k='osc'+i;
      this.src['macro'+i]=q['macro'+i];
      if(i>1)this.envs.push([q[e+'Attack']/1000,q[e+'Decay']/1000,q[e+'Sustain'],q[e+'Release']/1000]);
      this.lfos.push([q[l+'Shape'],q[l+'Beats']?o.bpm/(60*q[l+'Beats']):q[l+'Hz'],q[l+'Curve']]);
      if(q[k+'Wave']==='off'||(!q[k+'Level']&&!this.targets.includes(k+'Level')))continue;
      const count=clip(Math.round(p.unison||1),1,16);
      for(let j=0;j<count;j++){
        const spread=count>1?2*j/(count-1)-1:0;
        this.osc.push({k,spread,phase:fract(q[k+'Phase']+j*.381966),modPhase:0,
          detune:(q[k+'Cents']+spread*(p.unisonDetune??12))/100,
          scale:1/Math.sqrt(count),wave:q[k+'Wave'],seed:i*.317+j*.17});
      }
    }
    this.port.onmessage=({data})=>{
      if(data.controls){
        this.moves=[];
        for(const [object,entries] of [[p,data.base],[q,data.controls]]){
          for(const [key,value] of Object.entries(entries)){
            const from=object[key]??0;
            if(Number.isFinite(value)&&value!==from)this.moves.push({object,key,from,value});
          }
        }
        this.transition=0;
      }
      if(data.stop!==undefined){this.gate=Math.min(this.gate,Math.max(0,data.stop-o.start));this.release=data.fade;}
      if(data.midi!==undefined){o.previous=this.pitch??note.midi;note.midi=data.midi;this.changedAt=currentFrame/sampleRate-o.start;}
    };
  }
  control(t){
    const {o,src,mod,smooth}=this,{p,q,note}=o;
    if(this.moves){
      // Ramp continuous keyboard edits for 12 ms without retriggering the note.
      const progress=Math.min(1,(this.transition+=16)/(.012*sampleRate));
      for(const m of this.moves)m.object[m.key]=m.from+(m.value-m.from)*progress;
      src.macro1=q.macro1;src.macro2=q.macro2;src.macro3=q.macro3;src.macro4=q.macro4;
      if(progress===1)this.moves=null;
    }
    for(let i=0;i<4;i++){
      const [a,d,s,r]=this.envs[i], [shape,hz,curve]=this.lfos[i];
      src['env'+(i+1)]=adsr(Math.min(t,this.gate),a,d,s)*clip(1-(t-this.gate)/(i?r:this.release));
      src['lfo'+(i+1)]=lfo(shape,t*hz,curve,i);
    }
    for(const key of this.targets)mod[key]=0;
    for(const r of q.routes)mod[r.target]+=src[r.source]*r.depth;
    const alpha=t===0?1:1-Math.exp(-16/(.002*sampleRate));
    for(const key of this.targets){smooth[key]+=alpha*(mod[key]-smooth[key]);mod[key]=smooth[key];}
    const changes=o.changes;
    while(changes && this.next<changes.length && changes[this.next].step*o.stepSeconds<=t){
      const change=changes[this.next++];
      o.previous=this.pitch??note.midi;
      note.midi=change.midi;
      this.changedAt=change.step*o.stepSeconds;
    }
    src.key=(note.midi-60)/60;
    let pitch=note.midi;
    const elapsed=t-(this.changedAt??0);
    if(o.previous!==undefined&&p.portamentoMs>0)pitch+=(o.previous-pitch)*clip(1-elapsed*1000/p.portamentoMs);
    else pitch+=p.glideSemitones*clip(1-t/.065);
    if(note.slideTo!==undefined)pitch+=(note.slideTo-note.midi)*clip(1-(this.gate-t)/Math.max(.001,Math.min(this.gate*.72,(note.slideMs??110)/1000)));
    this.pitch=pitch;
    const hz=440*2**((pitch-69+12*(mod.pitch||0))/12);
    this.subD=hz*.5/this.sr;this.subGain=clip((p.subLevel||0)+(mod.sub||0));
    this.noise=clip((p.noiseLevel||0)+(mod.noise||0));
    this.mix=clip(q.mix+(mod.mix||0));
    this.pre=1+12*clip(q.pre+(mod.pre||0));
    this.post=1+12*clip(q.post+(mod.post||0));
    this.drive=1+8*clip(p.drive+(mod.drive||0));
    this.volume=clip(1+(mod.volume||0),0,2);
    const width=clip(q.width+(mod.width||0)),drift=clip(q.drift+25*(mod.drift||0),0,25);
    for(const a of this.osc){
      const k=a.k;
      const tune=q[k+'Tune']+a.detune+12*(mod[k+'Tune']||0)+drift*.01*sine(.23*t+a.seed);
      a.inc=clip(hz*2**(tune/12)/this.sr,0,.45);
      a.ratio=clip(q[k+'Ratio']+8*(mod[k+'Ratio']||0),.125,16);
      a.fm=clip(q[k+'FM']+(mod[k+'FM']||0));
      a.am=clip(q[k+'AM']+(mod[k+'AM']||0));
      a.ring=clip(q[k+'Ring']+(mod[k+'Ring']||0));
      a.sync=clip(q[k+'Sync']+8*(mod[k+'Sync']||0),1,12);
      a.pw=clip(q[k+'Pulse']+(mod[k+'Pulse']||0),.02,.98);
      a.warp=clip(q[k+'Warp']+(mod[k+'Warp']||0),-.95,.95);
      const pan=clip(q[k+'Pan']+a.spread*width+(mod.pan||0)+(mod[k+'Pan']||0),-1,1);
      const v=clip(q[k+'Level']+(mod[k+'Level']||0))*a.scale;
      a.left=v*Math.sqrt(1-pan);a.right=v*Math.sqrt(1+pan);
    }
    for(const c of this.channels){
      c.a.tune(p.cutoffHz*2**(5*(mod.cutoff||0)+4*(p.filterEnv||0)*src.env1),clip(p.resonance+18*(mod.resonance||0),0,18));
      c.b.tune(q.cutoffB*2**(5*(mod.cutoffB||0)),clip(q.resonanceB+18*(mod.resonanceB||0),0,18));
    }
  }
  filter(c,x){
    if(this.pre>1)x=Math.tanh(x*this.pre);
    let y=c.a.step(x);
    if(this.o.q.filterB!=='off')y=this.o.q.routing==='parallel' ? .5*(y+c.b.step(x)):c.b.step(y);
    if(this.post>1)y=Math.tanh(y*this.post);
    if(this.drive>1)y=Math.tanh(y*this.drive);
    return c.color.step(y,this.mix);
  }
  process(inputs,outputs){
    const out=outputs[0],{note,p}=this.o,[a,d,s]=this.envs[0];
    if(currentFrame+out[0].length<=this.start)return true;
    const end=(this.gate+this.release)*sampleRate;
    for(let i=0;i<out[0].length;i++){
      const frame=currentFrame+i-this.start;
      if(frame<0)continue;
      if(frame>=end)return false;
      const t=frame/sampleRate;
      if(frame%16===0||this.pitch===undefined)this.control(t);
      const amp=adsr(Math.min(t,this.gate),a,d,s)*clip(1-(t-this.gate)/this.release)*note.velocity*this.volume*.48;
      for(let h=0;h<this.n;h++){
        this.rng=Math.imul(this.rng,1664525)+1013904223|0;
        let l=this.subGain*sine(this.sub)+this.noise*this.rng/4294967296,r=l;
        this.sub=fract(this.sub+this.subD);
        for(const v of this.osc){
          const m=v.fm||v.am||v.ring?sine(v.modPhase):0;
          let u=fract(v.phase*v.sync);
          if(v.warp)u+=v.warp*sine(u)/tau;
          const y=wave(v.wave,u,Math.min(.48,v.inc*v.sync),v.pw,p.wavetable)*(1-v.am*.5*(1-m))*(1-v.ring+v.ring*m);
          l+=y*v.left;r+=y*v.right;
          v.modPhase=fract(v.modPhase+v.inc*v.ratio);
          v.phase=fract(v.phase+v.inc*(1+3*v.fm*m));
        }
        this.channels[0].ring[this.ptr]=this.filter(this.channels[0],l);
        this.channels[1].ring[this.ptr]=this.filter(this.channels[1],r);
        if(++this.ptr===this.sinc.length)this.ptr=0;
      }
      for(let ch=0;ch<2;ch++){
        const buf=this.channels[ch].ring;
        let j=this.ptr,y=0;
        if(this.n===1)y=buf[j?j-1:buf.length-1];
        else for(let k=0;k<buf.length;k++){y+=buf[j]*this.sinc[k];if(++j===buf.length)j=0;}
        out[ch][i]=Number.isFinite(y)?clip(y*amp,-1,1):0;
      }
    }
    return true;
  }
}
registerProcessor('beatcut-quad',QuadVoice);
