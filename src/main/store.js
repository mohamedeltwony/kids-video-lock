// One small JSON file in the app's data folder. Writes go to a temporary file and are renamed into place, and
// the previous good copy is kept as .bak. If both are unreadable the player starts from defaults, which is
// locked: the schedule is the default one and there is no parent access without the password.
import { readFile, writeFile, rename, copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const FILE = 'kids-lock.json';

class Damaged extends Error {
  constructor(reason) { super(reason); this.missing = reason === 'missing'; }
}

async function parse(path) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Damaged('missing');
    throw error; // busy or denied: not the same as empty, so nothing is cached or overwritten
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Damaged('not json');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Damaged('not an object');
  return data;
}

export function createStore(dir) {
  const main = join(dir, FILE);
  const backup = `${main}.bak`;
  const temp = `${main}.tmp`;
  let cache = null;
  let queue = Promise.resolve();
  // True when a settings file existed but neither it nor its backup could be read: the caller treats today's
  // allowance as used up instead of fresh.
  let damaged = false;

  async function load() {
    let sawDamage = false;
    for (const path of [main, backup]) {
      try {
        return await parse(path);
      } catch (error) {
        if (!(error instanceof Damaged)) throw error;
        if (!error.missing) sawDamage = true;
        // Missing or damaged: try the next copy.
      }
    }
    damaged = sawDamage;
    return {};
  }

  async function read() {
    if (!cache) cache = await load();
    return structuredClone(cache);
  }

  function write(patch) {
    queue = queue.catch(() => {}).then(async () => {
      const next = { ...(await read()), ...patch };
      await mkdir(dir, { recursive: true });
      await writeFile(temp, JSON.stringify(next, null, 2));
      try {
        await parse(main);
        await copyFile(main, backup);
      } catch (error) {
        if (!(error instanceof Damaged)) throw error;
        // No good copy yet to keep as a backup.
      }
      await rename(temp, main);
      cache = next;
    });
    return queue;
  }

  return { read, write, path: main, get damaged() { return damaged; } };
}
