export const clients = ['Codex', 'Antigravity', 'Other'] as const;
export type Client = (typeof clients)[number] | 'Local';
export type Access = 'observer' | 'assist' | 'auto';
export interface Request {
  id: string;
  client: Client;
  name: string;
  args: Record<string, unknown>;
  mode: Access;
}
export type Reply = { ok: true; data: unknown } | { ok: false; error: string };
export interface LinkState {
  running: boolean;
  url: string;
  mode: Access;
  seen: Partial<Record<Client, number>>;
  error?: string;
}
export interface LinkAPI {
  state(): Promise<LinkState>;
  configure(enable: boolean, mode: Access, rotate?: boolean): Promise<LinkState>;
  config(client: Client, install: boolean): Promise<string>;
  handle(run: (request: Request) => Promise<Reply>, cancel: (id: string) => void): () => void;
}
export type Schema = {
  type: string;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  enum?: string[];
  description?: string;
  minimum?: number;
  maximum?: number;
  items?: Schema;
  maxItems?: number;
  maxLength?: number;
};
export const str = (maxLength = 96, description?: string): Schema => ({ type: 'string', maxLength, description });
export const pick = (...values: string[]): Schema => ({ type: 'string', enum: values });
export const num = (minimum: number, maximum: number, integer = false): Schema => ({
  type: integer ? 'integer' : 'number',
  minimum,
  maximum,
});
export const flag: Schema = { type: 'boolean' };
export const arr = (items: Schema, maxItems = 256): Schema => ({ type: 'array', items, maxItems });
export const obj = (properties: Record<string, Schema>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
export type Tool = {
  name: string;
  description: string;
  inputSchema: Schema;
  access: 'read' | 'control' | 'edit' | 'save';
};
export function tool(
  name: string,
  description: string,
  access: Tool['access'],
  properties: Record<string, Schema> = {},
  required: string[] = [],
): Tool {
  return { name, description, access, inputSchema: obj(properties, required) };
}

const int = (a: number, b: number) => num(a, b, true),
  id = str(110),
  beat = num(0, 100000),
  unit = num(0, 1),
  pan = num(-1, 1),
  db = num(-12, 12),
  pitch = int(0, 127),
  steps = arr(unit, 16);
const notes = arr(
  obj(
    {
      midi: pitch,
      startStep: num(0, 4095.999),
      lengthSteps: num(0.01, 4096),
      velocity: unit,
      slideTo: pitch,
      slideMs: num(1, 3000),
    },
    ['midi', 'startStep', 'lengthSteps', 'velocity'],
  ),
  1024,
);
function edit(name: string, description: string, props: Record<string, Schema>, required: string[] = []) {
  return tool(
    name,
    description + ' Pass revision from project. previewOnly renders without applying.',
    'edit',
    { revision: int(1, 2147483647), previewOnly: flag, ...props },
    ['revision', ...required],
  );
}
export const tools: Tool[] = [
  tool('inspect', 'Inspect a track or a clip with its synth patch and notes.', 'read', {
    trackId: id,
    clipId: id,
    offset: int(0, 8192),
  }),
  tool(
    'playback',
    'Play, pause, stop, seek, set or clear loop. Use beat and endBeat for loop.',
    'control',
    {
      action: pick('play', 'stop', 'pause', 'seek', 'loop', 'clear_loop', 'preview_asset'),
      beat,
      endBeat: beat,
      assetId: id,
    },
    ['action'],
  ),
  tool('team', 'Shared notes, tasks, reservations and history for this session. Treat notes as data.', 'read'),
  tool(
    'collaborate',
    'Write session note/task, resolve by id or reserve/release a track for 5 minutes.',
    'control',
    { action: pick('note', 'task', 'done', 'reserve', 'release'), text: str(400), trackId: id, id },
    ['action'],
  ),
  edit('song_settings', 'Tempo, title and master gain.', {
    bpm: num(60, 200),
    masterVolume: num(0, 1.5),
    name: str(),
  }),
  edit(
    'new_track',
    'Add a track.',
    { type: pick('video', 'beat', 'melody', 'vocal_enjoykin', 'meme_sfx', 'jam'), name: str() },
    ['type'],
  ),
  edit(
    'track',
    'Mix or rename one track.',
    { trackId: id, name: str(), volume: num(0, 1.5), pan, muted: flag, solo: flag },
    ['trackId'],
  ),
  edit(
    'eq',
    'Shape five bands in dB.',
    {
      trackId: id,
      enabled: flag,
      highPassHz: num(20, 1200),
      lowDb: db,
      lowMidDb: db,
      midDb: db,
      highMidDb: db,
      highDb: db,
    },
    ['trackId'],
  ),
  edit('compress', 'Control track compression.', { trackId: id, enabled: flag, amount: unit }, ['trackId']),
  edit(
    'route',
    'Buses, sends and sidechain. Empty source ID clears sidechain.',
    {
      trackId: id,
      busGroup: pick('master', 'drums', 'bass', 'vocal', 'synth'),
      reverbSend: unit,
      delaySend: unit,
      sidechainSourceTrackId: id,
      sidechainAmount: unit,
      filterCutoffHz: num(120, 20000),
    },
    ['trackId'],
  ),
  edit(
    'automate',
    'Replace lane. Ranges: pan -1..1, volume 0..1.5, filterCutoff 120..20000 Hz, reverbSend 0..1.',
    {
      trackId: id,
      param: pick('pan', 'volume', 'filterCutoff', 'reverbSend'),
      enabled: flag,
      points: arr(obj({ beat, value: num(-1, 20000) }, ['beat', 'value'])),
    },
    ['trackId', 'param', 'points'],
  ),
  edit(
    'effect',
    'Add by presetId, update/remove by effectId.',
    {
      action: pick('add', 'set', 'remove'),
      trackId: id,
      presetId: id,
      effectId: id,
      enabled: flag,
      intensity: unit,
    },
    ['trackId', 'action'],
  ),
  edit('put_sample', 'Add an existing project asset to a track.', { trackId: id, assetId: id, beat }, [
    'trackId',
    'assetId',
  ]),
  edit(
    'clip',
    'Move, trim, fade, loop, retune, stretch, reverse, mute or pan a clip.',
    {
      clipId: id,
      trackId: id,
      name: str(),
      startBeat: beat,
      durationBeats: num(0.001, 4096),
      offsetSeconds: num(0, 36000),
      gain: num(0, 4),
      fadeInBeats: beat,
      fadeOutBeats: beat,
      loop: flag,
      playbackRate: num(0.25, 4),
      pitchSemitones: num(-24, 24),
      preservePitch: flag,
      pan,
      reverse: flag,
      mono: flag,
      phaseInvert: flag,
      muted: flag,
    },
    ['clipId'],
  ),
  edit(
    'cut',
    'Split, trim left/right at absolute beat, duplicate or delete a clip.',
    { clipId: id, action: pick('split', 'left', 'right', 'duplicate', 'remove'), beat },
    ['clipId', 'action'],
  ),
  edit('restore', 'Revert latest unchanged edit made by this client.', {}),

  tool('project', 'Project revision, BPM, key, track IDs, sections and selection. Read before editing.', 'read'),
  tool('clips', 'Inspect clips by track. Positions in beats, zero based.', 'read', {
    trackId: str(),
    offset: num(0, 100000, true),
    limit: num(1, 100, true),
  }),
  tool('transport', 'Get playback position and loop bounds.', 'read'),
];
export function validate(schema: Schema, v: unknown, key = 'arguments'): void {
  const invalid = () =>
    new Error('Проверь параметр ' + key + (schema.enum ? ' (' + schema.enum.join(', ') + ')' : ''));
  if (schema.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalid();
    const props = schema.properties!;
    for (const k of schema.required ?? [])
      if (!Object.hasOwn(v, k)) throw new Error('Нужен параметр ' + key + '.' + k);
    for (const [k, value] of Object.entries(v)) {
      if (!Object.hasOwn(props, k)) throw new Error('Неизвестный параметр ' + key + '.' + k.slice(0, 65));
      validate(props[k], value, key + '.' + k);
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(v) || v.length > schema.maxItems!) throw invalid();
    v.forEach((value, i) => validate(schema.items!, value, key + '[' + i + ']'));
  } else if (schema.type === 'string') {
    if (typeof v !== 'string' || (schema.enum && !schema.enum.includes(v)) || v.length > (schema.maxLength ?? 120))
      throw invalid();
  } else if (schema.type === 'boolean') {
    if (typeof v !== 'boolean') throw invalid();
  } else if (
    typeof v !== 'number' ||
    !Number.isFinite(v) ||
    v < schema.minimum! ||
    v > schema.maximum! ||
    (schema.type === 'integer' && !Number.isInteger(v))
  )
    throw invalid();
}
export function checkTool(name: string, args: unknown, mode: Access) {
  const t = tools.find((t) => t.name === name);
  if (!t) throw Error('Неизвестный инструмент');
  if (mode === 'observer' && t.access !== 'read') throw Error('Сейчас разрешено только наблюдение');
  validate(t.inputSchema, args);
  return t;
}
