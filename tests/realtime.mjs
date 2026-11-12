#!/usr/bin/env node
// A run on the real clock (no test clock): a 6-minute session set to start about 2 minutes from now.
// Watches: waiting page → play button at the start → picker → video → corner hourglass growing at 5 and 1 minutes
// left → the session end stops the video → wrong and right password → a restart comes back locked.
// Takes about 9 minutes. Run: node scripts/make-test-media.mjs && node tests/realtime.mjs [shots-dir]
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Player, sleep } from './electron.mjs';
import { createStore } from '../src/main/store.js';
import { storePassword } from '../src/main/password.js';
import { idFor } from '../src/main/library.js';

const MEDIA = resolve(import.meta.dirname, 'media');
const SHOTS = resolve(process.argv[2] ?? resolve(import.meta.dirname, 'out/realtime'));
const PASSWORD = 'test-parent-pass';
mkdirSync(SHOTS, { recursive: true });

const pad = v => String(v).padStart(2, '0');
const startAt = new Date(Date.now() + 2 * 60000);
startAt.setSeconds(0, 0);
const hhmm = `${pad(startAt.getHours())}:${pad(startAt.getMinutes())}`;
if (startAt.getHours() >= 23 && startAt.getMinutes() > 40) throw new Error('too close to midnight for this run');

const data = mkdtempSync(join(tmpdir(), 'kids-lock-real-'));
const store = createStore(data);
await storePassword(store, PASSWORD);
await store.write({
  folders: [MEDIA],
  settings: { sessions: [{ start: hhmm, minutes: 6 }, { start: '00:00', minutes: 0 }], lunch: '13:00', nap: '15:00', bedtime: '23:50', wake: '06:00' },
});

const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);
const stored = () => JSON.parse(readFileSync(join(data, 'kids-lock.json'), 'utf8'));
let failures = 0;
async function step(name, fn) {
  try { await fn(); log('ok  ', name); } catch (e) { failures++; log('FAIL', name, '\n     ', e.message); }
}

log(`session starts at ${hhmm} for 6 minutes`);
let p = await new Player({ data, guard: true }).start();

await step('before the session: waiting page, nothing opens', async () => {
  const { status } = await p.call({ type: 'status' });
  assert.equal(status.state, 'wait');
  assert.equal((await p.call({ type: 'go' })).ok, false);
  await p.shot(join(SHOTS, '1-waiting.png'));
});

await step('a double-clicked video waits behind the lock', async () => {
  await p.call({ type: 'test:open', path: join(MEDIA, 'b-trucks.mkv') });
  await p.waitPage('lock.html');
  assert.equal((await p.call({ type: 'test:info' })).pending, idFor(join(MEDIA, 'b-trucks.mkv')));
});

log('waiting for the session to start…');
await step('at the start time the play button appears by itself (page polling, no reload)', async () => {
  await p.waitFor("document.querySelector('.go') !== null", startAt - Date.now() + 20000);
  await p.shot(join(SHOTS, '2-time-to-watch.png'));
});

await step('play opens the double-clicked MKV first', async () => {
  await p.eval("document.querySelector('.go').click()");
  await p.waitPage('player.html');
  await p.waitFor("document.querySelector('video').currentTime > 1", 15000);
});

await step('back goes to the picker with the stops on the road', async () => {
  await p.eval("document.getElementById('back').click()");
  await p.waitPage('picker.html');
  await p.waitFor("document.querySelectorAll('.sign').length > 0");
  await sleep(1500);
  await p.shot(join(SHOTS, '3-picker.png'));
});

await step('a picture plays its video; the hourglass is small with more than 5 minutes left', async () => {
  await p.eval("document.querySelector('.sign').click()");
  await p.waitPage('player.html');
  await p.waitFor("!document.getElementById('corner').hidden", 10000);
  assert.equal(await p.eval("getComputedStyle(document.getElementById('corner')).width"), '92px');
  await p.shot(join(SHOTS, '4-playing.png'));
});

// The video is 40 s long and returns to the picker when it ends; keep a video playing through the session.
async function keepPlaying(until) {
  while (Date.now() < until) {
    if ((await p.page()) === 'picker.html') {
      await p.eval("document.querySelector('.sign')?.click()").catch(() => {});
      await p.waitPage('player.html').catch(() => {});
    }
    if ((await p.page()) === 'lock.html') return;
    await sleep(2000);
  }
}

const end = startAt.getTime() + 6 * 60000;
await keepPlaying(end - 4.5 * 60000);
await step('with 5 minutes or less left, the hourglass has grown', async () => {
  await p.waitFor("getComputedStyle(document.getElementById('corner')).width === '136px'", 20000);
  await sleep(6500);
  await p.shot(join(SHOTS, '5-five-minutes-left.png'));
});
await keepPlaying(end - 50000);
await step('in the last minute, it is at its largest', async () => {
  if ((await p.page()) !== 'player.html') {
    await p.eval("document.querySelector('.sign')?.click()");
    await p.waitPage('player.html');
  }
  await p.waitFor("getComputedStyle(document.getElementById('corner')).width === '190px'", 20000);
  await sleep(6500);
  await p.shot(join(SHOTS, '6-last-minute.png'));
});
await keepPlaying(end + 1000);

await step('the session end stops the video and shows "finished"', async () => {
  await p.waitPage('lock.html', end - Date.now() + 15000);
  await sleep(1500);
  const { status } = await p.call({ type: 'status' });
  assert.equal(status.state, 'finished');
  await p.shot(join(SHOTS, '7-finished.png'));
});

await step('minutes watched were recorded (about 5 to 6)', async () => {
  const seconds = stored().watched.seconds;
  log('      watched seconds:', seconds);
  assert.ok(seconds > 4 * 60 && seconds <= 6 * 60 + 5, String(seconds));
});

await step('Alt+F4 is refused while locked', async () => {
  await p.call({ type: 'test:close' }).catch(() => {});
  assert.equal(await p.alive(1500), true);
});

await step('a wrong password is refused, the right one opens the parent page', async () => {
  assert.deepEqual(await p.call({ type: 'unlock', password: 'wrong' }), { ok: false, retryIn: 0 });
  assert.deepEqual(await p.call({ type: 'unlock', password: PASSWORD, minutes: 15 }), { ok: true });
  await p.waitPage('adult.html');
  await sleep(800);
  await p.shot(join(SHOTS, '8-parent.png'));
});

await step('a restart comes back locked', async () => {
  await p.kill();
  p = await new Player({ data }).start();
  await sleep(1000);
  assert.equal(await p.page(), 'lock.html');
  assert.equal((await p.call({ type: 'test:info' })).parent, null);
  assert.equal((await p.call({ type: 'library' })).ok, false);
});
await p.kill();

log(failures ? `${failures} failed` : 'all passed', `— shots in ${SHOTS}`);
process.exit(failures ? 1 : 0);
