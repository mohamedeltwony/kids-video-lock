#!/usr/bin/env node
// A run on the real clock (no test clock) with a 3-minute daily allowance:
// opens on the videos → play → pause (not counted) → the hourglass grows → restart mid-day keeps the minutes →
// the allowance runs out and the video stops → a restart stays locked → bedtime locks even with minutes left.
// Takes about 7 minutes; needs at least 15 minutes before midnight.
// Run: node scripts/make-test-media.mjs && node tests/realtime.mjs [shots-dir]
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Player, sleep } from './electron.mjs';
import { createStore } from '../src/main/store.js';
import { storePassword } from '../src/main/password.js';

const MEDIA = resolve(import.meta.dirname, 'media');
const SHOTS = resolve(process.argv[2] ?? resolve(import.meta.dirname, 'out/realtime'));
const PASSWORD = 'test-parent-pass';
const ALLOWANCE = 3;
mkdirSync(SHOTS, { recursive: true });

const pad = v => String(v).padStart(2, '0');
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const start = new Date();
if (start.getHours() === 23 && start.getMinutes() > 40) throw new Error('too close to midnight for this run');
const wake = start.getHours() >= 6 ? '06:00' : '00:00';

const data = mkdtempSync(join(tmpdir(), 'kids-lock-real-'));
const store = createStore(data);
await storePassword(store, PASSWORD);
const settings = { minutes: ALLOWANCE, lunch: '13:00', nap: '15:00', bedtime: '23:58', wake };
await store.write({ folders: [MEDIA], settings });

const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);
const stored = () => JSON.parse(readFileSync(join(data, 'kids-lock.json'), 'utf8'));
const used = async () => (await p.call({ type: 'test:info' })).usedMs;
const cornerWidth = () => p.eval("getComputedStyle(document.getElementById('corner')).width");
let failures = 0;
async function step(name, fn) {
  try { await fn(); log('ok  ', name); } catch (e) { failures++; log('FAIL', name, '\n     ', e.message); }
}

// The test video is 40 s long and returns to the picker at its end; start another one.
async function keepPlaying(until, stopWhen = async () => false) {
  while (Date.now() < until) {
    const page = await p.page();
    if (page === 'lock.html' || await stopWhen()) return;
    if (page === 'picker.html') {
      await p.eval("document.querySelector('.sign')?.click()").catch(() => {});
      await p.waitPage('player.html').catch(() => {});
    }
    await sleep(1000);
  }
}

log(`allowance ${ALLOWANCE} minutes, starting now`);
let p = await new Player({ data, guard: true }).start();

await step('with minutes left it opens straight on the videos', async () => {
  await p.waitPage('picker.html');
  await p.waitFor("document.querySelectorAll('.sign').length > 0");
  await sleep(1500);
  await p.shot(join(SHOTS, '1-picker.png'));
});

await step('a picture plays; with 3 minutes the hourglass already shows "5 minutes or less"', async () => {
  await p.eval("document.querySelector('.sign').click()");
  await p.waitPage('player.html');
  await p.waitFor("document.querySelector('video').currentTime > 1", 15000);
  await p.waitFor("!document.getElementById('corner').hidden", 10000);
  await p.waitFor("getComputedStyle(document.getElementById('corner')).width === '136px'", 10000);
  await p.shot(join(SHOTS, '2-playing.png'));
});

await sleep(15000);
await step('pausing stops the count (30 s paused, under 2 s counted)', async () => {
  await p.eval("document.getElementById('toggle').click()");
  await p.waitFor('document.querySelector("video").paused');
  const before = await used();
  await sleep(30000);
  const after = await used();
  log('      paused 30 s, counted', after - before, 'ms');
  assert.ok(after - before < 2000);
  await p.eval("document.getElementById('toggle').click()");
  await p.waitFor('!document.querySelector("video").paused');
});

await keepPlaying(Date.now() + 40000);
await step('a restart mid-day keeps the minutes used (at most 15 s lost to the crash)', async () => {
  const before = await used();
  await p.kill();
  p = await new Player({ data, guard: true }).start();
  const after = await used();
  log('      before', before, 'after', after);
  assert.ok(after <= before && after >= before - 16000, `${before} → ${after}`);
  await p.waitPage('picker.html');
});

await keepPlaying(Date.now() + 5 * 60000, async () => {
  if ((await p.page()) !== 'player.html') return false;
  return ALLOWANCE * 60000 - await used() < 50000;
});
await step('the last minute: the hourglass is at its largest', async () => {
  if ((await p.page()) === 'picker.html') {
    await p.eval("document.querySelector('.sign').click()");
    await p.waitPage('player.html');
  }
  await p.waitFor("getComputedStyle(document.getElementById('corner')).width === '190px'", 20000);
  await sleep(6500);
  await p.shot(join(SHOTS, '3-last-minute.png'));
});

await keepPlaying(Date.now() + 2 * 60000);
await step('when the allowance runs out the video stops and "finished" shows', async () => {
  await p.waitPage('lock.html', 60000);
  await sleep(1500);
  assert.equal((await p.call({ type: 'status' })).status.state, 'finished');
  const w = stored().watched;
  log('      watched ms', w.ms, 'ran out at', new Date(w.doneAt).toTimeString().slice(0, 8));
  assert.ok(w.ms >= ALLOWANCE * 60000 && w.ms < ALLOWANCE * 60000 + 3000, String(w.ms));
  await p.shot(join(SHOTS, '4-finished.png'));
});

await step('a restart after it ran out stays locked', async () => {
  await p.kill();
  p = await new Player({ data, guard: true }).start();
  await sleep(1000);
  assert.equal(await p.page(), 'lock.html');
  assert.equal((await p.call({ type: 'library' })).ok, false);
  assert.equal((await p.call({ type: 'go' })).ok, false);
});

await step('Alt+F4 is refused while locked', async () => {
  await p.call({ type: 'test:close' }).catch(() => {});
  assert.equal(await p.alive(1500), true);
});

// Bedtime with minutes left: more minutes, and bedtime set about two minutes ahead.
const bed = new Date(Date.now() + 2 * 60000);
bed.setSeconds(0, 0);
if (bed - Date.now() < 70000) bed.setMinutes(bed.getMinutes() + 1);
await step('the parent raises the allowance and moves bedtime close (password needed)', async () => {
  assert.equal((await p.call({ type: 'saveSettings', password: 'wrong', settings: { ...settings, minutes: 10 } })).ok, false);
  const result = await p.call({ type: 'saveSettings', password: PASSWORD, settings: { ...settings, minutes: 10, bedtime: hhmm(bed) } });
  assert.deepEqual(result, { ok: true });
  assert.equal((await p.call({ type: 'status' })).status.state, 'session');
});

await step(`at bedtime (${hhmm(bed)}) the video stops and the night scene shows, minutes left or not`, async () => {
  // The lock page re-reads the state every 5 s; the play button appears once it sees the new minutes.
  await p.waitFor("document.querySelector('.go') !== null", 10000);
  await p.eval("document.querySelector('.go').click()");
  await p.waitPage('picker.html');
  await p.eval("document.querySelector('.sign').click()");
  await p.waitPage('player.html');
  await keepPlaying(bed.getTime() + 20000);
  await p.waitPage('lock.html', 30000);
  const { status } = await p.call({ type: 'status' });
  assert.equal(status.state, 'night');
  assert.ok(status.allowanceMs - status.usedMs > 5 * 60000, 'minutes were still left');
  await sleep(1500);
  await p.shot(join(SHOTS, '5-night.png'));
});

await step('the parent page opens with the password', async () => {
  assert.deepEqual(await p.call({ type: 'unlock', password: PASSWORD, minutes: 15 }), { ok: true });
  await p.waitPage('adult.html');
  await sleep(800);
  await p.shot(join(SHOTS, '6-parent.png'));
});
await p.kill();

log(failures ? `${failures} failed` : 'all passed', `— shots in ${SHOTS}`);
process.exit(failures ? 1 : 0);
