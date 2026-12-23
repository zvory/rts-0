#!/usr/bin/env node
// Geometry, clipping bounds and local Lab profiles can all mention images that
// never load in a match. Follow the actual texture consumers inside rigs/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIND } from '../client/src/protocol.js';
import { createBuildingPngRigAtlases } from '../client/src/renderer/rigs/building_png.js';
import { createMasterFrameStrips } from '../client/src/renderer/rigs/frame_strip_routing.js';
import { createMinimapAnimation } from '../client/src/renderer/rigs/minimap_animation.js';
import { liveUnitIconMarkupFor } from '../client/src/renderer/rigs/unit_icon_sources.js';

const root = fileURLToPath(new URL('..', import.meta.url));
export const runtimeSpriteAssets = new Set();
function retain(url) {
  const pathname = new URL(url, 'http://localhost').pathname;
  if (!/^\/assets\/(rigs|entrenchments)\//.test(pathname)) {
    throw new Error(`Unexpected sprite URL: ${url}`);
  }
  runtimeSpriteAssets.add(`./client${pathname}`);
}

// Retain direct loads outside the rig catalog (projectiles, resource machinery,
// trenches and shell artwork). The catalog itself is resolved below.
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'rigs') walk(file);
    } else if (entry.name.endsWith('.js') && entry.name !== 'visual_profiles.js') {
      scan(file);
    }
  }
}
function scan(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of text.matchAll(/["'`(](\/assets\/(?:rigs|entrenchments)\/[^\s"'`?<>]+\.(?:png|webp|svg|jpg))/g)) retain(match[1]);
}
walk(path.join(root, 'client/src'));
for (const file of fs.readdirSync(path.join(root, 'client'))) {
  if (/\.(css|html|webmanifest)$/.test(file)) scan(path.join(root, 'client', file));
}

for (const atlas of createBuildingPngRigAtlases().values()) retain(atlas.image);
for (const master of createMasterFrameStrips().values()) {
  for (const page of master.directionalStrips || [master]) {
    retain(page.image);
    if (page.teamPaint?.baseImage) {
      retain(page.teamPaint.baseImage);
      retain(page.teamPaint.paintImage);
    }
  }
}

// A portrait may use one frame while minimap animation needs several pages,
// team paint layers, an unloaded weapon or a different Master pose.
const minimap = createMinimapAnimation();
function retainIcon(kind, options) {
  const markup = liveUnitIconMarkupFor(kind, options);
  for (const match of markup.matchAll(/<image href="([^"]+)/g)) retain(match[1]);
}
for (const kind of Object.values(KIND)) {
  for (const daoMaster of [false, true]) {
    for (const commandCard of [false, true]) retainIcon(kind, { daoMaster, commandCard });
  }
  for (const minimapPart of minimap.parts(kind) || []) retainIcon(kind, { minimapPart });
}

const ignore = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8');
if (!ignore.includes('\nclient/assets/rigs/**/*.*\n')) throw new Error('Update audit for new rig ignore policy');
const included = new Set(ignore.split('\n').filter(line => line.startsWith('!client/assets/rigs/') && !line.endsWith('/'))
  .map(line => './' + line.slice(1)));
for (const asset of runtimeSpriteAssets) {
  if (asset.startsWith('./client/assets/rigs/') && !included.delete(asset)) {
    throw new Error(`Gameplay dependency excluded: ${asset}`);
  }
  if (!fs.statSync(path.join(root, asset)).isFile()) throw new Error(`Missing asset: ${asset}`);
}
if (included.size) throw new Error(`Unused rig textures in .dockerignore: ${[...included].join(', ')}`);
const docker = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
for (const match of docker.matchAll(/test -s (\.\/client\/assets\/rigs\/[^\s\\]+)/g)) {
  if (!runtimeSpriteAssets.has(match[1])) throw new Error(`Docker asserts excluded asset: ${match[1]}`);
}
console.log(`Deploy asset audit passed: ${runtimeSpriteAssets.size} runtime sprite assets retained.`);
