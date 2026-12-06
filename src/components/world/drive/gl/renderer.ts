// A small raw-WebGL renderer for the drive view (MV-W15, D-119): one shader (flat colour per
// vertex, Lambert sun + hemisphere ambient, distance fog, emissive windows at night), static city
// geometry uploaded once per tile and culled by distance, one dynamic buffer for what moves.
// No library: ~300 lines is what the drive route needs, and it keeps the route inside the
// bundle budget (D-101).
import type { Mat4, Vec3 } from './mat';
import { STRIDE } from './mesh';

const VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute float aEmissive;
uniform mat4 uViewProj;
uniform vec3 uLightDir;
uniform vec3 uCameraPos;
uniform float uSun;
uniform float uAmbient;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vColor;
varying float vFog;
void main() {
  vec4 world = vec4(aPos, 1.0);
  gl_Position = uViewProj * world;
  vec3 n = normalize(aNormal);
  float diffuse = max(dot(n, uLightDir), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  float light = uAmbient * (0.6 + 0.4 * hemi) + uSun * diffuse;
  vec3 lit = aColor * light;
  // emissive ≥ 0 glows; emissive < 0 is gloss (the diecast's paint, glass and chrome): a
  // Blinn-Phong highlight from the sun plus a rim sheen so it still reads at night
  float em = max(aEmissive, 0.0);
  float gloss = max(-aEmissive, 0.0);
  vec3 toEye = normalize(uCameraPos - aPos);
  vec3 h = normalize(uLightDir + toEye);
  float spec = pow(max(dot(n, h), 0.0), 40.0) * (uSun * 0.9 + 0.15);
  float rim = pow(1.0 - max(dot(n, toEye), 0.0), 3.0) * (0.12 + 0.1 * uAmbient);
  vColor = mix(lit, aColor, em) + gloss * (spec + rim) * vec3(1.0, 0.98, 0.94);
  float d = distance(aPos, uCameraPos);
  vFog = smoothstep(uFogNear, uFogFar, d) * (1.0 - 0.6 * em);
}`;

const FRAG = `
precision mediump float;
uniform vec3 uFogColor;
varying vec3 vColor;
varying float vFog;
void main() {
  gl_FragColor = vec4(mix(vColor, uFogColor, vFog), 1.0);
}`;

export interface StaticTile {
  cx: number;
  cz: number;
  data: Float32Array;
}

interface GpuTile {
  cx: number;
  cz: number;
  buffer: WebGLBuffer;
  count: number;
}

export interface Lighting {
  sky: Vec3;
  fog: Vec3;
  lightDir: Vec3;
  sun: number;
  ambient: number;
  fogNear: number;
  fogFar: number;
}

export class GLRenderer {
  readonly gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private loc: Record<string, number | WebGLUniformLocation | null> = {};
  private tiles: GpuTile[] = [];
  private dynamicBuffer: WebGLBuffer;
  private dynamicCapacity = 0;
  private width = 1;
  private height = 1;
  /** Tiles farther than this from the camera are skipped (metres). */
  viewDistance = 520;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('webgl_unavailable');
    this.gl = gl;
    this.program = this.compile(VERT, FRAG);
    gl.useProgram(this.program);
    for (const a of ['aPos', 'aNormal', 'aColor', 'aEmissive'])
      this.loc[a] = gl.getAttribLocation(this.program, a);
    for (const u of [
      'uViewProj',
      'uLightDir',
      'uCameraPos',
      'uSun',
      'uAmbient',
      'uFogNear',
      'uFogFar',
      'uFogColor',
    ])
      this.loc[u] = gl.getUniformLocation(this.program, u);
    gl.enable(gl.DEPTH_TEST);
    // no back-face culling: the builders write explicit normals and mixed windings (ribbons,
    // discs, extrusions of either-handed rings); the depth test keeps it correct and the city
    // is far from fill-bound
    gl.disable(gl.CULL_FACE);
    this.dynamicBuffer = gl.createBuffer()!;
  }

  private compile(vs: string, fs: string): WebGLProgram {
    const { gl } = this;
    const mk = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(sh) ?? 'shader');
      return sh;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) ?? 'program');
    return p;
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(1, Math.round(width * dpr));
    this.height = Math.max(1, Math.round(height * dpr));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.gl.viewport(0, 0, this.width, this.height);
  }

  get aspect(): number {
    return this.width / this.height;
  }

  /** Upload the static city (replaces whatever was there). */
  setStatic(tiles: readonly StaticTile[]): void {
    const { gl } = this;
    for (const t of this.tiles) gl.deleteBuffer(t.buffer);
    this.tiles = tiles
      .filter((t) => t.data.length > 0)
      .map((t) => {
        const buffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, t.data, gl.STATIC_DRAW);
        return { cx: t.cx, cz: t.cz, buffer, count: t.data.length / STRIDE };
      });
  }

  private bindAttribs(): void {
    const { gl } = this;
    const bytes = STRIDE * 4;
    const a = (name: string, size: number, offset: number) => {
      const l = this.loc[name] as number;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, bytes, offset * 4);
    };
    a('aPos', 3, 0);
    a('aNormal', 3, 3);
    a('aColor', 3, 6);
    a('aEmissive', 1, 9);
  }

  frame(
    viewProj: Mat4,
    cameraPos: Vec3,
    forward: Vec3,
    light: Lighting,
    dynamic: Float32Array,
    dynamicCount: number
  ): { drawn: number; tiles: number } {
    const { gl } = this;
    gl.clearColor(light.sky[0], light.sky[1], light.sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.loc.uViewProj as WebGLUniformLocation, false, viewProj);
    gl.uniform3fv(this.loc.uLightDir as WebGLUniformLocation, light.lightDir);
    gl.uniform3fv(this.loc.uCameraPos as WebGLUniformLocation, cameraPos);
    gl.uniform1f(this.loc.uSun as WebGLUniformLocation, light.sun);
    gl.uniform1f(this.loc.uAmbient as WebGLUniformLocation, light.ambient);
    gl.uniform1f(this.loc.uFogNear as WebGLUniformLocation, light.fogNear);
    gl.uniform1f(this.loc.uFogFar as WebGLUniformLocation, light.fogFar);
    gl.uniform3fv(this.loc.uFogColor as WebGLUniformLocation, light.fog);
    let drawn = 0;
    let tilesDrawn = 0;
    const r2 = this.viewDistance * this.viewDistance;
    for (const t of this.tiles) {
      const dx = t.cx - cameraPos[0];
      const dz = t.cz - cameraPos[2];
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      // behind the camera (with a margin for the tile's own size)
      if (d2 > 220 * 220 && dx * forward[0] + dz * forward[2] < -120) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, t.buffer);
      this.bindAttribs();
      gl.drawArrays(gl.TRIANGLES, 0, t.count);
      drawn += t.count;
      tilesDrawn++;
    }
    if (dynamicCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dynamicBuffer);
      const needed = dynamicCount * STRIDE;
      if (needed > this.dynamicCapacity) {
        gl.bufferData(gl.ARRAY_BUFFER, dynamic.subarray(0, needed), gl.DYNAMIC_DRAW);
        this.dynamicCapacity = needed;
      } else {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, dynamic.subarray(0, needed));
      }
      this.bindAttribs();
      gl.drawArrays(gl.TRIANGLES, 0, dynamicCount);
      drawn += dynamicCount;
    }
    return { drawn, tiles: tilesDrawn };
  }

  dispose(): void {
    const { gl } = this;
    for (const t of this.tiles) gl.deleteBuffer(t.buffer);
    gl.deleteBuffer(this.dynamicBuffer);
    gl.deleteProgram(this.program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
