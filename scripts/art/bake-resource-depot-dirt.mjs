#!/usr/bin/env node
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { APPROVED_SEED, dryHardpackPixels } from './resource-depot-dirt-pixels.mjs';

const path = fileURLToPath(new URL('../../client/assets/terrain/resource-depot-dry-hardpack.png', import.meta.url));
const field = dryHardpackPixels(APPROVED_SEED);
const png = PNG.sync.write({ width: field.width, height: field.height, data: Buffer.from(field.pixels) }, { colorType: 6 });
if (process.argv.includes('--check')) {
  const saved = PNG.sync.read(await fs.readFile(path));
  if (saved.width !== field.width || saved.height !== field.height || !saved.data.equals(Buffer.from(field.pixels))) {
    throw new Error('Resource Depot hardpack bake does not match its approved generator.');
  }
  console.log('Resource Depot hardpack PNG matches every generated RGBA byte.');
} else {
  await fs.mkdir(new URL('../../client/assets/terrain/', import.meta.url), { recursive: true });
  await fs.writeFile(path, png);
  console.log(`Baked approved Resource Depot hardpack: ${png.length} bytes.`);
}
