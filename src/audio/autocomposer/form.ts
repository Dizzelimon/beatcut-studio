import { clamp } from '@shared/defaults';
import type { CompositionConfig, CompositionSection, GenreProfile, SectionType, SeededRandom } from './types';
const labels: Record<SectionType, string> = {
  intro: 'Вступление',
  verse: 'Куплет',
  main_theme: 'Тема',
  build_up: 'Разгон',
  pre_drop: 'Пауза',
  drop: 'Дроп',
  breakdown: 'Передышка',
  bridge: 'Связка',
  interlude: 'Интерлюдия',
  climax: 'Финал темы',
  second_drop: 'Дроп 2',
  outro: 'Концовка',
};
const levels: Record<SectionType, number> = {
  intro: 0.25,
  verse: 0.56,
  main_theme: 0.78,
  build_up: 0.69,
  pre_drop: 0.27,
  drop: 0.94,
  breakdown: 0.34,
  bridge: 0.55,
  interlude: 0.37,
  climax: 0.94,
  second_drop: 0.98,
  outro: 0.24,
};
const climaxes: SectionType[] = ['drop', 'second_drop', 'climax'];
export function buildArrangement(
  bars: number,
  g: GenreProfile,
  c: CompositionConfig,
  rng: SeededRandom,
): CompositionSection[] {
  const drops = c.drops ?? (g.hasDrop ? (bars >= 28 ? 2 : 1) : 0),
    dance = ['four_on_floor', 'psy', 'phonk', 'garage'].includes(g.rhythmFeel),
    source = !!(c.guide?.length || c.sourceBeat);
  const first: SectionType = dance || rng.chance(0.36) ? 'main_theme' : 'verse',
    rest: SectionType = rng.pick(['breakdown', 'bridge', 'interlude']);
  let plan: SectionType[] = [];
  if (c.loop) plan = ['main_theme'];
  else if (bars < 12) plan = drops === 2 ? ['drop', 'second_drop'] : [drops ? 'drop' : 'main_theme'];
  else if (!drops)
    plan =
      bars >= 28 ? [first, first === 'verse' ? 'main_theme' : 'verse', rest, 'climax'] : ['verse', 'main_theme'];
  else if (bars <= 24)
    plan = drops === 2 ? ['drop', 'breakdown', 'second_drop'] : [source ? 'verse' : 'build_up', 'drop'];
  else {
    plan = [first];
    if (!dance || rng.chance(0.63)) plan.push('build_up');
    plan.push('drop', rest);
    if (bars >= 56) plan.push(rng.pick(['verse', 'main_theme', 'build_up']));
    plan.push(drops > 1 ? 'second_drop' : 'main_theme');
    if (bars >= 96) plan.splice(1, 0, 'verse', 'main_theme');
  }
  if (!c.loop && !c.skipIntro && !source && bars >= 8) plan.unshift('intro');
  if (!c.loop && !source && bars >= 12) plan.push('outro');
  const weights = plan.map((t) =>
    t === 'intro' || t === 'outro'
      ? 0
      : t === 'breakdown' || t === 'build_up'
        ? 0.8
        : t === 'main_theme' || climaxes.includes(t)
          ? 1.9
          : 1,
  );
  const sizes = plan.map((t) =>
    t === 'intro' || t === 'outro' ? (bars >= 20 ? 4 : 2) : bars >= plan.length * 4 ? 4 : 2,
  ) as number[];
  if (plan.length === 1) sizes[0] = bars;
  let left = bars - sizes.reduce((a, b) => a + b, 0);
  while (left > 0) {
    let idx = 0;
    for (let i = 1; i < plan.length; i++) if (weights[i] / sizes[i] > weights[idx] / sizes[idx]) idx = i;
    const add = Math.min(4, left);
    sizes[idx] += add;
    left -= add;
  }
  const ref = c.reference,
    drop = plan.indexOf('drop');
  if (ref && c.followForm && drop > 0 && ref.drop > 0) {
    const offset = sizes.slice(0, drop).reduce((a, b) => a + b, 0),
      shift = clamp(
        Math.round(((bars * ref.drop - offset) * (c.formWeight ?? 1)) / 2) * 2,
        2 - sizes[drop - 1],
        sizes[drop] - 2,
      );
    sizes[drop - 1] += shift;
    sizes[drop] -= shift;
  }
  let cursor = 0;
  return plan.map((type, i) => {
    const startBar = cursor;
    cursor += sizes[i];
    const peak = climaxes.includes(type),
      edge = type === 'intro' || type === 'outro',
      mellow = ['breakdown', 'interlude'].includes(type);
    let energy = levels[type] * (0.75 + c.intensity * 0.32) + rng.range(-0.035, 0.035);
    if (ref?.energy.length && c.followForm)
      energy =
        energy * (1 - (c.energyWeight ?? 0.55)) +
        (c.energyWeight ?? 0.55) * ref.energy[Math.floor(((startBar + sizes[i] / 2) * ref.energy.length) / bars)];
    energy = clamp(c.customEnergyCurve?.[i] ?? energy, 0.12, 1);
    return {
      id: 'sec_' + i + '_' + type,
      label: c.loop ? 'Петля' : labels[type],
      type,
      startBar,
      bars: sizes[i],
      energy,
      hasDrums: !edge && !mellow && (g.rhythmFeel !== 'ambient' || energy > 0.86),
      hasBass: !edge && !mellow,
      hasLead: !edge && type !== 'build_up' && type !== 'interlude',
      hasCounter:
        !edge &&
        !mellow &&
        (type === 'second_drop' || type === 'climax' || (type === 'main_theme' && c.complexity > 0.56)),
      hasChords: !peak || g.chordComplexity > 0.52,
      hasPad: edge || mellow || c.atmosphere > 0.4,
      hasArp:
        type === 'build_up' ||
        ((g.leadRole === 'arp' || (g.rhythmFeel !== 'breakbeat' && c.complexity > 0.71)) && peak),
      isSecondClimax: type === 'second_drop' || type === 'climax',
    };
  });
}
