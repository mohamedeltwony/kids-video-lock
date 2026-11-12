// Full-screen video with two big buttons and the corner hourglass from the YouTube lock (overlay.js).
// The hourglass grows 5 minutes and 1 minute before the end, so the stop is not a surprise.
const { hourglass, icons } = globalThis.Draw;
const send = message => window.kidsLock.send(message);
const POLL_MS = 5000;
const HIDE_MS = 4000;
const SIZES = { calm: 92, soon: 136, last: 190 };
const PAUSE = '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="14" y="10" width="13" height="44" rx="5" fill="currentColor"/><rect x="37" y="10" width="13" height="44" rx="5" fill="currentColor"/></svg>';
const GRID = '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="6" y="6" width="23" height="23" rx="6" fill="currentColor"/><rect x="35" y="6" width="23" height="23" rx="6" fill="currentColor"/><rect x="6" y="35" width="23" height="23" rx="6" fill="currentColor"/><rect x="35" y="35" width="23" height="23" rx="6" fill="currentColor"/></svg>';

const video = document.getElementById('video');
const toggle = document.getElementById('toggle');
const back = document.getElementById('back');
const controls = document.getElementById('controls');
const corner = document.getElementById('corner');
const id = new URLSearchParams(location.search).get('v') ?? '';
const LOAD_MS = 12000;

back.innerHTML = GRID;

function drawToggle() {
  toggle.innerHTML = video.paused ? icons.play : PAUSE;
  toggle.setAttribute('aria-label', video.paused ? 'شغّل' : 'وقّف');
}

let hideTimer;
function showControls() {
  controls.classList.remove('hidden');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => { if (!video.paused) controls.classList.add('hidden'); }, HIDE_MS);
}

toggle.addEventListener('click', () => {
  if (video.paused) video.play().catch(() => {});
  else video.pause();
});
back.addEventListener('click', () => send({ type: 'back' }));
document.addEventListener('pointermove', showControls);
document.addEventListener('pointerdown', showControls);
document.addEventListener('keydown', showControls);

video.addEventListener('playing', () => { drawToggle(); showControls(); send({ type: 'playback', playing: true }); });
video.addEventListener('pause', () => { drawToggle(); showControls(); send({ type: 'playback', playing: false }); });
video.addEventListener('ended', () => { send({ type: 'playback', playing: false }); send({ type: 'back' }); });
let gaveUp = false;
async function giveUp() {
  if (gaveUp) return;
  gaveUp = true;
  await send({ type: 'playback', playing: false });
  await send({ type: 'broken', id });
  send({ type: 'back' });
}
video.addEventListener('error', giveUp);
// A file that never shows a picture is treated like one that fails.
setTimeout(() => { if (video.readyState < 2) giveUp(); }, LOAD_MS);

async function updateCorner() {
  let data;
  try {
    data = await send({ type: 'status' });
  } catch {
    return;
  }
  const { status } = data;
  if (status.state !== 'session' || data.parent) {
    corner.hidden = true;
    return;
  }
  corner.hidden = false;
  corner.style.width = `${status.minutesLeft <= 1 ? SIZES.last : status.minutesLeft <= 5 ? SIZES.soon : SIZES.calm}px`;
  corner.innerHTML = hourglass({ p: status.sessionProgress, id: 'corner-sand', still: true });
}

drawToggle();
video.src = `kids-video://v/${id}`;
video.play().catch(() => {});
await updateCorner();
setInterval(updateCorner, POLL_MS);
