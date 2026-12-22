// Daily allowance (Mohamed, 2026-11-12): videos play whenever the child opens the player, up to N minutes of actual
// playing a day, never between bedtime and wake time. Pure time logic, so it can be tested with a fixed clock.
// The returned status uses the lock page's state names, so the approved screens work unchanged:
//   session  = minutes left and daytime (the play button / the picker)
//   finished = the allowance just ran out (ten minutes of the "finished" scene)
//   wait     = used up, waiting through the evening for tomorrow ("after we sleep and wake up")
//   night    = bedtime to wake time

export const DEFAULT_ALLOWANCE = { minutes: 30, lunch: '13:00', nap: '15:00', bedtime: '20:00', wake: '07:00' };
export const OFFICIAL_DAILY_MAX = 60;
const FINISHED_MS = 10 * 60 * 1000;

const minutesIn = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

function at(day, hhmm, offsetDays = 0) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offsetDays, h, m, 0, 0).getTime();
}

export const dayKey = t => new Date(t).toDateString();

export function isNight(s, now) {
  const d = new Date(now);
  return now >= at(d, s.bedtime) || now < at(d, s.wake);
}

function nextWake(s, now) {
  const d = new Date(now);
  const today = at(d, s.wake);
  return now < today ? today : at(d, s.wake, 1);
}

function lastBedtime(s, now) {
  const d = new Date(now);
  const today = at(d, s.bedtime);
  return now >= today ? today : at(d, s.bedtime, -1);
}

function stopsBetween(s, from, to) {
  const span = to - from;
  const stops = [];
  if (span <= 0) return stops;
  for (const offset of [-1, 0, 1, 2]) {
    for (const [icon, time] of [['lunch', s.lunch], ['nap', s.nap], ['sleep', s.bedtime]]) {
      const t = at(new Date(from), time, offset);
      if (t > from && t < to) stops.push({ icon, at: (t - from) / span });
    }
  }
  return stops.sort((a, b) => a.at - b.at);
}

const clamp = v => Math.min(1, Math.max(0, v));

// usedMs: actual playing time today. doneAt: when today's allowance ran out (ms), if it did.
export function getAllowanceStatus(s, { usedMs = 0, doneAt = null } = {}, now = Date.now()) {
  const allowanceMs = s.minutes * 60000;
  const wake = nextWake(s, now);
  const bed = at(new Date(now), s.bedtime);
  const base = { allowanceMs, usedMs: Math.min(usedMs, allowanceMs), nextStart: wake };

  if (isNight(s, now)) {
    const lastBed = lastBedtime(s, now);
    // The night road is the rest of the day's road: from when the allowance ran out that day (as the waiting page
    // showed it) or else from that morning's wake time, to tomorrow's wake. Bedtime is then a stop on it, where the
    // truck sleeps while the sand runs on (journey.js parked()).
    const morning = at(new Date(lastBed), s.wake);
    const start = doneAt && doneAt < lastBed && doneAt >= morning ? doneAt : morning;
    return { ...base, state: 'night', overnight: true, progress: clamp((now - start) / (wake - start)),
      stops: stopsBetween(s, start, wake), nextChange: wake };
  }

  const left = allowanceMs - usedMs;
  if (left > 0) {
    return { ...base, state: 'session', progress: 1, stops: [], sessionProgress: clamp(usedMs / allowanceMs),
      minutesLeft: left / 60000, nextChange: bed };
  }

  const ranOutToday = doneAt && dayKey(doneAt) === dayKey(now) && doneAt <= now;
  const since = ranOutToday ? doneAt : now;
  const finished = ranOutToday && now - doneAt < FINISHED_MS;
  return { ...base, state: finished ? 'finished' : 'wait', overnight: true, sleepAhead: true,
    progress: clamp((now - since) / (wake - since)), stops: stopsBetween(s, since, wake),
    nextChange: Math.min(finished ? doneAt + FINISHED_MS : Infinity, bed) };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateAllowance(s) {
  const errors = [];
  if (!Number.isInteger(s?.minutes) || s.minutes < 1 || s.minutes > 120) errors.push('الدقايق لازم تكون من 1 لـ 120.');
  for (const key of ['lunch', 'nap', 'bedtime', 'wake']) {
    if (!TIME.test(s?.[key] ?? '')) errors.push('أحد المواعيد مش مظبوط.');
  }
  if (!errors.length && minutesIn(s.wake) >= minutesIn(s.bedtime)) errors.push('ميعاد الصحيان لازم يكون قبل ميعاد النوم.');
  return errors;
}
