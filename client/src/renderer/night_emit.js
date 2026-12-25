import { projectRendererWorldPoint as project } from "./upright_unit_sprite.js";

const tankHeadlight = { reach: 202, power: 0.79, spread: 0.32 };
const carHeadlight = { reach: 340, power: 1.04, spread: 0.465 };
const truckHeadlight = { reach: 325, power: 0.9, spread: 0.465 };
const buildingFloodlight = { reach: 146, power: 1.35, spread: 0.58 };

function headlightProfile(kind) {
  if (kind === "tank") return tankHeadlight;
  if (kind === "scout_car" || kind === "command_car") return carHeadlight;
  return truckHeadlight;
}

// Geometry uses the half-resolution light buffer, with the origin at the upper left.
export function emitLights(r, scene, time, W, H, emit) {
  function spot(type, x, y, radius, power, aspect = 0.86) {
    if (power < 0.004 || x + radius < 0 || x - radius >= W || y + radius * aspect < 0 || y - radius * aspect >= H)
      return;
    emit(type, x, y, radius, power, 0, 0, 0, aspect, -1, 9);
  }

  emitHeadlights(r, scene, W, H, emit, spot);

  for (const rocket of scene.rockets || []) {
    const a = project(r, rocket);
    const b = project(r, {
      x: rocket.x - 50 * Math.cos(rocket.angle),
      y: rocket.y - 50 * Math.sin(rocket.angle),
    });
    const dx = b.x - a.x,
      dy = (b.y - a.y) / 0.86;
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    // Exhaust stays emissive even when above units. It never projects a shadow.
    spot(3, a.x * 0.5 + (dx / length) * 9, a.y * 0.5 + (dy / length) * 9, 22, 0.068);
    spot(3, a.x * 0.5 + (dx / length) * 4, a.y * 0.5 + (dy / length) * 4, 8, 0.8);
  }

  for (const flash of scene.flashes) {
    const age = flash[4],
      life = flash[5];
    if (!(age >= 0 && age < life)) continue;
    const pos = project(r, { x: flash[0], y: flash[1] });
    const x = pos.x * 0.5,
      y = pos.y * 0.5,
      radius = flash[2] * 1.47;
    const power = flash[3] * (1 - age / life) ** 1.8;
    const small = flash[2] < 50;
    spot(2, x, y, radius, power * 1.55);
    spot(3, x, y, radius * 0.22, power * 0.85);
    spot(3, x, y, small ? 2.2 : 9, power * (small ? 0.72 : 1.7));
  }

  for (const [seed, burn] of r.nightBurns || []) {
    const age = (time - burn.start) * 0.001;
    const pos = project(r, burn);
    const x = pos.x * 0.5,
      y = pos.y * 0.5,
      scale = burn.scale;
    const shock = Math.max(0, 1 - age / 0.36) ** 2;
    const coal = Math.max(0, Math.min(1, (2.06 - age) / 1.35)) ** 1.6 * (0.84 + 0.16 * Math.sin(time * 0.02 + seed));
    spot(2, x, y, scale * 250, shock * 3.65);
    spot(2, x, y, scale * 55, coal * 0.49);
    spot(3, x, y, scale * 48, shock * 1.8 + coal * 0.09);
    spot(3, x, y - 10, scale * 95, shock * 0.75, 0.15);
  }
}

export function emitHeadlights(r, scene, W, H, emit, spot) {
  for (const lamp of scene.lamps) {
    const { reach, power, spread } = lamp.floodlight ? buildingFloodlight : headlightProfile(lamp.kind);
    const from = project(r, lamp);
    if (!(from.depth > 0)) continue;
    const to = project(r, {
      x: lamp.x + Math.cos(lamp.facing) * reach,
      y: lamp.y + Math.sin(lamp.facing) * reach + (lamp.floodlight ? 0 : 9),
    });
    const x = from.x * 0.5,
      y = from.y * 0.5,
      dx = to.x * 0.5 - x,
      dy = to.y * 0.5 - y;
    const length = Math.sqrt(dx * dx + dy * dy);
    // Project the reach so the beam width scales with the scene.
    const width = Math.min(10, Math.max(1, length * 0.05));
    const ux = dx / length, uy = dy / length;
    const endWidth = width + length * spread;
    const startX = width * Math.abs(uy), startY = width * Math.abs(ux);
    const endX = endWidth * Math.abs(uy), endY = endWidth * Math.abs(ux);
    // Bound the same trapezoid the shader draws, especially near the horizon.
    if (
      // An endpoint past the horizon projects back across the viewport.
      to.depth > 0 && length > 0 &&
      x + Math.max(startX, dx + endX) + 0.5 >= 0 &&
      x + Math.min(-startX, dx - endX) + 0.5 < W &&
      y + Math.max(startY, dy + endY) + 0.5 >= 0 &&
      y + Math.min(-startY, dy - endY) + 0.5 < H
    ) {
      emit(0, x, y, length, power, ux, uy, spread, width, lamp.id, 9, lamp);
    }
    if (lamp.floodlight) {
      const zoom = (r.world?.scale?.x || 1) * 0.5 / from.depth;
      if (!(zoom > 0)) continue;
      spot?.(1, x, y, 23 * zoom, 0.86);
      spot?.(3, x, y, 8 * zoom, 0.28);
      spot?.(3, x, y, 3 * zoom, 1.55);
    } else {
      spot?.(1, x, y, width * 1.6, power * 0.16, 1);
      spot?.(3, x, y, Math.max(1, width * 0.48), 1.6, 1);
    }
  }
}

// Preserve the original byte-space palette, including the grass-tip response.
export const composite = `
vec3 grade(vec3 rgb, vec3 light, vec2 uv) {
  vec3 c = rgb * 255.0;
  vec2 diffuse = light.rg / (1.0 + light.rg * vec2(.54, .56));
  vec2 offset = uv - .5;
  // Keep corners readable without requiring a headlight. Preserve
  // saturated team colors and selection cues in unlit terrain.
  float moon = max(.85, 1.05 - .48 * dot(offset, offset));
  float blue = max(0.0, c.b - c.r);
  float orange = max(0.0, c.r - c.g * 1.32);
  float bright = clamp((c.r + c.g - 330.0) / 86.0, 0.0, 1.0);
  float grass = clamp(min((c.g - c.b - 9.0) * .045, (c.g - c.r + 20.0) * .05), 0.0, 1.0);
  float tips = grass * clamp((c.g - 101.0) * .023, 0.0, 1.0);
  float dew = tips * tips * dot(diffuse, vec2(.83, .9));
  float hot = bright * bright * min(1.0, .03 + light.g * 3.0 + light.b + max(0.0, (c.r - c.b - 36.0) / 95.0));
  vec3 night = c * vec3(.131, .26, .43) + c.b * vec3(.055, .068, 0.0)
             + vec3(.37 * orange, .095 * blue + .138 * orange, .208 * c.g + .15 * blue);
  float chroma = max(c.r,max(c.g,c.b)) - min(c.r,min(c.g,c.b));
  vec3 ambient = max(moon * night, c * (.28 + .30 * smoothstep(80.,155.,chroma)));
  vec3 result = vec3(3.0, 6.0, 13.0) + ambient
              + diffuse.x * (vec3(.78, .65, .39) * c + vec3(45.0, 31.0, 13.0))
              + diffuse.y * (vec3(1.24, .73, .29) * c + vec3(65.0, 25.0, 4.0))
              + dew * vec3(98.0, 112.0, 62.0)
              + light.b * vec3(255.0, 186.0, 90.0)
              + hot * vec3(220.0, 174.0, 83.0);
  return clamp(result / 255.0, 0.0, 1.0);
}
`;
