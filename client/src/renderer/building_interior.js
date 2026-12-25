function lightMask(T, falloff) {
  const size = 32;
  const rgba = new Uint8Array(size * size * 4);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const u = (col + 0.5) / size * 2 - 1;
      const v = row / (size - 1);
      rgba.set([255, 255, 255, Math.round(255 * falloff(u, v))], (row * size + col) * 4);
    }
  }
  const mask = new T.DataTexture(rgba, size, size);
  mask.magFilter = mask.minFilter = T.LinearFilter;
  mask.needsUpdate = true;
  return mask;
}

// Night-only surfaces are kept under a single pivot on the shared building rig.
export function createBuildingInterior(T, root) {
  const group = new T.Group();
  group.visible = false;
  root.add(group);
  const spills = [];
  const warmGlass = new T.MeshBasicMaterial({ color: 0xffb151 });
  const softGlass = new T.MeshBasicMaterial({ color: 0xf09c47 });
  let gradient;
  const poolMaterials = new Map();
  function pool(x, y, z, width, depth, opacity) {
    gradient ??= lightMask(T, (u, v) => Math.max(0, 1 - u * u - (2 * v - 1) ** 2) ** 1.7);
    let material = poolMaterials.get(opacity);
    if (!material) {
      material = new T.MeshBasicMaterial({
        color: 0xff9c49, map: gradient, transparent: true, opacity,
        depthWrite: false, blending: T.AdditiveBlending,
      });
      poolMaterials.set(opacity, material);
    }
    const patch = new T.Mesh(new T.PlaneGeometry(width, depth), material);
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(x, y, z);
    group.add(patch);
  }
  const fanMaterials = new Map();
  function fan(x, top, z, width, reach, drift = 0, divided = false) {
    let material = fanMaterials.get(divided);
    if (!material) {
      material = new T.MeshBasicMaterial({
        color: 0xffa33e,
        map: lightMask(T, (u, v) => {
          // A broad core at the glass, with softer edges as the light spreads.
          const edge = Math.max(0, 1 - Math.abs(u) ** (7 - 5 * v));
          const mullion = divided ? 0.68 * Math.exp(-58 * u * u - 1.65 * v) : 0;
          return edge ** 2.2 * (1 - mullion) * (1 - v) ** 1.45;
        }),
        transparent: true,
        opacity: divided ? 0.56 : 0.42,
        side: T.DoubleSide,
        depthWrite: false,
        blending: T.AdditiveBlending,
      });
      fanMaterials.set(divided, material);
    }
    // Subdivide along the throw so UVs follow the expanding aperture symmetrically.
    const geometry = new T.PlaneGeometry(1, 1, 1, 3);
    const { position, uv } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const t = uv.getY(i) ** 1.6;
      uv.setY(i, t);
      const halfWidth = width / 2 + reach * t * 0.46;
      position.setXYZ(i, drift * t + (2 * uv.getX(i) - 1) * halfWidth,
        top + (0.25 - top) * t, reach * t);
    }
    const light = new T.Mesh(geometry, material);
    light.position.set(x, 0, z);
    group.add(light);
    return light;
  }
  return { group, spills, warmGlass, softGlass, pool, fan };
}

export function poseBuildingInterior(scene, instance, entity, lit) {
  const { interior, root } = instance.model;
  if (!interior) return;
  interior.group.visible = lit;
  if (!lit) return;
  const scale = root.scale.x;
  for (const [x, z, radius, power] of interior.spills) {
    scene.interiorSpills.push({ x: entity.x + x * scale, y: entity.y + z * scale, radius: radius * scale, power });
  }
}
