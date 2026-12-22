// The child's video picker, direction C "stops on the road" (chosen by Mohamed 2026-11-12): a road winds through
// the screen, and each video is a big signboard at a stop. Three stops per row; the road runs right to left on the
// first row, turns, and comes back on the next. A small painted hourglass shows today's minutes. No text to read.
// Restyled 2026-12-22 to the painted look: cream road, cream frames, and the day's painted truck and glass.
import { ICONS, glassOfDay, paintedGlass } from './painted.js';
const send = message => window.kidsLock.send(message);
const POLL_MS = 5000;
const TOP = 150; // room for the title
const ROAD = 58; // road width
const TRUCK_RATIO = 0.66; // height / width of the painted trucks

const map = document.getElementById('map');
const road = document.getElementById('road');
const stopsBox = document.getElementById('stops');
const hg = document.getElementById('hg');
const adult = document.getElementById('adult');

adult.innerHTML = `${ICONS.lock}<span>للكبار</span>`;
const first = await send({ type: 'status' }).catch(() => null);
const wake = first?.settings?.wake;
// That day's picture, softened, behind the road, and a painted toy truck at the start: the picture book's truck on
// book days, otherwise the toy dump truck (the toys picture's own truck carries the big hourglass, so it is not used).
const forced = new URLSearchParams(location.search).get('scene'); // tests only, as on the lock page
const scene = ['toys', 'book', 'glass'].includes(forced) ? forced : globalThis.sceneOfDay(Date.now(), wake);
const truckName = scene === 'book' ? 'b_truck' : 'c_truck';
const truck = `<img alt="" src="../shared/art/${truckName}.webp">`;
const backdrop = document.createElement('div');
backdrop.className = 'backdrop';
backdrop.style.backgroundImage = `url("../shared/art/${{ toys: 'a_plate', book: 'b_plate', glass: 'c_plate' }[scene]}.webp")`;
document.body.prepend(backdrop);
adult.addEventListener('click', () => send({ type: 'adultDoor' }));

const result = await send({ type: 'library' });
const videos = result.ok ? result.videos : [];

function clean(name) {
  return name.replace(/[<>&"]/g, '');
}

function layout() {
  const W = map.clientWidth;
  const H = map.clientHeight;
  if (!videos.length) {
    road.innerHTML = '';
    stopsBox.innerHTML = `<div class="empty">${truck}<p>مفيش فيديوهات لسه. الكبار يختاروا من «للكبار».</p></div>`;
    return;
  }
  const n = videos.length;
  const cols = Math.min(3, n);
  const rows = Math.ceil(n / cols);
  const gutter = Math.max(60, W * .07);
  // The truck waits at the start of the road, in its own space, clear of the first sign.
  const truckRoom = 110;
  // Rows are half the height under the title, so one row is the same size as two and sits in the middle.
  // Short windows (Windows display scaling) shrink the rows rather than push the second one off screen.
  // A single row takes the whole height under the title, so a few videos are big rather than lost in empty space.
  const rowH = rows === 1 ? Math.max(230, H - TOP - 24) : Math.max(230, (H - TOP) / 2);
  const step = (W - gutter * 2 - 40 - truckRoom) / cols;
  const sw = Math.min(step - 64, (rowH - 130) * 1.6, 520);
  const post = 26;
  const signH = sw / 1.6 + post;
  // The truck grows and shrinks with the signs, a little smaller than one.
  const truckW = Math.max(110, Math.min(190, sw * .6));
  const offset = rows === 1 ? Math.max(0, (H - TOP - rowH) / 2) : 0;
  const roads = [];
  const places = [];
  for (let r = 0; r < rows; r++) {
    const y = TOP + offset + rowH * r + rowH - 44;
    roads.push(y);
    for (let c = 0; c < cols && places.length < n; c++) {
      const x = r % 2 === 0 ? W - gutter - truckRoom - step * (c + .5) : gutter + 40 + step * (c + .5);
      places.push({ x, y: y - ROAD / 2 - signH - 10 });
    }
  }
  // Room under the last road only when the page scrolls anyway.
  const total = TOP + offset + rowH * rows + (rows > 2 ? 40 : 0);
  let d = `M${W + 40} ${roads[0]}`;
  roads.forEach((y, r) => {
    const leftward = r % 2 === 0;
    const next = roads[r + 1];
    const rad = next ? (next - y) / 2 : 0;
    // The turn stays on screen: it ends a radius (plus half the road) in from the edge.
    const end = leftward ? rad + 36 : W - rad - 36;
    if (next) {
      d += ` H${end} A${rad} ${rad} 0 0 ${leftward ? 0 : 1} ${end} ${next}`;
    } else {
      d += ` H${leftward ? -40 : W + 40}`;
    }
  });
  road.setAttribute('viewBox', `0 0 ${W} ${total}`);
  road.style.height = `${total}px`;
  road.innerHTML = `
    <path d="${d}" fill="none" stroke="#D9C49A" stroke-width="${ROAD + 10}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="#F6EBD2" stroke-width="${ROAD}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="#FFFDF6" stroke-width="5" stroke-dasharray="22 24" stroke-linecap="round"/>`;
  stopsBox.style.setProperty('--sw', `${sw}px`);
  stopsBox.style.setProperty('--post', `${post}px`);
  stopsBox.style.height = `${total}px`;
  stopsBox.innerHTML = places.map((p, i) => `
    <div class="stop" style="left:${p.x}px;top:${p.y}px">
      <button class="sign" type="button" data-id="${videos[i].id}" aria-label="${clean(videos[i].name)}">
        <video src="kids-video://v/${videos[i].id}#t=4" preload="metadata" muted playsinline></video>
      </button><span class="post"></span>
    </div>`).join('') + `<div class="start" style="width:${truckW}px;left:${W - truckW * .55}px;top:${roads[0] - truckW * TRUCK_RATIO - 4}px">${truck}</div>`;
}

stopsBox.addEventListener('click', event => {
  const sign = event.target.closest('.sign');
  if (sign) send({ type: 'play', id: sign.dataset.id });
});

let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(layout, 150);
});

async function updateHourglass() {
  let data;
  try {
    data = await send({ type: 'status' });
  } catch {
    return;
  }
  const { status } = data;
  hg.hidden = status.state !== 'session' || Boolean(data.parent);
  if (hg.hidden) return;
  glass ??= paintedGlass(hg, glassOfDay(data.settings?.wake));
  glass.set(status.sessionProgress);
}
let glass = null;

layout();
await updateHourglass();
setInterval(updateHourglass, POLL_MS);
