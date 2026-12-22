#!/usr/bin/env node
// End-to-end run of the real player in test mode with a movable clock: the daily allowance (any time of day,
// only playing time counts, locked at night), password, files from Explorer, MP4/MKV playback, the allowance running
// out mid-video, broken files, favourites, restarts, a damaged usage file, and the close guard.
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
await step('sets the parent password, then opens the parent page for setup', async () => {
  // Typed into the real box, as a parent would.
  await p.eval(`document.getElementById('password').value = ${JSON.stringify(PASSWORD)}`);
  await p.eval(`document.getElementById('confirm').value = ${JSON.stringify(PASSWORD)}`);
  await p.eval("document.getElementById('adult-submit').click()");
  await p.waitPage('adult.html');
  assert.equal(await p.eval('location.hash'), '#setup');
  assert.ok((await p.call({ type: 'test:info' })).parent?.until > 0, 'setup runs with parent access');
  assert.equal((await p.call({ type: 'setPassword', password: 'another-one' })).ok, false);
  assert.equal(stored().password.hash.length, 64);
  assert.equal(JSON.stringify(stored()).includes(PASSWORD), false);
});
await step('off Windows the default-player section stays hidden', async () => {
  assert.equal((await p.call({ type: 'defaultStatus' })).state, 'unsupported');
  await sleep(300);
  assert.equal(await p.eval("document.getElementById('default-section').hidden"), true);
});
await step('not yet default (pretend Windows): steps and a button that opens this app\'s Settings page', async () => {
  await p.call({ type: 'test:defaults', result: { state: 'none', missing: ['.mp4', '.mkv', '.webm', '.mov', '.m4v'], main: false, choices: {} } });
  await p.eval("window.dispatchEvent(new Event('focus'))");
  await p.waitFor("!document.getElementById('default-section').hidden", 15000);
  assert.equal(await p.eval("document.getElementById('default-steps').hidden"), false);
  await p.eval("document.getElementById('open-defaults').click()");
  await sleep(300);
  const { opened } = await p.call({ type: 'test:defaults', result: { state: 'some', missing: ['.mov'], main: true, choices: {} } });
  assert.deepEqual(opened, ['ms-settings:defaultapps?registeredAppUser=Kids%20Video%20Lock']);
});
await step('coming back from Settings with some types set: the page says which are left', async () => {
  await p.eval("window.dispatchEvent(new Event('focus'))");
  await p.waitFor("document.getElementById('default-state').textContent.includes('.mov')", 15000);
});
await step('default for everything: the steps go away', async () => {
  await p.call({ type: 'test:defaults', result: { state: 'all', missing: [], main: true, choices: {} } });
  await p.eval("window.dispatchEvent(new Event('focus'))");
  await p.waitFor("document.getElementById('default-steps').hidden", 15000);
  await p.call({ type: 'test:defaults', result: null });
});
await step('the default-player handlers are for parents only', async () => {
  await p.call({ type: 'lockNow' });
  await p.waitPage('lock.html');
  assert.equal((await p.call({ type: 'defaultStatus' })).ok, false);
  assert.equal((await p.call({ type: 'openDefaultApps' })).ok, false);
});
await p.call({ type: 'test:folders', list: [MEDIA] });

const MIN = 60000;
const info = () => p.call({ type: 'test:info' });
const state = async () => (await p.call({ type: 'status' })).status.state;
const cornerWidth = () => p.eval("getComputedStyle(document.getElementById('corner')).width");

console.log('night (06:00)');
await p.call({ type: 'test:setNow', iso: at(6, 0) });
await step('night is locked even with the whole allowance left; no digits', async () => {
  await p.reloaded();
  await p.waitPage('lock.html');
  assert.equal(await state(), 'night');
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

console.log('double-click a video at night (06:30)');
await p.call({ type: 'test:setNow', iso: at(6, 30) });
await step('the file opens the lock page, not the video', async () => {
  await p.call({ type: 'test:open', path: media('a-cars.mp4') });
  await p.waitPage('lock.html');
  assert.equal((await info()).pending, idFor(media('a-cars.mp4')));
});
await step('a locked video URL does not load', async () => {
  const id = idFor(media('a-cars.mp4'));
  const loaded = await p.eval(`new Promise(r => { const v = document.createElement('video'); v.onloadeddata = () => r(true); v.onerror = () => r(false); v.src = 'kids-video://v/${id}'; setTimeout(() => r('timeout'), 5000); })`);
  assert.equal(loaded, false);
});
await step('wrong passwords: five free tries, then a wait', async () => {
  for (let i = 0; i < 4; i++) assert.deepEqual(await p.call({ type: 'unlock', password: 'nope' }), { ok: false, retryIn: 0 });
  assert.equal((await p.call({ type: 'unlock', password: 'nope' })).retryIn, 30000);
  const right = await p.call({ type: 'unlock', password: PASSWORD });
  assert.equal(right.ok, false);
  assert.ok(right.retryIn > 25000);
});
await p.call({ type: 'test:setNow', iso: at(6, 31) });
await step('the right password after the wait plays the double-clicked MP4', async () => {
  assert.deepEqual(await p.call({ type: 'unlock', password: PASSWORD, minutes: 15 }), { ok: true });
  await p.waitPage('player.html');
  const moved = await playsFor(1500);
  assert.ok(moved > 0.8, `MP4 did not play: moved ${moved}`);
});
await step('parent viewing is not counted against the allowance', async () => {
  await p.call({ type: 'back' });
  await p.waitPage('picker.html');
  assert.equal((await info()).usedMs, 0);
});
await step('parent access ends after the minutes chosen', async () => {
  await p.call({ type: 'test:setNow', iso: at(6, 47) });
  await p.waitPage('lock.html');
  assert.equal((await info()).parent, null);
});

console.log('day (07:00 onwards): the allowance');
await p.call({ type: 'test:setNow', iso: at(7, 0, 5) });
await step('at wake time the play button appears; no digits', async () => {
  await p.reloaded();
  await p.waitFor("document.querySelector('.go') !== null");
  assert.equal(DIGITS.test(await visibleText()), false);
});
await step('play opens the picture road with the playable videos only', async () => {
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
await step('a broken file goes back to the picker and leaves it', async () => {
  await p.call({ type: 'play', id: idFor(media('z-broken.mp4')) });
  await p.waitPage('picker.html', 15000);
  await p.waitFor("document.querySelectorAll('.sign').length === 3");
  assert.deepEqual(stored().broken, [idFor(media('z-broken.mp4'))]);
});
await step('playing time is counted, and written to disk', async () => {
  const used = (await info()).usedMs;
  assert.ok(used > 2000 && used < 60000, String(used));
  assert.ok(stored().watched.ms > 2000);
});
await step('time in the picker is not counted', async () => {
  const before = (await info()).usedMs;
  await p.call({ type: 'test:setNow', iso: at(8, 0) });
  assert.ok((await info()).usedMs - before < 1000);
});
await step('paused time is not counted', async () => {
  await p.call({ type: 'play', id: idFor(media('a-cars.mp4')) });
  await p.waitPage('player.html');
  await p.waitFor("document.querySelector('video').currentTime > 0.5", 15000);
  await p.eval("document.getElementById('toggle').click()");
  await p.waitFor('document.querySelector("video").paused');
  await sleep(500);
  const before = (await info()).usedMs;
  await p.call({ type: 'test:setNow', iso: at(9, 0) });
  await sleep(300);
  assert.ok((await info()).usedMs - before < 1000, `paused time counted: ${(await info()).usedMs - before}`);
  await p.eval("document.getElementById('toggle').click()");
  await p.waitFor('!document.querySelector("video").paused');
});
await step('with plenty left the corner hourglass is small', async () => {
  await p.waitFor("!document.getElementById('corner').hidden");
  assert.equal(await cornerWidth(), '92px');
});
// Moving the clock forward while a video plays counts as playing time, which stands in for watching.
await step('five minutes left: it grows', async () => {
  await p.call({ type: 'test:shift', ms: 26 * MIN - (await info()).usedMs });
  await p.waitFor("getComputedStyle(document.getElementById('corner')).width === '136px'", 15000);
});
await step('the last minute: it is at its largest', async () => {
  await p.call({ type: 'test:shift', ms: 29.5 * MIN - (await info()).usedMs });
  await p.waitFor("getComputedStyle(document.getElementById('corner')).width === '190px'", 15000);
});
await step('the allowance running out stops the video and shows "finished"', async () => {
  const left = 30 * MIN - (await info()).usedMs;
  await p.call({ type: 'test:shift', ms: left + 1000 });
  await p.waitPage('lock.html');
  assert.equal(await state(), 'finished');
  const w = stored().watched;
  assert.ok(w.ms >= 30 * MIN, String(w.ms));
  assert.ok(Number.isFinite(w.doneAt));
});
await step('ten minutes later: waiting for tomorrow, still locked', async () => {
  await p.call({ type: 'test:shift', ms: 11 * MIN });
  const { status } = await p.call({ type: 'status' });
  assert.equal(status.state, 'wait');
  assert.equal(status.sleepAhead, true);
  assert.equal((await p.call({ type: 'go' })).ok, false);
  assert.equal((await p.call({ type: 'library' })).ok, false);
});

console.log('parent page (unlocked)');
await step('the parent page lists the AVI and the broken file', async () => {
  assert.deepEqual(await p.call({ type: 'unlock', password: PASSWORD }), { ok: true });
  await p.waitPage('adult.html');
  await sleep(500); // let the navigation settle before calling into the new page
  const a = await p.call({ type: 'adultInfo' });
  assert.equal(a.count, 3);
  assert.deepEqual(a.old.map(o => o.split(/[\\/]/).pop()).sort(), ['d-old.avi', 'z-broken.mp4']);
});
await step('a parent picks favourites; the child then sees only those', async () => {
  assert.equal((await p.call({ type: 'adultInfo' })).picking, false);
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
await step('saving settings needs the password and valid values; minutes change the allowance', async () => {
  assert.equal((await p.call({ type: 'saveSettings', password: 'nope', settings: {} })).ok, false);
  const s = { minutes: 45, lunch: '13:00', nap: '15:00', bedtime: '20:00', wake: '07:00' };
  assert.ok((await p.call({ type: 'saveSettings', password: PASSWORD, settings: { ...s, minutes: 0 } })).errors.length);
  assert.deepEqual(await p.call({ type: 'saveSettings', password: PASSWORD, settings: s }), { ok: true });
  assert.equal((await p.call({ type: 'status' })).status.allowanceMs, 45 * MIN);
  await p.call({ type: 'lockNow' });
  await p.waitPage('lock.html');
  // 45 minutes now, 30 used: open again with 15 left.
  assert.equal(await state(), 'session');
});
await step('a page crash while unlocked comes back locked', async () => {
  await p.call({ type: 'unlock', password: PASSWORD });
  await p.send('Page.crash').catch(() => {});
  await sleep(1500);
  await p.kill();
  p = await new Player({ data }).start();
  await p.call({ type: 'test:setNow', iso: at(11, 0) });
  assert.equal((await info()).parent, null);
});
await step('the child sees only the favourites', async () => {
  const { videos } = await p.call({ type: 'library' });
  assert.deepEqual(new Set(videos.map(v => v.id)), new Set(['a-cars.mp4', 'b-trucks.mkv'].map(n => idFor(media(n)))));
});

console.log('restarts');
await step('a restart mid-day keeps the minutes already used', async () => {
  await p.call({ type: 'test:usage', ms: 40 * MIN });
  await p.kill();
  p = await new Player({ data }).start();
  await p.call({ type: 'test:setNow', iso: at(12, 0) });
  assert.equal((await info()).usedMs, 40 * MIN);
  assert.equal(await state(), 'session');
  assert.equal(await p.page(), 'picker.html', 'with minutes left the player opens on the videos');
});
await step('a restart after the allowance ran out stays locked', async () => {
  await p.call({ type: 'test:usage', ms: 45 * MIN, doneAt: Date.parse(at(12, 0)) });
  await p.kill();
  p = await new Player({ data }).start();
  await p.call({ type: 'test:setNow', iso: at(12, 30) });
  await p.waitPage('lock.html');
  assert.equal(await state(), 'wait');
  assert.equal((await p.call({ type: 'library' })).ok, false);
});
await step('a damaged usage file counts as used up, not fresh', async () => {
  await p.kill();
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(data, 'kids-lock.json'), '{"watched": {"day"');
  writeFileSync(join(data, 'kids-lock.json.bak'), 'garbage');
  p = await new Player({ data }).start();
  // On the real clock: the damage is recorded against the real day the player started on.
  assert.notEqual(await state(), 'session');
  assert.equal((await p.call({ type: 'library' })).ok, false);
  assert.ok(stored().watched.ms >= 30 * MIN);
});
await step('the next morning the allowance is fresh', async () => {
  await p.call({ type: 'test:setNow', iso: new Date(2026, 10, 17, 7, 5).toISOString() });
  assert.equal(await state(), 'session');
  assert.equal((await info()).usedMs, 0);
});
await step('a file passed on the command line at start is taken in', async () => {
  await p.kill();
  p = await new Player({ data, args: [media('b-trucks.mkv')] }).start();
  const i = await info();
  if ((await p.call({ type: 'status' })).status.state === 'session') assert.equal(await p.page(), 'player.html');
  else assert.equal(i.pending, idFor(media('b-trucks.mkv')));
});
await p.kill();

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
