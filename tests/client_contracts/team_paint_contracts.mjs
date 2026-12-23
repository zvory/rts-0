import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { composeTeamPaintRgba, loadTeamPaintTexture, teamPaintTextureFor, destroyTeamPaintTextures } from '../../client/src/renderer/rigs/team_paint.js';
import { scaleDirectionalInfantryStrip } from '../../client/src/renderer/rigs/infantry_visual_scale.js';
import { createLiveFrameStrips, loadFrameStripTexture } from '../../client/src/renderer/rigs/frame_strip_routing.js';
import { liveUnitIconMarkupFor, mountLiveUnitIcon } from '../../client/src/renderer/rigs/unit_icon_sources.js';
import { renderFrameStripUnit } from '../../client/src/renderer/rigs/frame_strip_runtime.js';
import { installFakePixi } from './pixi_fakes.mjs';
import { unitTeamColor } from '../../client/src/renderer/rigs/unit_team_color.js';
import { PLAYER_PALETTE } from '../../client/src/config/player_palette_mirror.js';

assert.equal(unitTeamColor('#009e73', 'anti_tank_gun'), 0x00674b);
assert.equal(unitTeamColor('#009e73', 'mortar_team'), 0x66c5ab);
for (const color of PLAYER_PALETTE) {
  const owner = Number.parseInt(color.slice(1), 16);
  const dark = unitTeamColor(owner, 'anti_tank_gun');
  const light = unitTeamColor(color, 'mortar_team');
  for (const shift of [16, 8, 0]) {
    assert.ok(((dark >> shift) & 255) <= ((owner >> shift) & 255));
    assert.ok(((light >> shift) & 255) >= ((owner >> shift) & 255));
  }
  assert.notEqual(dark, light, 'every player palette retains distinct support-weapon paint values');
  assert.equal(unitTeamColor(color, 'command_car'), light);
  const carIcon = liveUnitIconMarkupFor('command_car', { teamColor: color });
  const carTint = light.toString(16).padStart(6, '0');
  assert.ok(carIcon.includes(`flood-color="#${carTint}"`), 'Command Car icon lightens owner paint once');
  assert.match(carIcon, /data-unit-icon-component="sprite\.paint"[^>]* filter=/);
  assert.doesNotMatch(carIcon, /data-unit-icon-component="sprite\.fixed"[^>]* filter=/);
  assert.equal(unitTeamColor(color, 'scout_car'), owner);
  assert.equal(unitTeamColor(color, 'tank'), owner, 'other units keep their owner tint');
  for (const [kind, tint] of [['anti_tank_gun', dark], ['mortar_team', light]]) {
    const icon = liveUnitIconMarkupFor(kind, { teamColor: color });
    const channels = [16, 8, 0].map(shift => ((tint >> shift) & 255) / 255);
    assert.ok(icon.includes(`values="${channels[0]} 0 0 0 0 0 ${channels[1]}`),
      `${kind} HUD portrait uses the same role tint as gameplay`);
    const root = { innerHTML: '', querySelectorAll: () => [], replaceChildren() { this.innerHTML = ''; } };
    const mounted = mountLiveUnitIcon(root, kind, { teamColor: color, reducedMotion: true });
    assert.ok(root.innerHTML.includes(`values="${channels[0]} 0 0 0 0 0 ${channels[1]}`),
      `${kind} animated icon uses the same role tint exactly once`);
    mounted.destroy();
    assert.equal(root.innerHTML, '');
  }
}

const fixed = new Uint8ClampedArray([180, 120, 80, 255, 0, 0, 0, 0, 30, 40, 50, 90]);
const paint = new Uint8ClampedArray([0, 0, 0, 0, 210, 210, 210, 255, 180, 180, 180, 80]);
const red = composeTeamPaintRgba(fixed, paint, 0xff0000), blue = composeTeamPaintRgba(fixed, paint, 0x0000ff);
assert.deepEqual([...red.slice(0, 4)], [...blue.slice(0, 4)], 'fixed skin/weapon materials never inherit player color');
assert.deepEqual([...red.slice(4, 8)], [210, 0, 0, 255]);
assert.deepEqual([...blue.slice(4, 8)], [0, 0, 210, 255]);
assert.equal(red[11], blue[11], 'soft paint coverage retains alpha independently of hue');
assert.equal(red[11], Math.round((80 / 255 + 90 / 255 * (1 - 80 / 255)) * 255));
assert.throws(() => composeTeamPaintRgba(fixed, paint.slice(0, 4), 0xff0000));

// Reference source-over formula; the production loop's unpainted fast path must match it bit for bit.
function referenceCompose(base, layer, color) {
  const output = new Uint8ClampedArray(base.length);
  const tint = [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
  for (let i = 0; i < base.length; i += 4) {
    const p = layer[i + 3] / 255, b = base[i + 3] / 255 * (1 - p), alpha = p + b;
    for (let channel = 0; channel < 3; channel += 1) {
      output[i + channel] = alpha ? Math.round((layer[i + channel] * tint[channel] * p + base[i + channel] * b) / alpha) : 0;
    }
    output[i + 3] = Math.round(alpha * 255);
  }
  return output;
}
{
  // Every base byte/alpha pair under absent paint, then every (base alpha, paint alpha) pair.
  const unpaintedBase = new Uint8ClampedArray(256 * 256 * 4), unpaintedPaint = new Uint8ClampedArray(256 * 256 * 4);
  for (let value = 0; value < 256; value += 1) for (let alpha = 0; alpha < 256; alpha += 1) {
    const i = (value * 256 + alpha) * 4;
    unpaintedBase.set([value, 255 - value, (value * 7) & 255, alpha], i);
    unpaintedPaint.set([(value * 13) & 255, value, 255 - value, 0], i);
  }
  const mixedBase = new Uint8ClampedArray(256 * 256 * 4), mixedPaint = new Uint8ClampedArray(256 * 256 * 4);
  for (let baseAlpha = 0; baseAlpha < 256; baseAlpha += 1) for (let paintAlpha = 0; paintAlpha < 256; paintAlpha += 1) {
    const i = (baseAlpha * 256 + paintAlpha) * 4;
    mixedBase.set([77, 231, 178, baseAlpha], i);
    mixedPaint.set([178, 77, 129, paintAlpha], i);
  }
  for (const color of [0x000000, 0xffffff, 0x0072b2, 0xd55e00, 0x009e73, 0xcc79a7]) {
    assert.deepEqual(composeTeamPaintRgba(unpaintedBase, unpaintedPaint, color), referenceCompose(unpaintedBase, unpaintedPaint, color),
      'unpainted texels copy the base pixel exactly as the general formula would');
    assert.deepEqual(composeTeamPaintRgba(mixedBase, mixedPaint, color), referenceCompose(mixedBase, mixedPaint, color),
      'painted texels keep the general source-over formula');
  }
}

for (const strip of [...createLiveFrameStrips().values()].flatMap(strip => strip.directionalStrips || [strip])) {
  if (!strip.teamPaint || !strip.source?.runtimeStrip?.includes("cultivator-team-color")) continue;
  const png = PNG.sync.read(fs.readFileSync(new URL('../../' + strip.source.runtimeStrip, import.meta.url)));
  const oldPath = strip.source.runtimeStrip.replace('cultivator-team-color', 'cultivator-golden');
  const original = PNG.sync.read(fs.readFileSync(new URL('../../' + oldPath, import.meta.url)));
  const w = png.width, h = strip.frameHeight, rowBytes = w * h * 4;
  assert.equal(png.height, h * strip.sheetRows);
  assert.deepEqual(png.data.subarray(0, rowBytes * 2), original.data, 'original poses and gold effects remain byte-identical');
  const base = png.data.subarray(rowBytes * 2, rowBytes * 3), mask = png.data.subarray(rowBytes * 3);
  const composite = composeTeamPaintRgba(base, mask, 0x268ad1);
  for (let frame = 0; frame < strip.frameCount; frame++) {
    let visible = 0, colored = 0, unchanged = 0;
    for (let y = 0; y < h; y++) for (let x = frame * strip.frameWidth; x < (frame + 1) * strip.frameWidth; x++) {
      const i = (y * w + x) * 4;
      if (composite[i + 3] > 100) visible++;
      if (mask[i + 3] > 100) colored++;
      if (base[i + 3] > 100 && mask[i + 3] === 0) unchanged++;
      assert.equal(mask[i], mask[i + 1]); assert.equal(mask[i], mask[i + 2]);
    }
    assert.ok(visible > 100 && colored > 20 && unchanged > 20, `complete fixed and paint layers for ${strip.image} frame ${frame}`);
  }
  const icon = liveUnitIconMarkupFor(strip.unit, { daoMaster: /master/.test(strip.image) });
  // Direct type routing is checked below for every faction fighter.
  if (icon) assert.ok(icon.includes('<svg'));
}
for (const kind of ['warrior', 'wind_adept', 'war_adept', 'magic_adept']) {
  for (const daoMaster of [false, true]) {
    const icon = liveUnitIconMarkupFor(kind, { daoMaster });
    assert.match(icon, /data-unit-icon-component="fixed"/);
    assert.match(icon, /data-unit-icon-component="team-paint"/);
    assert.match(icon, /feColorMatrix/, 'HUD and minimap tint only the paint layer, preserving edge alpha');
  }
}

// Exercise worker-only decoding, palette reuse/color changes, neutral glow source and teardown.
const saved = Object.fromEntries(['fetch', 'createImageBitmap', 'OffscreenCanvas'].map(key => [key, globalThis[key]]));
const pixels = new Uint8ClampedArray([100, 100, 100, 255, 255, 210, 0, 128, 180, 120, 80, 255, 200, 200, 200, 128]);
let bitmapClosed = false;
class Canvas {
  constructor(width, height) { this.width = width; this.height = height; this.data = new Uint8ClampedArray(width * height * 4); }
  getContext() {
    const c = this;
    return { drawImage(image) { c.data.set(image.data); }, getImageData(x, y, w, h) { return { data: c.data.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + w * h * 4) }; }, createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; }, putImageData(image) { c.data.set(image.data); } };
  }
}
try {
  globalThis.fetch = async () => ({ ok: true, blob: async () => ({}) });
  globalThis.createImageBitmap = async () => ({ width: 1, height: 4, data: pixels, close() { bitmapClosed = true; } });
  globalThis.OffscreenCanvas = Canvas;
  const created = [];
  const pixi = { Texture: { from(canvas) { const texture = { source: { resource: canvas }, destroy(source) { this.destroyed = source; } }; created.push(texture); return texture; } } };
  const original = await loadTeamPaintTexture(pixi, { image: '/asset.png', frameWidth: 1, frameHeight: 1, frameCount: 1, sheetRows: 4, teamPaint: { baseRow: 2, paintRow: 3 } }, { brightness: 100, saturation: 100, hue: 100 });
  assert.ok(bitmapClosed);
  const r = teamPaintTextureFor(original, 0xff0000), b = teamPaintTextureFor(original, 0x0000ff);
  assert.equal(teamPaintTextureFor(original, '#ff0000'), r, 'repeated entities reuse one palette texture');
  assert.notEqual(r, b, 'owner color changes select a different palette');
  assert.equal(created.length, 3, 'neutral and two shared palettes; no per-entity texture');
  assert.deepEqual([...r.source.resource.data.slice(4)], [...pixels.slice(4, 8)], 'gold attack pixels never receive player tint');
  assert.deepEqual([...original.source.resource.data.slice(0, 4)], [...pixels.slice(0, 4)], 'item glow keeps the neutral source');
  const rolePalettes = new Map(['anti_tank_gun', 'mortar_team', 'command_car'].map(kind =>
    [kind, teamPaintTextureFor(original, unitTeamColor(0x009e73, kind))]));
  const restorePixi = installFakePixi();
  try {
    const strip = { frameWidth: 1, frameHeight: 1, frameCount: 1, teamPaint: { baseRow: 2, paintRow: 3 } };
    const renderer = { _liveRigPools: { units: new Map() }, _seen: { units: new Set() }, layers: { units: new PIXI.Container() } };
    const draw = (id, silhouetteShadow, teamColor, kind = 'warrior') => renderFrameStripUnit(renderer,
      { id, kind, x: 0, y: 0 }, strip, original,
      { poolName: 'units', layerName: 'units', silhouetteShadow, renderContext: { teamColor } });
    const body = draw(1, false, 0xff0000);
    const shadow = draw(2, true, 0xff0000);
    assert.equal(body.texture, r);
    assert.equal(shadow.texture, body.texture, 'shadow alpha follows the authored body, rather than the original neutral pose');
    assert.equal(shadow.sprite.tint, 0x000000);
    assert.equal(body.itemGlowFrames[0].resource.source, original.source, 'item bloom retains its neutral source');
    const recolored = draw(1, false, 0x0000ff);
    assert.equal(recolored.texture, b);
    assert.equal(body._destroyed, true, 'owner color changes release the prior instance');
    let id = 2;
    for (const [kind, expected] of rolePalettes) {
      id++;
      const roleBody = draw(id, false, 0x009e73, kind);
      assert.equal(roleBody.texture, expected, `${kind} frame strip selects the role palette`);
      assert.equal(draw(id, false, 0x009e73, kind), roleBody, 'role tint reuses the existing instance');
      assert.deepEqual([...roleBody.texture.source.resource.data.slice(4)], [...pixels.slice(4, 8)],
        'role tint preserves fixed material pixels and alpha');
    }
    for (const instance of renderer._liveRigPools.units.values()) instance.destroy();
  } finally { restorePixi(); }
  const atlas = await loadTeamPaintTexture(pixi, { image: '/component-atlas.png', frameWidth: 1,
    frameHeight: 1, frameCount: 1, sheetRows: 4,
    teamPaint: { baseRow: 2, paintRow: 3, renderRows: 1 } },
    { brightness: 100, saturation: 100, hue: 100 });
  const atlasBlue = teamPaintTextureFor(atlas, 0x0000ff);
  assert.equal(atlas.source.resource.height, 1, 'component atlases allocate only their rendered row');
  assert.equal(atlasBlue.source.resource.height, 1);
  assert.equal(teamPaintTextureFor(atlas, 0x0000ff), atlasBlue, 'component palettes share the strip cache contract');
  // Directional infantry use separate fixed and paint PNGs in the match renderer.
  const fixture = new Map([
    ['/neutral.png', new Uint8ClampedArray([100, 110, 120, 255, 120, 120, 120, 255])],
    ['/fixed.png', new Uint8ClampedArray([100, 110, 120, 255, 0, 0, 0, 0])],
    ['/paint.png', new Uint8ClampedArray([0, 0, 0, 0, 120, 120, 120, 255])],
  ]);
  globalThis.fetch = async url => ({ ok: true, blob: async () => fixture.get(url) });
  globalThis.createImageBitmap = async data => ({ width: 2, height: 1, data });
  for (const [unit, fixedBrightness, paintBrightness] of [
    ['machine_gunner', 85, 50],
    ['panzerfaust', 115, 150],
    ['rifleman', 100, 100],
  ]) {
    const strip = scaleDirectionalInfantryStrip({
      unit, image: '/neutral.png', frameWidth: 2, frameHeight: 1, frameCount: 1, worldScale: 1,
      teamPaint: { baseImage: '/fixed.png', paintImage: '/paint.png' },
      poseGeometry: { muzzleByFrame: [] },
    });
    assert.equal(strip.targetColorAdjustment.brightness, fixedBrightness);
    assert.equal(strip.teamPaint.brightnessMultiplier ?? 1, paintBrightness / fixedBrightness);
    const source = await loadFrameStripTexture(pixi, strip);
    const painted = teamPaintTextureFor(source, '#ffffff');
    const paintedPixels = painted.source.resource.data;
    assert.deepEqual(paintedPixels.slice(0, 4), source.source.resource.data.slice(0, 4),
      `${unit} fixed materials retain the strip's live adjustment`);
    for (const channel of paintedPixels.slice(4, 7)) {
      assert.ok(Math.abs(channel - 120 * paintBrightness / 100) <= 1,
        `${unit} team paint reaches its separate brightness within rounding precision`);
    }
    assert.equal(paintedPixels[7], 255);
    destroyTeamPaintTextures(source);
  }
  destroyTeamPaintTextures(atlas);
  assert.ok(atlasBlue.destroyed, 'single-row component palettes are released at teardown');
  destroyTeamPaintTextures(original);
  destroyTeamPaintTextures(original);
  assert.ok(r.destroyed && b.destroyed, 'all derived GPU resources are released exactly with their match source');
} finally {
  for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
}
console.log('team_paint_contracts: ok');
