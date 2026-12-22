import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ALLOWANCE as S, getAllowanceStatus, isNight, validateAllowance } from '../src/main/allowance.js';

const t = (h, m = 0, day = 16) => new Date(2026, 10, day, h, m, 0, 0).getTime();
const MIN = 60000;
const status = (usedMs, now, doneAt = null, s = S) => getAllowanceStatus(s, { usedMs, doneAt }, now);

test('default is 30 minutes, 20:00 to 07:00 locked', () => {
  assert.equal(S.minutes, 30);
  assert.equal(isNight(S, t(19, 59)), false);
  assert.equal(isNight(S, t(20, 0)), true);
  assert.equal(isNight(S, t(0, 0)), true);
  assert.equal(isNight(S, t(6, 59)), true);
  assert.equal(isNight(S, t(7, 0)), false);
});

test('any time of day with minutes left is open', () => {
  for (const h of [7, 9, 12, 16, 19]) assert.equal(status(0, t(h, 30)).state, 'session', String(h));
  const s = status(10 * MIN, t(11));
  assert.equal(s.minutesLeft, 20);
  assert.ok(Math.abs(s.sessionProgress - 1 / 3) < 1e-9);
  assert.equal(s.nextChange, t(20));
});

test('night is locked even with the whole allowance left', () => {
  assert.equal(status(0, t(20, 0)).state, 'night');
  assert.equal(status(0, t(6, 0)).state, 'night');
  assert.equal(status(0, t(6, 0)).nextChange, t(7, 0));
});

test('when the allowance runs out: ten minutes finished, then waiting for tomorrow', () => {
  const doneAt = t(11, 0);
  assert.equal(status(30 * MIN, t(11, 0), doneAt).state, 'finished');
  assert.equal(status(30 * MIN, t(11, 9), doneAt).state, 'finished');
  const wait = status(30 * MIN, t(11, 10), doneAt);
  assert.equal(wait.state, 'wait');
  assert.equal(wait.sleepAhead, true);
  assert.equal(wait.nextStart, t(7, 0, 17));
  assert.deepEqual(wait.stops.map(x => x.icon), ['lunch', 'nap', 'sleep']);
  assert.equal(status(30 * MIN, t(11, 5), doneAt).nextChange, t(11, 10));
  assert.equal(wait.nextChange, t(20));
});

test('used up with no recorded moment (for example a damaged usage file) waits, never opens', () => {
  const s = status(30 * MIN, t(12));
  assert.equal(s.state, 'wait');
  assert.equal(status(Infinity, t(12)).state, 'wait');
});

test('a night without a run-out starts its road at that morning, with bedtime as a stop', () => {
  const s = status(0, t(21, 0));
  assert.equal(s.state, 'night');
  const sleep = s.stops.find(x => x.icon === 'sleep');
  assert.ok(sleep, 'bedtime is a stop');
  // 07:00 → 20:00 of 07:00 → 07:00 next day = 13/24.
  assert.ok(Math.abs(sleep.at - 13 / 24) < 1e-9, String(sleep.at));
  assert.ok(s.progress > sleep.at, 'the sand is past bedtime; the truck parks there');
  assert.deepEqual(s.stops.map(x => x.icon), ['lunch', 'nap', 'sleep']);
});

test('the night road starts where the evening wait ended, and the sand only moves forward', () => {
  const doneAt = t(17, 0);
  const before = status(30 * MIN, t(19, 59), doneAt);
  const after = status(30 * MIN, t(20, 1), doneAt);
  assert.equal(after.state, 'night');
  assert.ok(after.progress >= before.progress);
  // After midnight the day key changes; the night still runs to 07:00 from the same start.
  const late = getAllowanceStatus(S, { usedMs: 0, doneAt }, t(1, 0, 17));
  assert.equal(late.state, 'night');
  assert.ok(late.progress > after.progress);
});

test('a new day starts fresh at wake time', () => {
  assert.equal(status(0, t(7, 0, 17)).state, 'session');
});

test('progress stays within 0 and 1', () => {
  for (let h = 0; h < 24; h++) {
    for (const used of [0, 15 * MIN, 30 * MIN]) {
      const s = status(used, t(h, 17), used >= 30 * MIN ? t(h, 0) : null);
      assert.ok(s.progress >= 0 && s.progress <= 1, `${h} ${used}`);
    }
  }
});

test('settings validation', () => {
  assert.deepEqual(validateAllowance(S), []);
  assert.deepEqual(validateAllowance({ ...S, minutes: 2 }), []);
  assert.ok(validateAllowance({ ...S, minutes: 0 }).length);
  assert.ok(validateAllowance({ ...S, minutes: 121 }).length);
  assert.ok(validateAllowance({ ...S, minutes: 2.5 }).length);
  assert.ok(validateAllowance({ ...S, bedtime: '25:00' }).length);
  assert.ok(validateAllowance({ ...S, wake: '21:00' }).length);
  assert.ok(validateAllowance(null).length);
});
