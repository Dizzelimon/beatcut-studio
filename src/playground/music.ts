import {buildProgram} from '@shared/dspProgram';
import { focusRange, productionScene } from './production';
import { createClipDefaults, createId, clamp } from '@shared/defaults';
import type { Project, MediaAsset, BeatPattern } from '@shared/types/project';
import {
  isInstrumentSequence,
  type InstrumentNote,
  type InstrumentPatch,
  type InstrumentSequence,
} from '@shared/types/instrument';
import { guideFromClip } from '@audio/midiWindow';
import { AudioEngine } from '@audio/AudioEngine';
import { computePeaks } from '@audio/WaveformGenerator';
import { INSTRUMENT_PRESETS } from '@audio/InstrumentEngine';
import { EFFECT_PRESETS } from '@audio/dsp/EffectPresets';
import { SOUND_FORGE_LIBRARY, renderSoundForgeBuffer } from '@audio/dsp/SoundForgeEngine';
import { VOCAL_STUDIO_PRESETS, renderVocalStudioBuffer } from '@audio/dsp/VocalStudioEngine';
import { loadRecordedBuffer, RECORDED_SOUNDS } from '@audio/RecordedSounds';
import { createDefaultBeatPattern, renderBeatPatternToBuffer } from '@audio/BeatMakerEngine';
import { GENRE_LIST, MOOD_LIST, parseCompositionPrompt } from '@audio/autocomposer/profiles';
import { composeSongAsync, assembleProjectFromSong } from '@audio/autocomposer/engine';
import { listen } from '@audio/autocomposer/listen';
import { defaultCompositionConfig, newSeed, type CompositionConfig } from '@audio/autocomposer/types';
import { VISUAL_PRESET_LIST } from '@shared/visualizer';
import type { Request } from '../shared/playground';
import { place, required, lookup, buffer, type Draft } from './editor';
export function catalog(p: Project, args: Request['args']) {
  const data: Record<string, readonly unknown[]> = {
    genres: GENRE_LIST.map(({ id, label, defaultBpm }) => ({ id, label, defaultBpm })),
    moods: MOOD_LIST.map(({ id, label }) => ({ id, label })),
    synth: INSTRUMENT_PRESETS.map(({ name, category }, preset) => ({ preset, name, category })),
    effects: EFFECT_PRESETS.map(({ id, name }) => ({ id, name })),
    vocal: VOCAL_STUDIO_PRESETS.map(({ id, name }) => ({ id, name })),
    forge: SOUND_FORGE_LIBRARY.map(({ id, category, params }) => ({ id, category, name: params.name })),
    sounds: RECORDED_SOUNDS.map(({ id, category, name, rootMidi, loop }) => ({
      id,
      name,
      category,
      rootMidi,
      loop,
    })),
    assets: p.assets.map(({ id, name, durationSeconds, sourceKind }) => ({
      id,
      name,
      durationSeconds,
      sourceKind,
    })),
    patterns: p.beatPatterns.map(({ id, name, stepCount }) => ({ id, name, stepCount })),
    pads: p.jamPads,
    visuals: VISUAL_PRESET_LIST,
  };
  const start = Number(args.offset ?? 0),
    rows = data[String(args.kind)].filter((x) =>
      JSON.stringify(x)
        .toLowerCase()
        .includes(String(args.query ?? '').toLowerCase()),
    );
  return { total: rows.length, items: rows.slice(start, start + 50) };
}
type Params = {
  trackId: string;
  clipId: string;
  assetId: string;
  beat: number;
  name?: string;
  action: string;
  patternId: string;
  presetId: string;
  soundId: string;
  padId: string;
  preset?: number;
  bars?: number;
  notes?: InstrumentNote[];
  index?: number;
  oscillator?: Partial<InstrumentPatch['oscillators'][0]>;
  sampleAssetId?: string;
  semitones?: number;
  startStep?: number;
  endStep?: number;
  grid?: number;
  velocity?: number;
  prompt?: string;
  guideClipId?: string;
  referenceId?: string;
  genre?: CompositionConfig['genre'];
  mode?: CompositionConfig['mode'];
  seed?: string;
  bpm?: number;
  swing?: number;
  kick?: number[];
  hihat?: number[];
  snare?: number[];
  clap?: number[];
};
export function addSound(
  draft: Draft,
  b: AudioBuffer,
  name: string,
  trackId?: string,
  beat = 0,
  beatPattern?: BeatPattern,
) {
  const id = createId('ast');
  const a: MediaAsset = {
    id,
    name,
    sourceKind: 'generated',
    originalPath: 'generated://' + id,
    path: 'generated://' + id,
    durationSeconds: b.duration,
    sampleRate: b.sampleRate,
    channels: b.numberOfChannels,
    ...computePeaks(b),
    beatPattern,
  };
  draft.getState().addAsset(a);
  AudioEngine.instance.registerBuffer(id, b);
  const c = trackId ? place(draft, a, trackId, beat) : undefined;
  return { assetId: id, clipId: c?.id };
}
function editNotes(seq: InstrumentSequence, a: Params) {
  const start = a.startStep ?? 0,
    end = a.endStep ?? seq.bars * 16;
  if (start >= end || end > seq.bars * 16) throw Error('Проверь границы нот');
  const inside = (n: InstrumentNote) => n.startStep >= start && n.startStep < end;
  const part = seq.notes.filter(inside).sort((x, y) => x.startStep - y.startStep || x.midi - y.midi);
  const outside = seq.notes.filter((n) => !inside(n));
  if (a.action === 'add' || a.action === 'replace') {
    const input = required(a.notes, 'notes');
    if (input.some((n) => !inside(n))) throw Error('Ноты выходят за пределы выделения');
    seq.notes = [...outside, ...(a.action === 'add' ? part : []), ...input];
  } else if (a.action === 'remove') seq.notes = outside;
  else {
    if (!part.length) throw Error('Нет подходящих нот');
    const onsets = part.map((n) => n.startStep),
      next = new Map<number, number>();
    let after = end;
    for (let i = part.length - 1; i >= 0; i--) {
      if (onsets[i + 1] !== undefined && onsets[i + 1] !== onsets[i]) after = onsets[i + 1];
      next.set(onsets[i], after);
    }
    let chord = 0;
    part.forEach((n, i) => {
      if (a.action === 'transpose') {
        const d = required(a.semitones, 'semitones');
        n.midi = clamp(n.midi + d, 0, 127);
        if (n.slideTo !== undefined) n.slideTo = clamp(n.slideTo + d, 0, 127);
      }
      if (a.action === 'velocity') n.velocity = required(a.velocity, 'velocity');
      if (a.action === 'legato') n.lengthSteps = next.get(n.startStep)! - n.startStep;
      if (a.action === 'quantize') {
        const g = a.grid ?? 1;
        n.startStep = clamp(Math.round(n.startStep / g) * g, start, end - 0.01);
      }
      if (a.action === 'strum') {
        chord = i && onsets[i] === onsets[i - 1] ? chord + 1 : 0;
        n.startStep = Math.min(end - 0.01, n.startStep + 0.09 * chord);
      }
      if (a.action === 'reverse') n.startStep = Math.max(start, end - (n.startStep + n.lengthSteps - start));
      n.lengthSteps = Math.min(n.lengthSteps, seq.bars * 16 - n.startStep);
    });
  }
  seq.notes.sort((x, y) => x.startStep - y.startStep);
}
export async function makeMusic(draft: Draft, r: Request, signal: AbortSignal): Promise<unknown> {
  const s = draft.getState(),
    p = s.project,
    a = r.args as unknown as Params;
  const {
    revision,
    previewOnly,
    clipId,
    trackId,
    assetId,
    action,
    presetId,
    beat,
    preset,
    index,
    oscillator,
    ...props
  } = r.args;
  const pos = a.beat ?? 0,
    tid = a.trackId;
  const asset = () =>
    required(
      p.assets.find((x) => x.id === assetId),
      'assetId',
    );
  const patch = (i: number) => structuredClone(required(INSTRUMENT_PRESETS[i], 'preset').patch);
  switch (r.name) {
    case 'voice_midi': {
      const { voiceNotes, knockPattern } = await import('@audio/VoiceSketch');
      const clipBuffer = buffer(p, assetId, 3600);
      const start = Number(r.args.offset ?? 0);
      if (r.args.mode === 'rhythm') {
        const kick = knockPattern(clipBuffer, p.bpm, start);
        if (!kick.some(Boolean)) throw Error('Не удалось найти удары');
        const target = tid ?? s.addTrack('beat', 'Мой ритм');
        return await makeMusic(
          draft,
          { ...r, name: 'beat', args: { trackId: target, kick, beat: pos, bars: 1, name: 'Мой ритм' } },
          signal,
        );
      }
      const guideNotes = await voiceNotes(
        clipBuffer,
        p.bpm,
        Number(r.args.grid ?? 0.5),
        r.args.scaleLock === false ? undefined : p.musicalScale,
        start,
        signal,
      );
      if (!guideNotes.length) throw Error('В записи не нашлось устойчивых нот');
      if (r.args.mode === 'arrange')
        return await makeMusic(
          draft,
          {
            ...r,
            name: 'compose',
            args: { guideNotes, mode: 'pro', bars: a.bars ?? 16, prompt: a.prompt, bpm: p.bpm },
          },
          signal,
        );
      return await makeMusic(
        draft,
        {
          ...r,
          name: 'write_midi',
          args: {
            trackId: tid ?? s.addTrack('melody', 'Напев'),
            beat: pos,
            name: 'Напев',
            notes: guideNotes,
            preset: a.preset ?? 0,
          },
        },
        signal,
      );
    }
    case 'create_dsp_effect':
    case 'update_dsp_program': {
      const updating=r.name==='update_dsp_program';
      if(Boolean(trackId)===Boolean(clipId))throw Error('DSP · choose trackId or clipId');
      if(clipId){
        if(props.enabled!==undefined)throw Error('DSP · enabled applies to effects');
        const c=lookup(p,clipId).clip;
        const midiData=required(c.midiData,'MIDI');
        const {program,cost}=buildProgram(props,'instrument',required(midiData.patch.program,'DSP'));
        s.updateClip(c.id,{midiData:{...midiData,patch:{...midiData.patch,program}}});
        return {clipId,cost};
      }
      const track=required(p.tracks.find(t=>t.id===tid),'trackId');
      const {program,cost}=buildProgram(props,'effect',updating?required(track.programFX,'DSP'):undefined);
      const bypassProgramFX=props.enabled===undefined?Boolean(updating&&track.bypassProgramFX):!props.enabled;
      s.updateTrack(track.id,{programFX:program,bypassProgramFX});
      return {trackId,cost,enabled:!bypassProgramFX};
    }
    case 'create_dsp_instrument':
    case 'create_instrument': {
      required(p.tracks.find(t => t.id === tid), 'trackId');
      const notes = a.notes ?? [];
      const bars = a.bars ?? Math.max(1, Math.ceil(notes.reduce((max, n) => Math.max(max, n.startStep + n.lengthSteps), 0) / 16));
      if (notes.some(n => n.startStep + n.lengthSteps > bars * 16)) throw Error('Проверь длину MIDI');
      const c = createClipDefaults('midi-virtual', a.name || 'Instrument', pos, bars * 4);
      c.midiData = { patch: patch(0), notes, bars, name: c.name };
      if(r.name==='create_dsp_instrument'){
        const {program}=buildProgram(props,'instrument');
        c.name=c.midiData.name=program.name;
        Object.assign(c.midiData.patch,{program,drive:0,delay:0,chorus:0,reverb:0,
          attackMs:4,decayMs:100,sustain:.85,releaseMs:90,volume:.7});
      }
      if (!isInstrumentSequence(c.midiData)) throw Error('Проверь ноты');
      s.addClip(tid, c);
      if (props.patch) await makeMusic(draft, { ...r, name: 'synth', args: { ...(props.patch as Record<string, unknown>), clipId: c.id } }, signal);
      return { clipId: c.id };
    }
    case 'update_instrument':
      return makeMusic(draft, { ...r, name: 'synth' }, signal);
    case 'write_midi': {
      const notes = required(a.notes, 'notes'),
        bars = a.bars ?? Math.ceil(notes.reduce((max, n) => Math.max(max, n.startStep + n.lengthSteps), 0) / 16);
      if (!notes.length || notes.some((n) => n.startStep + n.lengthSteps > bars * 16))
        throw Error('Проверь длину MIDI');
      const c = createClipDefaults('midi-virtual', a.name || 'MIDI', pos, bars * 4);
      c.midiData = { patch: patch(a.preset ?? 0), notes, bars, name: c.name };
      if (!isInstrumentSequence(c.midiData)) throw Error('Проверь ноты');
      s.addClip(tid, c);
      return { clipId: c.id };
    }
    case 'notes':
    case 'synth': {
      const c = lookup(p, clipId).clip,
        seq = structuredClone(required(c.midiData, 'MIDI-клип'));
      if (r.name === 'notes') editNotes(seq, a);
      else {
        if (a.preset !== undefined) seq.patch = patch(a.preset);
        if (a.oscillator) Object.assign(seq.patch.oscillators[a.index ?? 0], a.oscillator);
        if (a.sampleAssetId !== undefined) {
          if (a.sampleAssetId) buffer(p, a.sampleAssetId, 30);
          props.sampleAssetId = a.sampleAssetId || null;
        }
        const { waveAssetId, wavePosition, quad, classic, ...fields } = props;
        if (classic && quad) throw Error('Choose Quad or classic');
        if(classic||quad)delete seq.patch.program;
        if (classic) delete seq.patch.quad;
        if (quad && typeof quad === 'object') seq.patch.quad = { ...seq.patch.quad, ...quad };
        if (typeof waveAssetId === 'string') {
          if (waveAssetId) {
            seq.patch.wavetable = (await import('@audio/SampleLab')).extractCycle(
              buffer(p, waveAssetId, 30),
              Number(wavePosition ?? 0.2),
            );
            if (seq.patch.oscillators[0].wave === 'off')
              seq.patch.oscillators[0] = { wave: 'sine', level: 0.65, detune: 0, octave: 0 };
          } else delete seq.patch.wavetable;
        }
        if (Array.isArray(fields.zones)) for (const z of fields.zones) buffer(p, z.assetId, 30);
        Object.assign(seq.patch, fields);
      }
      if (!isInstrumentSequence(seq) || seq.notes.some((n) => n.startStep + n.lengthSteps > seq.bars * 16 + 0.001))
        throw Error('Проверь партию');
      s.updateClip(c.id, { midiData: seq });
      return { notes: seq.notes.length };
    }
    case 'sampler': {
      const source = asset();
      const { transformSound } = await import('@audio/SampleLab');
      const sounds = await transformSound(
        buffer(p, source.id, 30),
        r.args as unknown as import('@audio/SampleLab').LabOptions,
      );
      signal.throwIfAborted();
      const pads = p.jamPads.filter((pad) => !pad.assetId);
      if (r.args.pads && sounds.length > pads.length)
        throw Error('Недостаточно свободных пэдов. Выбери меньше частей.');
      return sounds.map((b, i) => {
        const title = source.name + ' · ' + String(action) + ' ' + (i + 1);
        const added = addSound(draft, b, title);
        if (r.args.pads)
          s.updateJamPad(pads[i].id, {
            assetId: added.assetId,
            label: title.slice(-36),
            loopBars: Math.max(1, Math.round((b.duration * p.bpm) / 240)),
            group: null,
          });
        return added;
      });
    }
    case 'recording': {
      const sound = required(
        RECORDED_SOUNDS.find((x) => x.id === a.soundId),
        'soundId',
      );
      return addSound(draft, await loadRecordedBuffer(sound.id), sound.name, tid, pos);
    }
    case 'forge': {
      const fx = required(
        SOUND_FORGE_LIBRARY.find((x) => x.id === presetId),
        'presetId',
      );
      return addSound(draft, await renderSoundForgeBuffer({ ...fx.params, ...props }), fx.params.name, tid, pos);
    }
    case 'vocal': {
      const fx = required(
        VOCAL_STUDIO_PRESETS.find((x) => x.id === presetId),
        'presetId',
      );
      const b = await renderVocalStudioBuffer(buffer(p, a.assetId, 90), { ...fx.settings, ...props });
      return addSound(draft, b, fx.name, tid, pos);
    }
    case 'beat': {
      const pat = a.patternId
        ? structuredClone(
            required(
              p.beatPatterns.find((x) => x.id === a.patternId),
              'patternId',
            ),
          )
        : createDefaultBeatPattern();
      if (pat.stepCount !== 16) throw Error('Выбери паттерн на 16 шагов');
      if (a.name) pat.name = a.name;
      if (a.swing !== undefined) pat.swing = a.swing;
      for (const l of pat.lanes) {
        const velocities = l.kind && a[l.kind];
        if (velocities)
          l.steps = Array.from({ length: 16 }, (_, i) => ({
            active: !!velocities[i],
            velocity: velocities[i] ?? 0,
          }));
      }
      s.setBeatPatterns(
        a.patternId ? p.beatPatterns.map((x) => (x.id === pat.id ? pat : x)) : [...p.beatPatterns, pat],
      );
      return {
        patternId: pat.id,
        ...(tid
          ? addSound(draft, await renderBeatPatternToBuffer(pat, p.bpm, a.bars ?? 2), pat.name, tid, pos, pat)
          : {}),
      };
    }
    case 'pad':
      required(
        p.jamPads.find((x) => x.id === a.padId),
        'padId',
      );
      if (assetId) asset();
      {
        const { padId, ...pad } = props;
        s.updateJamPad(a.padId, { ...pad, assetId: a.assetId || null });
        return { padId };
      }
    case 'compose': {
      const c = defaultCompositionConfig({
        ...parseCompositionPrompt(a.prompt || ''),
        mode: a.mode ?? 'balanced',
        seed: a.seed || newSeed(),
      });
      if (a.genre)
        c.genre = required(
          GENRE_LIST.find((x) => x.id === a.genre),
          'genre',
        ).id;
      if (a.bars) c.targetBars = a.bars;
      for (const k of ['dialogue', 'breath', 'densityWeight'] as const)
        if (typeof props[k] === 'number') c[k] = Number(props[k]);
      if (a.bpm) c.bpm = a.bpm;
      if (a.referenceId) {
        const ref = listen(buffer(p, a.referenceId), p.bpm);
        c.reference = ref.reference;
        c.followGroove = c.followForm = c.followTone = true;
        c.bpm = a.bpm ?? ref.bpm;
      }
      if (Array.isArray(r.args.guideNotes) && r.args.guideNotes.length) {
        c.guide = r.args.guideNotes as InstrumentNote[];
        c.skipIntro = true;
        c.extend = c.guide.every((n) => n.startStep + n.lengthSteps <= ((a.bars ?? 16) - 8) * 16);
      }
      if (a.guideClipId) c.guide = guideFromClip(lookup(p, a.guideClipId).clip, p);
      if (a.patternId)
        c.sourceBeat = required(
          p.beatPatterns.find((x) => x.id === a.patternId),
          'patternId',
        );
      for (const k of ['naturalKit', 'skipIntro', 'extend'] as const)
        if (typeof props[k] === 'boolean') c[k] = props[k];
      if (p.tracks.some((t) => t.clips.length)) {
        c.bpm = p.bpm;
        c.rootNote = p.musicalScale.root;
        c.scaleMode = p.musicalScale.mode;
        c.timeSignature = p.timeSignature;
      }
      const song = await composeSongAsync(c, undefined, signal);
      const add = await assembleProjectFromSong(song, {}, signal);
      s.insertArrangement(add);
      signal.throwIfAborted();
      const focus = focusRange(song);
      let balance;
      if (props.autoMix === true) {
        const { mix } = await import('./analysis');
        const result = await mix(
          draft,
          {
            ...r,
            name: 'smart_mix',
            args: { ...focus, strength: 0.64, headroom: !p.tracks.some((t) => t.clips.length) },
          },
          signal,
          new Set(add.tracks.map((t) => t.id)),
        );
        balance = {
          changes: result.changes,
          beforeLufs: result.before.lufs,
          afterLufs: result.after.lufs,
          warnings: result.after.warnings,
        };
      }
      const aspect = props.sceneAspect;
      if (!p.visualizer && (aspect === '9:16' || aspect === '16:9' || aspect === '1:1')) {
        s.setVisualizer(
          productionScene(song, add, aspect, typeof props.sceneTitle === 'string' ? props.sceneTitle : undefined),
        );
      }
      return {
        focus,
        balance,
        scene: aspect ? (p.visualizer ? 'kept' : aspect) : undefined,
        genre: c.genre,
        seed: c.seed,
        bpm: song.resolvedBpm,
        bars: song.totalBars,
        tracks: add.tracks.map((t) => t.id),
        evaluation: song.evaluation,
      };
    }
    case 'render_plugin':
    case 'freeze':
    case 'thaw':
      return (await import('./analysis')).freeze(draft, r, signal);
    case 'smart_mix':
      return (await import('./analysis')).mix(draft, r, signal);
    case 'visual_scene':
    case 'visual_key':
    case 'visual_layer':
    case 'video_clip':
    case 'cut_video':
      return (await import('./video')).video(draft, r);
    default:
      throw Error('Нет команды');
  }
}
