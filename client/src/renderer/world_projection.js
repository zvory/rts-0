// Pixi 8.19.0 emits orthographic clip coordinates for built-in batches as
// well as game meshes. Compose the camera homography at the last vertex
// step. Keep homogeneous W for correct perspective texture interpolation.
export function installWorldProjection(app) {
  const { renderer } = app;
  const { shader, gl } = renderer;
  // The hooks belong to this worker renderer and die with its shader system.
  // Use the existing sheet path if a Pixi upgrade changes the contract.
  if (PIXI.VERSION !== "8.19.0" || renderer.context?.webGLVersion !== 2 ||
      !shader?._createProgramData || !shader._setProgram || !shader._getProgramData) return null;
  const create = shader._createProgramData;
  const bind = shader._setProgram;
  const camera = { degrees: 0 };
  shader._createProgramData = function (program) {
    const original = program.vertex;
    program.vertex = original.replace(/void\s+main\s*\(/, "void rtsVertex(") + `
uniform highp vec2 uRtsWorld;
void main() {
  rtsVertex();
  gl_Position.w += gl_Position.y * uRtsWorld.y;
  gl_Position.y *= uRtsWorld.x;
}`;
    try {
      const data = create.call(this, program);
      data.rtsLocation = gl.getUniformLocation(data.program, "uRtsWorld");
      return data;
    } finally { program.vertex = original; }
  };
  shader._setProgram = function (program) {
    bind.call(this, program);
    const data = this._getProgramData(program);
    const degrees = renderer.renderTarget.renderTarget?.isRoot ? camera.degrees : 0;
    if (data.rtsDegrees !== degrees) {
      const angle = degrees * Math.PI / 180;
      gl.uniform2f(data.rtsLocation, Math.cos(angle), Math.sin(angle) / 6);
      data.rtsDegrees = degrees;
    }
  };
  // Flush the last world batch before switching to screen-space overlays.
  app.stage.addChild(new PIXI.RenderContainer({ render: () => { camera.degrees = 0; } }));
  return camera;
}

export function drawWorld(owner) {
  const { app, world, _worldProjection: camera } = owner;
  const { width, height } = app.renderer.screen;
  // A stationary camera should not mark every descendant transform dirty
  // twice per frame. A plain parent contributes the same translation before
  // the world scale. Keep world.x/y usable by offscreen passes and picking.
  owner._projectionOrigin.position.set(-width / 2, -height / 2);
  world.visible = true;
  if (owner._mapTiltPresentation?.mesh) owner._mapTiltPresentation.mesh.visible = false;
  camera.degrees = owner._mapTiltDegrees;
  try { app.render(); }
  finally {
    camera.degrees = 0;
  }
}
