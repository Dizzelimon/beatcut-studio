import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

if (process.argv.includes('--manual') || (process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true')) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'beatcut-window-'));
  try {
    const env = { ...process.env, BEATCUT_TEST_PROFILE: work, CODEX_HOME: path.join(work, '.codex') };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.VITE_DEV_SERVER_URL;
    const check = spawnSync(
      electron,
      ['--disable-gpu', '--user-data-dir=' + work, path.resolve('scripts/check-electron.cjs')],
      { env, stdio: 'inherit', timeout: 255000 },
    );
    if (check.error) throw check.error;
    if (check.status !== 0 || !fs.existsSync(path.join(work, 'verified.txt')))
      throw Error('Electron verification failed');
    console.log(fs.readFileSync(path.join(work, 'verified.txt'), 'utf8'));
    if(process.env.GITHUB_ACTIONS==='true'){
      fs.mkdirSync('verified-demo',{recursive:true});
      for(const file of ['Signal-Glass.bcut','Signal-Glass.wav','Razor-Bass.bcdsp','Razor-Bass.bcpreset','Bass-Parallel.bcchain','Reference-Analysis.json','Reference-Graphs.png','Game-Audio.zip','Game-Check.json','Signal-Glass-Game.bcut'])
        fs.copyFileSync(path.join(work,file),path.join('verified-demo',file));
    }
  } finally {
    fs.rmSync(work, { force: true, recursive: true, maxRetries: 4, retryDelay: 300 });
  }
}
