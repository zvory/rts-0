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
  let shaftMaterial;
  function shaft(x, y, z, openingWidth, reach, drift = 0) {
    shaftMaterial ??= new T.MeshBasicMaterial({
      color: 0xffac4b,
      map: lightMask(T, (u, v) => (1 - u * u) ** 1.55 * Math.min(v * 18, 1) * (1 - v) ** 1.27),
      transparent: true,
      opacity: 0.83,
      side: T.DoubleSide,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    // Start at the opening and feather outward as the light descends.
    const near = openingWidth / 2;
    const far = near + reach * 0.12;
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute([
      x - near, y, z,
      x + near, y, z,
      x + drift - far, 0.30, z + reach,
      x + drift + far, 0.30, z + reach,
    ], 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
    geometry.setIndex([0, 2, 1, 1, 2, 3]);
    group.add(new T.Mesh(geometry, shaftMaterial));
  }
  return { group, spills, warmGlass, softGlass, pool, shaft };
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
