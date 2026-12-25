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
    if (!gradient) {
      const size = 32;
      const rgba = new Uint8Array(size * size * 4);
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          const u = (col + 0.5) / size * 2 - 1;
          const v = (row + 0.5) / size * 2 - 1;
          const energy = Math.max(0, 1 - u * u - v * v);
          rgba.set([255, 255, 255, Math.round(255 * energy ** 1.7)], (row * size + col) * 4);
        }
      }
      gradient = new T.DataTexture(rgba, size, size);
      gradient.magFilter = gradient.minFilter = T.LinearFilter;
      gradient.needsUpdate = true;
    }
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
  return { group, spills, warmGlass, softGlass, pool };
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
