// References are allowed only in identifier fields, never in arbitrary text or file paths.
// "$0.trackId" means the trackId returned by the first completed step.
const scalarIds = new Set(['trackId', 'clipId', 'assetId', 'effectId', 'layerId', 'sidechainSourceTrackId', 'sampleAssetId', 'waveAssetId', 'sourceTrackId']);
const arrayIds = new Set(['clipIds', 'trackIds', 'effectIds','sidechainSources']);
const resultKeys = new Set(['trackId', 'clipId', 'assetId', 'effectId', 'layerId', 'clipIds', 'effectIds']);

export function resolveBatchArgs(args: Record<string, unknown>, results: readonly unknown[]): Record<string, unknown> {
  const resolve = (value: string): string => {
    if (!value.startsWith('$')) return value;
    const match = /^\$(0|[1-9]\d{0,3})\.([a-zA-Z]+)(?:\.(0|[1-9]\d{0,3}))?$/.exec(value);
    if (!match || !resultKeys.has(match[2]) || Number(match[1]) >= results.length)
      throw Error('Invalid or forward batch reference: ' + value);
    const result = results[Number(match[1])];
    if (!result || typeof result !== 'object' || !Object.hasOwn(result, match[2]))
      throw Error('Missing batch result: ' + value);
    let id = (result as Record<string, unknown>)[match[2]];
    if (match[3] !== undefined) id = Array.isArray(id) ? id[Number(match[3])] : undefined;
    if (typeof id !== 'string' || !id || id.startsWith('$')) throw Error('Batch reference is not an identifier: ' + value);
    return id;
  };
  const walk = (value: unknown, key: string): unknown => {
    if (typeof value === 'string') return scalarIds.has(key) || arrayIds.has(key) ? resolve(value) : value;
    if (Array.isArray(value)) return value.map(item => walk(item, key));
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
    return value;
  };
  return walk(args, '') as Record<string, unknown>;
}
