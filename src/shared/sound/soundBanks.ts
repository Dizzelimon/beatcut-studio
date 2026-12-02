import { SOUND_FORGE_DEFAULTS, type SoundForgeKind, type SoundForgeLibraryItem, type SoundForgeParams } from './SoundForgeEngine';
import type { DrumRole, GenreId } from './composer/types';

type Params = Partial<SoundForgeParams> & { kind: SoundForgeKind; name: string };
type Kit = Record<DrumRole, Params> & { extra: readonly Params[] };
type BankId = 'phonk' | 'bass' | 'lofi' | 'trap' | 'club' | 'breaks' | 'retro' | 'cinema';

const drum = (kind: SoundForgeKind, name: string, baseHz: number, decayMs: number,
  cutoffHz: number, drive: number, overrides: Partial<SoundForgeParams> = {}): Params =>
  ({ kind, name, baseHz, decayMs, cutoffHz, drive, ...overrides });

const phonk: Kit = {
  kick: drum('kick', 'Memphis Dirt Kick', 55, 260, 2800, .83, { bitcrush: .17 }),
  snare: drum('snare', 'Memphis Tape Snare', 194, 215, 4700, .77, { bitcrush: .22, fmAmount: .17 }),
  clap: drum('clap', 'Dusty Alley Clap', 270, 180, 3750, .56),
  hat_closed: drum('hihat', 'Cassette Short Hat', 580, 70, 6700, .43, { bitcrush: .18 }),
  hat_open: drum('hihat', 'Cassette Open Hat', 550, 250, 7050, .35),
  perc: drum('cowbell', 'Crunchy 808 Cowbell', 545, 290, 4200, .81, { bitcrush: .09 }),
  crash: drum('white_noise_decay', 'Tape Crash', 300, 850, 3100, .2),
  ride: drum('hihat', 'Dirty Metal Ride', 860, 360, 8200, .49),
  extra: [
    drum('bass808', 'Saturated Memphis 808', 44, 1180, 1800, .86),
    drum('bass808', 'Distorted Drift 808', 48, 840, 2800, .95, { fmAmount: .32 }),
    drum('air_hiss', 'Cassette Hiss', 300, 2400, 6100, .13),
    drum('noise_tail', 'Dust Tail', 300, 710, 3600, .3),
    drum('swoosh', 'Phonk Tape Swoosh', 300, 270, 2750, .3),
  ],
};

const bass: Kit = {
  kick: drum('kick', 'Bass Music 100 Hz Punch', 99, 195, 4150, .58, { pitchDropSemi: 29, pitchDropMs: 47, punch: .92 }),
  snare: drum('snare', 'Metallic Drop Snare', 180, 280, 8400, .55, { fmAmount: .79, punch: .82 }),
  clap: drum('clap', 'Wide Bass Clap', 282, 280, 5300, .39),
  hat_closed: drum('hihat', 'Neuro Tight Hat', 710, 62, 10400, .38),
  hat_open: drum('hihat', 'Dark Steel Open Hat', 730, 220, 9500, .43),
  perc: drum('pluck', 'Broken Metal Perc', 310, 105, 4350, .65, { fmAmount: .82 }),
  crash: drum('white_noise_decay', 'Splash Crash', 360, 620, 5700, .21),
  ride: drum('hihat', 'Industrial Ride', 990, 410, 11000, .6),
  extra: [
    drum('downlifter', 'Bass Drop Downlifter', 88, 4400, 7700, .25),
    drum('impact', 'Low Drop Impact', 42, 1550, 1650, .58),
    drum('noise_sweep', 'Resonant Bass Sweep', 150, 1700, 5400, .24, { resonance: 6 }),
    drum('faller', 'FM Fall Accent', 153, 810, 5100, .34, { pitchDropSemi: 32 }),
    drum('bass808', 'Clean Mono Sub', 42, 1280, 800, .11),
  ],
};

const lofi: Kit = {
  kick: drum('kick', 'Soft Felt Kick', 48, 235, 1250, .19, { punch: .36 }),
  snare: drum('snare', 'Warm Dust Rim', 220, 165, 3100, .24, { noise: .48, fmAmount: .05 }),
  clap: drum('clap', 'Room Clap', 292, 205, 2950, .24),
  hat_closed: drum('hihat', 'Brushed Tight Hat', 420, 100, 5300, .16, { fmAmount: .24 }),
  hat_open: drum('hihat', 'Brushed Open Hat', 430, 285, 5600, .19, { fmAmount: .25 }),
  perc: drum('pluck', 'Soft Wood Tap', 225, 124, 2200, .17, { fmAmount: .12 }),
  crash: drum('noise_tail', 'Pillow Crash', 300, 760, 2750, .08),
  ride: drum('hihat', 'Soft Room Ride', 560, 360, 6100, .1),
  extra: [
    drum('pluck', 'Warm Keys Pluck', 261.63, 780, 2200, .15),
    drum('air_hiss', 'Vinyl Air', 320, 3000, 5400, .12, { bitcrush: .1, seed: 1946 }),
    drum('noise_tail', 'Rim Noise Tail', 300, 530, 2500, .12),
    drum('wash', 'Chill Room Wash', 110, 2900, 2400, .08),
    drum('bass808', 'Round Mellow Bass', 48, 650, 720, .12),
  ],
};

const trap: Kit = {
  kick: drum('kick', 'Trap Dry Kick', 57, 155, 4270, .62, { punch: .94 }),
  snare: drum('snare', 'Drill Snap', 216, 138, 7250, .31, { punch: .88 }),
  clap: drum('clap', 'Clean Trap Clap', 335, 168, 6500, .26),
  hat_closed: drum('hihat', 'Razor Roll Hat', 760, 52, 11500, .24),
  hat_open: drum('hihat', 'Trap Open Steel', 790, 199, 10400, .26),
  perc: drum('pluck', 'Drill Hollow Tap', 476, 100, 6100, .33),
  crash: drum('reverse_cymbal', 'Trap Cymbal Pickup', 320, 310, 4650, .16),
  ride: drum('hihat', 'Trap High Ride', 1050, 375, 11300, .36),
  extra: [
    drum('bass808', 'Long Trap 808', 43, 1900, 1250, .58),
    drum('bass808', 'Drill Hard 808', 49, 1770, 1850, .75),
    drum('steam', 'Tss Perc', 280, 250, 4050, .05),
    drum('breath', 'Pre-Beat Breath', 200, 480, 3600, .11),
    drum('downsweep', 'Dark Drop Sweep', 180, 370, 3900, .19),
  ],
};

const club: Kit = {
  kick: drum('kick', 'Four on Floor Club Kick', 54, 318, 3700, .48, { punch: .83, pitchDropSemi: 19 }),
  snare: drum('snare', 'Club Tight Snare', 167, 177, 5700, .31),
  clap: drum('clap', 'Club Double Clap', 350, 230, 4700, .34),
  hat_closed: drum('hihat', 'Club Tick Hat', 660, 81, 8200, .19),
  hat_open: drum('hihat', 'Club Off-Beat Open Hat', 660, 280, 9200, .25),
  perc: drum('pluck', 'Club Perc Stab', 369, 155, 3650, .45),
  crash: drum('white_noise_decay', 'Club Lift Crash', 330, 680, 6500, .12),
  ride: drum('hihat', 'Trance Bright Ride', 925, 430, 9800, .24),
  extra: [
    drum('breath', 'Club Reverse Breath', 400, 650, 3300, .14),
    drum('wash', 'Trance Wide Wash', 320, 3100, 4350, .11, { width: .95 }),
    drum('swoosh', 'House Air Swoosh', 310, 380, 4000, .08),
    drum('noise_sweep', 'Techno Resonant Sweep', 200, 1900, 6500, .18, { resonance: 5 }),
    drum('bass808', 'Club Sub Layer', 49, 490, 1050, .3),
  ],
};

const kits: Record<BankId, Kit> = {
  phonk, bass, lofi, trap, club,
  breaks: { ...bass, kick: drum('kick', 'Breaks Quick Kick', 74, 150, 4100, .42),
    snare: drum('snare', 'Breakbeat Room Snare', 206, 235, 6800, .35, { noise: .82, fmAmount: .3 }) },
  retro: { ...club, kick: drum('kick', 'Retro Drum Machine Kick', 46, 270, 2400, .45),
    snare: drum('snare', 'Retro Gated Snare', 164, 310, 4250, .45, { bitcrush: .17 }) },
  cinema: { ...lofi, kick: drum('impact', 'Deep Cinematic Pulse', 38, 730, 1320, .35),
    perc: drum('pluck', 'Cinematic Low Bell', 145, 680, 1250, .1) },
};

export const BANK_LABELS: Record<BankId, string> = {
  phonk: 'Phonk / Memphis', bass: 'Dubstep / Neurofunk', lofi: 'Lo-Fi / Chill',
  trap: 'Trap / Drill', club: 'House / Techno / Trance', breaks: 'Breaks', retro: 'Retro', cinema: 'Cinematic',
};

export const GENRE_BANK: Record<GenreId, BankId> = {
  dubstep: 'bass', brostep: 'bass', melodic_dubstep: 'bass', dnb: 'breaks',
  neurofunk: 'bass', liquid_dnb: 'breaks', jungle: 'breaks',
  phonk: 'phonk', drift_phonk: 'phonk', brazilian_phonk: 'phonk', memphis_phonk: 'phonk',
  trap: 'trap', dark_trap: 'trap', drill: 'trap', uk_drill: 'trap',
  hip_hop: 'lofi', boom_bap: 'lofi', lofi_hiphop: 'lofi', house: 'club', deep_house: 'club',
  tech_house: 'club', progressive_house: 'club', techno: 'club', hard_techno: 'club',
  trance: 'club', psytrance: 'club', edm: 'club', future_bass: 'bass',
  synthwave: 'retro', retrowave: 'retro', darkwave: 'retro', ambient: 'lofi', chillout: 'lofi',
  breakbeat: 'breaks', uk_garage: 'breaks', hyperpop: 'retro', pop_instrumental: 'retro',
  cinematic: 'cinema', orchestral_hybrid: 'cinema', industrial: 'bass', experimental: 'cinema',
};

export function forgeParams(partial: Params): SoundForgeParams {
  return { ...SOUND_FORGE_DEFAULTS[partial.kind], ...partial };
}

export function drumPreset(genre: GenreId, role: DrumRole): SoundForgeParams {
  const source = kits[GENRE_BANK[genre]][role];
  const detail: Partial<Record<GenreId, { bite: number; tail: number }>> = {
    memphis_phonk: { bite: -.13, tail: .83 }, drift_phonk: { bite: .18, tail: .82 },
    brostep: { bite: .15, tail: 1.09 }, neurofunk: { bite: .05, tail: .76 },
    chillout: { bite: -.08, tail: 1.3 }, uk_drill: { bite: -.07, tail: .84 },
    house: { bite: -.1, tail: 1.09 }, techno: { bite: .12, tail: .87 },
    trance: { bite: .04, tail: .78 }, hard_techno: { bite: .2, tail: .82 },
  };
  const variant = detail[genre];
  if (!variant) return forgeParams(source);
  const params = forgeParams(source);
  return { ...params, name: `${source.name} · ${genre.replaceAll('_', ' ')}`,
    drive: Math.min(.96, Math.max(0, params.drive + variant.bite)),
    cutoffHz: params.cutoffHz * (1 + variant.bite * 1.8),
    decayMs: Math.round(params.decayMs * variant.tail) };
}

export function fxPreset(genre: GenreId, kind: SoundForgeKind): SoundForgeParams {
  return forgeParams(kits[GENRE_BANK[genre]].extra.find((p) => p.kind === kind) ?? SOUND_FORGE_DEFAULTS[kind]);
}

export const PRO_BANK_LIBRARY: readonly SoundForgeLibraryItem[] = (Object.keys(kits) as BankId[]).flatMap((id) => {
  const { extra, ...drums } = kits[id];
  return [...Object.values(drums), ...extra].map((params, i) => ({
    id: `pro-${id}-${i}`, category: BANK_LABELS[id], params: forgeParams(params),
  }));
});
