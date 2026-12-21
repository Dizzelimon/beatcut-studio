import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { GeneratedAudio, VersionInfo, VersionKind } from '../../src/shared/types/ipc';
import type { Project } from '../../src/shared/types/project';
import { assetsDirectory, readProjectFiles, writeProjectFiles, writeAtomically } from './projectFiles';

const validId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const kinds = ['auto', 'before', 'take', 'manual'];
const authors = ['Codex', 'Antigravity', 'Other', 'Local'];
const marker = 'BeatCutStudio.history.v1';
export class VersionStore {
  constructor(readonly folder: string) {}
  private dir(id: string) {
    if (typeof id !== 'string' || !validId.test(id)) throw Error('Неверная версия');
    return path.join(this.folder, id);
  }
  private async info(id: string): Promise<VersionInfo> {
    const dir = this.dir(id);
    if (!(await fs.lstat(dir)).isDirectory()) throw Error('Некорректная папка');
    const { schema, item } = JSON.parse(await fs.readFile(path.join(dir, 'version.json'), 'utf8'));
    if (
      schema !== marker ||
      item?.id !== id ||
      !kinds.includes(item.kind) ||
      !authors.includes(item.author) ||
      !Number.isFinite(item.created) ||
      typeof item.projectId !== 'string' ||
      typeof item.projectName !== 'string' ||
      typeof item.name !== 'string'
    )
      throw Error('Повреждено описание версии');
    return item;
  }
  async list() {
    await fs.mkdir(this.folder, { recursive: true });
    const result: VersionInfo[] = [];
    const entries = (await fs.readdir(this.folder)).filter((x) => validId.test(x));
    for (let i = 0; i < entries.length; i += 16) {
      const group = await Promise.all(entries.slice(i, i + 16).map((id) => this.info(id).catch(() => null)));
      for (const row of group) if (row) result.push(row);
    }
    return result.sort((a, b) => b.created - a.created);
  }
  async read(id: string) {
    const item = await this.info(id);
    const entry = await readProjectFiles(path.join(this.dir(id), 'BeatCut.bcut'));
    if (entry.project.id !== item.projectId) throw Error('Версия принадлежит другому проекту');
    return entry;
  }
  async remove(id: string) {
    await this.info(id);
    // Only remove files owned by this version. Never recursively delete an arbitrary folder chosen by a user.
    const dir = this.dir(id),
      doc = path.join(dir, 'BeatCut.bcut'),
      media = assetsDirectory(doc);
    if ((await fs.lstat(media).catch(() => null))?.isDirectory()) {
      const files = await fs.readdir(media);
      for (const file of files)
        if (/^[\w-]{1,32}_[a-f0-9]{64}\.wav$/.test(file))
          await fs.unlink(path.join(media, file)).catch(() => undefined);
      await fs.rmdir(media).catch(() => undefined);
    }
    await fs.rm(doc, { force: true });
    await fs.unlink(path.join(dir, 'version.json'));
    await fs.rmdir(dir).catch(() => undefined);
  }
  async save(
    project: Project,
    generated: GeneratedAudio[],
    kind: VersionKind,
    name: string,
    author: VersionInfo['author'],
  ) {
    if (!kinds.includes(kind) || !authors.includes(author) || typeof name !== 'string')
      throw Error('Проверь данные версии');
    const waves = new Set(
      generated.filter((g) => g.wav instanceof Uint8Array && g.wav.byteLength >= 44).map((g) => g.assetId),
    );
    if (project.assets.some((a) => a.sourceKind === 'generated' && !waves.has(a.id)))
      throw Error('Отсутствует сгенерированный звук. Сначала восстанови файл.');
    const previous = (await this.list()).filter((x) => x.projectId === project.id);
    const item: VersionInfo = {
      id: randomUUID(),
      projectId: project.id,
      projectName: project.name,
      created: Math.max(Date.now(), (previous[0]?.created ?? 0) + 1),
      name: name.trim().slice(0, 100) || project.name,
      author,
      kind,
      bpm: project.bpm,
      clips: project.tracks.reduce((n, t) => n + t.clips.length, 0),
    };
    const target = this.dir(item.id),
      temp = target + '.part';
    const reuse = previous.length
      ? assetsDirectory(path.join(this.dir(previous[0].id), 'BeatCut.bcut'))
      : undefined;
    await fs.mkdir(temp);
    try {
      const assets = project.assets.map(({ bundledFile: _, ...a }) => a);
      await writeProjectFiles(path.join(temp, 'BeatCut.bcut'), null, { ...project, assets }, generated, reuse);
      await writeAtomically(path.join(temp, 'version.json'), JSON.stringify({ schema: marker, item }));
      await fs.rename(temp, target);
    } catch (error) {
      await fs.rm(temp, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    const limit = kind === 'auto' ? 20 : kind === 'before' ? 30 : Infinity;
    for (const old of previous.filter((v) => v.kind === kind).slice(limit - 1))
      await this.remove(old.id).catch(() => undefined);
    return item;
  }
}
