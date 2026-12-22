// The painted hourglass for the player's own screens (the corner while a video plays, and the picker), built the way the
// extension's overlay.js builds its corner glass: the day's painted glass, with the shared Sand drawing the sand from
// a number. Needs ../shared/glass.js and ../shared/sand.js loaded first (they set GLASS, Sand and sceneOfDay).

const ART = '../shared/art';

// The same glass the extension's corner shows that day: the book's glass on book days, otherwise the tall one.
export function glassOfDay(wake) {
  return globalThis.sceneOfDay(Date.now(), wake) === 'book' ? 'b_glass' : 'c_glass';
}

// Fills `box` with the glass; returns set(p) to move the sand (0 = all on top, 1 = all fallen).
export function paintedGlass(box, name) {
  const glass = globalThis.GLASS[name];
  const layer = 'position:absolute;inset:0;width:100%;height:100%';
  box.innerHTML = `<div class="painted-glass" style="position:relative;aspect-ratio:${glass.w}/${glass.h}">`
    + `<img alt="" src="${ART}/${name}.webp" style="${layer}"><canvas style="${layer}"></canvas>`
    + `<img alt="" src="${ART}/${name}_shine.webp" style="${layer}"></div>`;
  let progress = 0;
  const sand = new globalThis.Sand(box.querySelector('canvas'), glass);
  sand.start(() => progress);
  new ResizeObserver(() => sand.resize()).observe(box.querySelector('canvas'));
  return { set(p) { progress = Math.min(1, Math.max(0, p)); }, stop() { sand.stop(); } };
}

export const ICONS = {
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.500" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  play: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M21 13 51 32 21 51Z" fill="currentColor" stroke="currentColor" stroke-width="8" stroke-linejoin="round"/></svg>',
  pause: '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="14" y="10" width="13" height="44" rx="5" fill="currentColor"/><rect x="37" y="10" width="13" height="44" rx="5" fill="currentColor"/></svg>',
  grid: '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="6" y="6" width="23" height="23" rx="6" fill="currentColor"/><rect x="35" y="6" width="23" height="23" rx="6" fill="currentColor"/><rect x="6" y="35" width="23" height="23" rx="6" fill="currentColor"/><rect x="35" y="35" width="23" height="23" rx="6" fill="currentColor"/></svg>',
};
