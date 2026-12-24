// Bake the relief and pigment into a small repeating map once per shared rig.
// Linear multipliers allow glazed edges to catch light above the field colour.
function finish(T, roof) {
  const width = roof ? 112 : 128,
    height = roof ? 96 : 128;
  const pixels = new Uint8Array(width * height * 4);
  function hash(x, y) {
    let h = Math.imul(x + 19, 374761393) ^ Math.imul(y + 331, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const grain = hash(x, y) - 0.5;
      const fleck = hash(x >> 2, y >> 2) - 0.5;
      const patina = hash(x >> 4, y >> 4) - 0.5;
      let l = 0.78 + 0.31 * grain + 0.19 * fleck + 0.12 * patina;
      if (roof) {
        const col = x >> 4,
          u = (x % 16) / 16;
        const row = (y + Math.round(3 * Math.sin(Math.PI * u))) % height;
        const v = row % 16;
        const glaze = hash(col, row >> 4);
        l = 0.65 + 0.32 * grain + 0.18 * fleck + 0.39 * (glaze - 0.5);
        // Rounded clay caps run down the pitch, over overlapping tile courses.
        l += 0.16 * Math.cos(2 * Math.PI * (u - 0.14));
        if (u < 0.13) l += 0.26;
        if (u > 0.79) l *= 0.4;
        if (v < 3) l += 0.28;
        if (v > 11) l *= 0.42;
      } else {
        l += 0.09 * (hash(x, y >> 4) - 0.5);
        if (hash(x >> 1, y >> 1) < 0.035) l *= 0.56;
        if (y < 8 || x < 3 || x > 124) l *= 0.76;
      }
      const offset = (y * width + x) * 4;
      const tint = roof ? patina * 0.08 : fleck * 0.07;
      pixels[offset] = Math.min(255, 255 * (l + tint));
      pixels[offset + 1] = Math.min(255, 255 * l);
      pixels[offset + 2] = Math.min(255, 255 * (l - tint));
      pixels[offset + 3] = 255;
    }
  const map = new T.DataTexture(pixels, width, height);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return new T.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.92 });
}
export const shingleMaterial = (T) => finish(T, true);
export const wornMaterial = (T) => finish(T, false);
