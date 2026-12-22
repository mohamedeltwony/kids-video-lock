// Where the sand and the truck are. They are two things: at night the truck sleeps at its stop while the sand runs on.
// No page code here, so it can be tested with plain numbers.

export function parked(p, night, stops) {
  const bed = stops.find(s => s.icon === 'sleep');
  return night && bed ? Math.min(p, bed.at) : p;
}

// What he should see on coming back: both start where he left them and move forward to the real place, never backward.
export function comingBack(seen, real) {
  if (!seen) return null;
  const from = { sand: Math.min(seen.sand, real.sand), truck: Math.min(seen.truck, real.truck) };
  return real.sand - from.sand > .004 || real.truck - from.truck > .004 ? from : null;
}

export function between(from, real, u) {
  const eased = u < .5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2;
  return { sand: from.sand + (real.sand - from.sand) * eased, truck: from.truck + (real.truck - from.truck) * eased };
}
