import { AudioEngine } from '@audio/AudioEngine';
import {
  ARRANGEMENT_LAYERS, ARRANGEMENT_SECTIONS, JAM_BANK_SLOTS, renderArrangementLoop,
  type ArrangementLayer, type LoopVariation, type RecordedArrangement,
} from '@audio/RecordedArrangements';
import { createClipDefaults, createId } from '@shared/defaults';
import type { JamPadSlot, MediaAsset } from '@shared/types/project';
import { useProjectStore } from '@store/useProjectStore';
import { useStage2Store } from '@store/useStage2Store';
import { toast, useUIStore } from '@store/useUIStore';
import { registerGeneratedBuffer } from './mediaService';
import { stopAllJamPads } from './stage2Service';

type Part = { layer: ArrangementLayer; variation: LoopVariation };
const loopName = ({ layer, variation }: Part) => `${layer}:${variation}`;
const title = ({ layer, variation }: Part) => `${layer}${variation === 'alt' ? ' · вариант' : variation === 'fill' ? ' · сбивка' : ''}`;

function assetKey(arrangement: RecordedArrangement, part: Part, bpm: number, beatsPerBar: number): string {
  return `live-loop:1:${arrangement.id}:${loopName(part)}:${bpm}:${beatsPerBar}`;
}

async function renderLoops(arrangement: RecordedArrangement, parts: readonly Part[], bpm: number, beatsPerBar: number) {
  const unique = new Map(parts.map((part) => [loopName(part), part]));
  const entries = await Promise.all([...unique].map(async ([id, part]) => [
    id, { part, buffer: await renderArrangementLoop(arrangement, part.layer, part.variation, bpm, beatsPerBar) },
  ] as const));
  return new Map(entries);
}

function registerLoops(
  arrangement: RecordedArrangement, loops: Awaited<ReturnType<typeof renderLoops>>, bpm: number, beatsPerBar: number,
) {
  const current = useProjectStore.getState();
  const added: MediaAsset[] = [];
  const ids = new Map<string, string>();
  for (const [id, { part, buffer }] of loops) {
    const key = assetKey(arrangement, part, bpm, beatsPerBar);
    const existing = current.project.assets.find((asset) => asset.starterSample === key && AudioEngine.instance.hasBuffer(asset.id));
    const asset = existing ?? registerGeneratedBuffer(`${arrangement.name} · ${title(part)}`, buffer, key);
    if (!existing) added.push(asset);
    ids.set(id, asset.id);
  }
  return { added, ids };
}

export async function previewRecordedArrangement(arrangement: RecordedArrangement): Promise<AudioBuffer> {
  const bpm = arrangement.preset.bpm;
  const barSeconds = 4 * 60 / bpm;
  const loopSeconds = barSeconds * 2;
  const loops = await renderLoops(arrangement, ARRANGEMENT_SECTIONS.flatMap(({ parts }) => parts), bpm, 4);
  const totalSeconds = ARRANGEMENT_SECTIONS.reduce((sum, section) => sum + section.repeats * loopSeconds, 0);
  const context = new OfflineAudioContext(2, Math.ceil(totalSeconds * 44_100), 44_100);
  const master = context.createGain();
  master.gain.value = 0.75;
  master.connect(context.destination);
  let time = 0;
  for (const { parts, repeats } of ARRANGEMENT_SECTIONS) {
    for (let i = 0; i < repeats; i++) {
      for (const part of parts) {
        const src = context.createBufferSource();
        src.buffer = loops.get(loopName(part))!.buffer;
        src.connect(master);
        src.start(time);
      }
      time += loopSeconds;
    }
  }
  return context.startRendering();
}

export async function addRecordedArrangement(arrangement: RecordedArrangement): Promise<void> {
  const initial = useProjectStore.getState();
  const { bpm, timeSignature } = initial.project;
  const beatsPerBar = timeSignature[0];
  try {
    const loops = await renderLoops(arrangement, ARRANGEMENT_SECTIONS.flatMap(({ parts }) => parts), bpm, beatsPerBar);
    const current = useProjectStore.getState();
    if (initial.session !== current.session) return;
    if (bpm !== current.project.bpm || beatsPerBar !== current.project.timeSignature[0]) {
      toast.info('Темп или размер изменились. Нажми «В дорожки» ещё раз.');
      return;
    }
    const { added, ids } = registerLoops(arrangement, loops, bpm, beatsPerBar);
    const existingEnd = current.project.tracks.reduce((end, track) =>
      track.clips.reduce((max, clip) => Math.max(max, clip.startBeat + clip.durationBeats), end), 0);
    const layerTracks = new Map<ArrangementLayer, string>();
    const clipIds: string[] = [];
    const length = 2 * beatsPerBar;
    let start = Math.ceil(existingEnd / beatsPerBar) * beatsPerBar;
    current.batchEdits(() => {
      current.addStarterAssets(added);
      for (const layer of ARRANGEMENT_LAYERS) {
        const type = layer === 'Барабаны' || layer === 'Перкуссия' ? 'beat' : 'melody';
        layerTracks.set(layer, current.addTrack(type, `${arrangement.name} · ${layer}`));
      }
      for (const { name, parts, repeats } of ARRANGEMENT_SECTIONS) {
        for (let i = 0; i < repeats; i++) {
          for (const part of parts) {
            const clip = createClipDefaults(ids.get(loopName(part))!, `${name} · ${part.layer}`, start, length);
            clip.gain = 0.75;
            current.addClip(layerTracks.get(part.layer)!, clip);
            clipIds.push(clip.id);
          }
          start += length;
        }
      }
    });
    const ui = useUIStore.getState();
    ui.setWelcomeOpen(false);
    ui.setSelection(clipIds.slice(0, 1));
    toast.success(`«${arrangement.name}» добавлен на 5 дорожек.`);
  } catch {
    toast.error('Не удалось добавить аранжировку.');
  }
}

export async function loadJamBank(arrangement: RecordedArrangement): Promise<boolean> {
  if (useStage2Store.getState().jamRecording) return false;
  const initial = useProjectStore.getState();
  const { bpm, timeSignature, jamPads } = initial.project;
  const beatsPerBar = timeSignature[0];

  try {
    const loops = await renderLoops(arrangement, JAM_BANK_SLOTS, bpm, beatsPerBar);
    const current = useProjectStore.getState();
    if (current.session !== initial.session || useStage2Store.getState().jamRecording) return false;
    if (current.project.jamPads !== jamPads || bpm !== current.project.bpm || beatsPerBar !== current.project.timeSignature[0]) {
      toast.info('Пэды, темп или размер изменились. Загрузи набор ещё раз.');
      return false;
    }
    const { added, ids } = registerLoops(arrangement, loops, bpm, beatsPerBar);
    const pads: JamPadSlot[] = JAM_BANK_SLOTS.map((slot, index) => ({
      id: jamPads[index]?.id ?? createId('pad'), label: slot.label, group: slot.group, color: slot.color,
      loopBars: 2, assetId: ids.get(loopName(slot))!, volume: 0.75,
    }));
    stopAllJamPads();
    current.addStarterAssets(added, [...pads, ...jamPads.slice(pads.length)]);
    toast.success(`«${arrangement.name}» на пэдах. Выбери бит, бас и мелодию.`);
    return true;
  } catch {
    toast.error('Не получилось загрузить набор для Jam Pads.');
    return false;
  }
}

export async function assignJamLoop(padId: string, arrangement: RecordedArrangement, slot: (typeof JAM_BANK_SLOTS)[number]): Promise<boolean> {
  const initial = useProjectStore.getState();
  const pad = initial.project.jamPads.find(({ id }) => id === padId);
  if (!pad || useStage2Store.getState().jamRecording) return false;
  const { bpm, timeSignature } = initial.project;
  const beatsPerBar = timeSignature[0];
  try {
    const loops = await renderLoops(arrangement, [slot], bpm, beatsPerBar);
    const current = useProjectStore.getState();
    if (current.session !== initial.session || useStage2Store.getState().jamRecording ||
        current.project.jamPads.find(({ id }) => id === padId) !== pad) return false;
    if (bpm !== current.project.bpm || beatsPerBar !== current.project.timeSignature[0]) {
      toast.info('Темп или размер изменились. Выбери луп ещё раз.');
      return false;
    }
    const { added, ids } = registerLoops(arrangement, loops, bpm, beatsPerBar);
    stopAllJamPads();
    current.addStarterAssets(added, current.project.jamPads.map((entry) => entry.id === padId ? {
      ...entry, assetId: ids.get(loopName(slot))!, loopBars: 2, label: `${slot.label} · ${arrangement.name}`,
    } : entry));
    return true;
  } catch {
    toast.error('Не удалось загрузить луп на пэд.');
    return false;
  }
}
