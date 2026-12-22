import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { APP_NAME, EXTENSIONS, PROGID, checkDefaults, parseProgId, settingsUri, summarize } from '../src/main/defaults.js';
import { PLAYABLE } from '../src/main/library.js';

const ROOT = resolve(import.meta.dirname, '..');
const nsh = readFileSync(resolve(ROOT, 'build/installer.nsh'), 'utf8');
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));

test('the Settings link names the registered app, escaped', () => {
  assert.equal(settingsUri(), 'ms-settings:defaultapps?registeredAppUser=Kids%20Video%20Lock');
});

test('reads the ProgId out of `reg query` output', () => {
  const out = '\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.mp4\\UserChoice\r\n    ProgId    REG_SZ    KidsVideoLock.Video\r\n\r\n';
  assert.equal(parseProgId(out), 'KidsVideoLock.Video');
  assert.equal(parseProgId('    ProgId    REG_SZ    AppX6eg8h5sxqq90pv53845wmnbewywdqq5h\n'), 'AppX6eg8h5sxqq90pv53845wmnbewywdqq5h');
  assert.equal(parseProgId('    Hash    REG_SZ    abc\n'), null);
  assert.equal(parseProgId(''), null);
  assert.equal(parseProgId(undefined), null);
});

test('summary: all, some, none; .mp4 and .mkv are the main ones', () => {
  const all = Object.fromEntries(EXTENSIONS.map(e => [e, PROGID]));
  assert.deepEqual(summarize(all), { state: 'all', missing: [], main: true });
  assert.deepEqual(summarize({}), { state: 'none', missing: EXTENSIONS, main: false });
  const some = { ...all, '.webm': 'VLC.webm', '.mov': null };
  assert.deepEqual(summarize(some), { state: 'some', missing: ['.webm', '.mov'], main: true });
  assert.equal(summarize({ ...all, '.mkv': 'VLC.mkv' }).main, false);
});

test('off Windows it says unsupported and reads nothing', async () => {
  let asked = 0;
  const result = await checkDefaults({ platform: 'darwin', query: async () => { asked++; return PROGID; } });
  assert.equal(result.state, 'unsupported');
  assert.equal(asked, 0);
});

test('on Windows it reads UserChoiceLatest first, then UserChoice', async () => {
  const keys = [];
  const query = async key => {
    keys.push(key);
    if (key.endsWith('.mp4\\UserChoiceLatest')) return PROGID;
    if (key.endsWith('\\UserChoice') && !key.includes('.mov')) return PROGID;
    return null;
  };
  const result = await checkDefaults({ platform: 'win32', query });
  assert.equal(result.state, 'some');
  assert.deepEqual(result.missing, ['.mov']);
  assert.equal(result.choices['.mp4'], PROGID);
  assert.ok(keys[0].startsWith('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.mp4\\'));
  assert.ok(!keys.includes('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.mp4\\UserChoice'),
    'UserChoice is not read when UserChoiceLatest answered');
});

test('registered only for types the player really plays', () => {
  for (const ext of EXTENSIONS) assert.ok(Object.hasOwn(PLAYABLE, ext), ext);
  const assoc = pkg.build.fileAssociations;
  assert.equal(assoc.length, 1);
  assert.equal(assoc[0].name, PROGID);
  assert.deepEqual([...assoc[0].ext].map(e => `.${e}`).sort(), [...EXTENSIONS].sort());
  assert.ok(!JSON.stringify(assoc).match(/avi|wmv/), 'old formats the player cannot play are not claimed');
});

test('the install script matches the code', () => {
  assert.equal(pkg.build.nsis.include, 'build/installer.nsh');
  assert.equal(pkg.build.nsis.perMachine, false);
  assert.match(nsh, new RegExp(`!define KVL_NAME "${APP_NAME}"`));
  assert.match(nsh, new RegExp(`!define KVL_PROGID "${PROGID.replace('.', '\\.')}"`));
  for (const ext of EXTENSIONS) {
    assert.match(nsh, new RegExp(`kvlType "${ext.slice(1)}"`), `capability ${ext}`);
    assert.match(nsh, new RegExp(`kvlClearDefault "${ext.slice(1)}"`), `uninstall clears ${ext}`);
  }
  // Per-user install: everything under HKCU, nothing machine-wide.
  assert.ok(!/HKLM/.test(nsh));
  assert.match(nsh, /WriteRegStr HKCU "Software\\RegisteredApplications" "\$\{KVL_NAME\}" "\$\{KVL_CAPS\}"/);
  assert.match(nsh, /DeleteRegValue HKCU "Software\\RegisteredApplications" "\$\{KVL_NAME\}"/);
  assert.match(nsh, /DeleteRegKey HKCU "Software\\KidsVideoLock"/);
  // The open command quotes the app path (it contains spaces).
  assert.match(nsh, /shell\\open\\command" "" '"\$appExe" "%1"'/);
  assert.match(nsh, /!macro customInstall\b/);
  assert.match(nsh, /!macro customUnInstall\b/);
});
