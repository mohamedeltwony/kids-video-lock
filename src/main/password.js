// Parent password: PBKDF2-SHA256 with the same parameters and wrong-try delay as the YouTube lock extension.
import { pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(pbkdf2);

export const PBKDF2_ITERATIONS = 200000;
export const MIN_PASSWORD = 4;
export const MAX_PASSWORD = 256;
export const FREE_ATTEMPTS = 5;
// A child pressing keys for days must not lock the parent out for hours: the wait stops growing at 15 minutes.
export const MAX_DELAY = 15 * 60000;
const NO_ATTEMPTS = { count: 0, until: 0 };

export function isAcceptable(password) {
  return typeof password === 'string' && password.length >= MIN_PASSWORD && password.length <= MAX_PASSWORD;
}

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const bits = await derive(password, Buffer.from(salt, 'hex'), PBKDF2_ITERATIONS, 32, 'sha256');
  return { salt, hash: bits.toString('hex') };
}

async function matches(password, stored) {
  if (typeof password !== 'string' || password.length > MAX_PASSWORD) return false;
  const { hash } = await hashPassword(password, stored.salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(stored.hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function delayAfter(count) {
  if (count < FREE_ATTEMPTS) return 0;
  return Math.min(MAX_DELAY, 30000 * 2 ** Math.min(count - FREE_ATTEMPTS, 20));
}

// Reads and records attempts through the store, so a restart does not reset the delay. Checks run one at a time,
// so two at once cannot both slip past the wait.
let queue = Promise.resolve();
export function checkPassword(store, password, now = Date.now()) {
  const run = queue.catch(() => {}).then(() => check(store, password, now));
  queue = run;
  return run;
}

async function check(store, password, now) {
  const { password: stored, attempts = NO_ATTEMPTS } = await store.read();
  if (!stored?.salt || !stored?.hash) return { ok: false, error: 'no-password' };
  if (attempts.until > now) return { ok: false, retryIn: attempts.until - now };
  if (await matches(password, stored)) {
    await store.write({ attempts: NO_ATTEMPTS });
    return { ok: true };
  }
  const count = (attempts.count || 0) + 1;
  const delay = delayAfter(count);
  await store.write({ attempts: { count, until: delay ? now + delay : 0 } });
  return { ok: false, retryIn: delay };
}

export async function storePassword(store, password) {
  await store.write({ password: await hashPassword(password), attempts: NO_ATTEMPTS });
}
