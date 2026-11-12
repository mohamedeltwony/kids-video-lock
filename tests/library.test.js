import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Library, idFor, isOld, isPlayable, parseRange, scan, videoResponse } from '../src/main/library.js';

function tree() {
  const root = mkdtempSync(join(tmpdir(), 'kids-lock-lib-'));
  mkdirSync(join(root, 'cars', 'deep'), { recursive: true });
  mkdirSync(join(root, '.hidden'));
  mkdirSync(join(root, 'other'));
  writeFileSync(join(root, 'cars', 'a.mp4'), 'x');
  writeFileSync(join(root, 'cars', 'deep', 'b.MKV'), 'x');
  writeFileSync(join(root, 'cars', 'c.avi'), 'x');
  writeFileSync(join(root, 'cars', 'notes.txt'), 'x');
  writeFileSync(join(root, '.hidden', 'd.mp4'), 'x');
  writeFileSync(join(root, 'other', 'secret.mp4'), 'x');
  try {
    symlinkSync(join(root, 'other'), join(root, 'cars', 'link'));
  } catch {
    // Windows without developer mode cannot make symlinks; the rest of the test still runs.
  }
  return root;
}

test('extensions: MP4 family, MKV and WebM play; AVI and WMV are listed for conversion', () => {
  for (const f of ['a.mp4', 'a.M4V', 'a.mov', 'a.mkv', 'a.webm']) assert.equal(isPlayable(f), true, f);
  for (const f of ['a.avi', 'a.WMV', 'a.mpg']) assert.equal(isOld(f), true, f);
  assert.equal(isPlayable('a.exe'), false);
  assert.equal(isPlayable('a.mp4.lnk'), false);
});

test('scan finds videos in subfolders, skips hidden folders, symlinks and other files', async () => {
  const root = tree();
  const { videos, old } = await scan([join(root, 'cars')]);
  assert.deepEqual(videos.map(v => v.name).sort(), ['a', 'b']);
  assert.deepEqual(old.map(o => o.name), ['c.avi']);
});

test('the same folder twice gives each video once', async () => {
  const root = tree();
  const { videos } = await scan([join(root, 'cars'), join(root, 'cars')]);
  assert.equal(videos.length, 2);
});

test('missing folders are skipped quietly', async () => {
  assert.deepEqual(await scan(['/no/such/folder']), { videos: [], old: [] });
});

test('library serves only ids it handed out', () => {
  const lib = new Library();
  const id = lib.add('/videos/a.mp4');
  assert.equal(id, idFor('/videos/a.mp4'));
  assert.equal(lib.get(id), '/videos/a.mp4');
  for (const bad of ['../../etc/passwd', '/videos/a.mp4', '', null, undefined, {}, 'constructor', '__proto__']) {
    assert.equal(lib.get(bad), null, String(bad));
  }
});

test('ranges', () => {
  assert.equal(parseRange(undefined, 100), null);
  assert.deepEqual(parseRange('bytes=0-', 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=10-19', 100), { start: 10, end: 19 });
  assert.deepEqual(parseRange('bytes=90-500', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  for (const bad of ['bytes=100-', 'bytes=20-10', 'bytes=-', 'items=0-1', 'bytes=0-1,5-6']) {
    assert.equal(parseRange(bad, 100), 'invalid', bad);
  }
});

test('video responses: full, partial and refused', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kids-lock-resp-'));
  const file = join(root, 'v.mkv');
  writeFileSync(file, '0123456789');
  const full = await videoResponse(file);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'video/x-matroska');
  assert.equal(await full.text(), '0123456789');
  const part = await videoResponse(file, 'bytes=2-5');
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await part.text(), '2345');
  assert.equal((await videoResponse(file, 'bytes=50-')).status, 416);
  assert.equal((await videoResponse(join(root, 'missing.mp4'))).status, 404);
  assert.equal((await videoResponse(root)).status, 404);
});
