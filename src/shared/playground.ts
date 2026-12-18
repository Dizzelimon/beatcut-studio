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
export const tools: Tool[] = [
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
