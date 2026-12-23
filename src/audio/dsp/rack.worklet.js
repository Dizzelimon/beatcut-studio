// Fixed built-in audio processors. Only bounded parameter data crosses the port.
const tau=2*Math.PI;
const amplitude=db=>10**(db/20);
const db=x=>20*Math.log10(Math.max(1e-8,x));
const pole=ms=>1-Math.exp(-1000/(ms*sampleRate));
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
class PairFilter {
  constructor(){this.a=[0,0];this.b=[0,0];}
  tune(hz,q){
    this.g=Math.tan(Math.PI*Math.min(hz/sampleRate,.45));
    this.k=1/q;
    this.inv=1/(1+this.g*(this.g+this.k));
  }
  step(x,c){
    const high=(x-(this.g+this.k)*this.a[c]-this.b[c])*this.inv;
    const band=this.a[c]+this.g*high;
    this.low=this.b[c]+this.g*band;
    this.a[c]=band+this.g*high;this.b[c]=this.low+this.g*band;
    this.high=high;
    return band*this.k;
  }
}
class Band {
  constructor(){this.env=0;this.gain=1;}
  tune(q,name){
    this.threshold=q[name+'Threshold'];
    this.slope=1/q[name+'Ratio']-1;
    this.trim=q[name+'Gain'];
  }
  step(l,r,attack,release){
    const peak=Math.max(Math.abs(l),Math.abs(r));
    this.env+=(peak-this.env)*(peak>this.env?attack:release);
    const desired=amplitude(this.trim+this.slope*Math.max(0,db(this.env)-this.threshold));
    this.gain+=.025*(desired-this.gain);
    return this.gain;
  }
}

// Four Hann-windowed read heads per channel. Pitch changes the read increment,
// independent of the spacing between successive grains.
class Grain {
  constructor(){
    this.size=Math.ceil(2.2*sampleRate);
    this.ring=new Float32Array(this.size);
    this.pos=0;this.age=0;this.wet=0;
    this.heads=Array.from({length:4},()=>({read:0,age:Infinity,len:1,speed:1}));
    this.next=0;this.seed=1729;
  }
  step(x,q){
    const size=this.size;
    this.ring[this.pos]=x+Math.tanh(this.wet)*q.grainFeedback;
    if(this.age--<=0){
      const h=this.heads[this.next++%4];
      h.len=Math.round(q.grainMs*sampleRate/1000);
      h.speed=2**(q.grainPitch/12)*(q.grainReverse?-1:1);
      this.seed=Math.imul(this.seed,1664525)+1013904223|0;
      const delay=Math.max(2,Math.round((q.grainDelay+q.grainSpread*this.seed/2147483648)*sampleRate/1000));
      h.read=(this.pos+size-delay-Math.max(0,h.speed-1)*h.len)%size;
      h.age=0;
      this.age=Math.max(1,Math.round(h.len/4))-1;
    }
    let y=0;
    for(const h of this.heads){
      if(h.age>=h.len)continue;
      const j=Math.floor(h.read),f=h.read-j;
      const v=this.ring[j]+(this.ring[(j+1)%size]-this.ring[j])*f;
      y+=.25*(1-Math.cos(tau*h.age/h.len))*v;
      h.age++;h.read=(h.read+h.speed+size)%size;
    }
    this.pos=(this.pos+1)%size;
    this.wet=y;
    return x+(y-x)*q.grainMix;
  }
}

const size=1024,hop=size/4;
const win=Float64Array.from({length:size},(_,i)=>.5-.5*Math.cos(tau*i/size));
function fft(re,im,inverse){
  for(let i=1,j=0;i<size;i++){
    let b=size>>1;
    while(j&b){j^=b;b>>=1;}
    j|=b;
    if(i<j){
      const r=re[i],m=im[i];re[i]=re[j];im[i]=im[j];re[j]=r;im[j]=m;
    }
  }
  for(let n=2;n<=size;n*=2){
    for(let k=0;k<n/2;k++){
      const angle=(inverse?1:-1)*tau*k/n,a=Math.cos(angle),b=Math.sin(angle);
      for(let i=k;i<size;i+=n){
        const j=i+n/2,x=re[j]*a-im[j]*b,y=re[j]*b+im[j]*a;
        re[j]=re[i]-x;im[j]=im[i]-y;re[i]+=x;im[i]+=y;
      }
    }
  }
}
class Freeze {
  constructor(){
    this.history=new Float32Array(size+hop);
    this.re=new Float64Array(size);this.im=new Float64Array(size);
    this.mag=new Float64Array(size/2+1);this.phase=this.mag.slice();this.delta=this.mag.slice();
    this.sum=new Float32Array(size);
    this.pos=0;this.count=0;this.active=false;this.frames=0;
  }
  analyze(offset){
    const n=this.history.length;
    for(let i=0;i<size;i++){
      this.re[i]=this.history[(this.pos+offset+i)%n]*win[i];
      this.im[i]=0;
    }
    fft(this.re,this.im,false);
  }
  capture(){
    this.analyze(0);
    for(let k=0;k<=size/2;k++)this.phase[k]=Math.atan2(this.im[k],this.re[k]);
    this.analyze(hop);
    for(let k=0;k<=size/2;k++){
      const angle=Math.atan2(this.im[k],this.re[k]);
      this.delta[k]=angle-this.phase[k];
      this.phase[k]=angle;
      this.mag[k]=Math.hypot(this.re[k],this.im[k]);
    }
    this.sum.fill(0);this.count=0;
  }
  synthesize(){
    for(let k=0;k<=size/2;k++){
      const a=this.phase[k];
      this.re[k]=this.mag[k]*Math.cos(a);
      this.im[k]=this.mag[k]*Math.sin(a);
      this.phase[k]+=this.delta[k];
      if(k>0&&k<size/2){this.re[size-k]=this.re[k];this.im[size-k]=-this.im[k];}
    }
    fft(this.re,this.im,true);
    for(let i=0;i<size;i++)this.sum[(this.count+i)%size]+=this.re[i]*win[i]/(1.5*size);
  }
  step(x,q,beat,bpm){
    this.history[this.pos]=x;this.frames++;
    this.pos=(this.pos+1)%this.history.length;
    const elapsed=beat-q.freezeBeat,remaining=q.freezeBeats-elapsed;
    if(elapsed<0||remaining<=0){this.active=false;return x;}
    if(!this.active){
      if(this.frames<this.history.length)return x;
      this.capture();this.active=true;
    }
    if(this.count%hop===0)this.synthesize();
    const j=this.count%size,y=this.sum[j];this.sum[j]=0;
    const fade=clamp(Math.min(this.count++/size,remaining*60*sampleRate/(bpm*size)));
    return x+fade*q.freezeMix*(y-x);
  }
}
// Analytic signal via an odd-symmetric, Blackman-windowed Hilbert FIR.
// The in-phase path has the same 127-frame delay as the quadrature path.
const hilbert=Float64Array.from({length:64},(_,i)=>{
  const k=2*i+1;
  return 2/(Math.PI*k)*(.42+.5*Math.cos(Math.PI*k/128)+.08*Math.cos(tau*k/128));
});
class Shifter {
  constructor(){
    this.ring=new Float32Array(256);this.pos=0;
  }
  step(x,cos,sin,mix){
    const p=this.pos,center=p-127;
    this.ring[p]=x;this.pos=(p+1)&255;
    let quad=0;
    for(let i=0;i<64;i++){
      const k=2*i+1;
      quad+=hilbert[i]*(this.ring[(center-k)&255]-this.ring[(center+k)&255]);
    }
    const dry=this.ring[center&255];
    return dry+mix*(dry*(cos-1)-quad*sin);
  }
}

// Normalized Hadamard feedback with four different delay lengths.
// Each line loses 60 dB after the requested decay time before damping.
class Room {
  constructor(){
    this.lines=[1493,1747,1999,2137].map(n=>new Float32Array(Math.round(n*sampleRate/48000)));
    this.pos=new Uint32Array(4);this.state=new Float64Array(4);
    this.left=0;this.right=0;
  }
  tune(q){
    this.gain=this.lines.map(line=>10**(-3*line.length/(sampleRate*q.roomDecay)));
    this.lpf=1-Math.exp(-tau*q.roomDamping/sampleRate);
  }
  step(l,r,mix){
    const y=this.state;
    for(let i=0;i<4;i++)y[i]+=this.lpf*(this.lines[i][this.pos[i]]-y[i]);
    const a=y[0]+y[1],b=y[0]-y[1],c=y[2]+y[3],d=y[2]-y[3];
    this.left=l+mix*(.5*(a-d)-l);
    this.right=r+mix*(.5*(b+c)-r);
    this.write(0,.5*l,.5*(a+c));this.write(1,.5*r,.5*(b+d));
    this.write(2,-.5*r,.5*(a-c));this.write(3,.5*l,.5*(b-d));
  }
  write(i,x,feedback){
    const line=this.lines[i];
    line[this.pos[i]]=x+this.gain[i]*feedback;
    this.pos[i]=(this.pos[i]+1)%line.length;
  }
}

class TrackProcessor extends AudioWorkletProcessor {
  constructor({processorOptions:{settings,clock}}){
    super();
    this.clock=clock;this.clocks=[];
    this.reset();this.configure(settings);
    this.port.onmessage=({data})=>{
      if(data.dispose)this.disposed=true;
      if(data.settings)this.configure(data.settings);
      if(data.clock){
        if(data.reset){
          this.clocks.length=0;this.reset();this.configure(this.q);
          this.clock=data.clock;
          return;
        }
        this.clocks.push(data.clock);
      }
    };
  }
  reset(){
    this.low=new PairFilter();this.high=new PairFilter();this.eq=new PairFilter();
    this.bands=[new Band(),new Band(),new Band()];
    this.gate=0;this.hold=0;this.fast=0;this.slow=0;this.detector=0;
    this.eqGain=0;this.level=1;this.width=1;
    this.grains=null;this.freeze=null;this.room=null;this.shift=null;this.phase=0;
  }
  configure(q){
    this.q=q;
    this.low.tune(q.lowHz,Math.SQRT1_2);
    this.high.tune(q.highHz,Math.SQRT1_2);
    this.eq.tune(q.eqHz,q.eqQ);
    ['low','mid','high'].forEach((name,i)=>this.bands[i].tune(q,name));
    this.ga=pole(q.gateAttack);this.gr=pole(q.gateRelease);
    this.fastA=pole(1);this.fastR=pole(32);this.slowA=pole(33);this.slowR=pole(130);
    this.attack=pole(q.attackMs);this.release=pole(q.releaseMs);
    this.ea=pole(q.eqAttack);this.er=pole(q.eqRelease);
    this.ceiling=amplitude(q.clipDb);
    this.threshold=amplitude(q.gateDb);
    if(q.roomMix>0){this.room??=new Room();this.room.tune(q);}else this.room=null;
    if(q.shiftMix>0&&q.shiftHz!==0)this.shift??=[new Shifter(),new Shifter()];else this.shift=null;
    this.increment=tau*q.shiftHz/sampleRate;
    if(q.grainMix>0)this.grains??=[new Grain(),new Grain()];else this.grains=null;
    if(q.freezeMix>0)this.freeze??=[new Freeze(),new Freeze()];else this.freeze=null;
    if(q.gate==='off')this.gate=1;
    this.width=q.width/100;
  }
  process(inputs,outputs){
    if(this.disposed)return false;
    const input=inputs[0],out=outputs[0],q=this.q;
    for(let i=0;i<out[0].length;i++){
      let l=input[0]?.[i]??0,r=input[1]?.[i]??l;
      if(!Number.isFinite(l))l=0;
      if(!Number.isFinite(r))r=0;
      const t=(currentFrame+i)/sampleRate;
      // A scheduled play/seek has a short silent lead-in. Exclude it from capture.
      if(t<this.clock.time){out[0][i]=0;out[1][i]=0;continue;}
      while(this.clocks.length&&t>=this.clocks[0].time)this.clock=this.clocks.shift();
      const bpm=this.clock.bpm,beat=this.clock.beat+(t-this.clock.time)*bpm/60;
      const peak=Math.max(Math.abs(l),Math.abs(r));
      if(q.gate!=='off'||q.transient||q.body){
        this.fast+=(peak-this.fast)*(peak>this.fast?this.fastA:this.fastR);
        this.slow+=(this.fast-this.slow)*(this.fast>this.slow?this.slowA:this.slowR);
        if(q.gate!=='off'){
          if(this.fast>=this.threshold)this.hold=q.gateHold*.001*sampleRate;
          else if(this.hold>0)this.hold--;
          const g=this.hold>0||this.fast>=this.threshold?1:
            q.gate==='gate'?0:clamp((this.fast/this.threshold)**(q.gateRatio-1));
          this.gate+=(g-this.gate)*(g>this.gate?this.ga:this.gr);
        }
        const onset=clamp((this.fast-this.slow)/Math.max(1e-5,this.fast));
        this.level+=.015*(amplitude(q.body+(q.transient-q.body)*onset)-this.level);
        l*=this.level*this.gate;r*=this.level*this.gate;
      }
      if(q.multiband){
        this.low.step(l,0);const ll=this.low.low;
        this.low.step(r,1);const lr=this.low.low;
        this.high.step(l,0);const hl=this.high.high;
        this.high.step(r,1);const hr=this.high.high;
        // Complementary residual guarantees exact reconstruction at unity.
        const ml=l-ll-hl,mr=r-lr-hr;
        const a=this.bands[0].step(ll,lr,this.attack,this.release);
        const b=this.bands[1].step(ml,mr,this.attack,this.release);
        const c=this.bands[2].step(hl,hr,this.attack,this.release);
        if(q.listen==='off'){
          l+=q.parallel*((a-1)*ll+(b-1)*ml+(c-1)*hl);
          r+=q.parallel*((a-1)*lr+(b-1)*mr+(c-1)*hr);
        }else if(q.listen==='low'){l=ll*a;r=lr*a;}
        else if(q.listen==='mid'){l=ml*b;r=mr*b;}
        else {l=hl*c;r=hr*c;}
      }
      if(q.eqMode!=='off'){
        const stereo=q.eqMode==='stereo',side=q.eqMode==='side';
        const x=this.eq.step(stereo?l:.5*(l+(side?-r:r)),0);
        const y=stereo?this.eq.step(r,1):side?-x:x;
        const magnitude=Math.max(Math.abs(x),Math.abs(y));
        this.detector+=(magnitude-this.detector)*(magnitude>this.detector?this.ea:this.er);
        const amount=clamp((db(this.detector)-q.eqThreshold)/12);
        this.eqGain+=.01*(amplitude(q.eqGain+q.eqDepth*amount)-1-this.eqGain);
        l+=x*this.eqGain;r+=y*this.eqGain;
      }
      if(q.shapeMix){
        const curve=q.shape,u=(beat/q.shapeBeats-Math.floor(beat/q.shapeBeats))*curve.length;
        const j=Math.floor(u)%curve.length,frac=u-Math.floor(u);
        const g=1+q.shapeMix*(curve[j]+(curve[(j+1)%curve.length]-curve[j])*frac-1);
        l*=g;r*=g;
      }
      if(this.shift){
        const c=Math.cos(this.phase),s=Math.sin(this.phase);
        l=this.shift[0].step(l,c,s,q.shiftMix);r=this.shift[1].step(r,c,s,q.shiftMix);
        this.phase=(this.phase+this.increment)%tau;
      }
      if(this.grains){l=this.grains[0].step(l,q);r=this.grains[1].step(r,q);}
      if(this.freeze){l=this.freeze[0].step(l,q,beat,bpm);r=this.freeze[1].step(r,q,beat,bpm);}
      if(this.room){this.room.step(l,r,q.roomMix);l=this.room.left;r=this.room.right;}
      if(this.width!==1){
        const m=.5*(l+r),s=.5*(l-r)*this.width;
        l=m+s;r=m-s;
      }
      const limit=q.clipper?this.ceiling:16;
      out[0][i]=Number.isFinite(l)?clamp(l,-limit,limit):0;
      out[1][i]=Number.isFinite(r)?clamp(r,-limit,limit):0;
    }
    return true;
  }
}
registerProcessor('beatcut-track-rack',TrackProcessor);
