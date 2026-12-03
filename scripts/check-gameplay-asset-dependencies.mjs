#!/usr/bin/env node
// Conservative dependency audit: every non-rig client module is a root. Only
// visual_profiles.js and rig modules reachable exclusively from it are omitted.
// This deliberately keeps shared renderer fallbacks and HUD/icon dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.join(root, 'client/src');
const seen = new Set();
function visit(file) {
  file = path.resolve(file);
  if (seen.has(file) || path.basename(file) === 'visual_profiles.js') return;
  if (!fs.existsSync(file)) throw new Error(`Missing client module: ${file}`);
  seen.add(file);
  const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of text.matchAll(/(?:from\s*|import\s*\(\s*|import\s*)["'](\.[^"']+)["']/g)) {
    visit(path.resolve(path.dirname(file), match[1]));
  }
}
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'rigs') walk(file);
    } else if (entry.name.endsWith('.js')) visit(file);
  }
}
walk(source);
const ignore = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8');
// Rig files are denied by default, with explicit file exceptions. Fail rather
// than silently misinterpret a changed ignore policy.
if (!ignore.includes('\nclient/assets/rigs/**/*.*\n')) throw new Error('Update audit for new rig ignore policy');
const included = new Set(ignore.split('\n').filter(line => line.startsWith('!client/assets/rigs/')).map(line => line.slice(1)));
export const gameplaySourceFiles = [...seen];
const referenced = new Set();
for (const file of seen) {
  const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of text.matchAll(/["'`](\/assets\/rigs\/[^\s"'`?<>]+\.(?:png|webp|svg|jpg))/g)) {
    const asset = `client${match[1]}`;
    referenced.add(asset);
    if (!included.has(asset)) throw new Error(`Gameplay dependency excluded: ${asset} (${path.relative(root, file)})`);
    if (!fs.statSync(path.join(root, asset)).isFile()) throw new Error(`Missing asset: ${asset}`);
  }
}
const docker = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
for (const match of docker.matchAll(/test -s \.\/(client\/assets\/rigs\/[^\s\\]+)/g)) {
  if (!included.has(match[1])) throw new Error(`Docker asserts excluded asset: ${match[1]}`);
}
console.log(`Deploy asset audit passed: ${seen.size} client modules, ${referenced.size} shared/gameplay rig assets retained.`);
