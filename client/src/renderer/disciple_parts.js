// Repeated cloth bands, straps and ornaments use the same primitive objects.
// Preserve independent poses and shadow order, including during a fall.
export function groupDiscipleParts(root) {
  const shapes = new Map();
  let nextId = 0;
  root.traverse(part => {
    if (!part.isMesh || part.isInstancedMesh || part.material.transparent) return;
    const key = part.geometry.id + ":" + part.material.id;
    const first = shapes.get(key);
    if (!first) {
      shapes.set(key, part);
      return;
    }
    const shape = first.userData.batchPart ??= { id: nextId++, copies: 1 };
    part.userData.batchPart = shape;
    shape.copies++;
  });
}
