import { KIND } from "../protocol.js";

export function damageTier(e) {
  if ((e.kind !== KIND.TANK && e.kind !== KIND.SCOUT_CAR) || e.shotReveal ||
      e.aboveFogReveal || e.visionOnly || !(e.maxHp > 0 && e.hp > 0)) return 0;
  const health = e.hp / e.maxHp;
  return health <= .25 ? 3 : health <= .55 ? 2 : health < 1 ? 1 : 0;
}

// The unindexed triangles have flat normals. Unwrap the four outward
// faces into disjoint strips in rest space. The same two floats now encode
// distance along the plate and height. Decks and unrelated parts stay clear.
export function hullCoordinates(T, geometry, part, hull, halfWidth, halfLength, hitHeight) {
  const { position: p, normal: n } = geometry.attributes;
  const coords = new Float32Array(p.count * 2);
  const attached = part === hull || part.parent === hull && part.userData.hullPanel;
  for (let i = 0; i < p.count; i += 3) {
    // Classify the whole triangle to avoid interpolating between strips.
    coords[i*2] = coords[i*2+2] = coords[i*2+4] = -6;
    if (!attached || Math.abs(n.getY(i)) > .65) continue;
    const flank = Math.abs(n.getX(i)) >= Math.abs(n.getZ(i));
    const sign = Math.sign(flank ? n.getX(i) : n.getZ(i));
    const depth = flank
      ? ((p.getX(i) + p.getX(i+1) + p.getX(i+2)) / 3 + part.position.x) / halfWidth
      : ((p.getZ(i) + p.getZ(i+1) + p.getZ(i+2)) / 3 + part.position.z) / halfLength;
    if (sign * depth < .55) continue;
    const face = (flank ? 0 : 2) + (sign > 0 ? 1 : 0);
    for (let j = i; j < i + 3; ++j) {
      const along = flank ? (p.getZ(j) + part.position.z) / halfLength * 1.75
        : (p.getX(j) + part.position.x) / halfWidth;
      coords[j*2] = face * 6 + along;
      coords[j*2+1] = (p.getY(j) + part.position.y - hitHeight) / halfWidth;
    }
  }
  geometry.setAttribute("hullPoint", new T.BufferAttribute(coords, 2));
}

// One shared, clamped stamp. Its transparent border lets off-stamp
// coordinates sample zero, including parts outside the hull.
export function scorchTexture(T) {
  const size = 64, data = new Uint8Array(size * size * 4);
  let seed = 183;
  for (let i = 0; i < size * size; i++) {
    const x = (i % size + .5) / 32 - 1, y = (Math.floor(i / size) + .5) / 32 - 1;
    const angle = Math.atan2(y, x);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 4294967296;
    const ray = Math.max(0, Math.sin(13 * angle + 2 * Math.cos(7 * angle))) ** 12;
    const radius = Math.hypot(x, y);
    const d = radius * (1 + .12 * Math.cos(3 * angle) + .26 * (noise - .5) - .32 * ray);
    const edge = d > .14 && d < .24;
    const soot = d < .14 ? .006 : .032 + noise * .055;
    data[i*4] = 255 * (edge ? .38 + noise * .22 : soot);
    data[i*4+1] = 255 * (edge ? .22 : soot * .71);
    data[i*4+2] = 255 * (edge ? .11 : soot * .56);
    data[i*4+3] = 255 * Math.max(0, Math.min(1, (.84 - d) * 2, (.97 - radius) * 6));
  }
  const map = new T.DataTexture(data, size, size, T.RGBAFormat);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Match the four 15-cell strips in VehicleHits, inset from the corners
// to keep the crater on the armor even where the hull tapers.
export function addScorches(shader) {
  shader.vertexShader = `
    attribute vec2 hullPoint;
    varying vec4 strikeAB;
    varying vec2 strikeC;
    flat out highp int damageBits;
    vec2 strikeUV(int code, float tier) {
      int cell = (code & 63) - 1;
      if (cell < 0) return vec2(-1.);
      int face = cell / 15;
      float along = float(cell % 15 - 7) * (face < 2 ? .22 : .115);
      vec2 center = vec2(float(face) * 6. + along, 0.);
      float radius = code >= 64 ? .49 + .09 * tier : .16 + .025 * tier;
      return .5 + (hullPoint - center) * vec2(.5, .72) / radius;
    }
  ` + shader.vertexShader.replace("#include <project_vertex>", `
    #include <project_vertex>
    int hits = int(modelDepth.z);
    damageBits = hits;
    strikeAB = vec4(0.);
    strikeC = vec2(0.);
    if ((hits & 127) != 0) {
      float wear = float(hits >> 21);
      strikeAB = vec4(strikeUV(hits & 127, wear), strikeUV((hits >> 7) & 127, wear));
      strikeC = strikeUV((hits >> 14) & 127, wear);
    }
  `);
  shader.fragmentShader = `
    varying vec4 strikeAB;
    varying vec2 strikeC;
    flat in highp int damageBits;
    uniform sampler2D scorchMap;
  ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
    outgoingLight *= 1. - float(damageBits >> 21) * .065;
    if ((damageBits & 127) != 0) {
      vec4 mark = texture2D(scorchMap, strikeAB.xy);
      if ((damageBits & (127 << 7)) != 0) {
        vec4 b = texture2D(scorchMap, strikeAB.zw);
        if (b.a > mark.a) mark = b;
      }
      if ((damageBits & (127 << 14)) != 0) {
        vec4 c = texture2D(scorchMap, strikeC);
        if (c.a > mark.a) mark = c;
      }
      outgoingLight = mix(outgoingLight, mark.rgb * .16, mark.a);
    }
    #include <opaque_fragment>
  `);
}
