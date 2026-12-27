import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeMp4 } from '../electron/ipc/timelineEncoding';
import { startVisualizerEncoder } from '../electron/ipc/visualizerEncoding';
import type { VideoExportSegment } from '../src/shared/types/ipc';
const bin = process.env.BEATCUT_FFMPEG || 'ffmpeg';
test(
  'MP4 and visualizer keep audio, fit, duration and a cut away from zero without writing to input',
  { skip: spawnSync(bin, ['-version']).status !== 0 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'beatcut-qa-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = (...args: string[]) =>
      execFileSync(bin, ['-loglevel', 'error', '-nostdin', ...args], { maxBuffer: 2e6 });
    const audio = join(dir, 'a.wav'),
      src = join(dir, 'in.mp4'),
      out = join(dir, 'out.tmp'),
      viz = join(dir, 'viz.mp4');
    run('-f', 'lavfi', '-i', 'sine=frequency=550:duration=2', audio);
    run(
      '-f',
      'lavfi',
      '-i',
      'color=red:s=240x160:r=30:d=1',
      '-f',
      'lavfi',
      '-i',
      'color=blue:s=240x160:r=30:d=1',
      '-filter_complex',
      '[0:v][1:v]concat=n=2:v=1:a=0',
      '-c:v',
      'libx264',
      src,
    );
    const bytes = readFileSync(src);
    const item: VideoExportSegment = {
      filePath: src,
      durationSeconds: 1,
      offsetSeconds: 0,
      startSeconds: 0,
      zoom: 1,
      filter: 'none',
      opacity: 1,
      fit: 'contain',
      playbackRate: 1,
    };
    const segments = [
      item,
      {
        ...item,
        offsetSeconds: 1,
        startSeconds: 1,
        zoom: 1.2,
        endZoom: 1.05,
        pulseSeconds: 0.5,
        phaseSeconds: 1,
        filter: 'vivid' as const,
      },
    ];
    await encodeMp4(
      bin,
      { segments, totalDurationSeconds: 2, audioWav: readFileSync(audio), aspect: '9:16', suggestedName: 'test' },
      audio,
      out,
    );
    const encoder = startVisualizerEncoder(bin, audio, viz, 30, [180, 320], 'rawvideo', {
      timeline: { segments, duration: 2 },
      path: src,
      dim: 0.05,
      blur: 0,
      fit: 'contain',
      loop: false,
    });
    const frame = new Uint8Array(180 * 320 * 4);
    for (let i = 0; i < 60; i++) await encoder.write(frame);
    encoder.finish();
    const status = await encoder.done;
    assert(status.success, status.errors);
    for (const path of [out, viz]) {
      const pixels = run('-i', path, '-vf', 'crop=8:8,scale=1:1,format=rgb24', '-an', '-f', 'rawvideo', '-');
      assert.equal(pixels.length, 60 * 3);
      assert(pixels[3 * 29] > 140 && pixels[3 * 30 + 2] > 140, 'picture cut must happen at frame 30');
      const samples = run('-i', path, '-vn', '-ar', '8000', '-ac', '1', '-f', 's16le', '-');
      assert(Math.abs(samples.length / 16000 - 2) < 0.04 && samples.some((x) => x > 20));
    }
    assert.deepEqual(readFileSync(src), bytes);
  },
);
