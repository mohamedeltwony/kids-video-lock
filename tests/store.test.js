import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../src/main/store.js';

const dir = () => mkdtempSync(join(tmpdir(), 'kids-lock-store-'));

test('empty folder reads as no settings and no password (locked defaults)', async () => {
  assert.deepEqual(await createStore(dir()).read(), {});
});

test('writes merge and survive a new store on the same folder', async () => {
  const d = dir();
  const s = createStore(d);
  await s.write({ folders: ['/a'] });
  await s.write({ watched: { day: 'x', seconds: 60 } });
  assert.deepEqual(await createStore(d).read(), { folders: ['/a'], watched: { day: 'x', seconds: 60 } });
});

test('a damaged main file falls back to the last good copy', async () => {
  const d = dir();
  const s = createStore(d);
  await s.write({ password: { salt: 'aa', hash: 'bb' } });
  await s.write({ folders: ['/b'] });
  writeFileSync(s.path, '{"password": {"salt": "aa"');
  const back = await createStore(d).read();
  assert.deepEqual(back.password, { salt: 'aa', hash: 'bb' });
});

test('damage is reported, a missing file is not', async () => {
  const fresh = createStore(dir());
  await fresh.read();
  assert.equal(fresh.damaged, false);
  const d = dir();
  const s = createStore(d);
  await s.write({ a: 1 });
  writeFileSync(s.path, 'garbage');
  const again = createStore(d);
  await again.read();
  assert.equal(again.damaged, true);
});

test('both copies damaged reads as empty, never as unlocked', async () => {
  const d = dir();
  const s = createStore(d);
  await s.write({ a: 1 });
  await s.write({ a: 2 });
  writeFileSync(s.path, 'garbage');
  writeFileSync(`${s.path}.bak`, '[]');
  assert.deepEqual(await createStore(d).read(), {});
});

test('a file that cannot be read (not missing, not damaged) is an error, not an empty store', async () => {
  const d = dir();
  const s = createStore(d);
  await s.write({ password: { salt: 'aa', hash: 'bb' } });
  const { mkdirSync, rmSync } = await import('node:fs');
  rmSync(s.path);
  mkdirSync(s.path); // reading a folder fails with EISDIR, like a busy or denied file would
  await assert.rejects(createStore(d).read());
});

test('concurrent writes are applied in order', async () => {
  const d = dir();
  const s = createStore(d);
  await Promise.all(Array.from({ length: 20 }, (_, i) => s.write({ [`k${i}`]: i })));
  const data = JSON.parse(readFileSync(s.path, 'utf8'));
  assert.equal(Object.keys(data).length, 20);
  assert.equal(existsSync(`${s.path}.tmp`), false);
});

test('read returns a copy, not the cache', async () => {
  const s = createStore(dir());
  await s.write({ folders: ['/a'] });
  (await s.read()).folders.push('/evil');
  assert.deepEqual((await s.read()).folders, ['/a']);
});
