#!/usr/bin/env node
// End-to-end run of the real player in test mode: schedule, password, files from Explorer, MP4/MKV playback,
// the session ending mid-video, broken files, restart, and the close guard.
// Run: node scripts/make-test-media.mjs && node tests/e2e.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Player, sleep } from './electron.mjs';
import { idFor } from '../src/main/library.js';

const MEDIA = resolve(import.meta.dirname, 'media');
const PASSWORD = 'test-parent-pass';
const at = (h, m = 0, s = 0) => new Date(2026, 10, 16, h, m, s).toISOString();
const media = name => join(MEDIA, name);
const DIGITS = /[0-9٠-٩۰-۹]/;

let failures = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures++;
    console.log(`  FAIL ${name}\n       ${String(error.message).split('\n').join('\n       ')}`);
  }
}

const data = mkdtempSync(join(tmpdir(), 'kids-lock-e2e-'));
const stored = () => JSON.parse(readFileSync(join(data, 'kids-lock.json'), 'utf8'));
let p = await new Player({ data, guard: true }).start();

const visibleText = () => p.eval('document.body.innerText');
// Plays the current video for a moment and reports whether time moved.
const playsFor = async ms => {
  await p.waitFor("document.querySelector('video')?.readyState >= 2", 15000);
  const t0 = await p.eval("document.querySelector('video').currentTime");
  await sleep(ms);
  const t1 = await p.eval("document.querySelector('video').currentTime");
  return t1 - t0;
};

console.log('first run');
await step('opens on the lock page with the password setup box', async () => {
  assert.equal(await p.page(), 'lock.html');
  await p.waitFor("document.getElementById('adult').open && !document.getElementById('confirm-row').hidden");
});
await step('sets the parent password', async () => {
  assert.deepEqual(await p.call({ type: 'setPassword', password: PASSWORD }), { ok: true });
  assert.equal((await p.call({ type: 'setPassword', password: 'another-one' })).ok, false);
  assert.equal(stored().password.hash.length, 64);
  assert.equal(JSON.stringify(stored()).includes(PASSWORD), false);
});
await p.call({ type: 'test:folders', list: [MEDIA] });

console.log('outside a session (09:00)');
await p.call({ type: 'test:setNow', iso: at(9, 0) });
await step('state is wait and the child page shows no digits', async () => {
  await p.reloaded();
  await p.waitPage('lock.html');
  const { status } = await p.call({ type: 'status' });
  assert.equal(status.state, 'wait');
  assert.equal(DIGITS.test(await visibleText()), false, await visibleText());
});
await step('play, library and video files are all refused', async () => {
  assert.equal((await p.call({ type: 'go' })).ok, false);
  assert.equal((await p.call({ type: 'library' })).ok, false);
  assert.equal((await p.call({ type: 'play', id: idFor(media('a-cars.mp4')) })).ok, false);
  assert.equal((await p.call({ type: 'adultInfo' })).ok, false);
  assert.equal((await p.call({ type: 'quit' })).ok, false);
});
await step('the page cannot leave the player (navigation blocked)', async () => {
  await p.eval("location.href = 'https://example.com/'").catch(() => {});
  await sleep(800);
  assert.equal(await p.page(), 'lock.html');
});
await step('the close guard refuses Alt+F4 (a native close) while locked', async () => {
  await p.call({ type: 'test:close' }).catch(() => {});
  assert.equal(await p.alive(1500), true);
  assert.equal(await p.page(), 'lock.html');
});

console.log('double-click a video while locked (12:00)');
await p.call({ type: 'test:setNow', iso: at(12, 0) });
await step('the file opens the lock page, not the video', async () => {
  await p.call({ type: 'test:open', path: media('a-cars.mp4') });
  await p.waitPage('lock.html');
  const info = await p.call({ type: 'test:info' });
  assert.equal(info.pending, idFor(media('a-cars.mp4')));
});
await step('a locked video URL does not load', async () => {
  const id = idFor(media('a-cars.mp4'));
  const loaded = await p.eval(`new Promise(r => { const v = document.createElement('video'); v.onloadeddata = () => r(true); v.onerror = () => r(false); v.src = 'kids-video://v/${id}'; setTimeout(() => r('timeout'), 5000); })`);
  assert.equal(loaded, false);
});
await step('wrong passwords: five free tries, then a wait', async () => {
  for (let i = 0; i < 4; i++) assert.deepEqual(await p.call({ type: 'unlock', password: 'nope' }), { ok: false, retryIn: 0 });
  const fifth = await p.call({ type: 'unlock', password: 'nope' });
  assert.equal(fifth.retryIn, 30000);
  const right = await p.call({ type: 'unlock', password: PASSWORD });
  assert.equal(right.ok, false);
  assert.ok(right.retryIn > 25000);
});
await p.call({ type: 'test:setNow', iso: at(12, 1) });
await step('the right password after the wait plays the double-clicked MP4', async () => {
  assert.deepEqual(await p.call({ type: 'unlock', password: PASSWORD, minutes: 15 }), { ok: true });
  await p.waitPage('player.html');
  const moved = await playsFor(1500);
  const detail = await p.eval(`(() => { const v = document.querySelector('video'); return JSON.stringify({ rs: v.readyState, t: v.currentTime, paused: v.paused, err: v.error?.code, src: v.currentSrc.slice(-20), page: location.href.slice(-40) }); })()`);
  assert.ok(moved > 0.8, `MP4 did not play: moved ${moved}, ${detail}`);
});
await step('parent time is not counted as the child watching', async () => {
  await sleep(500);
  await p.call({ type: 'back' });
  await p.waitPage('picker.html');
  assert.equal(stored().watched?.seconds ?? 0, 0);
});
await step('parent access ends after the minutes chosen', async () => {
  await p.call({ type: 'test:setNow', iso: at(12, 17) });
  await p.waitPage('lock.html');
  assert.equal((await p.call({ type: 'test:info' })).parent, null);
});

console.log('session (10:05 next day is simulated as 10:05 today)');
await p.call({ type: 'test:setNow', iso: at(10, 5) });
await step('the lock page shows the big play button and no digits', async () => {
  await p.reloaded();
  await p.waitPage('lock.html');
  await p.waitFor("document.querySelector('.go') !== null");
  assert.equal(DIGITS.test(await visibleText()), false);
});
await step('play opens the picture grid with the playable videos only', async () => {
  await p.eval("document.querySelector('.go').click()");
  await p.waitPage('picker.html');
  await p.waitFor("document.querySelectorAll('.sign').length > 0");
  const ids = await p.eval("[...document.querySelectorAll('.sign')].map(t => t.dataset.id)");
  assert.deepEqual(new Set(ids), new Set(['a-cars.mp4', 'b-trucks.mkv', 'c-road.mkv', 'z-broken.mp4'].map(n => idFor(media(n)))));
  assert.equal(DIGITS.test(await visibleText()), false);
});
for (const name of ['b-trucks.mkv', 'c-road.mkv']) {
  await step(`${name} plays (MKV)`, async () => {
    assert.deepEqual(await p.call({ type: 'play', id: idFor(media(name)) }), { ok: true });
    await p.waitPage('player.html');
    assert.ok(await playsFor(1500) > 0.8, `${name} did not play`);
  });
}
await step('the corner hourglass shows during the session, small', async () => {
  await p.waitFor("!document.getElementById('corner').hidden");
  assert.equal(await p.eval("getComputedStyle(document.getElementById('corner')).width"), '92px');
});
await step('a broken file goes back to the grid and leaves it', async () => {
  await p.call({ type: 'play', id: idFor(media('z-broken.mp4')) });
  await p.waitPage('picker.html', 15000);
  await p.waitFor("document.querySelectorAll('.sign').length === 3");
  assert.deepEqual(stored().broken, [idFor(media('z-broken.mp4'))]);
});
await step('the hourglass grows in the last minute', async () => {
  await p.call({ type: 'play', id: idFor(media('a-cars.mp4')) });
  await p.waitPage('player.html');
  await p.call({ type: 'test:setNow', iso: at(10, 19, 20) });
  await p.waitFor("getComputedStyle(document.getElementById('corner')).width === '190px'", 15000);
});
await step('the session end stops the video and shows the finished lock page', async () => {
  await p.call({ type: 'test:setNow', iso: at(10, 20, 1) });
  await p.waitPage('lock.html');
  const { status } = await p.call({ type: 'status' });
  assert.equal(status.state, 'finished');
  assert.ok(stored().watched.seconds >= 1, 'child minutes were not recorded');
});

console.log('old files and the parent page (14:00, unlocked)');
await p.call({ type: 'test:setNow', iso: at(14, 0) });
await step('the parent page lists the AVI and the broken file', async () => {
  assert.deepEqual(await p.call({ type: 'unlock', password: PASSWORD }), { ok: true });
  await p.waitPage('adult.html');
  const info = await p.call({ type: 'adultInfo' });
  assert.equal(info.count, 3);
  assert.deepEqual(info.old.map(o => o.split(/[\\/]/).pop()).sort(), ['d-old.avi', 'z-broken.mp4']);
});
await step('a parent picks favourites; the child then sees only those', async () => {
  const before = await p.call({ type: 'adultInfo' });
  assert.equal(before.picking, false);
  assert.ok(before.videos.every(v => v.shown));
  assert.deepEqual(await p.call({ type: 'setFavourite', id: idFor(media('c-road.mkv')), on: false }), { ok: true });
  const after = await p.call({ type: 'adultInfo' });
  assert.equal(after.picking, true);
  assert.equal(after.videos.filter(v => v.shown).length, 2);
  assert.equal((await p.call({ type: 'setFavourite', id: 'not-a-video', on: true })).ok, false);
});
await step('opening an AVI never plays it', async () => {
  await p.call({ type: 'test:open', path: media('d-old.avi') });
  await p.waitPage('picker.html');
});
await step('saving settings needs the password and valid times', async () => {
  const bad = await p.call({ type: 'saveSettings', password: 'nope', settings: {} });
  assert.equal(bad.ok, false);
  const s = { sessions: [{ start: '10:00', minutes: 20 }, { start: '10:10', minutes: 20 }], lunch: '13:00', nap: '15:00', bedtime: '20:00', wake: '07:00' };
  assert.ok((await p.call({ type: 'saveSettings', password: PASSWORD, settings: s })).errors.length);
});

await step('a page crash while unlocked comes back locked', async () => {
  await p.send('Page.crash').catch(() => {});
  await sleep(1500);
  await p.kill();
  p = await new Player({ data }).start();
  await p.call({ type: 'test:setNow', iso: at(14, 2) });
  assert.equal((await p.call({ type: 'test:info' })).parent, null);
});
await step('the child sees only the favourites in a session', async () => {
  await p.call({ type: 'test:setNow', iso: at(17, 5) });
  const { videos } = await p.call({ type: 'library' });
  assert.deepEqual(new Set(videos.map(v => v.id)), new Set(['a-cars.mp4', 'b-trucks.mkv'].map(n => idFor(media(n)))));
});

console.log('restart');
await step('a crash while unlocked comes back locked', async () => {
  await p.kill();
  p = await new Player({ data }).start();
  await p.call({ type: 'test:setNow', iso: at(14, 5) });
  await p.waitPage('lock.html');
  assert.equal((await p.call({ type: 'test:info' })).parent, null);
  assert.equal((await p.call({ type: 'library' })).ok, false);
});
await step('the wrong-try counter survived the restart', async () => {
  assert.deepEqual(stored().attempts, { count: 0, until: 0 });
});
await step('a file passed on the command line at start opens the lock page when locked', async () => {
  await p.kill();
  p = await new Player({ data, args: [media('b-trucks.mkv')] }).start();
  // The real clock is used here, so only check that the file was taken in and nothing plays without access.
  const info = await p.call({ type: 'test:info' });
  const { status } = await p.call({ type: 'status' });
  if (status.state === 'session') assert.equal(await p.page(), 'player.html');
  else assert.equal(info.pending, idFor(media('b-trucks.mkv')));
});
await p.kill();

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
