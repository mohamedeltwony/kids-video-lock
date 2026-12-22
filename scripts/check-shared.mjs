#!/usr/bin/env node
// src/shared/ holds files copied unchanged from the YouTube lock extension (code, fonts and the painted art). This check fails if they were edited
// here, and, when the extension's repository sits next to this folder, if its last commit has moved on since the copy.
// It reads the extension's committed files through git, so work in progress there does not fail this check.
// Run with --record after a deliberate re-copy.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE = resolve(ROOT, 'src/shared/SOURCE.json');
const REPO = resolve(ROOT, '../youtube-lock');
const committed = path => {
  try {
    return execFileSync('git', ['-C', REPO, 'show', `HEAD:extension/${path}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
  } catch {
    return null;
  }
};
const committedArt = () => {
  try {
    return execFileSync('git', ['-C', REPO, 'ls-tree', '--name-only', 'HEAD', 'extension/art/'], { encoding: 'utf8' })
      .split('\n').filter(Boolean).map(f => f.replace('extension/art/', ''));
  } catch {
    return null;
  }
};
const ART = readdirSync(resolve(ROOT, 'src/shared/art')).filter(f => !f.startsWith('.')).sort().map(f => `art/${f}`);
const FILES = ['schedule.js', 'lock.css', 'glass.js', 'sand.js', 'scenes.js', 'journey.js',
  'fonts/baloo-arabic.woff2', 'fonts/baloo-latin.woff2', 'fonts/OFL.txt', ...ART];

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = path => digest(readFileSync(path));

if (process.argv.includes('--record')) {
  const files = Object.fromEntries(FILES.map(f => [f, hash(resolve(ROOT, 'src/shared', f))]));
  const prior = existsSync(SOURCE) ? JSON.parse(readFileSync(SOURCE, 'utf8')) : {};
  writeFileSync(SOURCE, `${JSON.stringify({ ...prior, files }, null, 2)}\n`);
  console.log('recorded', SOURCE);
  process.exit(0);
}

const { repo, commit, files } = JSON.parse(readFileSync(SOURCE, 'utf8'));
let bad = 0;
for (const f of Object.keys(files)) {
  if (!FILES.includes(f)) { console.error(`src/shared/${f} is recorded but missing.`); bad++; }
}
const upstreamArt = committedArt();
for (const f of upstreamArt ?? []) {
  if (!ART.includes(`art/${f}`)) { console.error(`The extension has art/${f}, the player does not. Re-copy art/.`); bad++; }
}
for (const f of FILES) {
  if (hash(resolve(ROOT, 'src/shared', f)) !== files[f]) {
    console.error(`src/shared/${f} was edited. Shared files stay identical to ${repo}@${commit.slice(0, 7)}.`);
    bad++;
  }
  const upstream = committed(f);
  if (upstream && digest(upstream) !== files[f]) {
    console.error(`The extension's ${f} changed since the copy. Re-copy it, run --record, and re-test.`);
    bad++;
  }
}
if (bad) process.exit(1);
console.log(`shared files match ${repo}@${commit.slice(0, 7)}${upstreamArt ? ' and the extension\'s last commit next door' : ''}`);
