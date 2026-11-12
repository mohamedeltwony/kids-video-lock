import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pbkdf2Sync } from 'node:crypto';
import { createStore } from '../src/main/store.js';
import { FREE_ATTEMPTS, PBKDF2_ITERATIONS, checkPassword, delayAfter, hashPassword, isAcceptable, storePassword } from '../src/main/password.js';

const fresh = () => createStore(mkdtempSync(join(tmpdir(), 'kids-lock-pw-')));

test('hash matches the extension (PBKDF2-SHA256, 200k, 32 bytes, hex salt)', async () => {
  const salt = '00112233445566778899aabbccddeeff';
  const { hash } = await hashPassword('سر1234', salt);
  const expected = pbkdf2Sync('سر1234', Buffer.from(salt, 'hex'), PBKDF2_ITERATIONS, 32, 'sha256').toString('hex');
  assert.equal(hash, expected);
});

test('acceptable passwords are 4 to 256 characters', () => {
  assert.equal(isAcceptable('123'), false);
  assert.equal(isAcceptable('1234'), true);
  assert.equal(isAcceptable('x'.repeat(257)), false);
  assert.equal(isAcceptable(1234), false);
});

test('no password stored means no unlock', async () => {
  assert.deepEqual(await checkPassword(fresh(), '1234'), { ok: false, error: 'no-password' });
});

test('right password opens and resets the counter', async () => {
  const store = fresh();
  await storePassword(store, 'right-one');
  await checkPassword(store, 'wrong', 1000);
  assert.deepEqual(await checkPassword(store, 'right-one', 2000), { ok: true });
  assert.deepEqual((await store.read()).attempts, { count: 0, until: 0 });
});

test('five free tries, then a doubling delay that refuses even the right password', async () => {
  const store = fresh();
  await storePassword(store, 'right-one');
  let t = 1_000_000;
  for (let i = 1; i < FREE_ATTEMPTS; i++) assert.deepEqual(await checkPassword(store, 'no', t), { ok: false, retryIn: 0 });
  assert.deepEqual(await checkPassword(store, 'no', t), { ok: false, retryIn: 30000 });
  assert.deepEqual(await checkPassword(store, 'right-one', t + 1000), { ok: false, retryIn: 29000 });
  t += 30000;
  assert.deepEqual(await checkPassword(store, 'no', t), { ok: false, retryIn: 60000 });
  assert.equal(delayAfter(7), 120000);
});

test('the wait stops growing at 15 minutes, however many wrong tries', () => {
  assert.equal(delayAfter(10), 15 * 60000);
  assert.equal(delayAfter(15), 15 * 60000);
  assert.equal(delayAfter(500), 15 * 60000);
});

test('two checks at once cannot both get past the wait', async () => {
  const store = fresh();
  await storePassword(store, 'right-one');
  for (let i = 0; i < FREE_ATTEMPTS - 1; i++) await checkPassword(store, 'no', 1000);
  const results = await Promise.all([checkPassword(store, 'no', 1000), checkPassword(store, 'right-one', 1000)]);
  assert.equal(results[0].retryIn, 30000);
  assert.equal(results[1].ok, false);
});

test('the delay survives a restart (new store on the same folder)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kids-lock-pw-'));
  const store = createStore(dir);
  await storePassword(store, 'right-one');
  for (let i = 0; i < FREE_ATTEMPTS; i++) await checkPassword(store, 'no', 5000);
  const again = createStore(dir);
  const result = await checkPassword(again, 'right-one', 6000);
  assert.equal(result.ok, false);
  assert.equal(result.retryIn, 29000);
});

test('non-string and oversized input never matches', async () => {
  const store = fresh();
  await storePassword(store, 'right-one');
  assert.equal((await checkPassword(store, undefined, 1)).ok, false);
  assert.equal((await checkPassword(store, { toString: () => 'right-one' }, 1)).ok, false);
  assert.equal((await checkPassword(store, 'x'.repeat(10000), 1)).ok, false);
});
