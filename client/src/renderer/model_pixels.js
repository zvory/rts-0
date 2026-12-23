// Keep the model pass on the shared context. Copy the winning depth alongside
// color so Pixi can still insert sprites between overlapping model bodies.
export class ModelPixels {
  constructor(T) {
    const target = this.target = new T.WebGLRenderTarget(1, 1, {
      minFilter: T.NearestFilter, magFilter: T.NearestFilter,
      depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
      colorSpace: T.SRGBColorSpace,
    });
    // Match the borrowed framebuffer's tone mapping and store the encoded
    // bytes directly. The copy shader must not apply another color transfer.
    target.isXRRenderTarget = true;
    target.texture.internalFormat = "RGBA8";
    this.camera = new T.Camera();
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { colorMap: { value: target.texture }, depthMap: { value: target.depthTexture } },
      vertexShader: `
        varying vec2 coord;
        void main() {
          coord = uv;
          gl_Position = vec4(position.xy, 0., 1.);
        }`,
      fragmentShader: `
        uniform sampler2D colorMap;
        uniform highp sampler2D depthMap;
        varying vec2 coord;
        void main() {
          vec4 color = texture2D(colorMap, coord);
          if (color.a == 0.) discard;
          gl_FragColor = color;
          gl_FragDepth = texture2D(depthMap, coord).r;
        }`,
    }));
    this.quad.frustumCulled = false;
  }

  begin(gpu, width, height, resolution) {
    this.target.setSize(sampleCount(width, resolution), sampleCount(height, resolution));
    gpu.setRenderTarget(this.target);
    gpu.clear(true, true, false);
  }

  destroy() {
    this.quad.geometry.dispose();
    this.quad.material.dispose();
    this.target.dispose();
  }
}

// Undo framebuffer rounding before halving so fractional resolutions don't
// add a column to an even CSS viewport. Never supersample a low-res target.
function sampleCount(pixels, resolution) {
  const cssPixels = Math.round(pixels / resolution);
  return Math.max(1, Math.min(pixels, Math.ceil(cssPixels / 2)));
}
