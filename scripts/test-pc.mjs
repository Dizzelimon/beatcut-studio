import { readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';

const files = readdirSync('tests')
  .filter(f => f.endsWith('.test.ts') && !f.startsWith('mobile-'))
  .sort().map(f => 'tests/' + f);
const env = { ...process.env };
if (!env.BEATCUT_FFMPEG && ffmpeg && existsSync(ffmpeg)) env.BEATCUT_FFMPEG = ffmpeg;
const child = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], { env, stdio: 'inherit' });
if (child.error) throw child.error;
process.exitCode = child.status ?? 1;
