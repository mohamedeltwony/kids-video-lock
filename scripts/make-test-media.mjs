#!/usr/bin/env node
// Makes small synthetic test videos with ffmpeg (no real videos are ever committed).
// Run: node scripts/make-test-media.mjs [folder]   (default tests/media)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';

const out = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../tests/media'));
mkdirSync(out, { recursive: true });

const SRC = ['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=40', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=40'];
const FILES = {
  'a-cars.mp4': ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart'],
  'b-trucks.mkv': ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'],
  'c-road.mkv': ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '300k', '-c:a', 'libopus'],
  'd-old.avi': ['-c:v', 'mpeg4', '-c:a', 'libmp3lame'],
};

for (const [name, codec] of Object.entries(FILES)) {
  const path = resolve(out, name);
  if (existsSync(path)) continue;
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...SRC, ...codec, '-shortest', path], { stdio: 'inherit' });
}
// A file that claims to be MP4 but is not: the player must move it to the parent's list, quietly.
const broken = resolve(out, 'z-broken.mp4');
if (!existsSync(broken)) writeFileSync(broken, randomBytes(200000));
console.log(`test media in ${out}`);
