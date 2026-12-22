// The extension's lock page (youtube-lock extension/lock.js at the commit in src/shared/SOURCE.json), with the player's
// edits marked PLAYER. The picture code it uses is shared unchanged.
import { between, comingBack, parked } from '../shared/journey.js';
import { SCENES } from '../shared/scenes.js';

const POLL_MS = 5000;
const CATCH_UP = { least: 3500, speed: 160 }; // ms, and px a second on average: slow enough for a small child to follow.
const SEEN = 'last-seen';

const COPY = {
  wait: { title: 'العربية جاية في الطريق', line: 'لما الرمل ينزل كله، نتفرج سوا.' },
  overnight: { title: 'العربية جاية في الطريق', line: 'بعد ما ننام ونصحى، نتفرج سوا.' },
  session: { title: 'وصلنا! يلا نتفرج', line: 'الرمل نزل كله. دوس على الزرار.' },
  finished: { title: 'خلصنا! يلا نلعب', line: 'الساعة اتقلبت، والرمل هينزل من الأول.' },
  night: { title: 'العربية نايمة', line: 'بكرة لما نصحى، نكمل الطريق.' },
  none: { title: 'العربية راكنة', line: 'مفيش مواعيد دلوقتي.' },
};
const LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.500" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const PLAY = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M21 13 51 32 21 51Z" fill="currentColor" stroke="currentColor" stroke-width="8" stroke-linejoin="round"/></svg>';

const app = document.getElementById('app');
const send = message => window.kidsLock.send(message); // PLAYER
const forcedScene = new URLSearchParams(location.search).get('scene'); // For tests; the real page has no query.
let lastKey = '';
let view = null;
let sand = null;
let scene = null;
let layout = () => {};

// ---- Progress. Between two polls the page follows the clock itself, so the sand never moves in steps.

let clock = { p: 0, at: 0, end: null };
let catchUp = null;

function progressNow() {
  if (!clock.end || clock.p >= 1) return clock.p;
  const total = (clock.end - clock.at) / (1 - clock.p);
  return Math.min(1, 1 - (clock.end - Date.now()) / total);
}

function placesNow() {
  const sand = progressNow();
  const { state, stops } = view.status;
  return { sand, truck: parked(sand, state === 'night', stops) };
}

function readSeen() {
  try {
    const seen = JSON.parse(localStorage.getItem(SEEN));
    return seen?.end === view.status.nextStart && Number.isFinite(seen.sand) && Number.isFinite(seen.truck) ? seen : null;
  } catch {
    return null;
  }
}
function saveSeen() {
  if (document.hidden || catchUp || !view) return;
  try {
    localStorage.setItem(SEEN, JSON.stringify({ end: view.status.nextStart, ...placesNow() }));
  } catch { /* A convenience only: without it the page simply opens at the real time. */ }
}

// When he comes back, the sand and the truck move from where he left them to the real time, so he sees what passed.
function startCatchUp() {
  const real = placesNow();
  const from = comingBack(readSeen(), real);
  catchUp = from && { from, start: performance.now() + 600, ms: Math.max(CATCH_UP.least, scene.way(from.truck, real.truck) / CATCH_UP.speed * 1000) };
}
function shownPlaces(now) {
  const real = placesNow();
  if (!catchUp) return real;
  const u = Math.min(1, Math.max(0, (now - catchUp.start) / catchUp.ms));
  if (u === 1) { catchUp = null; saveSeen(); return real; }
  return between(catchUp.from, real, u);
}

// ---- The page

function render(data, name) {
  const { state, sleepAhead, stops } = data.status;
  const night = state === 'night';
  const copy = COPY[state === 'wait' && sleepAhead ? 'overnight' : state];
  Object.assign(document.documentElement.dataset, { state, scene: name });
  document.title = copy.title;
  sand?.stop();
  app.innerHTML = `
    <div class="scene" role="img" aria-label="عربية ماشية في الطريق وساعة رملية"></div>
    <div class="copy"><h1>${copy.title}</h1><p>${copy.line}</p></div>
    ${state === 'session' ? `<button class="go" id="go" type="button">${PLAY}شغّل</button>` : ''}
    <button class="adult" id="open-adult" type="button">${LOCK}<span>للكبار</span></button>`;
  const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  scene = SCENES[name](app.querySelector('.scene'), { night, stops, motion });
  let places = placesNow();
  sand = new Sand(app.querySelector('canvas'), scene.glass, { ...scene.sand, still: state === 'none', onMove: (p, info) => scene.move(places.truck, info, p) });
  const ui = {
    copy: app.querySelector('.copy'),
    go: document.getElementById('go'),
    type(size) { app.style.setProperty('--title', `${size}px`); },
  };
  layout = () => { scene.layout(innerWidth, innerHeight, ui); sand.resize(); };
  scene.layout(innerWidth, innerHeight, ui);
  startCatchUp();
  sand.start(now => { places = shownPlaces(now); return places.sand; });
  document.getElementById('open-adult').addEventListener('click', openAdult);
  ui.go?.addEventListener('click', () => send({ type: 'go' })); // PLAYER: the player opens the videos
}

async function refresh() {
  let data;
  try {
    data = await send({ type: 'status' });
  } catch {
    return; // The sand keeps following the clock until the next poll answers.
  }
  view = data;
  const { status } = data;
  const moving = ['wait', 'night', 'finished'].includes(status.state);
  clock = { p: status.progress, at: Date.now(), end: moving ? status.nextStart : null };
  const name = SCENES[forcedScene] ? forcedScene : sceneOfDay(Date.now(), data.settings?.wake);
  const key = JSON.stringify([name, status.state, status.sleepAhead, status.stops]);
  if (key !== lastKey) {
    lastKey = key;
    render(data, name);
  }
  saveSeen();
}

addEventListener('resize', () => layout());
document.addEventListener('visibilitychange', () => { if (!document.hidden && view) { startCatchUp(); refresh(); } });

// ---- Adult box

const dialog = document.getElementById('adult');
const form = document.getElementById('adult-form');
const fields = {
  title: document.getElementById('adult-title'),
  note: document.getElementById('adult-note'),
  password: document.getElementById('password'),
  confirm: document.getElementById('confirm'),
  confirmRow: document.getElementById('confirm-row'),
  minutes: document.getElementById('minutes'),
  minutesRow: document.getElementById('minutes-row'),
  error: document.getElementById('adult-error'),
  submit: document.getElementById('adult-submit'),
};

function configureAdult(setup) {
  fields.title.textContent = setup ? 'اختار كلمة سر' : 'للكبار';
  fields.note.textContent = setup ? 'هتحتاجها عشان تفتح المشغّل أو تقفله في أي وقت. لو نسيتها، شوف دليل التركيب.' : '';
  fields.confirmRow.hidden = !setup;
  fields.confirm.required = setup;
  fields.minutesRow.hidden = setup;
  fields.submit.textContent = setup ? 'احفظ كلمة السر' : 'افتح المشغّل';
  fields.error.textContent = '';
  form.reset();
}

function openAdult() {
  configureAdult(!view?.hasPassword);
  dialog.showModal();
  fields.password.focus();
}

function waitMessage(ms) {
  return `استنى ${Math.ceil(ms / 1000)} ثانية وحاول تاني.`;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  fields.error.textContent = '';
  const setup = !view?.hasPassword;
  const password = fields.password.value;
  if (setup) {
    if (password !== fields.confirm.value) {
      fields.error.textContent = 'كلمتين السر مش زي بعض.';
      return;
    }
    const result = await send({ type: 'setPassword', password });
    if (!result.ok) {
      fields.error.textContent = 'كلمة السر لازم تكون 4 حروف أو أرقام على الأقل.';
      return;
    }
    dialog.close();
    await refresh();
    return;
  }
  const minutes = fields.minutes.value ? Number(fields.minutes.value) : null;
  const result = await send({ type: 'unlock', password, minutes });
  if (result.ok) return; // PLAYER: the player opens the next page itself.
  fields.password.value = '';
  fields.error.textContent = result.retryIn ? waitMessage(result.retryIn) : 'كلمة السر مش صح.';
});

document.getElementById('adult-cancel').addEventListener('click', () => dialog.close());

await refresh();
setInterval(refresh, POLL_MS);
if (!view?.hasPassword || location.hash === '#adult') { // PLAYER: #adult opens the box from the picker
  openAdult();
  history.replaceState(null, '', location.pathname + location.search);
}
