// Use the largest world-pixel scale in a building family. Multiples of four
// retain the original axial extents on narrow pipes and tank collars.
export function rodSides(radius) {
  if (radius < 0.8) return 4;
  if (radius < 2) return 8;
  if (radius < 5) return 12;
  return 16;
}

// Merge only opaque siblings on the same pivot. Construction applies this
// separately to each group that rises together. Keep the indices so adjacent
// triangles share vertices, including the normals and weathering coordinates.
export function combineBuildingParts(T, parent) {
  const batches = new Map();
  for (const part of [...parent.children]) {
    if (!part.isMesh || part.material.transparent) continue;
    const material = part.material;
    let batch = batches.get(material);
    if (!batch) {
      const attributes = { position: [], normal: [], uv: [] };
      if (material.vertexColors) attributes.color = [];
      batches.set(material, batch = { attributes, indices: [] });
    }
    part.updateMatrix();
    // Boxes reuse one source geometry across differently scaled walls.
    const geometry = part.geometry.clone().applyMatrix4(part.matrix);
    const base = batch.attributes.position.length / 3;
    const count = geometry.index?.count ?? geometry.attributes.position.count;
    for (let i = 0; i < count; i++) batch.indices.push(base + (geometry.index?.getX(i) ?? i));
    for (const key in batch.attributes) batch.attributes[key].push(...geometry.attributes[key].array);
    parent.remove(part);
  }
  for (const [material, { attributes, indices }] of batches) {
    const geometry = new T.BufferGeometry();
    for (const key in attributes) {
      geometry.setAttribute(key, new T.Float32BufferAttribute(attributes[key], key === "uv" ? 2 : 3));
    }
    geometry.setIndex(indices);
    const mesh = new T.Mesh(geometry, material);
    // Positions are baked. Only the parent pivot moves or changes visibility.
    mesh.userData.buildingPivot = true;
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
  }
}
