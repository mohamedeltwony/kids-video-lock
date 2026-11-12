// The child's video picker, direction C "stops on the road" (chosen by Mohamed 2026-11-12): a road winds through
// the screen, and each video is a big signboard at a stop. Three stops per row; the road runs right to left on the
// first row, turns, and comes back on the next. A small hourglass shows the session's sand. No text to read.
const { smallTruck, hourglass, icons } = globalThis.Draw;
const send = message => window.kidsLock.send(message);
const POLL_MS = 5000;
const TOP = 150; // room for the title
const ROAD = 58; // road width

const map = document.getElementById('map');
const road = document.getElementById('road');
const stopsBox = document.getElementById('stops');
const hg = document.getElementById('hg');
const adult = document.getElementById('adult');

adult.innerHTML = `${icons.lock}<span>للكبار</span>`;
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
    stopsBox.innerHTML = `<div class="empty">${smallTruck()}<p>مفيش فيديوهات لسه. الكبار يختاروا من «للكبار».</p></div>`;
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
  const rowH = Math.max(230, (H - TOP) / 2);
  const step = (W - gutter * 2 - 40 - truckRoom) / cols;
  const sw = Math.min(step - 64, (rowH - 130) * 1.6, 520);
  const post = 26;
  const signH = sw / 1.6 + post;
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
    <path d="${d}" fill="none" stroke="#10214B" stroke-width="${ROAD}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="#FF8A00" stroke-width="6" stroke-dasharray="26 22" stroke-linecap="round"/>`;
  stopsBox.style.setProperty('--sw', `${sw}px`);
  stopsBox.style.setProperty('--post', `${post}px`);
  stopsBox.style.height = `${total}px`;
  stopsBox.innerHTML = places.map((p, i) => `
    <div class="stop" style="left:${p.x}px;top:${p.y}px">
      <button class="sign" type="button" data-id="${videos[i].id}" aria-label="${clean(videos[i].name)}">
        <video src="kids-video://v/${videos[i].id}#t=4" preload="metadata" muted playsinline></video>
      </button><span class="post"></span>
    </div>`).join('') + `<div class="start" style="left:${W - 92}px;top:${roads[0] - 112}px">${smallTruck()}</div>`;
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
  if (!hg.hidden) hg.innerHTML = hourglass({ p: status.sessionProgress, id: 'picker-sand', still: true });
}

layout();
await updateHourglass();
setInterval(updateHourglass, POLL_MS);
