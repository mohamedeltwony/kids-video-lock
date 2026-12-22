// The player's main process: one full-screen window, the schedule, the parent password, and the videos.
// Parent access lives in memory only, so a restart or a page crash always comes back locked.
import { app, BrowserWindow, Menu, dialog, ipcMain, powerMonitor, protocol, shell } from 'electron';
import { readFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ALLOWANCE, OFFICIAL_DAILY_MAX, getAllowanceStatus, validateAllowance } from './allowance.js';
import { createStore } from './store.js';
import { checkPassword, isAcceptable, storePassword } from './password.js';
import { Library, isOld, isPlayable, scan, videoResponse } from './library.js';
import { checkDefaults, settingsUri } from './defaults.js';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Test hooks (a movable clock, a fixed window size) exist only in an unpackaged run that asks for them.
const TEST = !app.isPackaged && process.env.KIDS_LOCK_TEST === '1';
if (TEST && process.env.KIDS_LOCK_DATA) app.setPath('userData', resolve(process.env.KIDS_LOCK_DATA));
// Tests run silent and out of sight: no sound, no window on screen, no Dock icon, never focused. Screenshots come
// from the page itself (DevTools), so nothing needs to be visible.
if (TEST) app.commandLine.appendSwitch('mute-audio');

const PAGES = {
  lock: 'renderer/lock.html',
  picker: 'renderer/picker.html',
  player: 'renderer/player.html',
  adult: 'renderer/adult.html',
};
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp4': 'video/mp4',
};
// The lock page sets <base href> to the shared folder, so the extension's unchanged scenes.js finds art/ there.
// media-src 'self' is for the painted pictures' short background loops; the child's videos come from kids-video:.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
  + "font-src 'self'; media-src 'self' kids-video:; connect-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'";
const LIBRARY_TTL = 30000;
// After the first password, the parent stays in for this long to finish setup (folders, default player).
const SETUP_MS = 15 * 60000;
const SAFETY_TICK = 60000;
// Usage is written to disk this often while a video plays, so a crash loses at most this much.
const FLUSH_MS = 15000;

protocol.registerSchemesAsPrivileged([
  { scheme: 'kids-app', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
  { scheme: 'kids-video', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

let win = null;
let store = null;
const library = new Library();
let libraryCache = { at: 0, videos: [], old: [] };
let parent = null; // { until: ms | null }, memory only
let pending = null; // id of a video someone double-clicked outside a session
let view = null;
let playing = null; // { since } while a video is actually playing
let clockOffset = 0;
let hasPassword = false;
let allowClose = false;
let timer = null;
let flushTimer = null;
let pendingMs = 0; // counted but not yet on disk
let damageHandled = false;

const now = () => Date.now() + clockOffset;
const today = () => new Date(now()).toDateString();

// ---- Reading state

function allowanceSettings(data) {
  const s = data.settings ?? {};
  const picked = { minutes: s.minutes, lunch: s.lunch, nap: s.nap, bedtime: s.bedtime, wake: s.wake };
  return validateAllowance(picked).length ? { ...DEFAULT_ALLOWANCE } : picked;
}

// Today's playing time on disk (older records stored seconds).
function storedUse(data) {
  const w = data.watched;
  if (!w || w.day !== today()) return 0;
  return Number.isFinite(w.ms) ? w.ms : (w.seconds ?? 0) * 1000;
}

const liveUse = () => pendingMs + (playing && !parent ? now() - playing.since : 0);

async function getAccess() {
  let data = await store.read();
  if (store.damaged && !damageHandled) {
    // Fail locked: when the usage record cannot be read, today's allowance counts as used up, not as fresh.
    damageHandled = true;
    await store.write({ watched: { day: today(), ms: Number.MAX_SAFE_INTEGER, doneAt: null } });
    data = await store.read();
  }
  hasPassword = Boolean(data.password);
  const settings = allowanceSettings(data);
  if (parent && parent.until !== null && parent.until <= now()) parent = null;
  const usedMs = storedUse(data) + liveUse();
  const status = getAllowanceStatus(settings, { usedMs, doneAt: data.watched?.doneAt ?? null }, now());
  const session = status.state === 'session';
  return { data, settings, status, usedMs, parent, session, open: Boolean(parent) || session };
}

function favourites(data) {
  return Array.isArray(data.favourites) ? new Set(data.favourites) : null;
}

function folders(data) {
  return Array.isArray(data.folders) ? data.folders : [app.getPath('videos')];
}

async function getLibrary(data, fresh = false) {
  if (!fresh && now() - libraryCache.at < LIBRARY_TTL && libraryCache.at <= now()) return libraryCache;
  const { videos, old } = await scan(folders(data));
  const broken = new Set(Array.isArray(data.broken) ? data.broken : []);
  for (const v of videos) library.add(v.path);
  libraryCache = {
    at: now(),
    videos: videos.filter(v => !broken.has(v.id)),
    old: [...old, ...videos.filter(v => broken.has(v.id))],
  };
  return libraryCache;
}

// ---- Showing pages

// The video id goes in the query, so every video is a fresh page (a #hash change would keep the old one).
function show(page, hash = '') {
  if (!win || win.isDestroyed()) return;
  if (view === 'player' && page !== 'player') stopPlayback();
  view = page;
  let extra = !hash ? '' : page === 'player' ? `?v=${encodeURIComponent(hash)}` : `#${hash}`;
  if (TEST && testScene && (page === 'lock' || page === 'picker')) extra = `?scene=${encodeURIComponent(testScene)}${extra}`;
  win.loadURL(`kids-app://ui/${PAGES[page]}${extra}`);
}

// ---- Minutes watched (child time only: not while a parent has unlocked)

let usageQueue = Promise.resolve();
function addWatched(ms) {
  pendingMs += ms;
  usageQueue = usageQueue.catch(() => {}).then(async () => {
    try {
      const data = await store.read();
      const total = storedUse(data) + ms;
      const allowanceMs = allowanceSettings(data).minutes * 60000;
      const earlier = data.watched?.day === today() ? data.watched.doneAt ?? null : null;
      // The moment the allowance ran out starts the "finished" scene and the road to tomorrow.
      const doneAt = earlier ?? (total >= allowanceMs ? now() : null);
      await store.write({ watched: { day: today(), ms: total, doneAt } });
    } finally {
      pendingMs -= ms;
    }
  });
  return usageQueue;
}

function flushPlayback() {
  if (!playing) return Promise.resolve();
  const t = now();
  const ms = parent ? 0 : Math.max(0, t - playing.since);
  playing.since = t;
  return ms > 0 ? addWatched(ms).catch(() => {}) : Promise.resolve();
}

function stopPlayback() {
  const done = flushPlayback();
  playing = null;
  clearInterval(flushTimer);
  return done;
}

// ---- Applying state

let queue = Promise.resolve();
function sync() {
  queue = queue.catch(() => {}).then(async () => {
    let next = SAFETY_TICK;
    try {
      let access = await getAccess();
      if (!access.open && playing) {
        // The allowance ran out or bedtime came: record the last seconds first, then stop.
        await stopPlayback();
        access = await getAccess();
      }
      if (!access.parent && view === 'adult') show('lock');
      else if (!access.open && (view === 'picker' || view === 'player')) show('lock');
      const times = [access.status.nextChange, access.parent?.until].filter(Number.isFinite);
      // While a child's video plays, wake exactly when the allowance runs out.
      if (playing && !access.parent && access.session) times.push(now() + access.status.allowanceMs - access.usedMs);
      if (times.length) next = Math.min(...times) - now();
    } catch {
      // Settings unreadable: fail locked and try again soon.
      if (view !== 'lock') show('lock');
      next = 5000;
    } finally {
      clearTimeout(timer);
      timer = setTimeout(sync, Math.min(SAFETY_TICK, Math.max(1000, next + 250)));
    }
  });
  return queue;
}

// ---- Opening a file from Explorer

function fileArgs(argv) {
  return argv.filter(arg => !arg.startsWith('-') && isAbsolute(arg) && (isPlayable(arg) || isOld(arg)));
}

async function openFile(path) {
  const access = await getAccess();
  if (!isPlayable(path)) {
    show(access.open ? 'picker' : 'lock');
    return;
  }
  const id = library.add(path);
  if (access.open) {
    pending = null;
    show('player', id);
  } else {
    pending = id;
    show('lock');
  }
}

// ---- Messages from the pages

const failed = { ok: false };

const handlers = {
  async status() {
    const { data, settings, status: real, usedMs } = await getAccess();
    // Test mode moves the main process's clock; the page animates on its own clock, so hand it times on that clock.
    const status = TEST && clockOffset ? shiftTimes(real, -clockOffset) : real;
    return {
      status,
      settings,
      hasPassword: Boolean(data.password),
      parent,
      watchedToday: Math.floor(Math.min(usedMs, status.allowanceMs) / 60000),
      plannedMinutes: settings.minutes,
      officialMax: OFFICIAL_DAILY_MAX,
    };
  },

  async setPassword({ password }) {
    const { data } = await getAccess();
    if (data.password) return { ok: false, error: 'exists' };
    if (!isAcceptable(password)) return { ok: false, error: 'short' };
    await storePassword(store, password);
    hasPassword = true;
    // First run: the person who just chose the password is the parent. Open the parent page for setup, where it
    // asks to become the default video player (Windows has to confirm that in Settings).
    parent = { until: now() + SETUP_MS };
    show('adult', 'setup');
    await sync();
    return { ok: true, setup: true };
  },

  async changePassword({ current, next }) {
    if (!isAcceptable(next)) return { ok: false, error: 'short' };
    const check = await checkPassword(store, current, now());
    if (!check.ok) return check;
    await storePassword(store, next);
    return { ok: true };
  },

  async unlock({ password, minutes }) {
    const check = await checkPassword(store, password, now());
    if (!check.ok) return check;
    // null means "until the player closes"; anything else must be a sensible number of minutes, or 30.
    const m = minutes === null ? null : Number(minutes);
    const span = m === null ? null : Number.isFinite(m) && m > 0 ? Math.min(m, 24 * 60) : 30;
    parent = { until: span === null ? null : now() + span * 60000 };
    if (playing) flushPlayback();
    if (pending) {
      const id = pending;
      pending = null;
      show('player', id);
    } else {
      show('adult');
    }
    await sync();
    return { ok: true };
  },

  async lockNow() {
    parent = null;
    show('lock');
    await sync();
    return { ok: true };
  },

  async saveSettings({ password, settings }) {
    const check = await checkPassword(store, password, now());
    if (!check.ok) return check;
    const errors = validateAllowance(settings);
    if (errors.length) return { ok: false, errors };
    const clean = {
      minutes: settings.minutes,
      lunch: settings.lunch, nap: settings.nap, bedtime: settings.bedtime, wake: settings.wake,
    };
    await store.write({ settings: clean });
    await sync();
    return { ok: true };
  },

  // The child pressed the big play button on the lock page.
  async go() {
    const access = await getAccess();
    if (!access.open) return failed;
    if (pending) {
      const id = pending;
      pending = null;
      show('player', id);
    } else {
      show('picker');
    }
    return { ok: true };
  },

  async library() {
    const access = await getAccess();
    if (!access.open) return { ok: false, videos: [] };
    const { videos } = await getLibrary(access.data);
    const picked = favourites(access.data);
    // Before a parent picks favourites every video shows; after, only the picked ones (a parent sees all).
    const shown = picked && !access.parent ? videos.filter(v => picked.has(v.id)) : videos;
    return { ok: true, videos: shown.map(({ id, name }) => ({ id, name })) };
  },

  async play({ id }) {
    const access = await getAccess();
    if (!access.open || !library.get(id)) return failed;
    show('player', id);
    return { ok: true };
  },

  async back() {
    const access = await getAccess();
    show(access.open ? 'picker' : 'lock');
    return { ok: true };
  },

  async adultDoor() {
    show('lock', 'adult');
    return { ok: true };
  },

  async playback({ playing: isPlaying }) {
    if (view !== 'player') return failed;
    if (isPlaying && !playing) {
      playing = { since: now() };
      clearInterval(flushTimer);
      flushTimer = setInterval(flushPlayback, FLUSH_MS);
    } else if (!isPlaying && playing) {
      await stopPlayback();
    }
    await sync();
    return { ok: true };
  },

  // A video the player could not decode moves to the parent's list.
  async broken({ id }) {
    if (!library.get(id)) return failed;
    const { data, open } = await getAccess();
    // A video cut off by the end of a session is not broken.
    if (!open) return failed;
    const list = new Set(Array.isArray(data.broken) ? data.broken : []);
    list.add(id);
    await store.write({ broken: [...list] });
    libraryCache.at = 0;
    return { ok: true };
  },

  // ---- Parent-only

  async adultInfo() {
    const { data } = await getAccess();
    const { videos, old } = await getLibrary(data, true);
    const picked = favourites(data);
    return {
      ok: true,
      folders: folders(data),
      count: videos.length,
      picking: Boolean(picked),
      videos: videos.map(({ id, name }) => ({ id, name, shown: !picked || picked.has(id) })),
      old: old.map(o => o.path),
    };
  },

  // Turns one video on or off for the child. The first change turns "every video" into a list.
  async setFavourite({ id, on }) {
    const { data } = await getAccess();
    const { videos } = await getLibrary(data);
    if (!videos.some(v => v.id === id)) return failed;
    const picked = favourites(data) ?? new Set(videos.map(v => v.id));
    if (on) picked.add(id);
    else picked.delete(id);
    await store.write({ favourites: [...picked] });
    return { ok: true };
  },

  async showAll() {
    await store.write({ favourites: null });
    return { ok: true };
  },

  async addFolder() {
    const { data } = await getAccess();
    const result = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'] });
    if (result.canceled) return { ok: false };
    const list = [...new Set([...folders(data), ...result.filePaths.map(p => resolve(p))])];
    await store.write({ folders: list });
    libraryCache.at = 0;
    return { ok: true };
  },

  async removeFolder({ path }) {
    const { data } = await getAccess();
    await store.write({ folders: folders(data).filter(f => f !== path) });
    libraryCache.at = 0;
    return { ok: true };
  },

  async retryBroken() {
    await store.write({ broken: [] });
    libraryCache.at = 0;
    return { ok: true };
  },

  async browse() {
    show('picker');
    return { ok: true };
  },

  // Is this the default player for the video types it plays? Windows only; elsewhere 'unsupported'.
  async defaultStatus() {
    const result = testDefaults ?? await checkDefaults();
    return { ok: true, ...result };
  },

  // Windows does not let an app make itself the default; this opens Settings on this app's page for the parent.
  async openDefaultApps() {
    if (TEST) {
      testOpened.push(settingsUri());
      return { ok: true };
    }
    if (process.platform !== 'win32') return { ok: false, error: 'unsupported' };
    try {
      await shell.openExternal(settingsUri());
      return { ok: true };
    } catch {
      // Older Windows that do not know the app-specific link still open the general Default Apps page.
      try {
        await shell.openExternal('ms-settings:defaultapps');
        return { ok: true, general: true };
      } catch {
        return failed;
      }
    }
  },

  async quit() {
    allowClose = true;
    app.quit();
    return { ok: true };
  },
};

const PARENT_ONLY = new Set(['adultInfo', 'setFavourite', 'showAll', 'addFolder', 'removeFolder', 'retryBroken', 'browse', 'quit',
  'defaultStatus', 'openDefaultApps']);

function shiftTimes(status, ms) {
  const out = { ...status };
  for (const key of ['nextStart', 'nextChange', 'sessionStart', 'sessionEnd']) {
    if (Number.isFinite(out[key])) out[key] += ms;
  }
  return out;
}

// Test mode only: which of the three pictures the lock page shows (it otherwise changes once a day).
let testScene = null;

// Test mode only: a pretend Windows answer, and the Settings links that would have been opened.
let testDefaults = null;
const testOpened = [];

const testHandlers = {
  async 'test:setNow'({ iso }) {
    clockOffset = Date.parse(iso) - Date.now();
    libraryCache.at = 0;
    await sync();
    return { ok: true };
  },
  async 'test:shift'({ ms }) {
    clockOffset += ms;
    libraryCache.at = 0;
    await sync();
    return { ok: true };
  },
  async 'test:info'() {
    const { usedMs } = await getAccess();
    return { view, parent, pending, playing: Boolean(playing), usedMs,
      visible: win.isVisible(), focused: win.isFocused(), muted: win.webContents.isAudioMuted() };
  },
  async 'test:open'({ path }) {
    await openFile(path);
    return { ok: true };
  },
  // Pages may not navigate themselves (even reload), so tests reload from here.
  async 'test:reload'() {
    win.webContents.reload();
    return { ok: true };
  },
  // The same close request Alt+F4 or the taskbar sends.
  async 'test:close'() {
    win.close();
    return { ok: true };
  },
  async 'test:usage'({ ms, doneAt = null }) {
    await store.write({ watched: { day: today(), ms, doneAt } });
    await sync();
    return { ok: true };
  },
  async 'test:scene'({ name }) {
    testScene = name;
    return { ok: true };
  },
  async 'test:defaults'({ result }) {
    testDefaults = result;
    return { ok: true, opened: [...testOpened] };
  },
  async 'test:folders'({ list }) {
    await store.write({ folders: list });
    libraryCache.at = 0;
    return { ok: true };
  },
};

ipcMain.handle('kids', async (event, message) => {
  if (!event.senderFrame?.url.startsWith('kids-app://ui/') || typeof message?.type !== 'string') return failed;
  const type = message.type;
  const handler = TEST && Object.hasOwn(testHandlers, type) ? testHandlers[type]
    : Object.hasOwn(handlers, type) ? handlers[type] : null;
  if (!handler) return failed;
  if (PARENT_ONLY.has(type)) {
    await getAccess();
    if (!parent) return failed;
  }
  try {
    return await handler(message);
  } catch {
    return failed;
  }
});

// ---- Protocols

async function servePage(request) {
  const url = new URL(request.url);
  if (url.host !== 'ui') return new Response(null, { status: 404 });
  const file = resolve(SRC, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
  if (!file.startsWith(SRC + sep) || !MIME[extname(file)]) return new Response(null, { status: 404 });
  // The pictures' background loops are video: serve them with byte ranges, as Chromium asks for them.
  if (extname(file) === '.mp4') return videoResponse(file, request.headers.get('range'));
  try {
    const body = await readFile(file);
    return new Response(body, {
      headers: { 'Content-Type': MIME[extname(file)], 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

async function serveVideo(request) {
  const url = new URL(request.url);
  const path = url.host === 'v' ? library.get(url.pathname.slice(1)) : null;
  if (!path) return new Response(null, { status: 404 });
  const access = await getAccess();
  if (!access.open) return new Response(null, { status: 403 });
  return videoResponse(path, request.headers.get('range'));
}

// ---- Window

function createWindow() {
  const [width, height] = (process.env.KIDS_LOCK_SIZE ?? '1366x768').split('x').map(Number);
  win = new BrowserWindow({
    width: TEST ? width : undefined,
    height: TEST ? height : undefined,
    useContentSize: TEST,
    fullscreen: !TEST,
    show: !TEST,
    focusable: !TEST,
    skipTaskbar: TEST,
    frame: TEST,
    autoHideMenuBar: true,
    backgroundColor: '#FFC800',
    title: 'Kids Video Lock',
    webPreferences: {
      preload: resolve(SRC, 'main/preload.cjs'),
      // A hidden test window must still draw, run its timers and play its video.
      backgroundThrottling: !TEST,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required',
      devTools: !app.isPackaged,
    },
  });

  // Closing needs the parent: no frame, no menu, and Alt+F4 is refused unless a parent has unlocked.
  win.on('close', event => {
    if (allowClose || (TEST && process.env.KIDS_LOCK_GUARD !== '1') || !hasPassword || parent) return;
    event.preventDefault();
  });
  // Never stand in the way of Windows signing out or shutting down.
  win.on('query-session-end', () => { allowClose = true; });
  win.on('session-end', () => { allowClose = true; });

  if (TEST) win.webContents.setAudioMuted(true);
  const contents = win.webContents;
  contents.on('will-navigate', event => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.on('render-process-gone', () => {
    parent = null;
    setTimeout(() => show('lock'), 500);
  });
  contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
}

if (!TEST && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    const [file] = fileArgs(argv.slice(1));
    if (file) openFile(file);
  });

  app.on('window-all-closed', () => app.quit());

  app.whenReady().then(async () => {
    if (TEST) app.dock?.hide();
    Menu.setApplicationMenu(null);
    store = createStore(app.getPath('userData'));
    protocol.handle('kids-app', servePage);
    protocol.handle('kids-video', serveVideo);
    createWindow();
    const [file] = fileArgs(process.argv.slice(app.isPackaged ? 1 : 2));
    if (file) {
      await openFile(file);
    } else {
      // With minutes left in the day the child goes straight to the videos; first run asks for a password.
      const access = await getAccess().catch(() => null);
      show(access?.open && hasPassword ? 'picker' : 'lock');
    }
    powerMonitor.on('resume', sync);
    powerMonitor.on('unlock-screen', sync);
    await sync();
  });
}
