import fs from 'node:fs/promises';
import path from 'node:path';
import type { Client } from '../../src/shared/playground';

export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
const supported = new Set(['.wav', '.flac', '.mp3', '.ogg']);

/** Native picker grants only one local directory for one client; never accepts a grant path from MCP. */
export class AudioFolders {
  private roots = new Map<Client, string>();
  private generation = 0;

  get epoch() { return this.generation; }
  async grant(client: Client, directory: string, generation = this.generation) {
    // Do not approve UNC/device paths. Drive-letter and normal POSIX absolute paths are allowed.
    if (!path.isAbsolute(directory) || /^[\\/]{2}/.test(directory)) throw Error('Choose a local directory');
    const real = await fs.realpath(directory);
    if (!(await fs.stat(real)).isDirectory() || /^[\\/]{2}/.test(real)) throw Error('Choose a local directory');
    if (generation !== this.generation) throw Error('Audio access was revoked');
    this.roots.set(client, real);
  }

  clear() {
    this.generation++;
    this.roots.clear();
  }

  async read(client: Client, relativePath: string) {
    const root = this.roots.get(client);
    const generation = this.generation;
    if (!root) throw Error('Authorize an audio folder first');
    if (typeof relativePath !== 'string' || relativePath.length > 512 || !relativePath ||
        relativePath.includes('\0') || /[:\\]/.test(relativePath) || path.isAbsolute(relativePath) ||
        relativePath.split('/').some(part => !part || part === '.' || part === '..') ||
        !supported.has(path.extname(relativePath).toLowerCase()))
      throw Error('Use a relative WAV, FLAC, MP3 or OGG path with forward slashes');
    const candidate = await fs.realpath(path.join(root, ...relativePath.split('/'))).catch(() => null);
    if (!candidate) throw Error('Audio file not found');
    const rel = path.relative(root, candidate);
    if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel) ||
        !supported.has(path.extname(candidate).toLowerCase()))
      throw Error('Audio file is outside the authorized directory or has an unsupported format');
    const info = await fs.stat(candidate);
    if (!info.isFile() || info.size === 0 || info.size > MAX_IMPORT_BYTES) throw Error('Audio file must be a regular file of up to 64 MiB');
    const handle = await fs.open(candidate, 'r');
    try {
      const current = await handle.stat();
      if (!current.isFile() || current.dev !== info.dev || current.ino !== info.ino || current.size !== info.size)
        throw Error('Audio file changed during import');
      const data = Buffer.alloc(current.size);
      let offset = 0;
      while (offset < data.length) {
        const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
        if (!bytesRead) throw Error('Audio file changed during import');
        offset += bytesRead;
      }
      if (this.generation !== generation || this.roots.get(client) !== root)
        throw Error('Audio access was revoked');
      return { name: path.basename(relativePath, path.extname(relativePath)), bytes: new Uint8Array(data) };
    } finally { await handle.close(); }
  }
}
