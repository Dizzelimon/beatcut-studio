// Fixed straight-line numeric interpreter. No source, objects or dynamic calls in the instruction stream.
const tau=2*Math.PI;
const bound=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
class Channel {
  constructor(code,seed){
    this.code=code;this.seed=seed;
    this.a=new Float64Array(80);this.b=new Float64Array(80);this.stack=new Float64Array(81);
    this.rate=sampleRate*code.factor;
    this.last=0;this.dc=0;this.old=0;this.out=0;
  }
  run(input,time,hz,velocity,bpm,values){
    const {ops,args}=this.code,s=this.stack,a=this.a,b=this.b,rate=this.rate;
    let top=0;
    for(let i=0;i<ops.length;i++){
      const op=ops[i];
      let y=0,x=0;
      if(op>=9&&op<=12||op===23||op>=26&&op<=29||op===35||op===36)y=s[--top];
      if(op>=9&&op!==24)x=s[--top];
      let v=0;
      switch(op){
        case 0:v=args[i];break;
        case 1:v=values[args[i]];break;
        case 2:v=hz;break;
        case 3:v=velocity;break;
        case 4:v=time;break;
        case 5:v=bpm;break;
        case 6:v=input;break;
        case 7:v=Math.PI;break;
        case 8:v=rate;break;
        case 9:v=x+y;break;
        case 10:v=x-y;break;
        case 11:v=x*y;break;
        case 12:v=Math.abs(y)<1e-8?0:x/y;break;
        case 13:v=-x;break;
        case 20:case 21:case 22:case 23:{
          const phase=a[i];
          v=op===20?Math.sin(tau*phase):op===21?2*phase-1:op===22?1-4*Math.abs(.5-phase):phase<bound(y,.01,.99)?1:-1;
          const next=phase+bound(x/rate,-.49,.49);
          a[i]=next-Math.floor(next);
          break;
        }
        case 24:this.seed=Math.imul(this.seed,1664525)+1013904223|0;v=this.seed/2147483648;break;
        case 25:v=Math.exp(-1000*time/Math.max(.1,x));break;
        case 26:case 27:case 28:{
          const g=Math.tan(Math.PI*bound(y/rate,.00001,.45));
          const high=(x-(g+Math.SQRT2)*a[i]-b[i])/(1+g*(g+Math.SQRT2));
          const band=a[i]+g*high,low=b[i]+g*band;
          a[i]=bound(band+g*high,-1e6,1e6);b[i]=bound(low+g*band,-1e6,1e6);
          v=op===26?low:op===27?high:band*Math.SQRT2;
          break;
        }
        case 29:v=a[i]=Math.max(Math.abs(x),a[i]*Math.exp(-1000/(rate*Math.max(.1,y))));break;
        case 30:v=Math.abs(x);break;
        case 31:v=Math.tanh(x);break;
        case 32:v=Math.sin(x);break;
        case 33:v=bound(x,-1,1);break;
        case 34:v=1-Math.abs(((x+1)%4+4)%4-2);break;
        case 35:v=Math.min(x,y);break;
        case 36:v=Math.max(x,y);break;
        case 37:v=Math.sqrt(Math.max(0,x));break;
      }
      s[top++]=Number.isFinite(v)?bound(v,-1e6,1e6):0;
    }
    return bound(s[0],-1,1);
  }
  frame(x,time,hz,velocity,bpm,values){
    const n=this.code.factor;
    let sum=0;
    for(let k=0;k<n;k++){
      const input=this.last+(x-this.last)*(k+1)/n;
      sum+=this.run(input,time+k/this.rate,hz,velocity,bpm,values);
    }
    this.last=x;
    // Block DC and limit both the excursion and slew of unpredictable patches.
    const raw=sum/n;
    this.dc=raw-this.old+.9985*this.dc;this.old=raw;
    this.out+=bound(bound(this.dc,-.98,.98)-this.out,-.45,.45);
    return this.out;
  }
}
class ProgramProcessor extends AudioWorkletProcessor {
  constructor({processorOptions:o}){
    super();
    const {code}=o;
    if(![1,2,4].includes(code.factor)||!code.ops.length||code.ops.length>80||code.ops.length!==code.args.length||
      code.values.length>12||code.cost>320)throw Error('DSP budget');
    this.effect=o.effect;
    this.clock=o.clock??{time:0,beat:0,active:true};
    this.clocks=[];
    this.left=new Channel(code,18181);this.right=o.effect?new Channel(code,27271):null;
    this.values=code.values.slice();this.target=code.values;
    this.start=o.start??0;this.gate=o.gate??0;this.release=o.release??.03;
    this.attack=Math.max(.003,o.attack||.003);this.decay=Math.max(.001,o.decay||.001);
    this.sustain=bound(o.sustain??1,0,1);
    this.bpm=o.bpm;this.hz=o.hz??440;this.velocity=bound(o.velocity??1,0,1);
    this.port.onmessage=({data})=>{
      if(data.dispose)this.disposed=true;
      if(data.clock){
        if(data.reset){
          this.clocks.length=0;this.clock=data.clock;
          this.left=new Channel(code,18181);this.right=new Channel(code,27271);
        }else if(this.clocks.length<64)this.clocks.push(data.clock);
      }
      if(Number.isFinite(data.stop)){this.gate=Math.min(this.gate,data.stop-this.start);this.release=bound(data.fade,.005,2);}
      if(Number.isFinite(data.hz))this.hz=data.hz;
      if(Number.isFinite(data.bpm))this.bpm=data.bpm;
      if(data.values?.length===this.values.length&&data.values.every(Number.isFinite))this.target=data.values;
    };
  }
  env(t){return t<this.attack?t/this.attack:this.sustain+(1-this.sustain)*Math.max(0,1-(t-this.attack)/this.decay);}
  process(inputs,outputs){
    if(this.disposed)return false;
    const out=outputs[0],input=inputs[0];
    if(!this.effect&&currentFrame+out[0].length<=this.start*sampleRate)return true;
    if(this.effect&&!this.clock.active&&!this.clocks.length)return true;
    for(let i=0;i<out[0].length;i++){
      const now=(currentFrame+i)/sampleRate;
      let t=now-this.start;
      if(this.effect){
        while(this.clocks.length&&now>=this.clocks[0].time)this.clock=this.clocks.shift();
        if(!this.clock.active||now<this.clock.time)continue;
        t=now-this.clock.time+this.clock.beat*60/this.bpm;
      }
      if(t<0)continue;
      if(!this.effect&&t>=this.gate+this.release)return false;
      for(let j=0;j<this.values.length;j++)this.values[j]+=.006*(this.target[j]-this.values[j]);
      if(this.effect){
        const l=input[0]?.[i]??0,r=input[1]?.[i]??l;
        out[0][i]=this.left.frame(Number.isFinite(l)?l:0,t,this.hz,1,this.bpm,this.values);
        out[1][i]=this.right.frame(Number.isFinite(r)?r:0,t,this.hz,1,this.bpm,this.values);
      }else{
        const env=this.env(Math.min(t,this.gate))*bound(1-(t-this.gate)/this.release,0,1);
        const y=this.left.frame(0,t,this.hz,this.velocity,this.bpm,this.values)*env*this.velocity*.65;
        out[0][i]=out[1][i]=Number.isFinite(y)?y:0;
      }
    }
    return true;
  }
}
registerProcessor('beatcut-program',ProgramProcessor);
