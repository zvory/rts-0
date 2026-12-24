// Only consecutive bases on the ground layer can share a display object.
// Lips remain ordinary meshes, sorted separately among the moving units.
const trenchPipe = {
  validateRenderable(run) { return run.membersChanged; },
  updateRenderable(run) { run.submit(); },
  destroy() {},
};

function invalidate(run, membership) {
  if (membership) run.membersChanged = true;
  if (!run.parentRenderGroup || run.didViewUpdate) return;
  run.didViewUpdate = true;
  run.parentRenderGroup.onChildViewUpdate(run);
}

function startRun(P, layer, renderer) {
  renderer.renderPipes.rtsTrenches = trenchPipe;
  const run = new P.Container();
  run.renderPipeId = "rtsTrenches";
  run.items = new Set();
  run.submit = instructions => {
    const { batch, blendMode } = renderer.renderPipes;
    if (instructions) blendMode.pushBlendMode(run, run.groupBlendMode, instructions);
    for (const mesh of run.items) {
      if (!mesh.visible) continue;
      mesh.transform.appendFrom(mesh.local, run.groupTransform);
      if (instructions) batch.addToBatch(mesh, instructions);
      else mesh._batcher.updateElement(mesh);
    }
    if (instructions) blendMode.popBlendMode(instructions);
    run.didViewUpdate = run.membersChanged = false;
  };
  run.collectRenderablesSimple = run.submit;
  layer.addChild(run);
  return run;
}

export function makeTrenchBase(P, layer, renderer, texture, trench) {
  const last = layer.children.at(-1);
  const run = last?.renderPipeId === "rtsTrenches" ? last : startRun(P, layer, renderer);
  const mesh = new P.BatchableMesh();
  mesh.renderable = run;
  mesh.local = new P.Matrix(1, 0, 0, 1, trench.x, trench.y);
  mesh.transform = new P.Matrix();
  mesh.roundPixels = renderer._roundPixels;
  mesh.geometry = new P.PerspectivePlaneGeometry({
    width: texture.width, height: texture.height, verticesX: 3, verticesY: 3,
  });
  mesh.setTexture(texture);
  mesh.visible = false;
  run.items.add(mesh);
  return {
    get visible() { return mesh.visible; },
    set visible(value) {
      if (value === mesh.visible) return;
      mesh.visible = value;
      invalidate(run, true);
    },
    setCorners(x0, y0, x1, y1, x2, y2, x3, y3) {
      mesh.geometry.setCorners(x0, y0, x1, y1, x2, y2, x3, y3);
      invalidate(run, false);
    },
    destroy() {
      const wasVisible = mesh.visible;
      run.items.delete(mesh);
      mesh.geometry.destroy();
      mesh.reset();
      if (!run.items.size) run.destroy();
      else if (wasVisible) invalidate(run, true);
    },
  };
}
