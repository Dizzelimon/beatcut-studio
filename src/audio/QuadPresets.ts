import type { InstrumentPatch } from '@shared/types/instrument';
import type { Quad } from '../shared/quad';

export function quadPresets(base:InstrumentPatch){
  const voice=(name:string,patch:Partial<InstrumentPatch>,quad:Quad)=>({name,category:'Quad',patch:{
    ...base, chorus:0, reverb:0, drive:0, filterEnv:0, volume:.69, ...patch, quad:{quality:'2x',...quad},
  }});
  return [
    voice('Industrial Reese',{attackMs:14,cutoffHz:740,unison:3,unisonDetune:12,sustain:.86,subLevel:.55,portamentoMs:82},
      {mode:'legato',osc1Cents:-12,osc2Cents:13,osc2Level:.42,osc3Wave:'pulse',osc3Tune:12,osc3Level:.16,
       filterA:'ladder',filterB:'notch',cutoffB:680,resonanceB:4,distortion:'tube',protectHz:115,mix:.56,drift:4,
       lfo1Beats:4,routes:[{source:'lfo1',target:'cutoffB',depth:.23},{source:'macro1',target:'cutoff',depth:.54}]}),
    voice('Acid Predator 303',{attackMs:2,decayMs:160,sustain:.37,releaseMs:62,cutoffHz:260,resonance:13,portamentoMs:53},
      {mode:'legato',filterA:'acid',osc2Wave:'pulse',osc2Level:.22,osc2Pulse:.32,pre:.13,distortion:'diode',mix:.4,
       env2Decay:190,routes:[{source:'env2',target:'cutoff',depth:.73},{source:'velocity',target:'pre',depth:.14}]}),
    voice('French Electro Saw',{unison:4,unisonDetune:18,attackMs:6,cutoffHz:2300,releaseMs:120,chorus:.16},
      {width:.88,osc1Level:.43,osc2Tune:12,osc2Level:.21,osc3Wave:'pulse',osc3Level:.14,osc3Sync:2.4,
       osc4Wave:'triangle',osc4Level:.17,osc4Tune:-12,filterB:'highpass',cutoffB:95,distortion:'tape',mix:.44,
       lfo1Beats:1,lfo1Shape:'curve',lfo1Curve:[-1,-.5,.4,.7,.8,.5,.1,-.2],routes:[{source:'lfo1',target:'volume',depth:.72}]}),
    voice('Overdriven FM Bass',{attackMs:3,decayMs:240,cutoffHz:1960,subLevel:.4,sustain:.54},
      {osc1Wave:'sine',osc1Ratio:2.5,osc1FM:.12,osc2Wave:'triangle',osc2Ring:.32,osc2Level:.24,osc2Ratio:3,
       distortion:'fold',mix:.42,amount:.29,protectHz:95,env2Decay:280,routes:[{source:'env2',target:'osc1FM',depth:.62}]}),
    voice('VHS Nightmare Pad',{attackMs:380,decayMs:620,releaseMs:1400,unison:3,cutoffHz:1340,chorus:.38,reverb:.54,noiseLevel:.035},
      {osc1Wave:'triangle',osc2Wave:'pulse',osc2Level:.15,osc2Tune:7,osc3Level:.14,osc3Tune:12,drift:8,
       lfo1Shape:'random',lfo1Hz:.43,lfo2Hz:.19,filterB:'formant',cutoffB:640,routing:'parallel',
       routes:[{source:'lfo1',target:'osc2Pulse',depth:.27},{source:'lfo2',target:'cutoffB',depth:.19}]}),
    voice('Crunchy Electro Kick',{attackMs:1,decayMs:180,sustain:0,releaseMs:65,cutoffHz:5800,glideSemitones:28},
      {osc1Wave:'sine',osc1Tune:-12,osc2Wave:'triangle',osc2Level:.08,osc2Tune:12,env2Decay:15,env2Sustain:0,
       routes:[{source:'env2',target:'noise',depth:.5}],distortion:'hard',amount:.16,mix:.43}),
    voice('Metallic Percussion',{attackMs:1,decayMs:95,releaseMs:90,sustain:0,cutoffHz:580,noiseLevel:.2,reverb:.12},
      {osc1Wave:'sine',osc1Ring:.9,osc1Ratio:5.375,osc2Wave:'pulse',osc2Level:.26,osc2Tune:17.2,osc2FM:.59,
       filterA:'highpass',filterB:'comb',cutoffB:1800,resonanceB:11,distortion:'crush',amount:.81,mix:.3}),
  ];
}
