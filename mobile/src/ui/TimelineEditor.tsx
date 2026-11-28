import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { EFFECT_PRESETS } from '@audio/dsp/EffectPresets';
import { clamp, MIN_CLIP_BEATS, TRACK_TYPE_META } from '@shared/defaults';
import type { AudioClip, MediaAsset, Track, TrackType } from '@shared/types/project';
import { endBeat, findClip } from '../core/projectEdits';
import type { MobileSession, SessionSnapshot } from '../core/session';
import { Enjoykin } from './Enjoykin';

export type Operation = (action: () => Promise<string | void>) => Promise<void>;

const Wave = memo(function Wave({ asset }: { asset?: MediaAsset }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !asset?.peaks.length) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ede3ff';
    for (let x = 0; x < canvas.width; x++) {
      const first = Math.floor(x * asset.peaks.length / canvas.width);
      const last = Math.max(first + 1, Math.ceil((x + 1) * asset.peaks.length / canvas.width));
      let peak = 0;
      for (let i = first; i < last; i++) peak = Math.max(peak, asset.peaks[i]);
      const height = Math.min(canvas.height, Math.max(1, peak * canvas.height));
      ctx.fillRect(x, (canvas.height - height) / 2, 1, height);
    }
  }, [asset]);
  return <canvas aria-hidden="true" ref={ref} width={192} height={22} />;
});

const ClipTile = memo(function ClipTile({ clip, asset, zoom, selected, onSelect }: {
  clip: AudioClip; asset?: MediaAsset; zoom: number; selected: boolean; onSelect: (id: string) => void;
}) {
  return <button className="clip-tile" data-clip={clip.id} type="button" aria-label={clip.name} aria-pressed={selected}
    style={{ left: clip.startBeat * zoom, width: Math.max(17, clip.durationBeats * zoom) }} onClick={() => onSelect(clip.id)}>
    <span>{clip.name}</span><Wave asset={asset} />
  </button>;
});

function TimelinePlayhead({ session, playing, cursor, zoom }: {
  session: MobileSession; playing: boolean; cursor: number; zoom: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      if (ref.current) ref.current.style.transform = `translateX(${(playing ? session.getPosition() : cursor) * zoom}px)`;
      if (playing) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [session, playing, cursor, zoom]);
  return <div aria-hidden="true" className="playhead" ref={ref} />;
}

export function NumberField({ label, value, min, max, step = 0.25, onValue }: {
  label: string; value: number; min: number; max: number; step?: number; onValue: (value: number) => void;
}) {
  return <label>{label}<input type="number" min={min} max={max} step={step} defaultValue={Number(value.toFixed(3))} key={value}
    onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
    onBlur={(event) => {
      const input = event.currentTarget;
      const next = input.valueAsNumber;
      input.value = Number(value.toFixed(3)).toString();
      if (Number.isFinite(next) && next !== value) onValue(clamp(next, min, max));
    }} /></label>;
}

export function Slider({ label, value, min = 0, max = 1, onValue }: {
  label: string; value: number; min?: number; max?: number; onValue: (value: number) => void;
}) {
  return <label>{label}<input type="range" value={value} min={min} max={max} step={0.01}
    onChange={(event) => onValue(event.currentTarget.valueAsNumber)} /></label>;
}

export function TimelineEditor({ session, state, disabled, run, selected, setSelected }: {
  session: MobileSession; state: SessionSnapshot; disabled: boolean; run: Operation;
  selected: string; setSelected: (id: string) => void;
}) {
  const { project, cursor, loop, mode } = state;
  const [zoom, setZoom] = useState(36);
  const [snap, setSnap] = useState(0.25);
  const [addType, setAddType] = useState<TrackType>('melody');
  const drag = useRef<{ x: number; width: number; id: string; start: number; duration: number; kind: 'move' | 'trim' } | null>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const selection = findClip(project, selected);
  const assets = useMemo(() => new Map(project.assets.map((asset) => [asset.id, asset])), [project.assets]);
  const bar = project.timeSignature[0];
  const maxEnd = Math.max(0, ...project.tracks.map(endBeat), cursor, loop.enabled ? loop.endBeat : 0);
  const bars = Math.ceil(maxEnd / bar) + 4;
  const gridWidth = bars * bar * zoom;
  const quantize = (value: number) => snap ? Math.round(value / snap) * snap : value;
  const atPointer = (clientX: number) => Math.max(0, quantize((clientX - (ruler.current?.getBoundingClientRect().left ?? 0)) / zoom));
  const handleLoop = (event: PointerEvent<HTMLButtonElement>, edge: 'startBeat' | 'endBeat') => {
    event.stopPropagation();
    const beat = atPointer(event.clientX);
    const next = edge === 'startBeat' ? Math.min(beat, loop.endBeat - MIN_CLIP_BEATS) : Math.max(beat, loop.startBeat + MIN_CLIP_BEATS);
    session.setLoop({ ...loop, [edge]: next });
  };
  const startDrag = (event: PointerEvent<HTMLButtonElement>, kind: 'move' | 'trim') => {
    if (!selection || disabled) return;
    const tile = [...(ruler.current?.parentElement?.querySelectorAll<HTMLButtonElement>('[data-clip]') ?? [])]
      .find((element) => element.dataset.clip === selected);
    if (!tile) return;
    const { clip } = selection;
    drag.current = { x: event.clientX, id: clip.id, width: clip.durationBeats * zoom, start: clip.startBeat, duration: clip.durationBeats, kind };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const settleDrag = (event: PointerEvent<HTMLButtonElement>, commit: boolean) => {
    const active = drag.current;
    drag.current = null;
    if (!active) return;
    const tile = [...(ruler.current?.parentElement?.querySelectorAll<HTMLButtonElement>('[data-clip]') ?? [])]
      .find((element) => element.dataset.clip === active.id);
    if (tile) { tile.style.transform = ''; tile.style.width = `${Math.max(17, active.width)}px`; }
    if (!commit || disabled || Math.abs(event.clientX - active.x) < 3) return;
    const delta = (event.clientX - active.x) / zoom;
    if (active.kind === 'move') session.updateClip(active.id, { startBeat: quantize(active.start + delta) });
    else session.updateClip(active.id, { durationBeats: quantize(active.duration + delta) });
  };
  return <section className="panel project-panel">
    <div className="section-heading"><h2>Таймлайн</h2><span className="muted">Доля {cursor.toFixed(2)}</span></div>
    <p className="muted">Коснись линейки, чтобы поставить курсор. Выбери клип, чтобы сдвинуть, обрезать или разрезать его.</p>
    <div className="fields">
      <label>Привязка<select value={snap} onChange={(event) => setSnap(Number(event.target.value))}>
        <option value={0}>Свободно</option><option value={0.25}>¼ доли</option><option value={0.5}>½ доли</option>
        <option value={1}>Доля</option><option value={bar}>Такт</option>
      </select></label>
      <Slider label="Масштаб" value={zoom} min={16} max={88} onValue={setZoom} />
    </div>
    <div className="timeline-scroll" aria-label="Шкала времени">
      <div className="timeline-grid" style={{ width: gridWidth, backgroundSize: `${bar * zoom}px 100%` }}>
        <div className="timeline-ruler" ref={ruler} onPointerUp={(event) => {
          if (!disabled && (event.target === event.currentTarget || (event.target as HTMLElement).classList.contains('bar-label'))) {
            session.seek(atPointer(event.clientX));
          }
        }}>
          {Array.from({ length: bars }, (_, index) => <button className="bar-label" type="button" key={index}
            style={{ width: bar * zoom }} aria-label={`Перейти к такту ${index + 1}`}
            onClick={(event) => { if (event.detail === 0 && !disabled) session.seek(index * bar); }}>{index + 1}</button>)}
        </div>
        {loop.enabled && <div className="loop-strip" style={{ left: loop.startBeat * zoom, width: (loop.endBeat - loop.startBeat) * zoom }}>
          {(['startBeat', 'endBeat'] as const).map((edge) => <button key={edge} type="button" disabled={disabled}
            aria-label={edge === 'startBeat' ? 'Левая граница петли' : 'Правая граница петли'}
            onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
            onPointerUp={(event) => handleLoop(event, edge)}>⋮</button>)}
        </div>}
        {project.tracks.map((track) => <div className="clip-row" key={track.id} aria-label={track.name}
          style={{ '--track-color': TRACK_TYPE_META[track.type].color } as React.CSSProperties}>
          <span className="track-label">{track.name}</span>
          {track.clips.map((clip) => <ClipTile key={clip.id} asset={assets.get(clip.assetId)} clip={clip}
            selected={selected === clip.id} zoom={zoom} onSelect={setSelected} />)}
        </div>)}
        <TimelinePlayhead session={session} playing={mode === 'project'} cursor={cursor} zoom={zoom} />
      </div>
    </div>
    <div className="toolbar">
      <button type="button" className="secondary" disabled={disabled} aria-pressed={loop.enabled} onClick={() => session.setLoop({ ...loop, enabled: !loop.enabled })}>Петля</button>
      <button type="button" className="secondary" disabled={disabled} aria-pressed={state.metronome} onClick={() => session.setMetronome(!state.metronome)}>Метроном</button>
      <button type="button" className="secondary" disabled={disabled} onClick={() => session.seek(0)}>В начало</button>
    </div>
    {loop.enabled && <div className="fields">
      <NumberField label="Начало петли · доля" value={loop.startBeat} min={0} max={loop.endBeat - MIN_CLIP_BEATS}
        onValue={(startBeat) => session.setLoop({ ...loop, startBeat })} />
      <NumberField label="Конец петли · доля" value={loop.endBeat} min={loop.startBeat + MIN_CLIP_BEATS} max={1024}
        onValue={(endBeat) => session.setLoop({ ...loop, endBeat })} />
    </div>}
    {selection && <div className="clip-editor">
      <div className="section-heading"><h2>{selection.clip.name}</h2><button className="secondary" onClick={() => setSelected('')}>Свернуть</button></div>
      <fieldset disabled={disabled}>
        <div className="toolbar">
          {(['move', 'trim'] as const).map((kind) => <button className="secondary drag-grip" key={kind} type="button"
            onPointerDown={(event) => startDrag(event, kind)}
            onPointerMove={(event) => {
              const active = drag.current;
              if (!active) return;
              const tile = [...(ruler.current?.parentElement?.querySelectorAll<HTMLButtonElement>('[data-clip]') ?? [])]
                .find((element) => element.dataset.clip === active.id);
              if (!tile) return;
              const delta = event.clientX - active.x;
              if (kind === 'move') tile.style.transform = `translateX(${Math.max(-active.start * zoom, delta)}px)`;
              else tile.style.width = `${Math.max(17, active.width + delta)}px`;
            }}
            onPointerUp={(event) => settleDrag(event, true)} onPointerCancel={(event) => settleDrag(event, false)}
          >{kind === 'move' ? '↔ Сдвинуть' : '↔ Обрезать справа'}</button>)}
          <button className="secondary" onClick={() => void run(async () => { session.splitClip(selected); })}>Разрезать у курсора</button>
          <button className="secondary" onClick={() => void run(async () => session.duplicateClip(selected))}>Копировать рядом</button>
          <button className="secondary" onClick={() => void run(async () => session.trimSilence(selected))}>Убрать тишину</button>
          <button className="danger" onClick={() => session.removeClip(selected)}>Удалить клип</button>
        </div>
        <label>Дорожка<select value={selection.track.id} onChange={(event) => session.moveClipToTrack(selected, event.target.value)}>
          {project.tracks.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        <ClipSettings clip={selection.clip} session={session} run={run} />
      </fieldset>
      <Enjoykin key={selected} session={session} state={state} clip={selection.clip} disabled={disabled} run={run} />
    </div>}
    <div className="fields">
      <label>Тип дорожки<select value={addType} onChange={(event) => setAddType(event.target.value as TrackType)}>
        {Object.entries(TRACK_TYPE_META).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <button className="secondary field-button" type="button" disabled={disabled} onClick={() => session.addTrack(addType)}>Добавить дорожку</button>
    </div>
    {project.tracks.map((track) => <Mixer key={track.id} track={track} session={session} disabled={disabled} assets={project.assets} run={run} />)}
  </section>;
}

function ClipSettings({ clip, session, run }: { clip: AudioClip; session: MobileSession; run: Operation }) {
  const fields = [
    ['startBeat', 'Начало · доля', 0, 1024],
    ['durationBeats', 'Длина · доли', MIN_CLIP_BEATS, 1024],
    ['offsetSeconds', 'Обрезка слева · сек', 0, 180],
    ['fadeInBeats', 'Плавный вход · доли', 0, clip.durationBeats],
    ['fadeOutBeats', 'Плавный выход · доли', 0, clip.durationBeats],
    ['playbackRate', 'Скорость ×', 0.25, 4],
  ] as const;
  return <details><summary>Длина, скорость и затухание</summary>
    <div className="fields">{fields.map(([key, label, min, max]) =>
      <NumberField key={key} label={label} value={clip[key]} min={min} max={max}
        onValue={(value) => session.updateClip(clip.id, { [key]: value })} />)}</div>
    <Slider label="Громкость клипа" value={clip.gain} max={2} onValue={(gain) => session.updateClip(clip.id, { gain }, 'gain')} />
    <div className="toolbar">
      <button className="secondary" aria-pressed={clip.loop} onClick={() => session.updateClip(clip.id, { loop: !clip.loop })}>Повтор клипа</button>
      <button className="secondary" onClick={() => void run(async () => {
        const source = AudioEngine.instance.getBuffer(clip.assetId);
        if (!source) throw new Error('Звук недоступен.');
        const { extractClipAudio, stretchClipAudio } = await import('../core/voice');
        const buffer = await stretchClipAudio(extractClipAudio(source, clip, session.getSnapshot().project.bpm, 180), clip.playbackRate, clip.pitchSemitones);
        session.saveProcessedClip(clip.id, clip.name, buffer, { playbackRate: 1, pitchSemitones: 0, preservePitch: true });
        return 'Скорость применена с сохранением тона.';
      })}>Применить скорость без смены тона</button>
    </div>
  </details>;
}

function Mixer({ track, session, disabled, assets, run }: {
  track: Track; session: MobileSession; disabled: boolean; assets: MediaAsset[]; run: Operation;
}) {
  return <details className="mixer">
    <summary>{track.name} · микшер</summary>
    <fieldset disabled={disabled}>
      <label>Дорожка<input value={track.name} onChange={(event) => session.updateTrack(track.id, { name: event.target.value }, 'name')} /></label>
      <label>Добавить звук<select value="" onChange={(event) => {
        const asset = assets.find(({ id }) => id === event.target.value);
        if (asset) void run(async () => session.addAssetClip(asset, track.id));
      }}><option value="">Выбери звук</option>{assets.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
      <div className="fields">
        <Slider label="Громкость дорожки" value={track.volume} max={2} onValue={(volume) => session.updateTrack(track.id, { volume }, 'volume')} />
        <Slider label="Баланс лево / право" value={track.pan} min={-1} onValue={(pan) => session.updateTrack(track.id, { pan }, 'pan')} />
      </div>
      <div className="toolbar">
        <button className="secondary" aria-pressed={track.muted} onClick={() => session.updateTrack(track.id, { muted: !track.muted })}>Приглушить</button>
        <button className="secondary" aria-pressed={track.solo} onClick={() => session.updateTrack(track.id, { solo: !track.solo })}>Соло</button>
        <button className="danger" onClick={() => session.removeTrack(track.id)}>Удалить дорожку</button>
      </div>
      <h2>Эффекты в один клик</h2>
      <div className="effects">{EFFECT_PRESETS.map((preset) => {
        const effect = track.effects.find(({ presetId }) => presetId === preset.id);
        return <div key={preset.id}>
          <button className="secondary fill" aria-pressed={!!effect?.enabled} onClick={() => session.toggleEffect(track, preset.id)}>{preset.name}</button>
          {effect?.enabled && <Slider label={`Сила · ${preset.name}`} value={effect.intensity} onValue={(intensity) =>
            session.updateTrack(track.id, { effects: track.effects.map((item) => item === effect ? { ...item, intensity } : item) }, effect.id)
          } />}
        </div>;
      })}</div>
    </fieldset>
  </details>;
}
