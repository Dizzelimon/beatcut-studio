import { GENRE_BANK } from '../soundBanks';
import type { InstrumentNote } from '@shared/types/instrument';
import type { ChordEvent, ComposedMidiTrack, CompositionConfig, DrumHit, SeededRandom } from './types';

type Voice = 'lead' | 'bass' | 'chords' | 'pad' | 'arp' | 'drums' | 'texture';
interface Plan {
  label: string;
  reason: string;
  voices: readonly (readonly [Voice, number])[];
  filtered?: boolean;
  space?: boolean;
}
export const INTRO_PLANS = {
  filtered_bass: { label: 'Бас из-под фильтра', reason: 'Низкий пульс постепенно открывается под фильтром.', voices: [['bass', 0], ['pad', .65]], filtered: true },
  solo_riff: { label: 'Сольный рифф', reason: 'Один короткий рифф звучит с паузами, чтобы слышалось эхо.', voices: [['lead', 0]] },
  percussion_groove: { label: 'Только грув', reason: 'Хэт задаёт ритм, затем входит бочка.', voices: [['drums', 0]] },
  wash_breath_cut: { label: 'Выдох и резкий вход', reason: 'Сначала воздушная подводка, перед основной частью остаётся пауза.', voices: [['texture', 0]], space: true },
  soft_arpeggio: { label: 'Мягкий перебор', reason: 'Тихий аккорд раскрывается по одной ноте на фоне лёгкого шума.', voices: [['arp', 0], ['texture', .33]] },
  lowpass_hook: { label: 'Тизер темы', reason: 'Фрагмент основной темы слышен сквозь закрытый фильтр.', voices: [['lead', 0], ['pad', .68]], filtered: true },
  pickup_stop: { label: 'Затакт и пауза', reason: 'Редкий ритм и затакт оставляют место перед ударом.', voices: [['drums', 0], ['lead', .55]], space: true },
  call_response: { label: 'Вопрос и ответ', reason: 'Два тембра отвечают друг другу короткими фразами.', voices: [['lead', 0], ['chords', 0]] },
  sub_pulse: { label: 'Редкий саб-пульс', reason: 'Разреженный бас и поздний хэт оставляют середину свободной.', voices: [['bass', 0], ['drums', .62]] },
  texture_to_chord: { label: 'Текстура и аккорд', reason: 'Из тихой текстуры постепенно появляется одиночный аккорд.', voices: [['texture', 0], ['chords', .45]] },
} as const satisfies Record<string, Plan>;
export type IntroId = keyof typeof INTRO_PLANS;
type Bank = typeof GENRE_BANK[keyof typeof GENRE_BANK];

const families: Record<Bank, readonly IntroId[]> = {
  phonk: ['solo_riff', 'percussion_groove', 'pickup_stop', 'call_response', 'lowpass_hook'],
  bass: ['filtered_bass', 'wash_breath_cut', 'pickup_stop', 'sub_pulse', 'lowpass_hook'],
  lofi: ['soft_arpeggio', 'texture_to_chord', 'solo_riff', 'lowpass_hook', 'call_response'],
  trap: ['solo_riff', 'pickup_stop', 'sub_pulse', 'percussion_groove', 'lowpass_hook'],
  club: ['percussion_groove', 'filtered_bass', 'wash_breath_cut', 'lowpass_hook', 'sub_pulse'],
  breaks: ['percussion_groove', 'pickup_stop', 'call_response', 'filtered_bass'],
  retro: ['lowpass_hook', 'soft_arpeggio', 'solo_riff', 'call_response', 'texture_to_chord'],
  cinema: ['texture_to_chord', 'wash_breath_cut', 'soft_arpeggio', 'filtered_bass'],
};

export function describeIntro(id: IntroId): Plan { return INTRO_PLANS[id]; }

function allowed(role: Voice, c: CompositionConfig): boolean {
  if (role === 'texture') return c.fxAmount > 0;
  return !c.enabledInstruments.length || c.enabledInstruments.includes(role)
    || (role === 'lead' && c.enabledInstruments.includes('cowbell'));
}

export function chooseIntro(c: CompositionConfig, rng: SeededRandom, bars: number): IntroId {
  const fits = (id: IntroId) => {
    const plan = describeIntro(id);
    return plan.voices.some(([role]) => allowed(role, c)) && (!plan.space || bars > 1);
  };
  const candidates = families[GENRE_BANK[c.genre]].filter(fits);
  if (c.intro && fits(c.intro)) return c.intro;
  const quiet = c.moods.some((mood) => ['calm', 'warm', 'nostalgic', 'atmospheric', 'relaxing'].includes(mood));
  const preferred = candidates.filter((id) => quiet
    ? ['soft_arpeggio', 'texture_to_chord', 'lowpass_hook', 'solo_riff'].includes(id)
    : ['percussion_groove', 'pickup_stop', 'sub_pulse', 'filtered_bass'].includes(id));
  if (candidates.length) return rng.pick([...candidates, ...preferred]);
  const alternatives = (Object.keys(INTRO_PLANS) as IntroId[]).filter(fits);
  return alternatives.length ? rng.pick(alternatives) : 'solo_riff';
}

export function introNotes(id: IntroId, track: ComposedMidiTrack, bars: number, chords: ChordEvent[], config: CompositionConfig): InstrumentNote[] {
  const plan = describeIntro(id);
  const role = track.role === 'cowbell' ? 'lead' : track.role;
  const entry = plan.voices.find(([voice]) => voice === role);
  const end = bars * 16;
  const rest = track.notes.filter((note) => note.startStep >= end);
  if (!entry || !allowed(entry[0], config)) return rest;
  const first = Math.min(bars - 1, Math.floor(entry[1] * bars));
  const cutoff = plan.space ? end - 8 : end;
  const notes: InstrumentNote[] = [];
  const append = (midi: number, startStep: number, lengthSteps: number, velocity: number) => {
    if (startStep < cutoff) notes.push({ midi, startStep, lengthSteps: Math.min(lengthSteps, cutoff - startStep), velocity });
  };
  const motif = rest.slice(0, id === 'lowpass_hook' ? 3 : 4);
  const leadBase = motif[0]?.startStep ?? 0;
  for (let bar = first; bar < bars; bar++) {
    let chord = chords[0];
    for (const candidate of chords) {
      if (candidate.bar > bar) break;
      chord = candidate;
    }
    if (!chord) continue;
    const start = bar * 16;
    if (role === 'lead') {
      if (id === 'pickup_stop') {
        if (bar === bars - 1) append(motif[0]?.midi ?? chord.rootMidi, start + 4, 2, .59);
      } else if (bar % 2 === 0 || id === 'call_response') {
        if (!motif.length) append(chord.notes[0] ?? chord.rootMidi, start + 1, 3.5, .55);
        for (const note of motif) {
          if (note.startStep - leadBase > (id === 'call_response' ? 6 : 8)) break;
          append(note.midi, start + (note.startStep - leadBase) * .75, Math.min(3.5, note.lengthSteps), .53);
        }
      }
    } else if (role === 'bass') {
      append(chord.bassMidi, start, id === 'sub_pulse' ? 3 : 10, .54);
      if (id === 'sub_pulse' && bar % 2 === 1) append(chord.bassMidi, start + 10, 2, .45);
    } else if (role === 'arp') {
      chord.notes.slice(0, 4).forEach((note, index) => append(note, start + 1 + index * 4, 3.25, .46));
    } else if (role === 'pad' || role === 'chords') {
      chord.notes.slice(0, 3).forEach((note) => append(note, start + (id === 'call_response' ? 10 : 0),
        id === 'call_response' ? 4 : 13.5, .41));
    }
  }
  return [...notes, ...rest];
}

export function introDrums(id: IntroId, bars: number, hits: DrumHit[], c: CompositionConfig): DrumHit[] {
  const plan = describeIntro(id);
  const entry = plan.voices.find(([role]) => role === 'drums');
  const rest = hits.filter((hit) => hit.step >= bars * 16);
  if (!entry || !allowed('drums', c)) return rest;
  const intro: DrumHit[] = [];
  for (let bar = Math.min(bars - 1, Math.floor(entry[1] * bars)); bar < bars; bar++) {
    const start = bar * 16;
    for (const step of id === 'sub_pulse' ? [6, 14] : [2, 6, 10, 14]) {
      if (plan.space && bar === bars - 1 && step >= 8) continue;
      intro.push({ role: step === 6 && bar % 2 ? 'perc' : 'hat_closed', step: start + step, velocity: step === 2 ? .49 : .35 });
    }
    if (id === 'percussion_groove' && bar >= Math.max(1, bars - 2)) {
      intro.push({ role: 'kick', step: start, velocity: .65 }, { role: 'kick', step: start + 8, velocity: .57 });
    }
  }
  return [...intro, ...rest];
}
