// Only combine rigid leaves under the same animated parent. Kit and attachment
// groups remain addressable, including the independently visible launcher head.
export function mergeHuman(T, human, gltf, mergeGeometries) {
  const animated = new Set(gltf.animations.flatMap(clip => clip.tracks.map(track => track.name.split(".")[0])));
  const groups = new Map();
  human.traverse(part => {
    if (!part.isMesh || part.isSkinnedMesh || part.isInstancedMesh || !part.visible ||
        part.children.length || animated.has(part.name) || part.morphTargetInfluences) return;
    const m = part.material;
    // Cloth relies on object-space coordinates. Only the plain, opaque paint
    // and metal materials can be represented by a single color per vertex.
    if (!m?.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.transparent || m.userData.cloth ||
        m.vertexColors || m.opacity !== 1 || m.alphaTest || Object.values(m).some(value => value?.isTexture) ||
        !part.geometry.attributes.normal) return;
    part.updateMatrix();
    if (part.matrix.determinant() <= 0) return;
    const key = [part.parent.id, m.roughness, m.metalness, ...m.emissive.toArray(), m.emissiveIntensity,
      m.side, m.flatShading, Boolean(m.userData.teamPaint)].join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(part);
  });
  for (const parts of groups.values()) {
    if (parts.length < 2) continue;
    const { parent, material } = parts[0];
    const geometry = mergeGeometries(parts.map(part => coloredGeometry(T, part)));
    if (!geometry) continue;
    const shared = material.clone();
    shared.vertexColors = true;
    shared.color.setRGB(1, 1, 1);
    if (shared.userData.teamPaint) shared.userData.teamPaint = 1;
    parent.remove(...parts);
    parent.add(new T.Mesh(geometry, shared));
  }
}

// Build before the first GPU upload. Keep the source buffers untouched since
// different nodes in a GLB can refer to the same geometry and material.
function coloredGeometry(T, part) {
  const { geometry, material } = part;
  const result = new T.BufferGeometry();
  for (const name of ["position", "normal"]) result.setAttribute(name, geometry.attributes[name].clone());
  result.applyMatrix4(part.matrix);
  const count = result.attributes.position.count;
  result.setIndex(geometry.index ?? Array.from({ length: count }, (_, i) => i));
  const paint = material.userData.teamPaint;
  const rgb = paint ? [paint, paint, paint] : material.color.toArray();
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set(rgb, i);
  result.setAttribute("color", new T.BufferAttribute(colors, 3));
  return result;
}
