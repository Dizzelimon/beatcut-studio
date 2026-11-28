import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AudioEngine } from '@audio/AudioEngine';
import { EFFECT_PRESETS } from '@audio/dsp/EffectPresets';
import { clamp, TRACK_TYPE_META } from '@shared/defaults';
import type { AudioClip, MediaAsset, Track, TrackType } from '@shared/types/project';
import { gridSize, MAX_TIMELINE_ZOOM, type EditorPreferences } from '../core/editorPreferences';
import { endBeat, findClip, resizeClip, type ClipGesture } from '../core/projectEdits';
import type { MobileSession, SessionSnapshot } from '../core/session';
import { Enjoykin } from './Enjoykin';

export type Operation = (action: () => Promise<string | void>) => Promise<void>;

const Wave = memo(function Wave({ asset, clip, bpm }: { asset?: MediaAsset; clip: AudioClip; bpm: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!asset?.peaks.length) return;
    ctx.fillStyle = '#ede3ff';
    const length = clip.durationBeats * 60 / bpm * clip.playbackRate;
    const unit = Math.max(0.001, asset.durationSeconds - clip.offsetSeconds);
    for (let x = 0; x < canvas.width; x++) {
      const elapsed = x * length / canvas.width;
      const time = clip.offsetSeconds + (clip.loop ? elapsed % unit : elapsed);
      if (time >= asset.durationSeconds) break;
      const first = Math.floor(time * asset.peaksPerSecond);
      const last = Math.min(asset.peaks.length, Math.max(first + 1, Math.ceil((time + length / canvas.width) * asset.peaksPerSecond)));
      let peak = 0;
      for (let i = first; i < last; i++) peak = Math.max(peak, asset.peaks[i]);
      const height = Math.min(canvas.height, Math.max(1, peak * canvas.height));
      ctx.fillRect(x, (canvas.height - height) / 2, 1, height);
    }
  }, [asset, clip.durationBeats, clip.offsetSeconds, clip.playbackRate, clip.loop, bpm]);
  return <canvas aria-hidden="true" ref={ref} width={192} height={22} />;
});

interface DragControls {
  begin: (event: PointerEvent<HTMLButtonElement>, clip: AudioClip, kind: ClipGesture) => void;
  move: (event: PointerEvent<HTMLButtonElement>) => void;
  end: (event: PointerEvent<HTMLButtonElement>, commit: boolean) => void;
}

const ClipTile = memo(function ClipTile({ clip, asset, zoom, bpm, selected, onSelect, controls }: {
  clip: AudioClip; asset?: MediaAsset; zoom: number; bpm: number; selected: boolean;
  onSelect: (id: string) => void; controls?: DragControls;
}) {
  return <div className="clip-tile-frame" data-clip={clip.id} data-selected={selected ? 'true' : undefined}
    style={{ left: clip.startBeat * zoom, width: Math.max(selected ? 48 : 17, clip.durationBeats * zoom) }}>
    <button className="clip-tile" type="button" aria-label={clip.name} aria-pressed={selected}
      onClick={() => onSelect(clip.id)} onPointerDown={(event) => controls?.begin(event, clip, 'move')}
      onPointerMove={controls?.move} onPointerUp={(event) => controls?.end(event, true)}
      onPointerCancel={(event) => controls?.end(event, false)}>
      <span>{clip.name}</span><Wave asset={asset} clip={clip} bpm={bpm} />
    </button>
    {controls && (['trimLeft', 'trimRight'] as const).map((kind) =>
      <button type="button" className={`clip-edge ${kind}`} key={kind}
        aria-label={kind === 'trimLeft' ? 'Перетащить левый край клипа' : 'Перетащить правый край клипа'}
        onPointerDown={(event) => controls.begin(event, clip, kind)} onPointerMove={controls.move}
        onPointerUp={(event) => controls.end(event, true)} onPointerCancel={(event) => controls.end(event, false)}>⋮</button>)}
  </div>;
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

export function TimelineEditor({ session, state, disabled, run, selected, setSelected, preferences, onPreferences, onInstrument }: {
  session: MobileSession; state: SessionSnapshot; disabled: boolean; run: Operation;
  selected: string; setSelected: (id: string) => void; preferences: EditorPreferences;
  onPreferences: (patch: Partial<EditorPreferences>) => void; onInstrument: (id: string) => void;
}) {
  const { project, cursor, loop, mode } = state;
  const { zoom } = preferences;
  const [addType, setAddType] = useState<TrackType>('melody');
  const drag = useRef<{ pointerId: number; x: number; clip: AudioClip; tile: HTMLDivElement; kind: ClipGesture } | null>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const selection = findClip(project, selected);
  const assets = useMemo(() => new Map(project.assets.map((asset) => [asset.id, asset])), [project.assets]);
  const bar = project.timeSignature[0];
  const maxEnd = Math.max(0, ...project.tracks.map(endBeat), cursor, loop.enabled ? loop.endBeat : 0);
  const bars = Math.ceil(maxEnd / bar) + 4;
  const gridWidth = bars * bar * zoom;
  const snapStep = gridSize(preferences.grid, bar);
  const quantize = (value: number) => preferences.snap ? Math.round(value / snapStep) * snapStep : value;
  const atPointer = (clientX: number) => Math.max(0, quantize((clientX - (ruler.current?.getBoundingClientRect().left ?? 0)) / zoom));
  const handleLoop = (event: PointerEvent<HTMLButtonElement>, edge: 'startBeat' | 'endBeat') => {
    event.stopPropagation();
    const beat = atPointer(event.clientX);
    const next = edge === 'startBeat' ? Math.min(beat, loop.endBeat - 0.5) : Math.max(beat, loop.startBeat + 0.5);
    session.setLoop({ ...loop, [edge]: next });
  };

  const candidate = (event: PointerEvent<HTMLButtonElement>, active: NonNullable<typeof drag.current>) => {
    const { clip, kind, x } = active;
    const anchor = kind === 'trimRight' ? clip.startBeat + clip.durationBeats : clip.startBeat;
    const raw = anchor + (event.clientX - x) / zoom;
    if (!preferences.snap || event.altKey) return raw;
    let next = quantize(raw);
    if (preferences.clipEdges) {
      const points = project.tracks.flatMap((track) => track.clips.flatMap((item) =>
        item.id === clip.id ? [] : [item.startBeat, item.startBeat + item.durationBeats]));
      points.push(cursor);
      let threshold = 9 / zoom;
      for (const point of points) {
        for (const edge of kind === 'move' ? [point, point - clip.durationBeats] : [point]) {
          const distance = Math.abs(edge - raw);
          if (edge >= 0 && distance < threshold) { threshold = distance; next = edge; }
        }
      }
    }
    return next;
  };
  const controls: DragControls = {
    begin(event, clip, kind) {
      if (disabled || !event.isPrimary || event.button !== 0) return;
      const tile = event.currentTarget.closest<HTMLDivElement>('.clip-tile-frame');
      if (!tile) return;
      drag.current = { pointerId: event.pointerId, x: event.clientX, clip, tile, kind };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    move(event) {
      const active = drag.current;
      if (!active || active.pointerId !== event.pointerId || Math.abs(event.clientX - active.x) < 3) return;
      const { clip, kind, tile } = active;
      const next = resizeClip(clip, kind, candidate(event, active), project.bpm, assets.get(clip.assetId));
      tile.style.transform = `translateX(${(next.startBeat - clip.startBeat) * zoom}px)`;
      tile.style.width = `${Math.max(48, next.durationBeats * zoom)}px`;
    },
    end(event, commit) {
      const active = drag.current;
      if (!active || active.pointerId !== event.pointerId) return;
      drag.current = null;
      active.tile.style.transform = '';
      active.tile.style.width = `${Math.max(48, active.clip.durationBeats * zoom)}px`;
      if (commit && !disabled && Math.abs(event.clientX - active.x) >= 3) {
        session.resizeClip(active.clip.id, active.kind, candidate(event, active));
      }
    },
  };
  return <section className="panel project-panel">
    <div className="section-heading"><h2>Таймлайн</h2><span className="muted">
      {preferences.ruler === 'time' ? `${Math.round(cursor * 60000 / project.bpm)} мс` : `Доля ${cursor.toFixed(2)}`}
    </span></div>
    <p className="muted">Коснись клипа. Потяни за середину, чтобы сдвинуть, или за край, чтобы обрезать или вернуть звук.</p>
    <div className="fields">
      <button type="button" className="secondary field-button" aria-pressed={preferences.snap}
        onClick={() => onPreferences({ snap: !preferences.snap })}>Магнит</button>
      <Slider label="Масштаб" value={Math.log2(zoom / 16)} min={0} max={Math.log2(MAX_TIMELINE_ZOOM / 16)}
        onValue={(level) => onPreferences({ zoom: Math.round(16 * 2 ** level) })} />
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
            onClick={(event) => { if (event.detail === 0 && !disabled) session.seek(index * bar); }}>
            {preferences.ruler === 'time' ? `${(index * bar * 60 / project.bpm).toFixed(2)} с` : index + 1}
          </button>)}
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
            selected={selected === clip.id} zoom={zoom} bpm={project.bpm} onSelect={setSelected}
            controls={selected === clip.id && !disabled ? controls : undefined} />)}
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
      <NumberField label="Начало петли · доля" value={loop.startBeat} min={0} max={loop.endBeat - 0.5}
        onValue={(startBeat) => session.setLoop({ ...loop, startBeat })} />
      <NumberField label="Конец петли · доля" value={loop.endBeat} min={loop.startBeat + 0.5} max={1024}
        onValue={(endBeat) => session.setLoop({ ...loop, endBeat })} />
    </div>}
    {selection && <div className="clip-editor">
      <div className="section-heading"><h2>{selection.clip.name}</h2><button className="secondary" onClick={() => setSelected('')}>Свернуть</button></div>
      <fieldset disabled={disabled}>
        <div className="toolbar">
          <button className="secondary" onClick={() => void run(async () => {
            session.reverseClip(selected); return 'Клип развёрнут. Исходник остался в звуках.';
          })}>Развернуть звук</button>
          <button className="secondary" onClick={() => void run(async () => {
            session.normalizeClip(selected); return 'Громкость клипа выровнена.';
          })}>Выровнять громкость</button>
          {assets.get(selection.clip.assetId)?.instrument && <button className="primary"
            onClick={() => onInstrument(selected)}>Открыть ноты клипа</button>}
          <button className="secondary" onClick={() => void run(async () => { session.splitClip(selected); })}>Разрезать у курсора</button>
          <button className="secondary" onClick={() => void run(async () => session.duplicateClip(selected))}>Копировать рядом</button>
          <button className="secondary" onClick={() => void run(async () => session.trimSilence(selected))}>Убрать тишину</button>
          <button className="danger" onClick={() => session.removeClip(selected)}>Удалить клип</button>
        </div>
        <label>Дорожка<select value={selection.track.id} onChange={(event) => session.moveClipToTrack(selected, event.target.value)}>
          {project.tracks.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        <ClipSettings clip={selection.clip} bpm={project.bpm} session={session} run={run} />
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

function ClipSettings({ clip, bpm, session, run }: { clip: AudioClip; bpm: number; session: MobileSession; run: Operation }) {
  const fields = [
    ['fadeInBeats', 'Плавный вход · доли', 0, clip.durationBeats],
    ['fadeOutBeats', 'Плавный выход · доли', 0, clip.durationBeats],
    ['playbackRate', 'Скорость ×', 0.25, 4],
  ] as const;
  const milliseconds = 60_000 / bpm;
  return <>
    <details><summary>Точное время · мс</summary>
      <div className="fields">
        <NumberField label="Позиция клипа · мс" value={Math.round(clip.startBeat * milliseconds)} min={0}
          max={Math.floor((1024 - clip.durationBeats) * milliseconds)} step={1}
          onValue={(value) => session.editClipMilliseconds(clip.id, 'start', value)} />
        <NumberField label="Длина клипа · мс" value={Math.round(clip.durationBeats * milliseconds)} min={1}
          max={Math.floor((1024 - clip.startBeat) * milliseconds)} step={1}
          onValue={(value) => session.editClipMilliseconds(clip.id, 'length', value)} />
        <NumberField label="Начало в источнике · мс" value={Math.round(clip.offsetSeconds * 1000)} min={0}
          max={180_000} step={1} onValue={(value) => session.editClipMilliseconds(clip.id, 'offset', value)} />
      </div>
    </details>
    <button className="secondary" aria-pressed={clip.loop} onClick={() => session.updateClip(clip.id, { loop: !clip.loop })}>Повтор клипа</button>
    <details><summary>Скорость, громкость и затухание</summary>
    <div className="fields">{fields.map(([key, label, min, max]) =>
      <NumberField key={key} label={label} value={clip[key]} min={min} max={max}
        onValue={(value) => session.updateClip(clip.id, { [key]: value })} />)}</div>
    <Slider label="Громкость клипа" value={clip.gain} max={2} onValue={(gain) => session.updateClip(clip.id, { gain }, 'gain')} />
    <div className="toolbar">
      <button className="secondary" onClick={() => void run(async () => {
        const source = AudioEngine.instance.getBuffer(clip.assetId);
        if (!source) throw new Error('Звук недоступен.');
        const { extractClipAudio, stretchClipAudio } = await import('../core/voice');
        const buffer = await stretchClipAudio(extractClipAudio(source, clip, session.getSnapshot().project.bpm, 180), clip.playbackRate, clip.pitchSemitones);
        session.saveProcessedClip(clip.id, clip.name, buffer, { playbackRate: 1, pitchSemitones: 0, preservePitch: true });
        return 'Скорость применена с сохранением тона.';
      })}>Применить скорость без смены тона</button>
    </div>
  </details></>;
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
