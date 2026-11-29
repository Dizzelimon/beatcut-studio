const RELEASES = 'https://github.com/Dizzelimon/beatcut-studio/releases';
const RELEASE_FEED = 'https://api.github.com/repos/Dizzelimon/beatcut-studio/releases?per_page=30';
const VERSION = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
const MOBILE_PREFIX = 'mobile-v';

export interface AndroidUpdate {
  version: string;
  notes: string;
  apk: string;
}

function rank(version: string): number {
  const match = VERSION.exec(version);
  return match ? Number(match[1]) * 1e8 + Number(match[2]) * 1e4 + Number(match[3]) : -1;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

export function findAndroidUpdate(releases: unknown, installed: string): AndroidUpdate | null {
  let newest = rank(installed);
  if (newest < 0 || !Array.isArray(releases)) return null;
  let result: AndroidUpdate | null = null;
  for (const entry of releases) {
    const release = asRecord(entry);
    if (!release || release.draft !== false || release.prerelease !== false ||
      typeof release.tag_name !== 'string' || !release.tag_name.startsWith(MOBILE_PREFIX) || !Array.isArray(release.assets)) continue;
    const version = release.tag_name.slice(MOBILE_PREFIX.length);
    const current = rank(version);
    const filename = `beatcut-mobile-${version}.apk`;
    if (current <= newest || !release.assets.some((item: unknown) => asRecord(item)?.name === filename)) continue;
    newest = current;
    const tag = MOBILE_PREFIX + version;
    result = { version, notes: `${RELEASES}/tag/${tag}`, apk: `${RELEASES}/download/${tag}/${filename}` };
  }
  return result;
}

export async function checkAndroidUpdate(installed: string): Promise<AndroidUpdate | null> {
  const url = window.BeatCutAndroid ? new URL('./releases.json', document.baseURI) : RELEASE_FEED;
  const abort = new AbortController();
  const timeout = window.setTimeout(() => abort.abort(), 12_000);
  try {
    const response = await fetch(url, { signal: abort.signal, cache: 'no-store' });
    if (!response.ok) throw new Error('GitHub недоступен.');
    return findAndroidUpdate(await response.json(), installed);
  } finally {
    window.clearTimeout(timeout);
  }
}
