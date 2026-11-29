import type { WindowsUpdate } from './types/ipc';

const RELEASES = 'https://github.com/Dizzelimon/beatcut-studio/releases';
const VERSION = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;

function versionNumber(version: string): number {
  const parts = VERSION.exec(version);
  return parts ? Number(parts[1]) * 1e8 + Number(parts[2]) * 1e4 + Number(parts[3]) : -1;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
}

export function findWindowsUpdate(releases: unknown, installed: string, portable: boolean): WindowsUpdate | null {
  const current = versionNumber(installed);
  if (current < 0 || !Array.isArray(releases)) return null;
  let best: WindowsUpdate | null = null;
  let bestNumber = current;
  for (const item of releases) {
    const release = record(item);
    if (!release || release.draft !== false || release.prerelease !== false ||
      typeof release.tag_name !== 'string' || !release.tag_name.startsWith('v') || !Array.isArray(release.assets)) continue;
    const version = release.tag_name.slice(1);
    const number = versionNumber(version);
    if (number <= bestNumber) continue;
    const filename = `BeatCut-Studio-${version}-${portable ? 'Portable' : 'Setup'}-x64.exe`;
    if (!release.assets.some((asset: unknown) => record(asset)?.name === filename)) continue;
    best = { version, filename };
    bestNumber = number;
  }
  return best;
}

export function updateUrl(update: WindowsUpdate, action: 'notes' | 'download'): string {
  return action === 'notes'
    ? `${RELEASES}/tag/v${update.version}`
    : `${RELEASES}/download/v${update.version}/${update.filename}`;
}
