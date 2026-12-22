// Sand inside a painted glass. The amount comes from the clock (progress 0 to 1); only the falling grains are decoration.
// It never stops while he waits. The browser pauses it in a hidden tab, and the page catches up when he comes back.
// `rest` is how far above the sand the stream ends, for a truck that stands on it.
class Sand {
  constructor(canvas, glass, { maxLevel = null, flat = 1, rest = 0, onMove = null, still = false } = {}) {
    Object.assign(this, { canvas, g: glass, flat, rest, onMove, still, ctx: canvas.getContext('2d') });
    const sq = y => this.half(y) ** 2;
    const { y0, y1, neck } = glass;
    this.up = [0]; for (let y = neck - 1; y >= y0; y--) this.up.push(this.up.at(-1) + sq(y));
    this.down = [0]; for (let y = y1 - 1; y > neck; y--) this.down.push(this.down.at(-1) + sq(y));
    this.total = Math.min(this.up.at(-1) * .9, maxLevel ? this.down[y1 - maxLevel] : this.down.at(-1) * .8);
    this.grains = Array.from({ length: 90 }, () => ({ a: Math.random(), b: Math.random() * 2 - 1, c: Math.random() }));
  }
  half(y) {
    const { y0, y1, half, step } = this.g, i = (Math.min(Math.max(y, y0), y1) - y0) / step, k = Math.floor(i);
    return half[Math.min(k, half.length - 1)] * (1 - i + k) + half[Math.min(k + 1, half.length - 1)] * (i - k);
  }
  static find(table, volume) { let a = 0, b = table.length - 1; while (a < b) { const m = (a + b) >> 1; table[m] < volume ? a = m + 1 : b = m; } return a; }
  levels(p) {
    return { top: this.g.neck - Sand.find(this.up, this.total * (1 - p)), bottom: this.g.y1 - Sand.find(this.down, this.total * p) };
  }
  size() {
    const r = this.canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(r.width * d); this.canvas.height = Math.round(r.height * d);
    this.k = this.canvas.width / this.g.w;
    if (this.pattern) return; // The same grains at every size, so the sand does not shimmer while the glass grows.
    const n = document.createElement('canvas'); n.width = n.height = 240; const c = n.getContext('2d');
    c.fillStyle = '#F3AE3D'; c.fillRect(0, 0, 240, 240);
    for (let i = 0; i < 9000; i++) {
      c.fillStyle = ['#FFD584', '#E0922A', '#FFC35C', '#CF7F22', '#FFE2A6'][i % 5]; c.globalAlpha = .35 + Math.random() * .5;
      const s = .7 + Math.random() * 1.1 * d; c.fillRect(Math.random() * 240, Math.random() * 240, s, s);
    }
    this.pattern = this.ctx.createPattern(n, 'repeat');
  }
  body(points) {
    const { ctx: c, g, k } = this; c.save(); c.beginPath(); points.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * k, y * k)); c.closePath(); c.clip();
    c.fillStyle = this.pattern; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const w = Math.max(...g.half), s = c.createLinearGradient((g.cx - w) * k, 0, (g.cx + w) * k, 0);
    [[0, 'rgba(120,52,0,.42)'], [.2, 'rgba(150,70,0,.12)'], [.36, 'rgba(255,240,200,.26)'], [.6, 'rgba(255,220,150,0)'], [1, 'rgba(120,52,0,.46)']].forEach(([o, v]) => s.addColorStop(o, v));
    c.fillStyle = s; c.fillRect(0, 0, this.canvas.width, this.canvas.height); c.restore();
  }
  side(from, to, sign) { const out = []; for (let y = from; to > from ? y < to : y > to; y += to > from ? 4 : -4) out.push([this.g.cx + sign * this.half(y), y]); out.push([this.g.cx + sign * this.half(to), to]); return out; }
  draw(p, t) {
    const { ctx: c, g, k } = this, { top, bottom } = this.levels(p), cx = g.cx, { rest } = this, flowing = p > 0 && p < 1 && !this.still && !this.calm;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const grain = (x, y, s, v = '#F6B348') => { c.fillStyle = v; c.beginPath(); c.arc(x * k, y * k, s * k, 0, 7); c.fill(); };
    if (p < 1) {                                                   // upper sand, dipping towards the neck
      const dip = Math.min(this.half(top) * .26, (g.neck - top) * .6), y = top - dip * .3, a = this.half(y);
      const nw = this.half(g.neck), nh = nw * 1.5;
      this.body([...this.side(y, g.neck, 1), [cx + nw * .45, g.neck + nh * .5], [cx + 5, g.neck + nh], [cx - 5, g.neck + nh], [cx - nw * .45, g.neck + nh * .5], ...this.side(g.neck, y, -1), [cx - a * .5, y + dip * .22], [cx, y + dip], [cx + a * .5, y + dip * .22]]);
      if (flowing) this.grains.slice(0, 26).forEach(q => { const u = (q.a + t / (5200 + q.c * 3000)) % 1, r = (1 - u) * a * .92 * Math.sign(q.b); grain(cx + r, y + dip * (1 - (Math.abs(r) / a) ** .8) - 2, 2.6 + q.c * 1.6, q.c > .5 ? '#FFDB93' : '#D98A26'); });
    }
    const a = this.half(bottom), cone = p > 0 ? this.flat * Math.min(a * .3, (g.y1 - bottom) * .7 + 6) : 0, peak = bottom - cone * .62, foot = Math.min(bottom + cone * .3, g.y1);
    const land = peak - rest;
    if (flowing) {
      const w = Math.min(this.half(g.neck) * .34, 10), s = c.createLinearGradient(0, g.neck * k, 0, land * k);
      s.addColorStop(0, 'rgba(240,166,50,.95)'); s.addColorStop(1, 'rgba(240,166,50,.55)'); c.fillStyle = s;
      c.fillRect((cx - w / 2) * k, g.neck * k, w * k, Math.max(0, land - g.neck) * k);
      this.grains.forEach(q => { const u = (q.a + t / 1150) % 1, y = g.neck + (land - g.neck) * u ** 1.7; grain(cx + q.b * (w * .5 + u * w * .55), y, 1.7 + q.c * 2, q.c > .55 ? '#FFD98C' : '#DB8B25'); });
    }
    if (p > 0) {
      const b = this.half(foot);
      this.body([[cx - b, foot], [cx - b * .42, peak + cone * .34], [cx, peak], [cx + b * .42, peak + cone * .34], ...this.side(foot, g.y1, 1), ...this.side(g.y1, foot, -1)]);
      if (flowing && !rest) {
        this.grains.slice(26, 50).forEach(q => { const u = (q.a + t / (3600 + q.c * 2400)) % 1; grain(cx + Math.sign(q.b) * b * .9 * u, peak + cone * .9 * u ** .8 - 1, 2.4 + q.c * 1.5, q.c > .5 ? '#FFE0A0' : '#D98A26'); });
        this.grains.slice(50, 66).forEach(q => { const u = (q.a + t / 700) % 1; grain(cx + q.b * 46 * u, peak - (90 * u - 105 * u * u) * (.4 + q.c * .5), 2 + q.c * 1.4, '#FFCF78'); });
      }
    }
    return { bottom, peak, foot };
  }
  start(progress) {
    this.size();
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.show(progress(performance.now()), performance.now()); // At once, even where frames are slow to come.
    let last = 0;
    const tick = now => {
      if (this.stopped) return;
      if (now - last > (this.calm ? 1000 : 38)) {
        last = now;
        this.show(progress(now), now);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  show(p, now) {
    this.last = p;
    const info = this.draw(p, now);
    this.onMove?.(p, info);
  }
  // A new window size is drawn at once, not at the next tick.
  resize() { this.size(); if (this.last !== undefined) this.show(this.last, performance.now()); }
  stop() { this.stopped = true; }
}
globalThis.Sand = Sand;

// Three pictures take turns, one a day. A day starts when he wakes up, so the picture never changes in the night.
globalThis.sceneOfDay = (now, wake = '07:00') => {
  const [h, m] = wake.split(':').map(Number);
  const d = new Date(now - (h * 60 + m) * 60000);
  return ['toys', 'book', 'glass'][Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) % 3];
};
