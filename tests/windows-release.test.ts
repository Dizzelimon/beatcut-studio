import assert from 'node:assert/strict';
import test from 'node:test';
import { findWindowsUpdate, updateUrl } from '../src/shared/windowsRelease';

function release(tag: string, options: { draft?: boolean; prerelease?: boolean; portable?: boolean } = {}) {
  const assets = [{
    name: `BeatCut-Studio-${tag.slice(1)}-${options.portable ? 'Portable' : 'Setup'}-x64.exe`,
    browser_download_url: 'https://example.org/ignore-this-url.exe',
  }];
  return { tag_name: tag, draft: options.draft ?? false, prerelease: options.prerelease ?? false, assets };
}

test('Windows update selects the newest stable matching installer by numeric version', () => {
  const feed: unknown[] = [
    null, {}, release('mobile-v5.0.0'), release('v9.0.0', { prerelease: true }),
    release('v8.0.0', { draft: true }), release('v7.0.0', { portable: true }),
    release('v1.9.0'), release('v1.10.0'), release('v1.4.5'),
    { tag_name: 'v6.0.0', draft: false, prerelease: false, assets: [{ name: 'beatcut-mobile.apk' }] },
  ];
  const found = findWindowsUpdate(feed, '1.4.0', false);
  assert.deepEqual(found, { version: '1.10.0', filename: 'BeatCut-Studio-1.10.0-Setup-x64.exe' });
  assert.equal(updateUrl(found!, 'download'),
    'https://github.com/Dizzelimon/beatcut-studio/releases/download/v1.10.0/BeatCut-Studio-1.10.0-Setup-x64.exe');
  assert.equal(findWindowsUpdate(feed, '1.4.0', true)?.version, '7.0.0');
  assert.equal(findWindowsUpdate(feed, '1.10.0', false), null);
});

test('Windows update tolerates malformed feeds and rejects untrusted tag shapes', () => {
  assert.equal(findWindowsUpdate({ error: 'API unavailable' }, '1.4.0', false), null);
  assert.equal(findWindowsUpdate([release('v2.0.0/other'), release('v2.0.0-beta.1'), release('v2.00.0')], '1.4.0', false), null);
});
