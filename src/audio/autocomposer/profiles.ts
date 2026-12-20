import { parseCompositionPrompt as base } from '@shared/sound/composer/profiles';
import { NOTE_NAMES } from '@audio/dsp/MusicTheory';
import { clamp } from '@shared/defaults';
import type { CompositionConfig, GenreId } from './types';
export * from '@shared/sound/composer/profiles';
export function parseCompositionPrompt(input: string): Partial<CompositionConfig> {
  const text = input
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/бразиль[а-я]*\s+фонк/g, 'brazilian phonk')
    .replace(/мелодич[а-я]*\s+дабстеп/g, 'melodic dubstep')
    .replace(/мрачн[а-я]*\s+трэп/g, 'dark trap')
    .replace(/лоу[\s-]*фай/g, 'lofi')
    .replace(/дрифт[- ]+фонк/g, 'drift phonk');
  const c: Partial<CompositionConfig> = base(text);
  const genres = text
    .split(/\s+(?:смешать с|плюс|mix|с элементами|и|с)\s+|\+/)
    .map((p) => base(p).genre)
    .filter((g): g is GenreId => !!g);
  if (genres.length) {
    c.genre = genres[0];
    c.secondaryGenre = genres.find((g) => g !== c.genre);
    c.genreBlend = c.secondaryGenre ? 0.4 : 0;
  }
  const key = /(?:^|\s)([a-h])(#|b)?\s*(мажор|major|минор|minor)/.exec(text);
  if (key) {
    c.rootNote =
      NOTE_NAMES[
        ('c d ef g a b'.indexOf(key[1] === 'h' ? 'b' : key[1]) +
          (key[2] === '#' ? 1 : key[2] === 'b' ? -1 : 0) +
          12) %
          12
      ];
    c.scaleMode = ['минор', 'minor'].includes(key[3]) ? 'minor' : 'major';
  }
  const min = /(\d+(?:[.,]\d+)?)\s*(?:мин(?:ут[а-я]*)?|min)\b(?![а-я])/.exec(
      text.replace(/минут[а-я]*/g, 'min').replace(/мин(?![а-я])/g, 'min'),
    ),
    sec = /(\d+)\s*(?:сек|sec)/.exec(text),
    clock = /\b(\d{1,2}):([0-5]\d)\b/.exec(text);
  if (min || sec || clock)
    c.durationSeconds = clamp(
      Math.round(
        clock
          ? Number(clock[1]) * 60 + Number(clock[2])
          : Number(min?.[1].replace(',', '.') ?? 0) * 60 + Number(sec?.[1] ?? 0),
      ),
      10,
      600,
    );
  if (/без (?:интро|вступлен)|сразу (?:дроп|бит)|no intro/.test(text)) c.skipIntro = true;
  if (/без (?:ударн|барабан|бита)|no drums/.test(text)) c.noDrums = true;
  if (/без (?:бас|808)|no bass/.test(text)) c.noBass = true;
  if (/без (?:мелод|лида)|no lead/.test(text)) c.noLead = true;
  if (/без (?:эффект|переход)|no fx/.test(text)) c.fxAmount = 0;
  if (/без (?:дропа|дропов)|no drop/.test(text)) c.drops = 0;
  if (/(?:дв[а-я]+|two|2)\s*(?:дроп|drop)/.test(text)) c.drops = 2;
  if (/(?:один|one|1)\s*(?:дроп|drop)/.test(text)) c.drops = 1;
  if (/(?:жирн|мощн|тяжел)[а-я]*\s+бас|heavy bass/.test(text)) {
    c.aggression = 0.87;
    c.intensity = 0.89;
  }
  if (/без агресс|спокойн|мягк/.test(text)) {
    c.aggression = 0.15;
    c.intensity = 0.4;
  }
  if (/запомина|навязчив|catchy/.test(text)) c.memory = 0.9;
  if (/без ответ|без диалог|no responses/.test(text)) c.dialogue = 0;
  else if (/диалог инструмент|ответы инструмент|перекличк|call and response/.test(text)) c.dialogue = 1;
  if (/без пауз|no break/.test(text)) c.breath = 0;
  else if (/пауз[ауые] перед дроп|break before (the )?drop/.test(text)) c.breath = 1;
  const bars = /(\d+)\s*(?:такт|bars)/.exec(text);
  if (bars) c.targetBars = clamp(Number(bars[1]), 4, 256);
  if (/луп|loop|зацикл/.test(text)) {
    c.loop = true;
    c.targetBars ??= 8;
  }
  return c;
}
