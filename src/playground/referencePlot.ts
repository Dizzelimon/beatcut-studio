import type {Report} from '@audio/dsp/Reference';

export function drawReport(canvas:HTMLCanvasElement,data:Report,view='all'){
  const panes=['waveform','spectrogram','dynamics','correlation'].filter(v=>v===view||view==='all');
  const w=960,h=136,x=90,inner=w-x-14;
  canvas.width=w;canvas.height=panes.length*h+44;
  const g=canvas.getContext('2d')!;
  g.fillStyle='#10141f';g.fillRect(0,0,w,canvas.height);
  g.font='13px monospace';
  const traces=data.trace;
  panes.forEach((v,i)=>{
    const top=14+i*h,hh=h-22;
    const label=v==='dynamics'?['0 dB','−60 dB']:v==='correlation'?['+1','−1']:v==='waveform'?['1','0']:['16 kHz','20 Hz'];
    g.fillStyle='#cbd5e1';g.fillText(v,4,top+14);g.fillText(label[0],4,top+38);g.fillText(label[1],4,top+hh);
    g.fillStyle='#1b2537';g.fillRect(x,top,inner,hh);
    if(v==='spectrogram'){
      const frames=data.spectrogram,step=inner/frames.length;
      frames.forEach((row,j)=>row.forEach((db,k)=>{
        const u=Math.max(0,Math.min(1,(db+85)/80));
        g.fillStyle='hsl('+(240-u*210)+' 85% '+(9+u*61)+'%)';
        g.fillRect(x+j*step,top+(row.length-1-k)*hh/row.length,Math.ceil(step),Math.ceil(hh/row.length));
      }));
      return;
    }
    g.fillStyle='#5e7188';g.fillRect(x,top+hh/2,inner,1);
    g.strokeStyle=v==='waveform'?'#43d7bc':v==='dynamics'?'#fac770':'#ab9afb';
    g.beginPath();
    for(let j=0;j<inner;j++){
      const list=traces.slice(Math.floor(j*traces.length/inner),Math.ceil((j+1)*traces.length/inner));
      if(v==='waveform'){
        const lo=Math.max(-1,Math.min(...list.map(t=>t.lo))),hi=Math.min(1,Math.max(...list.map(t=>t.hi)));
        g.moveTo(x+j,top+hh*(1-hi)/2);g.lineTo(x+j,top+hh*(1-lo)/2);
      }else{
        const y=v==='dynamics'?Math.min(1,Math.max(0,-list[0].rmsDb/60)):(1-(list[0].correlation??0))/2;
        g.lineTo(x+j,top+y*hh);
      }
    }
    g.stroke();
  });
  g.fillStyle='#d2dae6';
  for(let i=0;i<=5;i++)g.fillText((i*data.duration/5).toFixed(1)+'s',x+(inner-48)*i/5,canvas.height-10);
}
