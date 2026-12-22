#!/usr/bin/env node
// Screenshots every child-facing screen at common Windows sizes, and checks the lock page rules:
// no digits anywhere, the sand keeps running, every picture loads, nothing outside the window.
// Run: node scripts/make-test-media.mjs && node tests/states.mjs [shots-dir]   (default tests/out/shots)
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Player, sleep } from './electron.mjs';
import { createStore } from '../src/main/store.js';
import { storePassword } from '../src/main/password.js';
import { idFor } from '../src/main/library.js';

const MEDIA = resolve(import.meta.dirname, 'media');
const SHOTS = resolve(process.argv[2] ?? resolve(import.meta.dirname, 'out/shots'));
const SIZES = ['1366x768', '1920x1080', '1093x614']; // the last is 1366x768 at Windows 125% scaling
const DIGITS = /[0-9٠-٩۰-۹]/;
const at = (h, m = 0, sec = 0) => new Date(2026, 10, 16, h, m, sec).toISOString();
mkdirSync(SHOTS, { recursive: true });

// Each lock-page state of the daily allowance: [clock, minutes used today, when it ran out].
const MIN = 60000;
const LOCK_STATES = {
  open: [at(10, 0), 0, null],
  finished: [at(10, 5), 30, at(10, 0)],
  wait: [at(12, 0), 30, at(10, 0)],
  evening: [at(18, 30), 30, at(18, 0)],
  night: [at(21, 0), 30, at(18, 0)],
  'night-unused': [at(21, 0), 0, null],
  morning: [at(6, 30), 0, null],
};
// The lock page shows one of three painted pictures a day; every state is shot in each.
const SCENES = ['toys', 'book', 'glass'];
const picturesLoaded = "[...document.querySelectorAll('.scene img')].length > 0 && [...document.querySelectorAll('.scene img')].every(i => i.complete && i.naturalWidth > 0)";

let failures = 0;
const fail = message => { failures++; console.log(`  FAIL ${message}`); };

async function seeded() {
  const data = mkdtempSync(join(tmpdir(), 'kids-lock-shots-'));
  const store = createStore(data);
  await storePassword(store, 'test-parent-pass');
  await store.write({ folders: [MEDIA], broken: [idFor(join(MEDIA, 'z-broken.mp4'))] });
  return data;
}

async function checkPage(p, label) {
  const text = await p.eval('document.body.innerText');
  if (DIGITS.test(text)) fail(`${label}: digits on a child screen: ${JSON.stringify(text)}`);
  const overflow = await p.eval('document.documentElement.scrollWidth > innerWidth');
  if (overflow) fail(`${label}: wider than the window`);
}

for (const size of SIZES) {
  const width = size.split('x')[0];
  const p = await new Player({ data: await seeded(), size }).start();
  for (const scene of width === '1093' ? ['toys'] : SCENES) {
    await p.call({ type: 'test:scene', name: scene });
    for (const [name, [iso, used, doneAt]] of Object.entries(LOCK_STATES)) {
      await p.call({ type: 'test:setNow', iso });
      await p.call({ type: 'test:usage', ms: used * MIN, doneAt: doneAt && Date.parse(doneAt) });
      await p.call({ type: 'lockNow' }); // shows the lock page even when minutes are left (the "open" state)
      await p.waitPage('lock.html');
      await p.reloaded();
      await p.waitPage('lock.html');
      await p.waitFor(picturesLoaded, 15000);
      await sleep(1500);
      await checkPage(p, `lock ${scene} ${name} ${width}`);
      await p.shot(join(SHOTS, `lock-${scene}-${name}-${width}.png`));
    }
  }
  await p.call({ type: 'test:scene', name: null });

  // The adult box over the lock page (adults only, digits allowed).
  await p.eval("document.getElementById('open-adult').click()");
  await sleep(300);
  await p.shot(join(SHOTS, `lock-adult-box-${width}.png`));

  await p.call({ type: 'test:setNow', iso: at(10, 5) });
  await p.call({ type: 'test:usage', ms: 0 });
  await p.call({ type: 'go' });
  await p.waitPage('picker.html');
  await p.waitFor("[...document.querySelectorAll('.sign video')].every(v => v.readyState >= 2)", 15000);
  await sleep(500);
  await checkPage(p, `picker ${width}`);
  await p.shot(join(SHOTS, `picker-${width}.png`));

  // The template on more content: 6 and 12 videos (hard links to one test file, so no extra disk space).
  for (const count of [6, 12]) {
    const many = resolve(import.meta.dirname, `out/many-${count}`);
    mkdirSync(many, { recursive: true });
    for (let i = 0; i < count; i++) {
      const source = join(MEDIA, i % 2 ? 'a-cars.mp4' : 'b-trucks.mkv');
      const target = join(many, `v${String(i).padStart(2, '0')}${i % 2 ? '.mp4' : '.mkv'}`);
      if (existsSync(target)) continue;
      try { linkSync(source, target); } catch { copyFileSync(source, target); }
    }
    await p.call({ type: 'test:folders', list: [many] });
    await p.reloaded();
    await p.waitFor(`document.querySelectorAll('.sign').length === ${count}`, 15000);
    await p.waitFor("[...document.querySelectorAll('.sign video')].slice(0, 6).every(v => v.readyState >= 2)", 20000);
    await checkPage(p, `picker ${count} ${width}`);
    await p.shot(join(SHOTS, `picker-${count}-${width}.png`));
    if (count === 6) {
      for (const scene of SCENES) {
        await p.call({ type: 'test:scene', name: scene });
        await p.call({ type: 'browse' }).catch(() => {});
        await p.call({ type: 'go' });
        await p.waitPage('picker.html');
        await p.waitFor("document.querySelectorAll('.sign').length === 6 && document.querySelector('.start img')?.complete", 15000);
        await sleep(800);
        await p.shot(join(SHOTS, `picker-${scene}-6-${width}.png`));
      }
      await p.call({ type: 'test:scene', name: null });
    }
  }
  await p.call({ type: 'test:folders', list: [MEDIA] });

  await p.call({ type: 'play', id: idFor(join(MEDIA, 'a-cars.mp4')) });
  await p.waitPage('player.html');
  await p.waitFor("document.querySelector('video').currentTime > 1", 15000);
  await p.eval("document.dispatchEvent(new PointerEvent('pointermove'))");
  await sleep(500);
  await checkPage(p, `player ${width}`);
  await p.shot(join(SHOTS, `player-calm-${width}.png`));
  await p.eval("document.getElementById('toggle').click()");
  await p.waitFor("document.querySelector('video').paused");
  await sleep(400);
  await p.shot(join(SHOTS, `player-paused-${width}.png`));
  await p.eval("document.getElementById('toggle').click()");
  await p.waitFor("!document.querySelector('video').paused");
  await p.call({ type: 'test:shift', ms: 29.5 * MIN - (await p.call({ type: 'test:info' })).usedMs });
  await p.waitFor("getComputedStyle(document.getElementById('corner')).width === '190px'", 15000);
  await sleep(6500); // let the 6 s growth finish
  await p.shot(join(SHOTS, `player-last-minute-${width}.png`));

  await p.call({ type: 'unlock', password: 'test-parent-pass' });
  await p.waitPage('adult.html');
  await sleep(500);
  await p.shot(join(SHOTS, `adult-${width}.png`));
  // The default-player section as it shows on Windows before the parent confirms it.
  await p.call({ type: 'test:defaults', result: { state: 'none', missing: ['.mp4', '.mkv', '.webm', '.mov', '.m4v'], main: false, choices: {} } });
  await p.waitFor("!document.getElementById('default-section').hidden", 8000);
  await sleep(300);
  await p.shot(join(SHOTS, `adult-default-${width}.png`));
  await p.kill();
}

// The sand never stops (youtube-lock DESIGN.md, 2026-12-22, superseding "motion stops after a minute"), and the
// picture is the painted one: checked once, at the first size, on the waiting page.
console.log('checking that the sand keeps running on the painted page');
{
  const p = await new Player({ data: await seeded() }).start();
  await p.call({ type: 'test:setNow', iso: at(12, 0) });
  await p.call({ type: 'test:usage', ms: 30 * MIN, doneAt: Date.parse(at(10, 0)) });
  await p.waitPage('lock.html');
  await p.reloaded();
  await p.waitFor("document.querySelector('.scene img') && [...document.querySelectorAll('.scene img')].every(i => i.complete && i.naturalWidth > 0)", 15000);
  const frame = "document.querySelector('.scene canvas').toDataURL()";
  await sleep(1500);
  const a = await p.eval(frame);
  await sleep(61000);
  const b = await p.eval(frame);
  await sleep(1000);
  const c = await p.eval(frame);
  const broken = await p.eval("[...document.images].filter(i => !i.naturalWidth).map(i => i.src)");
  if (a === b || b === c) fail('the sand stopped moving');
  if (broken.length) fail(`pictures did not load: ${broken.join(' ')}`);
  await p.kill();
}

writeFileSync(join(SHOTS, 'README.txt'), `Screens at ${SIZES.join(', ')}. Made by tests/states.mjs.\n`);
console.log(failures ? `${failures} failed` : `all passed; shots in ${SHOTS}`);
process.exit(failures ? 1 : 0);
