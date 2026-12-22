// The three pictures. Each one is art plus three functions: layout() fits it to the window, move(p) puts the truck at p (0 to 1),
// and way(a, b) says how many pixels it drives between two places.
const mix = (a, b, t) => a + (b - a) * t;
const img = (name, cls = '') => `<img class="${cls}" src="art/${name}.webp" alt="">`;
const glassHtml = (name, extra = '') => `${img(name)}<canvas></canvas>${extra}${img(`${name.replace('_sleep', '')}_shine`)}`;
const px = (el, box) => { for (const [k, v] of Object.entries(box)) el.style[k] = typeof v === 'number' ? `${v}px` : v; };
// The loop shows only through soft windows around the plants, clouds or sunlight. The ground is always the still painting.
const loop = name => `<video class="live" style="mask-image:url(art/${name}_moves.webp)" src="art/${name}_live.mp4" muted loop autoplay playsinline disablepictureinpicture tabindex="-1"></video>`;

const COPY_WIDE = (w, h, extra = {}) => ({ top: h * .09, right: Math.max(20, w * .06), left: 'auto', textAlign: 'right', ...extra });
const COPY_NARROW = { top: 62, right: 20, left: 20, textAlign: 'center', maxWidth: 'none' };

// ---- A toy truck carries the hourglass along the road to its garage.
function toys(root, { night, stops, motion }) {
  root.innerHTML = `${img(night ? 'a_plate_night' : 'a_plate', 'plate')}${motion && !night ? loop('a_plate') : ''}
    ${img('icon_goal', 'stop goal')}${stops.map(s => img(`icon_${s.icon}`, 'stop')).join('')}
    <div class="rig"><div class="glass${night ? '' : ' wobble'}">${glassHtml(night ? 'a_rig_sleep' : 'a_rig')}</div></div>`;
  const g = GLASS.a_rig;
  const rig = root.querySelector('.rig');
  const marks = [...root.querySelectorAll('.stop:not(.goal)')];
  let start; let end;
  return {
    glass: g,
    layout(w, h, ui) {
      const ground = Math.max(h, w * .5625);
      const narrow = w < 760 || w / h < 1.05;
      // Near-square windows leave little road, so the truck is smaller there and the stops keep their distance.
      const squarish = !narrow && w / h < 1.4;
      const height = Math.min(h * (narrow ? .5 : .62), w * (narrow ? .46 : squarish ? .44 : .62));
      const width = height * g.w / g.h;
      const icon = Math.min(height * .3, 150);
      start = w - width - w * .02;
      end = Math.min(w * .2, icon * 1.9);
      px(rig, { width, height, bottom: ground * .072 });
      px(root.querySelector('.goal'), { width: icon * 1.5, bottom: ground * .158, left: Math.max(icon * .82, end - icon * .63) });
      marks.forEach((el, i) => px(el, {
        width: icon * (narrow || squarish ? .6 : .78), bottom: ground * .012, zIndex: '4',
        left: mix(start, end, stops[i].at) + icon * .23,
      }));
      px(ui.copy, narrow ? COPY_NARROW : COPY_WIDE(w, h, { top: Math.max(56, h * .075), maxWidth: 'none' }));
      ui.type(narrow ? Math.min(w * .1, h * .066, 58) : Math.min(w * .054, h * .09, 84));
      if (ui.go) {
        const size = narrow ? Math.min(w * .4, h * .24) : Math.min(h * .3, 300);
        px(ui.go, narrow ? { width: size, left: (w - size) / 2, right: 'auto', top: Math.max(150, h * .2) } : { width: size, left: w * .64, right: 'auto', top: h * .3 });
      }
    },
    way: (a, b) => (b - a) * (start - end),
    move(p) { rig.style.left = `${mix(start, end, p)}px`; },
  };
}

// ---- A picture book: the truck drives past the lunch table and the house with the bed, to the garage.
// Road centre line from start to garage, as fractions of each painting; size is the truck's width near and far. `places` are the
// road points beside the lunch table and in front of the house, `tree` is the lunch tree that stands before the road.
const BOOK = {
  plate: { ratio: 1.7778, tree: [.652, .562, .800, .772], size: [.132, .06], places: { lunch: 7, nap: 9 }, road: [[.80, .90], [.845, .86], [.88, .79], [.874, .70], [.835, .645], [.76, .635], [.68, .665], [.60, .70], [.50, .76], [.40, .805], [.28, .82], [.18, .785], [.14, .71], [.175, .625], [.26, .565], [.325, .51], [.36, .455], [.335, .405], [.26, .37], [.17, .345]] },
  phone: { ratio: .5625, tree: [.552, .687, .795, .812], size: [.23, .13], places: { lunch: 5, nap: 7 }, road: [[.76, .885], [.85, .835], [.90, .78], [.86, .735], [.76, .722], [.60, .735], [.45, .765], [.30, .775], [.15, .745], [.11, .69], [.16, .63], [.28, .60], [.50, .575], [.72, .545], [.82, .51], [.78, .475], [.62, .452], [.43, .437], [.29, .425]] },
  square: { ratio: 1, tree: [.652, .648, .796, .812], size: [.16, .08], places: { lunch: 6, nap: 8 }, road: [[.80, .90], [.87, .83], [.885, .76], [.84, .71], [.76, .70], [.68, .725], [.58, .765], [.48, .81], [.38, .85], [.27, .865], [.17, .835], [.13, .76], [.175, .70], [.26, .65], [.32, .61], [.36, .565], [.34, .525], [.27, .49], [.19, .468]] },
};

// How far along the road the truck is, so that it reaches the table at lunch time and the house at nap or sleep time.
export function roadShare(p, stops, places) {
  const points = [[0, 0], ...stops.map(s => [s.at, places[s.icon]]).filter(([, y]) => y), [1, 1]]
    .filter(([x, y], i, all) => i === 0 || (x > all[i - 1][0] && y > all[i - 1][1]));
  const i = Math.max(1, points.findIndex(([x]) => p <= x));
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
  return mix(y0, y1, (p - x0) / (x1 - x0));
}

function book(root, { night, stops, motion }) {
  const g = GLASS.b_glass;
  root.innerHTML = `<div class="world"><img class="fill painting" alt=""><div class="truck"><div class="turn">${img(night ? 'b_truck_sleep' : 'b_truck', night ? '' : 'bump')}</div></div><img class="fill tree" alt=""></div>
    <div class="glass standing">${glassHtml('b_glass')}</div>`;
  const [world, painting, tree, truck, turn, glass] = ['.world', '.painting', '.tree', '.truck', '.turn', '.glass'].map(s => root.querySelector(s));
  let kind; let W; let H; let along; let places;
  return {
    glass: g,
    layout(w, h, ui) {
      const next = w / h < .8 ? 'phone' : w / h < 1.45 ? 'square' : 'plate';
      const { ratio, road } = BOOK[next];
      H = next === 'phone' ? Math.max(h, Math.min(w / ratio, h * 1.12)) : Math.max(w / ratio, h);
      W = next === 'phone' ? Math.max(w, Math.min(H * ratio, w * 1.07)) : H * ratio;
      px(world, { width: W, height: H, left: (w - W) * (next === 'plate' ? .45 : .5), bottom: 0 });
      if (next !== kind) {
        kind = next;
        const name = `b_${kind}${night ? '_night' : ''}`;
        painting.src = `art/${name}.webp`;
        tree.src = `art/${name}_tree.webp`;
        world.querySelector('.live')?.remove();
        if (motion && !night && kind !== 'phone') painting.insertAdjacentHTML('afterend', loop(`b_${kind}`));
      }
      along = [0];
      for (let i = 1; i < road.length; i++) along.push(along[i - 1] + Math.hypot((road[i][0] - road[i - 1][0]) * W, (road[i][1] - road[i - 1][1]) * H));
      const share = Object.fromEntries(Object.entries(BOOK[kind].places).map(([name, i]) => [name, along[i] / along.at(-1)]));
      places = { ...share, sleep: share.nap };
      const place = (height, box) => px(glass, { height, width: height * g.w / g.h, ...box });
      if (kind === 'phone') {
        px(ui.copy, { ...COPY_NARROW, top: 58 });
        ui.type(Math.min(w * .09, 60));
        const top = Math.max(h * .172, ui.copy.offsetTop + ui.copy.offsetHeight + 4);
        const clear = h - H * .525 - W * .09 - top; // Above the upper bend, so the glass never covers the truck there.
        place(Math.min(h * .27, Math.max(h * .16, clear)), { right: w * .07, top });
        if (ui.go) { const size = Math.min(w * .42, 260); px(ui.go, { width: size, left: (w - size) / 2, right: 'auto', top: h * .5 }); }
      } else if (kind === 'square') {
        place(Math.min(h * .36, h - H * .3 - W * .1 - h * .19), { right: w * .13, top: h * .19 });
        px(ui.copy, { top: h * .045, right: w * .055, left: 'auto', textAlign: 'right', maxWidth: 'none' });
        ui.type(Math.min(w * .06, h * .07, 76));
        if (ui.go) px(ui.go, { width: h * .23, left: w * .4, right: 'auto', top: h * .24 });
      } else {
        place(h * .5, { right: w * .375, top: h * .045 });
        px(ui.copy, { top: h * .085, right: w * .055, left: 'auto', textAlign: 'right', maxWidth: w * .32 });
        ui.type(Math.min(w * .046, h * .088));
        if (ui.go) px(ui.go, { width: h * .27, right: w * .12, left: 'auto', top: h * .37 });
      }
    },
    way: (a, b) => (roadShare(b, stops, places) - roadShare(a, stops, places)) * along.at(-1),
    move(p) {
      const { road, size, tree: [x0, y0, x1, y1] } = BOOK[kind];
      const d = roadShare(p, stops, places) * along.at(-1);
      let i = 1;
      while (i < along.length - 1 && along[i] < d) i++;
      const u = (d - along[i - 1]) / (along[i] - along[i - 1]);
      const [a, b] = [road[i - 1], road[i]];
      const x = mix(a[0], b[0], u); const y = mix(a[1], b[1], u);
      const share = mix(size[1], size[0], (y - road.at(-1)[1]) / (road[0][1] - road.at(-1)[1]));
      const width = share * W;
      px(truck, { width, left: x * W - width / 2, top: y * H - width * .6 });
      if (Math.abs(b[0] - a[0]) > .012) turn.style.transform = `scaleX(${b[0] > a[0] ? -1 : 1})`;
      // The leaves thin out while he drives behind them, so the truck is never lost.
      const behind = x + share / 2 > x0 && x - share / 2 < x1 && y > y0 && y < y1 + .02;
      tree.style.opacity = behind ? .35 : 1;
    },
  };
}

// ---- A giant hourglass on the play table, with the truck standing on the sand and rising with it.
const CAR = { width: 400, height: 267 };
function glassTable(root, { night, stops, motion }) {
  const g = GLASS.c_glass;
  root.innerHTML = `${img(night ? 'c_plate_night' : 'c_plate', 'plate')}${motion && !night ? loop('c_plate') : ''}
    <div class="glass table">${glassHtml('c_glass', img(night ? 'c_truck_sleep' : 'c_truck', 'car'))}</div>
    <div class="groove"><i></i>${stops.map(s => img(`icon_${s.icon}`)).join('')}${img('icon_goal')}</div>`;
  const [glass, groove, sand, car] = ['.glass', '.groove', '.groove i', '.car'].map(s => root.querySelector(s));
  const marks = [...groove.querySelectorAll('img')];
  let k;
  return {
    glass: g,
    sand: { maxLevel: 1300, flat: .28, rest: CAR.height * .5 },
    layout(w, h, ui) {
      const ground = Math.max(h, w * .5625);
      const wide = w > 760 && w / h > 1.05;
      const height = wide ? h * .84 : Math.min(h * .55, w * 1.35);
      const width = height * g.w / g.h;
      k = width / g.w;
      px(glass, { width, height, left: wide ? w * .15 : (w - width) / 2, bottom: wide ? ground * .075 : h * .17 });
      const icon = wide ? Math.min(110, h * .13, w * .068) : Math.min(54, h * .08);
      px(groove, wide ? { right: w * .1, width: Math.min(w * .4, w * .75 - width - icon * 1.05), bottom: ground * .062 } : { right: 34, width: w - 68, bottom: 34 });
      marks.forEach((el, i) => {
        const goal = i === marks.length - 1;
        px(el, { width: icon * (goal ? 1.25 : 1), right: `${goal ? (wide ? 97 : 96) : stops[i].at * 100}%` });
      });
      px(ui.copy, wide ? COPY_WIDE(w, h, { top: h * .13, maxWidth: w * .79 - width - 24 }) : COPY_NARROW);
      ui.type(wide ? Math.min(w * .052, h * .09) : Math.min(w * .1, h * .06, 58));
      if (ui.go) {
        const size = wide ? h * .3 : Math.min(width * .78, 200);
        px(ui.go, wide ? { width: size, right: w * .2, left: 'auto', top: h * .42 } : { width: size, left: (w - size) / 2, right: 'auto', top: h * .83 - height * .86 });
      }
    },
    way: (a, b) => (b - a) * groove.offsetWidth,
    move(p, info, sandP) { // Here the truck stands on the sand, so it rises with it, asleep or not.
      sand.style.width = `calc(${sandP * 100}% - 8px)`;
      if (info) px(car, { width: CAR.width * k, left: (g.cx - CAR.width * .69) * k, top: (info.peak - CAR.height + 26) * k });
    },
  };
}

export const SCENES = { toys, book, glass: glassTable };
