// Starts the real player (unpackaged, test mode) and drives its page over the DevTools protocol.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const ELECTRON = require('electron'); // path to the Electron binary
const ROOT = resolve(import.meta.dirname, '..');
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Player {
  constructor({ data, size = '1366x768', guard = false, args = [] }) {
    this.options = { data, size, guard, args };
    this.id = 0;
    this.pending = new Map();
  }

  async start() {
    const { data, size, guard, args } = this.options;
    this.proc = spawn(ELECTRON, ['--remote-debugging-port=0', ROOT, ...args], {
      env: {
        ...process.env, KIDS_LOCK_TEST: '1', KIDS_LOCK_DATA: data, KIDS_LOCK_SIZE: size,
        KIDS_LOCK_GUARD: guard ? '1' : '0', ELECTRON_ENABLE_LOGGING: '0',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    this.exited = new Promise(r => this.proc.once('exit', r));
    const port = await new Promise((ok, fail) => {
      let text = '';
      const timeout = setTimeout(() => fail(new Error(`no DevTools port:\n${text}`)), 30000);
      this.proc.stderr.on('data', chunk => {
        text += chunk;
        const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(text);
        if (m) { clearTimeout(timeout); ok(Number(m[1])); }
      });
    });
    let target;
    for (let i = 0; i < 60 && !target; i++) {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json()).catch(() => []);
      target = list.find(t => t.type === 'page' && t.url.startsWith('kids-app://'));
      if (!target) await sleep(250);
    }
    if (!target) throw new Error('no kids-app page');
    this.ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, fail) => { this.ws.onopen = ok; this.ws.onerror = fail; });
    this.ws.onmessage = ({ data: raw }) => {
      const msg = JSON.parse(raw);
      const wait = this.pending.get(msg.id);
      if (!wait) return;
      this.pending.delete(msg.id);
      msg.error ? wait.reject(new Error(JSON.stringify(msg.error))) : wait.resolve(msg.result);
    };
    await this.send('Runtime.enable');
    await this.ready();
    return this;
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error(`timeout: ${method}`)); }, 30000);
    });
  }

  async eval(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`${expression}\n${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    return result.value;
  }

  // Waits for the page to be loaded and its bridge present (pages are swapped by the main process).
  async ready() {
    for (let i = 0; i < 80; i++) {
      const ok = await this.eval("document.readyState === 'complete' && Boolean(window.kidsLock)").catch(() => false);
      if (ok) { await sleep(300); return; }
      await sleep(150);
    }
    throw new Error('page not ready');
  }

  // Reloads through the main process and waits for the new page (the old one is marked first).
  async reloaded() {
    await this.eval('window.__old = true');
    await this.call({ type: 'test:reload' });
    await this.waitFor('!window.__old && document.readyState === "complete" && Boolean(window.kidsLock)');
    await sleep(400);
  }

  call(message) {
    return this.eval(`window.kidsLock.send(${JSON.stringify(message)})`);
  }

  async page() {
    return this.eval('location.pathname.split("/").pop()').catch(() => '');
  }

  async waitFor(expression, ms = 10000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await this.eval(expression).catch(() => false)) return true;
      await sleep(200);
    }
    throw new Error(`waited ${ms} ms for: ${expression}`);
  }

  // Navigation is done by the main process; wait until the given page is showing and ready.
  async waitPage(name, ms = 10000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if ((await this.page()) === name) { await this.ready(); return; }
      await sleep(150);
    }
    throw new Error(`page ${name} never showed (now ${await this.page()})`);
  }

  async shot(path) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path, Buffer.from(data, 'base64'));
  }

  async kill() {
    this.ws?.close();
    this.proc.kill('SIGKILL');
    await this.exited;
  }

  async alive(ms = 1500) {
    return Promise.race([this.exited.then(() => false), sleep(ms).then(() => true)]);
  }
}
