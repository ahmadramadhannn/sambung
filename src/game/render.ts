import {
  Camera,
  Euler,
  Geometry,
  Mat3,
  Mat4,
  Mesh,
  Program,
  Quat,
  RenderTarget,
  Texture,
  Transform,
  Vec3,
  type OGLRenderingContext,
} from 'ogl';

export type GL = OGLRenderingContext;

export interface RawGeo {
  pos: number[];
  nor: number[];
  uv: number[];
  idx: number[];
}

export type GameMesh = Mesh & { castShadow?: boolean };

// ---------- color helpers ----------

function s2l(c: number): number {
  return c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function lin3(hex: number): number[] {
  return [s2l(((hex >> 16) & 255) / 255), s2l(((hex >> 8) & 255) / 255), s2l((hex & 255) / 255)];
}

export function scale3(c: number[], k: number): number[] {
  return [c[0] * k, c[1] * k, c[2] * k];
}

export function cssHex(color: string | number): number {
  if (typeof color === 'number') return color;
  const s = color.trim();
  return parseInt(s.startsWith('#') ? s.slice(1) : s, 16);
}

// ---------- primitive generators (raw arrays) ----------

export function boxGeo(w: number, h: number, d: number): RawGeo {
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;
  const faces: { n: [number, number, number]; u: [number, number, number]; v: [number, number, number]; c: [number, number, number]; a: number; b: number }[] = [
    { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1], c: [hx, 0, 0], a: hy, b: hz },
    { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], c: [-hx, 0, 0], a: hz, b: hy },
    { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0], c: [0, hy, 0], a: hz, b: hx },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], c: [0, -hy, 0], a: hx, b: hz },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], c: [0, 0, hz], a: hx, b: hy },
    { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0], c: [0, 0, -hz], a: hy, b: hx },
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const signs: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const f of faces) {
    const base = pos.length / 3;
    for (let i = 0; i < 4; i++) {
      const [su, sv] = signs[i];
      pos.push(
        f.c[0] + f.u[0] * f.a * su + f.v[0] * f.b * sv,
        f.c[1] + f.u[1] * f.a * su + f.v[1] * f.b * sv,
        f.c[2] + f.u[2] * f.a * su + f.v[2] * f.b * sv,
      );
      nor.push(f.n[0], f.n[1], f.n[2]);
      uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { pos, nor, uv, idx };
}

export function planeXZ(w: number, d: number): RawGeo {
  const hx = w / 2;
  const hz = d / 2;
  return {
    pos: [-hx, 0, -hz, -hx, 0, hz, hx, 0, hz, hx, 0, -hz],
    nor: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    uv: [0, 0, 0, 1, 1, 1, 1, 0],
    idx: [0, 1, 2, 0, 2, 3],
  };
}

export function planeXY(w: number, h: number): RawGeo {
  const hx = w / 2;
  const hy = h / 2;
  return {
    pos: [-hx, -hy, 0, hx, -hy, 0, hx, hy, 0, -hx, hy, 0],
    nor: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    uv: [0, 0, 1, 0, 1, 1, 0, 1],
    idx: [0, 1, 2, 0, 2, 3],
  };
}

export function cylGeo(rTop: number, rBot: number, h: number, seg: number): RawGeo {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const half = h / 2;
  for (let y = 0; y < 2; y++) {
    const radius = y === 0 ? rTop : rBot;
    for (let x = 0; x <= seg; x++) {
      const t = (x / seg) * Math.PI * 2;
      const sn = Math.sin(t);
      const cs = Math.cos(t);
      pos.push(radius * sn, y === 0 ? half : -half, radius * cs);
      const nx = sn * h;
      const ny = rBot - rTop;
      const nz = cs * h;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nor.push(nx / nl, ny / nl, nz / nl);
      uv.push(x / seg, 1 - y);
    }
  }
  for (let x = 0; x < seg; x++) {
    const a = x;
    const b = x + seg + 1;
    const c = x + 1 + seg + 1;
    const d = x + 1;
    idx.push(a, b, d, b, c, d);
  }
  if (rTop > 0) {
    const center = pos.length / 3;
    pos.push(0, half, 0);
    nor.push(0, 1, 0);
    uv.push(0.5, 1);
    const ringStart = pos.length / 3;
    for (let x = 0; x <= seg; x++) {
      const t = (x / seg) * Math.PI * 2;
      pos.push(rTop * Math.sin(t), half, rTop * Math.cos(t));
      nor.push(0, 1, 0);
      uv.push(x / seg, 1);
    }
    for (let x = 0; x < seg; x++) idx.push(center, ringStart + x, ringStart + x + 1);
  }
  if (rBot > 0) {
    const center = pos.length / 3;
    pos.push(0, -half, 0);
    nor.push(0, -1, 0);
    uv.push(0.5, 0);
    const ringStart = pos.length / 3;
    for (let x = 0; x <= seg; x++) {
      const t = (x / seg) * Math.PI * 2;
      pos.push(rBot * Math.sin(t), -half, rBot * Math.cos(t));
      nor.push(0, -1, 0);
      uv.push(x / seg, 0);
    }
    for (let x = 0; x < seg; x++) idx.push(center, ringStart + x + 1, ringStart + x);
  }
  return { pos, nor, uv, idx };
}

export function sphereGeo(r: number, wSeg: number, hSeg: number): RawGeo {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const grid: number[][] = [];
  for (let iy = 0; iy <= hSeg; iy++) {
    grid.push([]);
    const v = iy / hSeg;
    const theta = v * Math.PI;
    for (let ix = 0; ix <= wSeg; ix++) {
      const u = ix / wSeg;
      const phi = u * Math.PI * 2;
      const x = -r * Math.cos(phi) * Math.sin(theta);
      const y = r * Math.cos(theta);
      const z = r * Math.sin(phi) * Math.sin(theta);
      grid[iy].push(pos.length / 3);
      pos.push(x, y, z);
      nor.push(x / r, y / r, z / r);
      uv.push(u, 1 - v);
    }
  }
  for (let iy = 0; iy < hSeg; iy++) {
    for (let ix = 0; ix < wSeg; ix++) {
      const a = grid[iy][ix + 1];
      const b = grid[iy][ix];
      const c = grid[iy + 1][ix];
      const d = grid[iy + 1][ix + 1];
      if (iy !== 0) idx.push(a, b, d);
      if (iy !== hSeg - 1) idx.push(b, c, d);
    }
  }
  return { pos, nor, uv, idx };
}

export function torusGeo(radius: number, tube: number, radialSeg: number, tubularSeg: number): RawGeo {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= radialSeg; j++) {
    const v = (j / radialSeg) * Math.PI * 2;
    for (let i = 0; i <= tubularSeg; i++) {
      const u = (i / tubularSeg) * Math.PI * 2;
      const cx = (radius + tube * Math.cos(v)) * Math.cos(u);
      const cy = (radius + tube * Math.cos(v)) * Math.sin(u);
      const cz = tube * Math.sin(v);
      pos.push(cx, cy, cz);
      nor.push(Math.cos(v) * Math.cos(u), Math.cos(v) * Math.sin(u), Math.sin(v));
      uv.push(i / tubularSeg, j / radialSeg);
    }
  }
  for (let j = 1; j <= radialSeg; j++) {
    for (let i = 1; i <= tubularSeg; i++) {
      const a = (tubularSeg + 1) * j + i - 1;
      const b = (tubularSeg + 1) * (j - 1) + i - 1;
      const c = (tubularSeg + 1) * (j - 1) + i;
      const d = (tubularSeg + 1) * j + i;
      idx.push(a, b, d, b, c, d);
    }
  }
  return { pos, nor, uv, idx };
}

function normTo(v: number[], r: number): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [(v[0] / l) * r, (v[1] / l) * r, (v[2] / l) * r];
}

export function icosaGeo(r: number, detail: number): RawGeo {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts: number[][] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ];
  const faces = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  let tris: number[][][] = faces.map((f) => f.map((i) => verts[i]));
  for (let d = 0; d < detail; d++) {
    const next: number[][][] = [];
    for (const [a, b, c] of tris) {
      const ab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const bc = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2];
      const ca = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2, (c[2] + a[2]) / 2];
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    tris = next;
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  for (const [a, b, c] of tris) {
    const na = normTo(a, r);
    const nb = normTo(b, r);
    const nc = normTo(c, r);
    const e1 = [nb[0] - na[0], nb[1] - na[1], nb[2] - na[2]];
    const e2 = [nc[0] - na[0], nc[1] - na[1], nc[2] - na[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1];
    let ny = e1[2] * e2[0] - e1[0] * e2[2];
    let nz = e1[0] * e2[1] - e1[1] * e2[0];
    const cx = (na[0] + nb[0] + nc[0]) / 3;
    const cy = (na[1] + nb[1] + nc[1]) / 3;
    const cz = (na[2] + nb[2] + nc[2]) / 3;
    if (nx * cx + ny * cy + nz * cz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      pos.push(...na, ...nc, ...nb);
    } else {
      pos.push(...na, ...nb, ...nc);
    }
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    for (let k = 0; k < 3; k++) {
      nor.push(nx, ny, nz);
      uv.push(0, 0);
    }
  }
  return { pos, nor, uv, idx: [] };
}

export function ringGeo(inner: number, outer: number, seg: number): RawGeo {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    pos.push(inner * c, 0, inner * s, outer * c, 0, outer * s);
    nor.push(0, 1, 0, 0, 1, 0);
    uv.push(0, 0, 0, 0);
  }
  for (let i = 0; i < seg; i++) {
    const in0 = i * 2;
    const out0 = i * 2 + 1;
    const in1 = (i + 1) * 2;
    const out1 = (i + 1) * 2 + 1;
    idx.push(in0, out1, out0, in0, in1, out1);
  }
  return { pos, nor, uv, idx };
}

// ---------- transforms & merging ----------

export function trs(
  x: number,
  y: number,
  z: number,
  ry = 0,
  scale: number | [number, number, number] = 1,
  rx = 0,
  rz = 0,
): Mat4 {
  const q = new Quat().fromEuler(new Euler(rx, ry, rz, 'XYZ'));
  const s: [number, number, number] = typeof scale === 'number' ? [scale, scale, scale] : scale;
  return new Mat4().compose(q, new Vec3(x, y, z), new Vec3(s[0], s[1], s[2]));
}

export function xformGeo(g: RawGeo, m: Mat4): RawGeo {
  const nm = new Mat3().getNormalMatrix(m);
  const outP: number[] = new Array(g.pos.length);
  const outN: number[] = new Array(g.nor.length);
  const v = new Vec3();
  for (let i = 0; i < g.pos.length; i += 3) {
    v.set(g.pos[i], g.pos[i + 1], g.pos[i + 2]).applyMatrix4(m);
    outP[i] = v[0];
    outP[i + 1] = v[1];
    outP[i + 2] = v[2];
  }
  for (let i = 0; i < g.nor.length; i += 3) {
    v.set(g.nor[i], g.nor[i + 1], g.nor[i + 2]).applyMatrix3(nm).normalize();
    outN[i] = v[0];
    outN[i + 1] = v[1];
    outN[i + 2] = v[2];
  }
  return { pos: outP, nor: outN, uv: g.uv.slice(), idx: g.idx.slice() };
}

export class GeoBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];

  add(g: RawGeo, m?: Mat4): this {
    const gg = m ? xformGeo(g, m) : g;
    const base = this.pos.length / 3;
    for (let i = 0; i < gg.pos.length; i++) this.pos.push(gg.pos[i]);
    for (let i = 0; i < gg.nor.length; i++) this.nor.push(gg.nor[i]);
    for (let i = 0; i < gg.uv.length; i++) this.uv.push(gg.uv[i]);
    for (let i = 0; i < gg.idx.length; i++) this.idx.push(gg.idx[i] + base);
    return this;
  }

  build(): RawGeo {
    return { pos: this.pos, nor: this.nor, uv: this.uv, idx: this.idx };
  }
}

function quatFromUnitVectors(a: Vec3, b: Vec3): Quat {
  const w = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (w < 1e-6) {
    return new Quat().fromAxisAngle(new Vec3(1, 0, 0), Math.PI);
  }
  return new Quat(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], w).normalize();
}

export function tubeGeo(a: [number, number, number], b: [number, number, number], r: number, seg = 6): RawGeo {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const dir = new Vec3(dx / len, dy / len, dz / len);
  const q = quatFromUnitVectors(new Vec3(0, 1, 0), dir);
  const m = new Mat4().compose(q, new Vec3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new Vec3(1, 1, 1));
  return xformGeo(cylGeo(r, r, len, seg), m);
}

// ---------- GL geometry / instancing ----------

export function makeGeometry(gl: GL, raw: RawGeo): Geometry {
  const attrs: Record<string, any> = {
    position: { size: 3, data: new Float32Array(raw.pos) },
    normal: { size: 3, data: new Float32Array(raw.nor) },
    uv: { size: 2, data: new Float32Array(raw.uv) },
  };
  if (raw.idx.length) {
    attrs.index = { data: raw.pos.length / 3 > 65535 ? new Uint32Array(raw.idx) : new Uint16Array(raw.idx) };
  }
  return new Geometry(gl, attrs);
}

export interface InstancedData {
  geometry: Geometry;
  matrices: Float32Array;
  colors: Float32Array | null;
  count: number;
  setMatrix(i: number, m: Mat4): void;
  setColor(i: number, hex: number): void;
  flush(): void;
}

export function makeInstanced(gl: GL, raw: RawGeo, count: number, withColor: boolean): InstancedData {
  const matrices = new Float32Array(count * 16);
  const colors = withColor ? new Float32Array(count * 3) : null;
  const attrs: Record<string, any> = {
    position: { size: 3, data: new Float32Array(raw.pos) },
    normal: { size: 3, data: new Float32Array(raw.nor) },
    uv: { size: 2, data: new Float32Array(raw.uv) },
    instanceMatrix: { size: 16, data: matrices, instanced: 1 },
  };
  if (raw.idx.length) {
    attrs.index = { data: raw.pos.length / 3 > 65535 ? new Uint32Array(raw.idx) : new Uint16Array(raw.idx) };
  }
  if (colors) attrs.instanceColor = { size: 3, data: colors, instanced: 1 };
  const geometry = new Geometry(gl, attrs);
  return {
    geometry,
    matrices,
    colors,
    count,
    setMatrix(i, m) {
      const o = i * 16;
      for (let k = 0; k < 16; k++) matrices[o + k] = m[k];
    },
    setColor(i, hex) {
      if (!colors) return;
      const c = lin3(hex);
      colors[i * 3] = c[0];
      colors[i * 3 + 1] = c[1];
      colors[i * 3 + 2] = c[2];
    },
    flush() {
      const a = geometry.attributes;
      if (a.instanceMatrix) a.instanceMatrix.needsUpdate = true;
      if (a.instanceColor) a.instanceColor.needsUpdate = true;
    },
  };
}

export function instancedMesh(gfx: Gfx, data: InstancedData, program: Program, castShadow = true): GameMesh {
  const mesh = new Mesh(gfx.gl, { geometry: data.geometry, program, frustumCulled: false }) as GameMesh;
  mesh.castShadow = castShadow;
  return mesh;
}

export function addChildren(parent: Transform, ...children: Transform[]): void {
  for (const c of children) parent.addChild(c);
}

// ---------- shaders ----------

const TONEMAP_GLSL = `
vec3 aces(vec3 color) {
  const mat3 ACESInputMat = mat3(
    0.59719, 0.07600, 0.02840,
    0.35458, 0.90834, 0.13383,
    0.04823, 0.01566, 0.83777
  );
  const mat3 ACESOutputMat = mat3(
    1.60475, -0.10208, -0.00327,
    -0.53108, 1.10813, -0.07276,
    -0.07367, -0.00605, 1.07602
  );
  color *= uExposure / 0.6;
  color = ACESInputMat * color;
  color = (color * (color + 0.0245786) - 0.000090537) / (color * (0.983729 * color + 0.4329510) + 0.238081);
  color = ACESOutputMat * color;
  return clamp(color, 0.0, 1.0);
}
vec3 toSrgb(vec3 c) {
  return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
}
`;

function litVertex(inst: boolean, instColor: boolean): string {
  return `${inst ? '#define INSTANCED\n' : ''}${instColor ? '#define INSTANCED_COLOR\n' : ''}
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
#ifdef INSTANCED
attribute mat4 instanceMatrix;
#endif
#ifdef INSTANCED_COLOR
attribute vec3 instanceColor;
#endif
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
varying vec3 vWorld;
varying vec3 vNormalV;
varying vec2 vUv;
varying vec3 vInst;
void main() {
  mat4 world = modelMatrix;
#ifdef INSTANCED
  world = modelMatrix * instanceMatrix;
#endif
  vec4 wp = world * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalV = mat3(world) * normal;
  vUv = uv;
#ifdef INSTANCED_COLOR
  vInst = instanceColor;
#else
  vInst = vec3(1.0);
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
}

function litFragment(def: string): string {
  return `${def}
precision highp float;
varying vec3 vWorld;
varying vec3 vNormalV;
varying vec2 vUv;
varying vec3 vInst;
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uOpacity;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uExposure;
uniform mat4 uShadowMatrix;
uniform sampler2D uShadowMap;
uniform vec2 uShadowTexel;
uniform vec3 cameraPosition;
${TONEMAP_GLSL}
float unpackDepth(vec4 rgba) {
  return dot(rgba, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0));
}
float shadowFactor(vec3 world, vec3 n) {
  vec4 sc = uShadowMatrix * vec4(world + n * 0.5, 1.0);
  vec3 p = sc.xyz * 0.5 + 0.5;
  if (p.x < 0.002 || p.x > 0.998 || p.y < 0.002 || p.y > 0.998 || p.z > 1.0) return 1.0;
  float d = p.z - 0.0006;
  float s = 0.0;
  for (int sx = -1; sx <= 1; sx++) {
    for (int sy = -1; sy <= 1; sy++) {
      s += step(d, unpackDepth(texture2D(uShadowMap, p.xy + vec2(float(sx), float(sy)) * uShadowTexel)));
    }
  }
  return s / 9.0;
}
void main() {
  vec3 N = normalize(vNormalV);
  vec3 base = uColor * vInst;
#ifdef BUILDING
  {
    float sbWall = 1.0 - step(0.5, abs(N.y));
    float sbSideX = step(0.5, abs(N.x));
    float sbU = mix(vWorld.x, vWorld.z, sbSideX);
    float sbV = vWorld.y;
    vec2 sbG = vec2(sbU / 3.0, sbV / 3.3);
    vec2 sbCell = floor(sbG);
    vec2 sbF = fract(sbG);
    float sbWin = step(0.18, sbF.x) * step(sbF.x, 0.82) * step(0.22, sbF.y) * step(sbF.y, 0.8);
    sbWin *= step(1.4, sbV) * sbWall;
    float sbRnd = fract(sin(dot(sbCell, vec2(12.9898, 78.233))) * 43758.5453);
    vec3 sbGlass = mix(vec3(0.13, 0.19, 0.26), vec3(0.40, 0.55, 0.66), sbF.y * 0.6 + sbRnd * 0.3);
    vec3 sbLit = vec3(1.0, 0.83, 0.52);
    vec3 sbWinCol = mix(sbGlass, sbLit, step(0.8, sbRnd) * 0.85);
    vec3 sbWallCol = base * (0.9 + 0.1 * step(0.5, fract(sbV / 3.3)));
    sbWallCol *= mix(0.84, 1.0, step(3.3, sbV));
    vec3 sbRoof = base * 0.7;
    vec3 sbCol = mix(sbWallCol, sbRoof, step(0.5, N.y));
    sbCol = mix(sbCol, sbWinCol, sbWin);
    base = sbCol;
  }
#endif
  float sh = shadowFactor(vWorld, N);
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 hemi = mix(uHemiGround, uHemiSky, 0.5 + 0.5 * N.y);
  vec3 col = base * (hemi + uSunColor * ndl * sh) + uEmissive;
  float dist = length(vWorld - cameraPosition);
  float fogF = smoothstep(uFogNear, uFogFar, dist);
  col = mix(col, uFogColor, fogF);
  vec3 disp = toSrgb(aces(col));
#ifdef GLASS
  gl_FragColor = vec4(disp, uOpacity);
#else
  gl_FragColor = vec4(disp, 1.0);
#endif
}`;
}

const SKY_VERT = `
attribute vec3 position;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = `
precision highp float;
uniform vec3 topColor;
uniform vec3 midColor;
uniform vec3 horizonColor;
varying vec3 vDir;
void main() {
  float h = clamp(normalize(vDir).y, -0.2, 1.0);
  vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.22, h));
  col = mix(col, topColor, smoothstep(0.18, 0.72, h));
  gl_FragColor = vec4(col, 1.0);
}`;

const UNLIT_VERT = `
attribute vec3 position;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
void main() {
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;

const UNLIT_FRAG = `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uExposure;
${TONEMAP_GLSL}
void main() {
  gl_FragColor = vec4(toSrgb(aces(uColor)), uOpacity);
}`;

const TEX_VERT = `
attribute vec3 position;
attribute vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;

const TEX_FRAG = `
precision highp float;
uniform sampler2D uTex;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uTex, vUv);
  if (c.a < 0.03) discard;
  gl_FragColor = c;
}`;

function depthVertex(inst: boolean): string {
  return `${inst ? '#define INSTANCED\n' : ''}
attribute vec3 position;
#ifdef INSTANCED
attribute mat4 instanceMatrix;
#endif
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
varying float vDepth;
void main() {
  mat4 world = modelMatrix;
#ifdef INSTANCED
  world = modelMatrix * instanceMatrix;
#endif
  vec4 cp = projectionMatrix * viewMatrix * world * vec4(position, 1.0);
  vDepth = cp.z * 0.5 + 0.5;
  gl_Position = cp;
}`;
}

const DEPTH_FRAG = `
precision highp float;
varying float vDepth;
void main() {
  float d = clamp(vDepth, 0.0, 1.0);
  vec4 enc = fract(vec4(1.0, 255.0, 65025.0, 16581375.0) * d);
  enc -= enc.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
  gl_FragColor = enc;
}`;

// ---------- graphics context ----------

export interface Env {
  sunDir: { value: number[] };
  sunColor: { value: number[] };
  hemiSky: { value: number[] };
  hemiGround: { value: number[] };
  fogColor: { value: number[] };
  fogNear: { value: number };
  fogFar: { value: number };
  exposure: { value: number };
  shadowMatrix: { value: Mat4 };
  shadowMap: { value: Texture };
  shadowTexel: { value: number[] };
}

export interface Gfx {
  gl: GL;
  env: Env;
  lit: Program;
  litInst: Program;
  litInstColor: Program;
  building: Program;
  glass: Program;
  unlit: Program;
  unlitTex: Program;
  sky: Program;
  depthPlain: Program;
  depthInst: Program;
  shadowTarget: RenderTarget;
  shadowCam: Camera;
  shadowSize: number;
  sunOffset: Vec3;
}

function baseUniforms(): Record<string, { value: unknown }> {
  return {
    modelMatrix: { value: null },
    viewMatrix: { value: null },
    modelViewMatrix: { value: null },
    normalMatrix: { value: null },
    projectionMatrix: { value: null },
    cameraPosition: { value: null },
  };
}

function litUniforms(env: Env): Record<string, any> {
  return {
    ...baseUniforms(),
    uColor: { value: [1, 1, 1] },
    uEmissive: { value: [0, 0, 0] },
    uOpacity: { value: 1 },
    uSunDir: env.sunDir,
    uSunColor: env.sunColor,
    uHemiSky: env.hemiSky,
    uHemiGround: env.hemiGround,
    uFogColor: env.fogColor,
    uFogNear: env.fogNear,
    uFogFar: env.fogFar,
    uExposure: env.exposure,
    uShadowMatrix: env.shadowMatrix,
    uShadowMap: env.shadowMap,
    uShadowTexel: env.shadowTexel,
  };
}

export function createGfx(gl: GL): Gfx {
  // OGL caches depthFunc=LEQUAL from startup and never sets it, while real GL defaults to LESS;
  // sync the actual state so later layers pass on quantized depth ties at long range.
  gl.depthFunc(gl.LEQUAL);
  const shadowSize = 2048;
  const shadowTarget = new RenderTarget(gl, {
    width: shadowSize,
    height: shadowSize,
    color: 1,
    depth: true,
    minFilter: gl.NEAREST,
    magFilter: gl.NEAREST,
    wrapS: gl.CLAMP_TO_EDGE,
    wrapT: gl.CLAMP_TO_EDGE,
  });
  const shadowCam = new Camera(gl, { near: 10, far: 720, left: -135, right: 135, bottom: -135, top: 135 });
  const sunOffset = new Vec3(-200, 310, 115);
  const sunLen = Math.hypot(sunOffset[0], sunOffset[1], sunOffset[2]);

  const env: Env = {
    sunDir: { value: [sunOffset[0] / sunLen, sunOffset[1] / sunLen, sunOffset[2] / sunLen] },
    sunColor: { value: scale3(lin3(0xfff1d6), 2.35 / Math.PI) },
    hemiSky: { value: scale3(lin3(0xcfe4ff), 0.95 / Math.PI) },
    hemiGround: { value: scale3(lin3(0x8a7f6a), 0.95 / Math.PI) },
    fogColor: { value: lin3(0xe9dfcd) },
    fogNear: { value: 300 },
    fogFar: { value: 1150 },
    exposure: { value: 1.05 },
    shadowMatrix: { value: shadowCam.projectionViewMatrix },
    shadowMap: { value: shadowTarget.texture },
    shadowTexel: { value: [1 / shadowSize, 1 / shadowSize] },
  };

  const glassUniforms = litUniforms(env);
  glassUniforms.uColor.value = lin3(0xbfe4ff);
  glassUniforms.uOpacity.value = 0.22;

  const gfx: Gfx = {
    gl,
    env,
    lit: new Program(gl, { vertex: litVertex(false, false), fragment: litFragment(''), uniforms: litUniforms(env) }),
    litInst: new Program(gl, { vertex: litVertex(true, false), fragment: litFragment(''), uniforms: litUniforms(env) }),
    litInstColor: new Program(gl, { vertex: litVertex(true, true), fragment: litFragment(''), uniforms: litUniforms(env) }),
    building: new Program(gl, {
      vertex: litVertex(true, true),
      fragment: litFragment('#define BUILDING'),
      uniforms: litUniforms(env),
    }),
    glass: new Program(gl, {
      vertex: litVertex(false, false),
      fragment: litFragment('#define GLASS'),
      uniforms: glassUniforms,
      transparent: true,
      depthWrite: false,
      cullFace: false,
    }),
    unlit: new Program(gl, {
      vertex: UNLIT_VERT,
      fragment: UNLIT_FRAG,
      uniforms: { ...baseUniforms(), uColor: { value: [1, 1, 1] }, uOpacity: { value: 1 }, uExposure: env.exposure },
      transparent: true,
      depthWrite: false,
      cullFace: false,
    }),
    unlitTex: new Program(gl, {
      vertex: TEX_VERT,
      fragment: TEX_FRAG,
      uniforms: { ...baseUniforms(), uTex: { value: null } },
      transparent: true,
      depthWrite: false,
      cullFace: false,
    }),
    sky: new Program(gl, {
      vertex: SKY_VERT,
      fragment: SKY_FRAG,
      uniforms: {
        ...baseUniforms(),
        topColor: { value: lin3(0x3f7fce) },
        midColor: { value: lin3(0x8fc0ec) },
        horizonColor: { value: lin3(0xf3e3c8) },
      },
      depthTest: false,
      depthWrite: false,
      cullFace: false,
    }),
    depthPlain: new Program(gl, { vertex: depthVertex(false), fragment: DEPTH_FRAG, uniforms: baseUniforms() }),
    depthInst: new Program(gl, { vertex: depthVertex(true), fragment: DEPTH_FRAG, uniforms: baseUniforms() }),
    shadowTarget,
    shadowCam,
    shadowSize,
    sunOffset,
  };

  shadowCam.position.copy(sunOffset);
  shadowCam.lookAt(new Vec3(0, 0, 0));
  shadowCam.updateMatrixWorld();
  return gfx;
}

// ---------- mesh helpers ----------

export function setLitMaterial(
  mesh: Mesh,
  prog: Program,
  color: number | number[],
  emissiveHex?: number,
  emissiveIntensity = 1,
): Mesh {
  const c = typeof color === 'number' ? lin3(color) : color;
  const e = emissiveHex !== undefined ? scale3(lin3(emissiveHex), emissiveIntensity) : [0, 0, 0];
  mesh.onBeforeRender(() => {
    prog.uniforms.uColor.value = c;
    prog.uniforms.uEmissive.value = e;
  });
  return mesh;
}

export interface SolidOpts {
  emissive?: number;
  emissiveIntensity?: number;
  castShadow?: boolean;
}

export function solid(gfx: Gfx, raw: RawGeo, color: number | number[], opts: SolidOpts = {}): GameMesh {
  const mesh = new Mesh(gfx.gl, { geometry: makeGeometry(gfx.gl, raw), program: gfx.lit }) as GameMesh;
  setLitMaterial(mesh, gfx.lit, color, opts.emissive, opts.emissiveIntensity ?? 1);
  mesh.castShadow = !!opts.castShadow;
  return mesh;
}

export function glassMesh(gfx: Gfx, raw: RawGeo): Mesh {
  return new Mesh(gfx.gl, { geometry: makeGeometry(gfx.gl, raw), program: gfx.glass });
}

export function canvasTexture(gl: GL, canvas: HTMLCanvasElement): Texture {
  return new Texture(gl, {
    image: canvas,
    generateMipmaps: false,
    minFilter: gl.LINEAR,
    magFilter: gl.LINEAR,
    anisotropy: 4,
    flipY: true,
  });
}

export function texturedQuad(gfx: Gfx, w: number, h: number, tex: Texture): Mesh {
  const mesh = new Mesh(gfx.gl, { geometry: makeGeometry(gfx.gl, planeXY(w, h)), program: gfx.unlitTex });
  mesh.onBeforeRender(() => {
    gfx.unlitTex.uniforms.uTex.value = tex;
  });
  return mesh;
}
