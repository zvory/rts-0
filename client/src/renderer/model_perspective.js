// Express the off-axis camera in units of one model square. The worker
// positions a tilted world in a 2w × 2h virtual sheet before presentation.
export function updateModelPerspective(renderer, instance) {
  const { container, modelSize, modelAnchor } = instance;
  const angle = renderer._mapTiltDegrees * Math.PI / 180;
  if (!angle) {
    instance.perspective = null;
    return;
  }
  const { world } = renderer;
  const { width, height } = renderer.app.renderer.screen;
  const zoom = world.scale.x;
  const x = container.x * zoom + world.x - width;
  const y = container.y * zoom + world.y - height;
  const distance = 3 * height - y * Math.sin(angle);
  if (!(distance > 0)) {
    instance.perspective = null;
    return;
  }
  const p = instance.perspective ??= {};
  p.scale = modelSize * container.scale.x * zoom / distance;
  p.x = x / distance;
  p.y = y * Math.cos(angle) / distance + (.5 - modelAnchor) * p.scale;
}

// Preserve depth on frozen launch points so a later pan can reproject them.
export function modelMuzzle(tip, camera, instance) {
  const { container, modelSize, modelAnchor } = instance;
  const span = modelSize * container.scale.x;
  const depth = tip.applyMatrix4(camera.matrixWorldInverse).z - camera.matrixWorldInverse.elements[14];
  tip.applyMatrix4(camera.projectionMatrix);
  return {
    x: container.x + tip.x * span / 2,
    y: container.y + ((1 - tip.y) / 2 - modelAnchor) * span,
    modelDepth: depth * span / (camera.right - camera.left),
  };
}
