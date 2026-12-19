import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { GeneratedAudio, ProjectOpenResult } from '../../src/shared/types/ipc';
import type { Project } from '../../src/shared/types/project';

export function assetsDirectory(projectPath: string): string {
  const parsed = path.parse(projectPath);
  return path.join(parsed.dir, `${parsed.name}_assets`);
}

export function isWavAssetFilename(name: unknown): name is string {
  return typeof name === 'string' && /^[a-z0-9_-]+\.wav$/i.test(name);
}

function isBundledFilename(name: unknown): name is string {
  return typeof name === 'string' && /^imported_[0-9]+[.][a-z0-9]{1,8}$/i.test(name);
}

export async function writeAtomically(filePath: string, data: string | Uint8Array): Promise<void> {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, data, { flag: 'wx' });
    await fs.rename(temporaryPath, filePath);
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}

export async function writeProjectFiles(
  target: string,
  previousPath: string | null,
  project: Project,
  generated: GeneratedAudio[],
  reuseDirectory?: string,
): Promise<void> {
  const buffers = new Map(generated.map(({ assetId, wav }) => [assetId, wav]));
  const directory = assetsDirectory(target);
  const assets = [];

  for (const asset of project.assets) {
    if (asset.sourceKind !== 'generated') {
      if (isBundledFilename(asset.bundledFile)) {
        const output = path.join(directory, asset.bundledFile);
        const previous = previousPath && path.join(assetsDirectory(previousPath), asset.bundledFile);
        if (previous && output !== previous) {
          await fs.mkdir(directory, { recursive: true });
          await fs.copyFile(previous, output);
        }
        assets.push({ ...asset, path: '', originalPath: '' });
      } else {
        assets.push(asset);
      }
      continue;
    }

    const wav = buffers.get(asset.id);
    let generatedFile = isWavAssetFilename(asset.generatedFile) ? asset.generatedFile : undefined;
    if (wav) {
      // Keep previously referenced audio valid until the new project document is committed.
      const hash = createHash('sha256').update(wav).digest('hex');
      const prefix = asset.id.replace(/[^a-z0-9_-]/gi, '_').slice(0, 32) || 'audio';
      generatedFile = `${prefix}_${hash}.wav`;
      await fs.mkdir(directory, { recursive: true });
      const output = path.join(directory, generatedFile);
      if (reuseDirectory) {
        const previous = path.join(reuseDirectory, generatedFile);
        const info = await fs.lstat(previous).catch(() => null);
        const reusable = info?.isFile() && info.size === wav.length &&
          createHash('sha256').update(await fs.readFile(previous)).digest('hex') === hash;
        if (reusable) await fs.link(previous, output).catch(() => writeAtomically(output, wav));
        else await writeAtomically(output, wav);
      } else {
        await fs.access(output).catch(() => writeAtomically(output, wav));
      }
    } else if (generatedFile && previousPath && assetsDirectory(previousPath) !== directory) {
      const source = await fs.readFile(path.join(assetsDirectory(previousPath), generatedFile)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      });
      if (source) {
        await fs.mkdir(directory, { recursive: true });
        await writeAtomically(path.join(directory, generatedFile), source);
      }
    }
    assets.push({ ...asset, generatedFile });
  }

  await writeAtomically(target, JSON.stringify({ ...project, assets }, null, 2));
}

function isValidProject(data: unknown): data is Project {
  if (!data || typeof data !== 'object') return false;
  const p = data as Partial<Project>;
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.bpm === 'number' && Number.isFinite(p.bpm) && p.bpm > 0 &&
    Array.isArray(p.timeSignature) && p.timeSignature[0] > 0 &&
    !!p.musicalScale &&
    Array.isArray(p.tracks) && p.tracks.every((track) =>
      track && typeof track.id === 'string' && Array.isArray(track.clips) && Array.isArray(track.effects)) &&
    Array.isArray(p.assets) && p.assets.every((asset) =>
      asset && typeof asset.id === 'string' && typeof asset.path === 'string' && Array.isArray(asset.peaks))
  );
}

export async function readProjectFiles(filePath: string): Promise<ProjectOpenResult> {
  const parsed: unknown = JSON.parse(await fs.readFile(filePath, 'utf8'));
  if (!isValidProject(parsed)) throw new Error('Invalid project');
  const directory = assetsDirectory(filePath);
  const scene = parsed.visualizer as (Project['visualizer'] & {bundledBackground?: string}) | undefined;
  if (scene && typeof scene.bundledBackground==='string' && /^background[.](mp4|mov|webm|m4v|avi|mkv|ogv|mpeg|mpg)$/.test(scene.bundledBackground)) {
    scene.backgroundVideoPath=path.join(directory,scene.bundledBackground);
    delete scene.bundledBackground;
  }
  const generatedPaths = parsed.assets.flatMap((asset) =>
    asset.sourceKind === 'generated' && isWavAssetFilename(asset.generatedFile)
      ? [{ assetId: asset.id, filePath: path.join(directory, asset.generatedFile) }]
      : [],
  );
  const assets = parsed.assets.map((asset) => {
    if (asset.sourceKind === 'generated' || !isBundledFilename(asset.bundledFile)) return asset;
    const originalPath = path.join(directory, asset.bundledFile);
    return { ...asset, originalPath, path: '' };
  });
  return { filePath, project: { ...parsed, assets }, generatedPaths };
}
