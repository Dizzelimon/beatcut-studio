export interface WebGLPostFxParams {
  time: number;
  bass: number;
  bloom: number;     // 0..1
  rgbSplit: number;  // 0..1
  glitch: number;    // 0..1
  scanlines: number; // 0..1
  vignette: number;  // 0..1
  zoom: number;      // 1 = normal
  rotation: number;  // degrees
}

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision mediump float;
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_tex;
uniform vec2 u_res;
uniform float u_time;
uniform float u_bass;
uniform float u_bloom;
uniform float u_rgbSplit;
uniform float u_glitch;
uniform float u_scanlines;
uniform float u_vignette;
uniform float u_zoom;
uniform float u_rot;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec2 centered = uv - 0.5;

  // Camera zoom & rotation (from Keyframes + Bass Zoom)
  float c = cos(u_rot);
  float s = sin(u_rot);
  mat2 rotM = mat2(c, -s, s, c);
  centered = rotM * (centered / max(0.35, u_zoom));
  uv = centered + 0.5;

  // VHS / Cyberpunk horizontal slice glitch
  if (u_glitch > 0.01) {
    float slice = floor(uv.y * 28.0);
    float rnd = hash11(slice + floor(u_time * 18.0));
    if (rnd > 1.0 - u_glitch * (0.28 + u_bass * 0.45)) {
      float shift = (hash11(slice * 3.1 + u_time) - 0.5) * 0.09 * u_glitch * (0.5 + u_bass);
      uv.x = fract(uv.x + shift);
    }
  }

  // Chromatic aberration (RGB split)
  float splitAmt = u_rgbSplit * 0.012 * (0.4 + u_bass * 1.1);
  vec2 dir = normalize(centered + vec2(0.0001));
  float r = texture(u_tex, clamp(uv + dir * splitAmt, 0.001, 0.999)).r;
  float g = texture(u_tex, clamp(uv, 0.001, 0.999)).g;
  float b = texture(u_tex, clamp(uv - dir * splitAmt, 0.001, 0.999)).b;
  float a = texture(u_tex, clamp(uv, 0.001, 0.999)).a;
  vec3 col = vec3(r, g, b);

  // Hardware 8-tap radial bloom
  if (u_bloom > 0.01) {
    vec2 px = (3.5 + u_bass * 4.0) / max(u_res, vec2(1.0));
    vec3 glow = vec3(0.0);
    glow += texture(u_tex, clamp(uv + vec2( px.x,  0.0), 0.001, 0.999)).rgb;
    glow += texture(u_tex, clamp(uv + vec2(-px.x,  0.0), 0.001, 0.999)).rgb;
    glow += texture(u_tex, clamp(uv + vec2( 0.0,  px.y), 0.001, 0.999)).rgb;
    glow += texture(u_tex, clamp(uv + vec2( 0.0, -px.y), 0.001, 0.999)).rgb;
    glow += texture(u_tex, clamp(uv + vec2( px.x,  px.y) * 1.4, 0.001, 0.999)).rgb;
    glow += texture(u_tex, clamp(uv + vec2(-px.x,  px.y) * 1.4, 0.001, 0.999)).rgb;
    glow += texture(u_tex, clamp(uv + vec2( px.x, -px.y) * 1.4, 0.001, 0.999)).rgb;
    glow += texture(u_tex, clamp(uv + vec2(-px.x, -px.y) * 1.4, 0.001, 0.999)).rgb;
    glow *= 0.125;
    vec3 bright = max(glow - vec3(0.22), vec3(0.0));
    col += bright * u_bloom * (0.75 + u_bass * 0.85);
  }

  // CRT Scanlines
  if (u_scanlines > 0.01) {
    float scan = sin(uv.y * u_res.y * 1.15) * 0.5 + 0.5;
    col *= 1.0 - u_scanlines * 0.28 * scan;
  }

  // Vignette
  if (u_vignette > 0.01) {
    float d = length(v_uv - 0.5) * 1.414;
    float vig = smoothstep(0.42, 1.15, d);
    col *= 1.0 - vig * u_vignette * 0.82;
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), a);
}`;

export class WebGL2PostFx {
  private canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private failed = false;

  private init(width: number, height: number): boolean {
    if (this.failed) return false;
    if (!this.canvas) {
      if (typeof OffscreenCanvas !== 'undefined') {
        this.canvas = new OffscreenCanvas(width, height);
      } else if (typeof document !== 'undefined') {
        const el = document.createElement('canvas');
        el.width = width;
        el.height = height;
        this.canvas = el;
      } else {
        this.failed = true;
        return false;
      }
      const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
      if (!gl) {
        this.failed = true;
        return false;
      }
      const vs = gl.createShader(gl.VERTEX_SHADER);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      if (!vs || !fs) { this.failed = true; return false; }
      gl.shaderSource(vs, VERT_SRC);
      gl.compileShader(vs);
      gl.shaderSource(fs, FRAG_SRC);
      gl.compileShader(fs);
      if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS) || !gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        this.failed = true;
        return false;
      }
      const prog = gl.createProgram();
      if (!prog) { this.failed = true; return false; }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        this.failed = true;
        return false;
      }
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      this.gl = gl;
      this.program = prog;
      this.texture = tex;
      for (const name of ['u_res', 'u_time', 'u_bass', 'u_bloom', 'u_rgbSplit', 'u_glitch', 'u_scanlines', 'u_vignette', 'u_zoom', 'u_rot']) {
        this.uniforms[name] = gl.getUniformLocation(prog, name);
      }
    }

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    return Boolean(this.gl && this.program && this.texture);
  }

  /**
   * Применяет GPU-шейдеры WebGL2 поверх 2D-кадра и возвращает готовый CanvasImageSource (или null при недоступности WebGL2).
   */
  apply(source: HTMLCanvasElement | OffscreenCanvas, width: number, height: number, params: WebGLPostFxParams): HTMLCanvasElement | OffscreenCanvas | null {
    if (!this.init(width, height) || !this.gl || !this.program || !this.texture || !this.canvas) return null;
    const gl = this.gl;
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    gl.uniform2f(this.uniforms.u_res, width, height);
    gl.uniform1f(this.uniforms.u_time, params.time);
    gl.uniform1f(this.uniforms.u_bass, params.bass);
    gl.uniform1f(this.uniforms.u_bloom, params.bloom);
    gl.uniform1f(this.uniforms.u_rgbSplit, params.rgbSplit);
    gl.uniform1f(this.uniforms.u_glitch, params.glitch);
    gl.uniform1f(this.uniforms.u_scanlines, params.scanlines);
    gl.uniform1f(this.uniforms.u_vignette, params.vignette);
    gl.uniform1f(this.uniforms.u_zoom, params.zoom);
    gl.uniform1f(this.uniforms.u_rot, (params.rotation * Math.PI) / 180);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}
