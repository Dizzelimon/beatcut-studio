/** Shared by AudioBuffer and transferred PCM channel arrays in offline workers. */
export interface SampleBuffer {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  getChannelData: (channel: number) => Float32Array;
}

// Quarter-sample phases of a symmetric Blackman-windowed sinc interpolator.
// This is an inter-sample estimate, not a certified broadcast meter.
const RADIUS = 10;
const phases = [.25,.5,.75].map(phase => {
  const kernel = new Float64Array(2*RADIUS);
  let sum = 0;
  for (let k=0;k<kernel.length;k++) {
    const x = Math.PI*(k-RADIUS+1-phase);
    const window = .42+.5*Math.cos(x/RADIUS)+.08*Math.cos(2*x/RADIUS);
    kernel[k] = Math.sin(x)/x*window;
    sum += kernel[k];
  }
  return kernel.map(v=>v/sum);
});

export function peak4x(samples: Float32Array, envelope?: Float32Array) {
  let maximum = 0;
  const [a,b,c]=phases;
  for (let i=-1;i<samples.length;i++) {
    const start=i-RADIUS+1;
    let x=0,y=0,z=0;
    const end=Math.min(a.length,samples.length-start);
    for(let k=Math.max(0,-start);k<end;k++){
      const s=samples[start+k];
      x+=s*a[k]; y+=s*b[k]; z+=s*c[k];
    }
    const peak=Math.max(Math.abs(x),Math.abs(y),Math.abs(z),i<0?0:Math.abs(samples[i]));
    maximum=Math.max(maximum,peak);
    if(envelope) {
      const index=Math.max(0,i);
      envelope[index]=Math.max(envelope[index],peak);
    }
  }
  return maximum;
}

/** Offline stereo-linked lookahead, no extra frames or shift of stems. */
export function limitTruePeak(buffer:SampleBuffer, ceilingDb=-1, releaseMs=90) {
  if(!Number.isFinite(ceilingDb)||ceilingDb>0||ceilingDb< -12||!Number.isFinite(releaseMs)||releaseMs<10||releaseMs>1000)
    throw Error('Invalid true peak limiter settings');
  const channels=Array.from({length:buffer.numberOfChannels},(_,c)=>buffer.getChannelData(c));
  const peaks=new Float32Array(buffer.length);
  const ceiling=10**(ceilingDb/20)-.0002; // room for PCM16 dither
  let max=0;
  for(const channel of channels) {
    for(let i=0;i<channel.length;i++)if(!Number.isFinite(channel[i]))channel[i]=0;
    max=Math.max(max,peak4x(channel,peaks));
  }
  if(max<=ceiling)return;
  // Calculate the maximum over the next 5 ms in linear time with a circular deque.
  const ahead=Math.max(1,Math.round(.005*buffer.sampleRate));
  const q=new Int32Array(ahead+2);
  let head=0,tail=0,gain=1;
  const release=1-Math.exp(-1000/(releaseMs*buffer.sampleRate));
  for(let i=0;i<peaks.length+ahead;i++){
    while(head<tail && q[head%q.length]<i-ahead)head++;
    if(i<peaks.length){
      while(head<tail && peaks[q[(tail-1)%q.length]]<=peaks[i])tail--;
      q[tail++%q.length]=i;
    }
    if(i<ahead)continue;
    const target=Math.min(1,ceiling/Math.max(1e-10,peaks[q[head%q.length]]));
    gain=target<gain?gain+(target-gain)*Math.min(1,8/ahead):gain+(target-gain)*release;
    const pos=i-ahead;
    gain=Math.min(gain,ceiling/Math.max(1e-10,peaks[pos]));
    for(const channel of channels)channel[pos]*=gain;
  }
  // Gain changes can introduce new inter-sample extrema. Verify the actual result.
  let measured=0;
  for(const channel of channels)measured=Math.max(measured,peak4x(channel));
  if(measured>ceiling){
    const trim=ceiling/measured;
    for(const channel of channels)for(let i=0;i<channel.length;i++)channel[i]*=trim;
  }
}
