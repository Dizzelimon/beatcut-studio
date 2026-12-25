import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  X,
  History,
  Heart,
  Play,
  Square,
  Smartphone,
  Undo2,
  Redo2,
  RefreshCw,
  LockKeyhole,
  LockKeyholeOpen,
  AudioLines,
  Wand2,
  ChevronRight,
  Trash2,
  SlidersHorizontal,
} from 'lucide-react';
import { useComposer, closeComposer, type ComposerRequest } from '@store/composer';
import { useProjectStore } from '@store/useProjectStore';
import { useUIStore } from '@store/useUIStore';
import { useTransportStore } from '@store/useTransportStore';
import { confirmLeaving } from '../../services/projectService';
import { transportStop } from '../../services/audioRuntime';
import { GENRE_PROFILES } from '@audio/autocomposer/profiles';
import { createId } from '@shared/defaults';
import {
  composeSongAsync,
  expandIdea,
  assembleProjectFromSong,
  releaseComposerPreview,
  regenerateSongPart,
  type SoundOverrides,
  INTRO_PLANS,
} from '@audio/autocomposer/engine';
import {
  newSeed,
  type CompositionConfig,
  type ComposedSong,
  defaultCompositionConfig,
  type Lock,
} from '@audio/autocomposer/types';
import { borrowPart, borrowProblem, hasPart, matchingSection } from '@audio/autocomposer/borrow';
import { actions, regions, editSection, previewSection, type Region, type Action } from '@audio/autocomposer/edit';
import { ComposerSoundControls } from './Sounds';
import { usePreview, inspect } from './preview';
import { Settings } from './Settings';
import {
  initial,
  preferences,
  version,
  remember,
  recent,
  favoriteNames,
  saveFavorite,
  forget,
  readFavorite,
  type Version,
  type Take,
} from './session';
import './composer.css';
const ideas: [string, string, string, Partial<CompositionConfig>][] = [
  [
    'Ночной дрифт',
    'Drift Phonk · 148 BPM',
    '#9c76ff',
    {
      genre: 'drift_phonk',
      moods: ['dark', 'energetic'],
      bpm: 148,
      aggression: 0.81,
      melodyDensity: 0.65,
      drops: 2,
    },
  ],
  [
    'После дождя',
    'Lo-Fi · 82 BPM',
    '#4ad8bb',
    {
      genre: 'lofi_hiphop',
      moods: ['nostalgic', 'warm'],
      bpm: 82,
      naturalKit: true,
      humanization: 0.77,
      intensity: 0.42,
      aggression: 0.15,
      melodyDensity: 0.42,
    },
  ],
  [
    'Под голос',
    'Trap · 138 BPM',
    '#ff936b',
    { genre: 'trap', moods: ['melancholic'], bpm: 138, noLead: true, drops: 0, atmosphere: 0.65, complexity: 0.41 },
  ],
  [
    'Свет города',
    'Deep House · 123 BPM',
    '#58acff',
    { genre: 'deep_house', moods: ['atmospheric', 'happy'], bpm: 123, aggression: 0.38, variation: 0.58, drops: 1 },
  ],
];
const parties: Record<Lock, string> = {
  melody: 'Мелодия',
  bass: 'Бас',
  chords: 'Гармония',
  drums: 'Ударные',
  transitions: 'Переходы',
};
const tag = (i: number) => 'ABC'[i];
const time = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const message = (e: unknown) => (e instanceof Error ? e.message : 'Не удалось выполнить операцию.');
const partColor = (type: string) =>
  type.includes('drop') || type === 'climax'
    ? '#ff8b67'
    : type === 'build_up'
      ? '#ffc16b'
      : type === 'main_theme' || type === 'verse'
        ? '#a38aff'
        : '#57cabd';
export function ComposerHost() {
  const request = useComposer((s) => s.request);
  return request ? <AutoComposerModal request={request} /> : null;
}
function AutoComposerModal({ request }: { request: ComposerRequest }) {
  const dialog = useRef<HTMLDialogElement>(null),
    task = useRef<AbortController>(),
    mounted = useRef(true);
  const [legacy] = useState(() => {
    try {
      const items = JSON.parse(localStorage.getItem('beatcut.autocomposer.history.v1') ?? '[]') as {
        config: CompositionConfig;
      }[];
      return items.filter((x) => x.config?.genre && GENRE_PROFILES[x.config.genre]).slice(0, 16);
    } catch {
      return [];
    }
  });
  const [base] = useState(() => initial(request)),
    [c, config] = useState(base.c),
    [files, setFiles] = useState<SoundOverrides>(base.files);
  const [takes, setTakes] = useState<Version[]>([]),
    [index, setIndex] = useState(0),
    [region, setRegion] = useState<Region>('theme'),
    [selected, select] = useState('');
  const [status, setStatus] = useState(''),
    [error, fail] = useState(''),
    [report, feedback] = useState(''),
    [pin, setPin] = useState(false);
  const [history, showHistory] = useState(false),
    [local, setLocal] = useState<Awaited<ReturnType<typeof favoriteNames>>>([]);
  const [reading, setReading] = useState(false),
    [scope, setScope] = useState(false);
  const player = usePreview(fail, takes),
    playing = player.state !== 'stopped',
    active = takes[index],
    now = active?.now,
    song = now?.song;
  const section = song?.sections.find((s) => s.id === selected) ?? song?.sections[0],
    favorited = local.some((f) => f.id === song?.id);
  const project = useProjectStore((s) => s.project);
  useEffect(() => {
    // Generating replaces the focused idea button. Keep shortcuts inside the modal.
    const el = dialog.current;
    if (el?.open && song && !history && !status && !el.contains(document.activeElement))
      el.querySelector<HTMLButtonElement>('.takes [aria-pressed="true"]')?.focus({ preventScroll: true });
  }, [song, history, status]);
  const patch = (p: Partial<CompositionConfig>) => config((old) => ({ ...old, ...p }));
  async function reload() {
    try {
      const data = await favoriteNames();
      if (mounted.current) setLocal(data);
    } catch {
      fail('Избранное недоступно. Проверь свободное место на диске.');
    }
  }
  useEffect(() => {
    mounted.current = true;
    const el = dialog.current!;
    el.showModal();
    void reload();
    return () => {
      mounted.current = false;
      task.current?.abort();
      el.close();
    };
  }, []);
  function close() {
    task.current?.abort();
    player.stop();
    closeComposer();
  }
  async function job(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (task.current) return;
    const ctrl = new AbortController();
    task.current = ctrl;
    setStatus(label);
    fail('');
    feedback('');
    try {
      await fn(ctrl.signal);
    } catch (e) {
      if (!ctrl.signal.aborted) fail(message(e));
    } finally {
      if (task.current === ctrl) {
        setStatus('');
        task.current = undefined;
      }
    }
  }
  function show(t: Take, n: number, autoplay: boolean, where = region, align = false) {
    const samePart = align && n !== index && section ? matchingSection(song, t.song, section) : undefined;
    const sel = previewSection(t.song, where, samePart?.id ?? selected);
    setIndex(n);
    select(sel.id);
    setRegion(where);
    feedback('');
    fail('');
    showHistory(false);
    if (autoplay) void player.play(t, where, sel.id, align);
    else player.stop();
  }
  function generate(input = c) {
    const cfg = { ...input, seed: pin && input.seed.trim() ? input.seed : newSeed() };
    if (cfg.guide?.length && cfg.noLead) {
      fail('Убери загруженные ноты или включи мелодию.');
      return;
    }
    if (cfg.sourceBeat && cfg.noDrums) {
      fail('Убери свой ритм или включи ударные.');
      return;
    }
    if (
      cfg.sourceBeat &&
      !cfg.sourceBeat.lanes.some((l) => !l.muted && l.gain > 0 && l.steps.some((s) => s.active))
    ) {
      fail('Выбери хотя бы один удар.');
      return;
    }
    player.stop();
    config(cfg);
    preferences(cfg);
    void job('Сочиняю…', async (signal) => {
      const variants: Version[] = [];
      let shared = cfg;
      const best: Awaited<ReturnType<typeof composeSongAsync>>[] = [];
      for (let i = 0; i < 3; i++) {
        const s =
          best[i] ??
          (await composeSongAsync(
            { ...shared, seed: i ? cfg.seed + '-' + tag(i) : cfg.seed },
            (p) => setStatus(tag(i) + ' · ' + p.stage),
            signal,
            undefined,
            cfg.mode === 'pro' ? best : undefined,
          ));
        if (!i)
          shared = {
            ...cfg,
            bpm: s.resolvedBpm,
            targetBars: s.totalBars,
            rootNote: s.resolvedRoot,
            scaleMode: s.resolvedScale,
          };
        variants.push(
          version({
            song: s,
            files,
            locks: [...(cfg.guide ? ['melody' as const] : []), ...(cfg.sourceBeat ? ['drums' as const] : [])],
          }),
        );
      }
      signal.throwIfAborted();
      for (const t of variants) remember(t.now);
      setTakes(variants);
      setScope(false);
      show(variants[0].now, 0, true, 'theme');
    });
  }
  function commit(v: Version, play = playing) {
    setTakes(takes.map((old, j) => (j === index ? v : old)));
    remember(v.now);
    show(v.now, index, play, region, true);
  }
  function updateTake(take: Take) {
    commit({ past: [...active.past.slice(-19), now], now: take, future: [] });
  }
  function borrow(part: Lock, source: Take, label: string) {
    try {
      updateTake(borrowPart(now, source, part, scope ? section : undefined));
      feedback(parties[part] + ' из ' + label + ' → ' + tag(index) + (scope ? ' · ' + section.label : ' · весь трек'));
    } catch (e) {
      fail(message(e));
    }
  }
  function change(fn: (song: ComposedSong) => ComposedSong, f = now.files) {
    try {
      let s = fn(song);
      if (s === song && f === now.files) {
        fail('Изменение недоступно для этой секции или закреплённой партии.');
        return;
      }
      s = { ...s, id: createId('song'), createdAt: Date.now() };
      updateTake({ ...now, song: s, files: f });
    } catch (e) {
      fail(message(e));
    }
  }
  function undo() {
    if (!active?.past.length) return;
    commit({ past: active.past.slice(0, -1), now: active.past.at(-1)!, future: [now, ...active.future] });
  }
  function redo() {
    if (!active?.future.length) return;
    commit({ future: active.future.slice(1), now: active.future[0], past: [...active.past, now] });
  }
  function lock(k: Lock) {
    const locks = now.locks.includes(k) ? now.locks.filter((v) => v !== k) : [...now.locks, k];
    const take = { ...now, locks };
    remember(take);
    setTakes(takes.map((v, i) => (i === index ? { ...v, now: take } : v)));
  }
  function restore(t: Take) {
    player.stop();
    setFiles(t.files);
    config(t.song.config);
    setTakes([version(t)]);
    show(t, 0, true, 'theme');
    setScope(false);
  }
  function apply(append: boolean) {
    player.stop();
    void job('Переношу партии…', async (signal) => {
      const store = useProjectStore.getState(),
        baseProject = store.project;
      if (!append && !(await confirmLeaving())) return;
      signal.throwIfAborted();
      if (
        append &&
        baseProject.tracks.some((t) => t.clips.length) &&
        (song.resolvedBpm !== baseProject.bpm ||
          song.config.timeSignature.join('/') !== baseProject.timeSignature.join('/'))
      ) {
        patch({ bpm: baseProject.bpm, timeSignature: baseProject.timeSignature });
        throw Error(
          'В текущем проекте другой темп или размер. Подставил его настройки слева. Создай версии заново или открой этот вариант как новый проект.',
        );
      }
      const p = await assembleProjectFromSong(song, now.files, signal);
      let transferred = false;
      try {
        signal.throwIfAborted();
        if (useProjectStore.getState().project !== baseProject) throw Error('Проект изменился. Повтори перенос.');
        transportStop();
        if (append) store.insertArrangement(p);
        else store.loadProject(p, null, true);
        transferred = true;
        const ui = useUIStore.getState();
        ui.setSelection([]);
        ui.setWelcomeOpen(false);
        ui.setDrawerTab('mixer');
        ui.setDrawerOpen(true);
        ui.setTrackHeight(64);
        ui.setZoom((window.innerWidth - 545) / song.totalBeats);
        useTransportStore
          .getState()
          .setLoop({ enabled: !!song.config.loop, startBeat: 0, endBeat: song.totalBeats });
        close();
      } finally {
        if (!transferred) releaseComposerPreview(p);
      }
    });
  }
  const lead = song?.midiTracks.find((t) => t.role === 'lead' || t.role === 'cowbell');
  const sourceName =
    request.kind === 'beat'
      ? 'Ритм из бит-машины'
      : request.kind === 'melody'
        ? 'Мелодия из Piano Roll'
        : 'С чего начнём?';
  return (
    <dialog
      ref={dialog}
      className="ac3"
      aria-label="AutoComposer"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement || status || reading) return;
        if (!history && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && /^[123]$/.test(e.key)) {
          const i = Number(e.key) - 1;
          if (takes[i]) {
            e.preventDefault();
            show(takes[i].now, i, true, region, true);
          }
        }
        if (e.ctrlKey && ['KeyZ', 'KeyY'].includes(e.code)) {
          e.preventDefault();
          if (e.shiftKey || e.code === 'KeyY') redo();
          else undo();
        }
        if (e.code === 'Space' && song && !e.repeat && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          if (playing) player.stop();
          else void player.play(now, region, section.id);
        }
      }}
    >
      <header>
        <span className="ac-logo">
          <AudioLines size={22} />
        </span>
        <strong>
          AutoComposer <small>5.0</small>
        </strong>
        <span className="grow" />
        <button
          aria-pressed={history}
          onClick={() => {
            player.stop();
            showHistory(!history);
          }}
        >
          <History size={15} />
          История и избранное
        </button>
        <button aria-label="Закрыть" onClick={close}>
          <X size={17} />
        </button>
      </header>
      <div className="ac-grid">
        <aside>
          <fieldset className="scroll" disabled={!!status || reading}>
            <Settings
              c={c}
              patch={patch}
              files={files}
              setFiles={setFiles}
              stop={player.stop}
              example={request.kind === 'example'}
              busy={setReading}
              pin={pin}
              setPin={setPin}
              reset={() => {
                config(defaultCompositionConfig({ mode: 'balanced' }));
                setFiles({});
                setPin(false);
                fail('');
              }}
            />
          </fieldset>
          <div className="generate">
            {status ? (
              <button className="wide" onClick={() => task.current?.abort()}>
                Отменить действие
              </button>
            ) : (
              <button className="primary wide" onClick={() => generate()} disabled={reading}>
                <Wand2 size={17} />
                {c.loop && c.targetBars === 8 ? 'Создать три идеи' : 'Создать три варианта'}
              </button>
            )}
          </div>
        </aside>
        <main>
          {error && (
            <div role="alert">
              {error}
              <button onClick={() => fail('')} aria-label="Скрыть ошибку">
                ×
              </button>
            </div>
          )}
          {status && <div role="status">{status}</div>}
          <fieldset className="scroll" disabled={!!status || reading}>
            {history ? (
              <div className="history">
                <h2>Избранное</h2>
                <p>Хранится на этом компьютере вместе со своими звуками.</p>
                {local.length === 0 && <p>Нажми сердечко у понравившегося варианта.</p>}
                {local.map((f) => (
                  <div key={f.id} className="row">
                    <button
                      className="grow"
                      onClick={() =>
                        void job('Загружаю…', async (signal) => {
                          const t = await readFavorite(f.id);
                          signal.throwIfAborted();
                          restore(t);
                        })
                      }
                    >
                      <Heart size={14} fill="#ff7994" />
                      {f.name} · {GENRE_PROFILES[f.genre].label} · {f.bpm} BPM
                    </button>
                    <button
                      aria-label="Убрать из избранного"
                      onClick={() =>
                        void job('Убираю…', async () => {
                          await forget(f.id);
                          await reload();
                        })
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
                {!!legacy.length && (
                  <details>
                    <summary>Настройки из BeatCut 4.1</summary>
                    {legacy.map(({ config: prev }, n) => (
                      <button
                        key={n}
                        className="wide"
                        onClick={() => {
                          config(defaultCompositionConfig(prev));
                          setPin(true);
                          setFiles({});
                          showHistory(false);
                        }}
                      >
                        {prev.title} · {GENRE_PROFILES[prev.genre].label}
                      </button>
                    ))}
                  </details>
                )}
                <h2>В этом сеансе</h2>
                {recent.length === 0 && <p>Здесь появятся последние 15 версий.</p>}
                {recent.map((t) => (
                  <button className="wide" key={t.song.id} onClick={() => restore(t)}>
                    {t.song.config.title} · {GENRE_PROFILES[t.song.config.genre].label} · {t.song.resolvedBpm} BPM ·{' '}
                    {t.song.totalBars} такт. <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            ) : !song ? (
              <div className="empty">
                <small className="accent">BEATCUT STUDIO / 05</small>
                <h1>{sourceName}</h1>
                <p>
                  {request.kind === 'example'
                    ? 'Слева выбери «Трек-пример». После анализа можно отдельно взять ритм, энергию и окраску.'
                    : request.kind === 'regular'
                      ? 'Выбери готовую идею или настрой трек слева. Сравни три версии на слух и собери свою из лучших партий.'
                      : 'Исходная партия закреплена. Выбери стиль слева или начни с одной из идей.'}
                </p>
                <div className="ideas">
                  {ideas.map(([name, desc, color, options], i) => (
                    <button
                      key={name}
                      style={{ '--tone': color } as CSSProperties}
                      onClick={() =>
                        generate({
                          ...c,
                          noLead: false,
                          drops: undefined,
                          naturalKit: false,
                          ...options,
                          title: name,
                          ...(c.guide || c.sourceBeat || c.reference ? { bpm: c.bpm, noLead: false } : {}),
                          noDrums: false,
                          noBass: false,
                        })
                      }
                    >
                      <span className="wave">
                        {Array.from({ length: 34 }, (_, j) => (
                          <i
                            key={j}
                            style={{
                              height:
                                Math.round(9 + 91 * Math.abs(Math.sin(j * 0.47 + i) * Math.cos(j * 0.17 - i))) +
                                '%',
                            }}
                          />
                        ))}
                      </span>
                      <b>{name}</b>
                      <small>{desc}</small>
                      <ChevronRight size={17} />
                    </button>
                  ))}
                </div>
                <p>Уже есть набросок? Открой «Своя музыка и звуки», загрузи MIDI или напой мотив.</p>
              </div>
            ) : (
              <>
                <div className="row takes">
                  {takes.map((v, i) => (
                    <button
                      key={i}
                      aria-pressed={index === i}
                      aria-keyshortcuts={String(i + 1)}
                      title={`Слушать вариант ${tag(i)} · клавиша ${i + 1}`}
                      onClick={() => show(v.now, i, true, region, true)}
                    >
                      <b>{tag(i)}</b>
                      {GENRE_PROFILES[v.now.song.config.genre].label}
                    </button>
                  ))}
                  <span className="grow" />
                  <button
                    title={favorited ? 'Убрать из избранного' : 'Сохранить в избранное'}
                    aria-label="Избранное"
                    onClick={() =>
                      void job('Сохраняю…', async () => {
                        if (favorited) await forget(song.id);
                        else await saveFavorite(now);
                        await reload();
                      })
                    }
                  >
                    <Heart size={17} color="#ff839e" fill={favorited ? '#ff839e' : 'none'} />
                  </button>
                  <button aria-label="Отменить правку" disabled={!active.past.length} onClick={undo}>
                    <Undo2 size={16} />
                  </button>
                  <button aria-label="Повторить правку" disabled={!active.future.length} onClick={redo}>
                    <Redo2 size={16} />
                  </button>
                </div>
                {song.config.loop && song.totalBars === 8 && (
                  <div className="row">
                    <button onClick={() => change((s) => expandIdea(s, now.locks))}>
                      <Wand2 size={14} />
                      Развернуть в трек
                    </button>
                    <span className="note">
                      Сохраним первые 8 тактов и добавим ещё 32. Закреплённые партии повторятся.
                    </span>
                  </div>
                )}
                <div className="row meta">
                  <b>{song.config.title}</b>
                  <span>
                    {time(song.durationSeconds)} · {song.totalBars} такт. · {song.resolvedBpm} BPM ·{' '}
                    {song.resolvedRoot} {song.resolvedScale.replaceAll('_', ' ')}
                  </span>
                </div>
                <div className="row listen">
                  <button
                    className="primary"
                    aria-label={playing ? 'Остановить' : 'Слушать'}
                    onClick={() => (playing ? player.stop() : void player.play(now, region, section.id))}
                  >
                    {playing ? <Square size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                    {player.state === 'loading' ? 'Готовлю…' : ''}
                  </button>
                  {(Object.keys(regions) as Region[]).map((k) => (
                    <button
                      key={k}
                      aria-pressed={region === k}
                      onClick={() => {
                        setRegion(k);
                        select(previewSection(song, k, section.id).id);
                        void player.play(now, k, section.id);
                      }}
                    >
                      {k === 'drop' && !song.sections.some((s) => s.type.includes('drop')) ? 'Пик' : regions[k]}
                    </button>
                  ))}
                  <span className="grow" />
                  <button
                    title="Имитация динамика телефона. В экспорт не попадёт"
                    aria-label="Динамик телефона"
                    aria-pressed={player.phone}
                    onClick={player.toggle}
                  >
                    <Smartphone size={16} />
                  </button>
                </div>
                <div className="sections">
                  {song.sections.map((s) => (
                    <button
                      key={s.id}
                      aria-pressed={section.id === s.id}
                      title={s.label + ' · с такта ' + (s.startBar + 1)}
                      style={{ flexGrow: s.bars, '--tone': partColor(s.type) } as CSSProperties}
                      onClick={() => {
                        select(s.id);
                        setRegion('part');
                        void player.play(now, 'part', s.id);
                      }}
                    >
                      <i style={{ height: Math.round(s.energy * 100) + '%' }} />
                      <b>{s.label}</b>
                      <small>{s.bars} т.</small>
                    </button>
                  ))}
                </div>
                <div className="row edit">
                  <strong>{section.label}</strong>
                  {(Object.keys(actions) as Action[]).map((k) => (
                    <button
                      key={k}
                      title={
                        (
                          {
                            left: 'Раньше',
                            right: 'Позже',
                            double: 'Удвоить длину',
                            half: 'Сократить вдвое',
                            answer: 'Ответ в конце свободной фразы',
                            vocal: 'Убрать мелодию в секции',
                          } as Partial<Record<Action, string>>
                        )[k]
                      }
                      disabled={
                        (k === 'left' && section === song.sections[0]) ||
                        (k === 'right' && section === song.sections.at(-1)) ||
                        (k === 'remove' && song.sections.length === 1)
                      }
                      onClick={() => change((s) => editSection(s, section.id, k, now.locks))}
                    >
                      {actions[k]}
                    </button>
                  ))}
                </div>
                <div className="card">
                  <div className="row">
                    <strong>Партии</strong>
                    <span className="grow" />
                    <label className="toggle">
                      <input type="checkbox" checked={scope} onChange={() => setScope(!scope)} />
                      Только «{section.label}»
                    </label>
                  </div>
                  {takes.length > 1 && (
                    <p className="note">
                      {scope ? 'Перенеси партию из одноимённой секции. Длина подстроится, текущие тембры сохранятся.'
                        : 'Выбери вариант рядом с партией, чтобы перенести её вместе со звуками в ' + tag(index) + '.'}
                    </p>
                  )}
                  <div className="parts">
                    {(Object.keys(parties) as Lock[]).map((k) => {
                      const locked = now.locks.includes(k), exists = hasPart(song, k);
                      if (!exists && !takes.some((v) => hasPart(v.now.song, k))) return null;
                      return (
                        <div key={k} role="group" aria-label={parties[k]}>
                          <button
                            disabled={!exists && !locked}
                            title={locked ? 'Снять замок' : 'Закрепить при правках этого варианта'}
                            aria-pressed={locked}
                            onClick={() => lock(k)}
                          >
                            {locked ? <LockKeyhole size={13} /> : <LockKeyholeOpen size={13} />}
                            {parties[k]}
                          </button>
                          <button
                            title={'Пересочинить · ' + parties[k]}
                            disabled={
                              locked || !exists ||
                              (k === 'drums' && !!song.config.sourceBeat) ||
                              (scope && section.type === 'intro' && k !== 'transitions')
                            }
                            onClick={() =>
                              change((s) =>
                                regenerateSongPart(s, k, newSeed(), now.locks, scope ? section.id : undefined),
                              )
                            }
                          >
                            <RefreshCw size={13} />
                          </button>
                          {takes.map(({ now: source }, i) => {
                            if (i === index) return null;
                            const reason = borrowProblem(now, source, k, scope ? section : undefined);
                            const label = parties[k] + ' из ' + tag(i);
                            return (
                              <button
                                key={i}
                                className="borrow"
                                disabled={!!reason}
                                aria-label={label}
                                title={reason ?? label + (scope ? ' · ' + section.label : ' · весь трек')}
                                onClick={() => borrow(k, source, tag(i))}
                              >
                                Из {tag(i)}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                  <div className="row">
                    {song.sections[0]?.type === 'intro' && (
                      <button
                        disabled={!!now.locks.length}
                        title={INTRO_PLANS[song.introId].reason}
                        onClick={() => change((s) => regenerateSongPart(s, 'intro', newSeed(), now.locks))}
                      >
                        Другое начало
                      </button>
                    )}
                    <button
                      onClick={() => change((s) => regenerateSongPart(s, 'sound_design', newSeed(), now.locks))}
                    >
                      Новые тембры
                    </button>
                  </div>
                </div>
                <div className="row">
                  <button
                    onClick={() =>
                      void job('Измеряю громкость…', async (signal) => {
                        const text = await inspect(now, region, section.id, signal);
                        signal.throwIfAborted();
                        feedback(text);
                      })
                    }
                  >
                    <SlidersHorizontal size={14} />
                    Проверить звук
                  </button>
                  <span className="note" aria-live="polite">{report || song.evaluation.notes[0]}</span>
                </div>
                <details>
                  <summary>Заменить звуки и узнать, почему они выбраны</summary>
                  <ComposerSoundControls
                    key={index}
                    song={song}
                    overrides={now.files}
                    onOverrides={(newFiles) => change((s) => s, newFiles)}
                  />
                </details>
              </>
            )}
          </fieldset>
          {song && !history && (
            <footer>
              {request.kind === 'melody' && lead && (
                <button
                  disabled={!!status}
                  onClick={() => {
                    request.accept(lead.notes, song.totalBars);
                    close();
                  }}
                >
                  В Piano Roll
                </button>
              )}
              <span className="grow" />
              <button disabled={!!status} onClick={() => apply(true)}>
                Добавить к проекту
              </button>
              <button className="primary" disabled={!!status} onClick={() => apply(false)}>
                {project.tracks.some((t) => t.clips.length) ? 'Открыть как новый' : 'Открыть на дорожках'}
                <ChevronRight size={16} />
              </button>
            </footer>
          )}
        </main>
      </div>
    </dialog>
  );
}
