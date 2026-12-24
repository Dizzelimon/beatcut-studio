import {encodeGame,engineFiles,validGame} from './gamePackage';
import {gameEntries} from '../../src/shared/gameAudio';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';
import type { StemSetup } from '../../src/shared/types/ipc';

export function stemLabel(name: string) {
  return (
    name
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
      .replace(/\.+/g, '_')
      .trim()
      .slice(0, 68) || 'Audio'
  );
}

export function validSetup(s: StemSetup) {
  return (
    s &&
    typeof s.name === 'string' &&
    Number.isInteger(s.count) &&
    s.count >= 1 &&
    s.count <= 1024 &&
    (s.mode === 'tracks' || s.mode === 'groups') &&
    [44100, 48000].includes(s.sampleRate) &&
    [s.bpm, s.startBeat, s.endBeat, s.tailSeconds].every(Number.isFinite) &&
    s.startBeat >= 0 &&
    s.endBeat > s.startBeat &&
    s.bpm > 0 &&
    s.tailSeconds >= 0 &&
    s.tailSeconds <= 10 && validGame(s)
  );
}

// All paths used for staging are generated here. The renderer never supplies a destination.
export class StemArchive {
  private files: string[] = [];
  private received=0;
  private abort = new AbortController();
  private writing = false;
  private closed = false;
  private constructor(
    private target: string,
    private dir: string,
    private setup: StemSetup,
  ) {}
  static async open(target: string, setup: StemSetup) {
    if (!validSetup(setup)) throw Error('Проверь границы экспорта.');
    const dir = await fs.mkdtemp(path.join(path.dirname(target), '.beatcut-stems-'));
    return new StemArchive(target, dir, setup);
  }
  async add(label: string, wav: Uint8Array) {
    const { count, sampleRate, startBeat, endBeat, bpm, tailSeconds } = this.setup;
    const config=this.setup.game?.config;
    const frames = config?config.endFrame-config.startFrame:Math.ceil(((endBeat - startBeat) * (60 / bpm) + tailSeconds) * sampleRate);
    if (
      this.closed ||
      this.writing ||
      this.received >= count ||
      typeof label !== 'string' ||
      !(wav instanceof Uint8Array) ||
      wav.length !== frames * 4 + 44
    )
      throw Error('Неверная длина WAV.');
    const bytes = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
    if (
      bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
      bytes.readUInt32LE(4) !== bytes.length - 8 ||
      bytes.readUInt32LE(16) !== 16 ||
      bytes.readUInt16LE(20) !== 1 ||
      bytes.readUInt16LE(22) !== 2 ||
      bytes.readUInt32LE(24) !== sampleRate ||
      bytes.readUInt16LE(34) !== 16 ||
      bytes.toString('ascii', 36, 40) !== 'data' ||
      bytes.readUInt32LE(40) !== frames * 4
    )
      throw Error('Ожидался стереофайл WAV 16 бит.');
    this.writing = true;
    try {
      const game=this.setup.game;
      const item=game&&gameEntries(game)[this.received];
      const prefix=String(this.received+1).padStart(2,'0')+' - '+(item?item.kind+' - ':'')+stemLabel(item?.name??label);
      for(const format of game?.formats??['wav'] as const){
        const file=path.join(this.dir,String(this.files.length));
        if(item)await encodeGame(file,bytes,format,this.setup,item.kind!=='transition',this.abort.signal);
        else await fs.writeFile(file,bytes,{flag:'wx',signal:this.abort.signal});
        this.abort.signal.throwIfAborted();
        this.files.push(prefix+'.'+format);
      }
      return ++this.received;
    } finally {
      this.writing = false;
      if (this.abort.signal.aborted) await this.clear();
    }
  }
  private clear() {
    return fs.rm(this.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
  async cancel() {
    this.closed = true;
    this.abort.abort();
    if (!this.writing) await this.clear();
  }
  async finish() {
    if (this.closed || this.writing || this.received !== this.setup.count)
      throw Error('Не все дорожки готовы.');
    this.writing = true;
    this.closed = true;
    try {
      const temp = path.join(this.dir, 'audio.zip');
      const zip = new ZipFile();
      const out = createWriteStream(temp, { flags: 'wx' });
      zip.on('error', (e) => out.destroy(e));
      const done = pipeline(zip.outputStream, out, { signal: this.abort.signal });
      try {
        this.files.forEach((name, i) => zip.addFile(path.join(this.dir, String(i)), name, { compress: false }));
        const { name: projectName, count, bpm, startBeat, endBeat, tailSeconds, mode, sampleRate } = this.setup;
        zip.addBuffer(
          Buffer.from(
            JSON.stringify(
              { projectName, count, mode, bpm, startBeat, endBeat, sampleRate, tailSeconds, files: this.files },
              null,
              2,
            ),
          ),
          'BeatCut.json',
        );
        if(this.setup.game)for(const [filename,data] of Object.entries(engineFiles(this.setup,this.files)))
          zip.addBuffer(data,filename);
        zip.end();
        await done;
      } catch (e) {
        out.destroy();
        await done.catch(() => undefined);
        throw e;
      }
      this.abort.signal.throwIfAborted();
      await fs.rename(temp, this.target);
      return this.files.length;
    } finally {
      this.writing = false;
      await this.clear();
    }
  }
}
