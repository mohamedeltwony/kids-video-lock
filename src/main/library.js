// Finds the videos in the folders the parent chose and serves them by id. The page only ever sees ids the
// main process handed out, never paths, so it cannot ask for any other file on the computer.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';

// Containers Chromium plays. A file can still fail (for example an unusual codec inside an MKV); the player
// reports that and the file moves to the parent's list.
export const PLAYABLE = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm' };
export const OLD = ['.avi', '.wmv', '.flv', '.mpg', '.mpeg', '.3gp', '.ts', '.m2ts', '.vob', '.divx'];
const MAX_DEPTH = 6;
const MAX_FILES = 3000;

const ext = path => extname(path).toLowerCase();
export const isPlayable = path => Object.hasOwn(PLAYABLE, ext(path));
export const isOld = path => OLD.includes(ext(path));

export function idFor(path) {
  const key = process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
  return createHash('sha256').update(key).digest('hex').slice(0, 20);
}

export async function scan(folders, { maxDepth = MAX_DEPTH, maxFiles = MAX_FILES } = {}) {
  const videos = [];
  const old = [];
  const seen = new Set();

  async function walk(dir, depth) {
    if (depth > maxDepth || videos.length + old.length >= maxFiles) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.startsWith('$') || entry.isSymbolicLink()) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(path, depth + 1);
      } else if (entry.isFile() && videos.length + old.length < maxFiles) {
        const id = idFor(path);
        if (seen.has(id)) continue;
        seen.add(id);
        if (isPlayable(path)) videos.push({ id, path, name: basename(path, extname(path)) });
        else if (isOld(path)) old.push({ id, path, name: basename(path) });
      }
    }
  }

  for (const folder of folders) await walk(resolve(folder), 0);
  return { videos, old };
}

// Only ids handed out here can be served.
export class Library {
  constructor() { this.paths = new Map(); }
  add(path) {
    const id = idFor(path);
    this.paths.set(id, resolve(path));
    return id;
  }
  get(id) { return typeof id === 'string' ? this.paths.get(id) ?? null : null; }
}

// Parses a single "bytes=a-b" range. Returns null for no range, 'invalid' for one that cannot be served.
export function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === '' && match[2] === '')) return 'invalid';
  let start;
  let end;
  if (match[1] === '') {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}

export async function videoResponse(path, rangeHeader) {
  let size;
  try {
    const info = await stat(path);
    if (!info.isFile()) return new Response(null, { status: 404 });
    size = info.size;
  } catch {
    return new Response(null, { status: 404 });
  }
  const type = PLAYABLE[ext(path)] ?? 'application/octet-stream';
  const range = parseRange(rangeHeader, size);
  if (range === 'invalid') {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const body = size ? Readable.toWeb(createReadStream(path, { start, end })) : null;
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1) };
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  return new Response(body, { status: range ? 206 : 200, headers });
}
