#!/usr/bin/env node
// Makes small synthetic test videos with ffmpeg (no real videos are ever committed).
// Run: node scripts/make-test-media.mjs [folder]   (default tests/media)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';

const out = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../tests/media'));
mkdirSync(out, { recursive: true });

// Calm and silent on purpose: one soft colour each, no audio track, nothing that flickers.
const clip = colour => ['-f', 'lavfi', '-i', `color=c=${colour}:size=640x360:rate=25:duration=40`, '-an'];
const FILES = {
  'a-cars.mp4': [clip('0xCFE6DA'), ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']],
  'b-trucks.mkv': [clip('0xF3E3C3'), ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p']],
  'c-road.mkv': [clip('0xD6E4F2'), ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '100k']],
  'd-old.avi': [clip('0xEADCEB'), ['-c:v', 'mpeg4']],
};

for (const [name, [src, codec]] of Object.entries(FILES)) {
  const path = resolve(out, name);
  if (existsSync(path)) continue;
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...src, ...codec, path], { stdio: 'inherit' });
}
// A file that claims to be MP4 but is not: the player must move it to the parent's list, quietly.
const broken = resolve(out, 'z-broken.mp4');
if (!existsSync(broken)) writeFileSync(broken, randomBytes(200000));
console.log(`test media in ${out}`);
