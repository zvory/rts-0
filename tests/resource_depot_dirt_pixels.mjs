// Standalone browser/GPU parity check for the approved canvas-to-PNG replacement.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { APPROVED_SEED, dryHardpackPixels } from '../scripts/art/resource-depot-dirt-pixels.mjs';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox'],
});
try {
  const page = await browser.newPage();
  const result = await page.evaluate(async ({ raw, png }) => {
    const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const original = new OffscreenCanvas(1024, 1024);
    const context = original.getContext('2d');
    const image = context.createImageData(1024, 1024);
    image.data.set(decode(raw));
    context.putImageData(image, 0, 0);
    const baked = await createImageBitmap(new Blob([decode(png)], { type: 'image/png' }), {
      premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none',
    });
    const canvas = new OffscreenCanvas(317, 211);
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL unavailable for hardpack pixel parity');
    const shader = (type, source) => {
      const result = gl.createShader(type);
      gl.shaderSource(result, source); gl.compileShader(result);
      if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(result));
      return result;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER,
      'attribute vec2 p; varying vec2 uv; uniform vec4 rect; void main(){uv=p;gl_Position=vec4((p*rect.zw+rect.xy)*2.0-1.0,0.0,1.0);}'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER,
      'precision mediump float; varying vec2 uv; uniform sampler2D image; void main(){gl_FragColor=texture2D(image,uv);}'));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0, 1,0, 0,1, 0,1, 1,0, 1,1]), gl.STATIC_DRAW);
    const location = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const texture = source => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      return t;
    };
    const before = texture(original), after = texture(baked);
    const draw = (t, rect) => {
      gl.clearColor(.21, .36, .17, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform4fv(gl.getUniformLocation(program, 'rect'), rect);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL hardpack parity draw failed');
      return pixels;
    };
    let state = 4181, samples = 0;
    const random = () => ((state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296);
    for (; samples < 12; samples++) {
      const rect = [random() * .4 - .2, random() * .4 - .2, .3 + random() * 1.5, .3 + random() * 1.5];
      const a = draw(before, rect), b = draw(after, rect);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) throw new Error(`hardpack pixel mismatch in sample ${samples}, byte ${i}: ${a[i]} != ${b[i]}`);
    }
    baked.close();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { samples, changedBytes: 0 };
  }, {
    raw: Buffer.from(dryHardpackPixels(APPROVED_SEED).pixels).toString('base64'),
    png: (await fs.readFile(new URL('../client/assets/terrain/resource-depot-dry-hardpack.png', import.meta.url))).toString('base64'),
  });
  assert.equal(result.samples, 12);
  console.log(`Resource Depot hardpack WebGL parity: ${result.samples} seeded positions/scales, ${result.changedBytes} changed decoded pixel bytes.`);
} finally {
  await browser.close();
}
