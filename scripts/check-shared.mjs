#!/usr/bin/env node
// src/shared/ holds files copied unchanged from the YouTube lock extension. This check fails if they were edited
// here, and, when the extension sits next to this folder, if the extension has moved on since the copy.
// Run with --record after a deliberate re-copy.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE = resolve(ROOT, 'src/shared/SOURCE.json');
const EXTENSION = resolve(ROOT, '../youtube-lock/extension');
const FILES = ['schedule.js', 'draw.js', 'lock.css', 'fonts/baloo-arabic.woff2', 'fonts/baloo-latin.woff2', 'fonts/OFL.txt'];

const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');

if (process.argv.includes('--record')) {
  const files = Object.fromEntries(FILES.map(f => [f, hash(resolve(ROOT, 'src/shared', f))]));
  const prior = existsSync(SOURCE) ? JSON.parse(readFileSync(SOURCE, 'utf8')) : {};
  writeFileSync(SOURCE, `${JSON.stringify({ ...prior, files }, null, 2)}\n`);
  console.log('recorded', SOURCE);
  process.exit(0);
}

const { repo, commit, files } = JSON.parse(readFileSync(SOURCE, 'utf8'));
let bad = 0;
for (const f of FILES) {
  if (hash(resolve(ROOT, 'src/shared', f)) !== files[f]) {
    console.error(`src/shared/${f} was edited. Shared files stay identical to ${repo}@${commit.slice(0, 7)}.`);
    bad++;
  }
  const upstream = resolve(EXTENSION, f);
  if (existsSync(upstream) && hash(upstream) !== files[f]) {
    console.error(`The extension's ${f} changed since the copy. Re-copy it, run --record, and re-test.`);
    bad++;
  }
}
if (bad) process.exit(1);
console.log(`shared files match ${repo}@${commit.slice(0, 7)}${existsSync(EXTENSION) ? ' and the extension next door' : ''}`);
