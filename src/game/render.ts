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
import { createSlicer } from './schedule';
import { VIEW } from './worldMeta';

export type GL = OGLRenderingContext;

export interface RawGeo {
  pos: number[];
  nor: number[];
  uv: number[];
  idx: number[];
  /** optional baked tint: rgb = linear base color, a = emissive factor */
  col?: number[];
}

export type GameMesh = Mesh & { castShadow?: boolean };

const WHITE: number[] = [1, 1, 1];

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
  const out: RawGeo = { pos: outP, nor: outN, uv: g.uv.slice(), idx: g.idx.slice() };
  if (g.col) out.col = g.col.slice();
  return out;
}

/** Bakes a base color (and emissive factor) into every vertex of a geometry. */
export function tintGeo(g: RawGeo, color: number | number[], emissive = 0): RawGeo {
  const c = typeof color === 'number' ? lin3(color) : color;
  const n = g.pos.length / 3;
  const col = new Array<number>(n * 4);
  for (let i = 0; i < n; i++) {
    col[i * 4] = c[0];
    col[i * 4 + 1] = c[1];
    col[i * 4 + 2] = c[2];
    col[i * 4 + 3] = emissive;
  }
  return { ...g, col };
}

export class GeoBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];
  private col: number[] = [];
  private hasColor = false;

  get empty(): boolean {
    return this.pos.length === 0;
  }

  /** `color` bakes a tint for this part; parts without one inherit whatever `build()` is tinted with. */
  add(g: RawGeo, m?: Mat4, color?: number | number[], emissive = 0): this {
    const gg = m ? xformGeo(g, m) : g;
    const base = this.pos.length / 3;
    const n = gg.pos.length / 3;
    for (let i = 0; i < gg.pos.length; i++) this.pos.push(gg.pos[i]);
    for (let i = 0; i < gg.nor.length; i++) this.nor.push(gg.nor[i]);
    for (let i = 0; i < gg.uv.length; i++) this.uv.push(gg.uv[i]);
    for (let i = 0; i < gg.idx.length; i++) this.idx.push(gg.idx[i] + base);
    if (color !== undefined) {
      const c = typeof color === 'number' ? lin3(color) : color;
      for (let i = 0; i < n; i++) this.col.push(c[0], c[1], c[2], emissive);
      this.hasColor = true;
    } else if (gg.col) {
      for (let i = 0; i < gg.col.length; i++) this.col.push(gg.col[i]);
      this.hasColor = true;
    } else {
      for (let i = 0; i < n; i++) this.col.push(1, 1, 1, 0);
    }
    return this;
  }

  build(): RawGeo {
    const out: RawGeo = { pos: this.pos, nor: this.nor, uv: this.uv, idx: this.idx };
    if (this.hasColor) out.col = this.col;
    return out;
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

export function makeGeometry(gl: GL, raw: RawGeo, opts: { uv?: boolean; tint?: boolean } = {}): Geometry {
  const attrs: Record<string, any> = {
    position: { size: 3, data: new Float32Array(raw.pos) },
    normal: { size: 3, data: new Float32Array(raw.nor) },
  };
  // only the unlit texture shader samples uv; lit/building/unlit shaders ignore it
  if (opts.uv) attrs.uv = { size: 2, data: new Float32Array(raw.uv) };
  if (opts.tint !== false) {
    attrs.aTint = { size: 4, data: new Float32Array(raw.col ?? new Array((raw.pos.length / 3) * 4).fill(0).map((_, i) => (i % 4 === 3 ? 0 : 1))) };
  }
  if (raw.idx.length) {
    attrs.index = { data: raw.pos.length / 3 > 65535 ? new Uint32Array(raw.idx) : new Uint16Array(raw.idx) };
  }
  return new Geometry(gl, attrs);
}

/** Overrides the auto-computed bounds so chunked meshes frustum-cull as a unit. */
export function setBounds(geometry: Geometry, cx: number, cy: number, cz: number, radius: number): void {
  geometry.bounds = {
    center: new Vec3(cx, cy, cz),
    radius,
    min: new Vec3(cx - radius, cy - radius, cz - radius),
    max: new Vec3(cx + radius, cy + radius, cz + radius),
    scale: new Vec3(radius * 2, radius * 2, radius * 2),
  };
}

/** AABB over instance matrix translations plus per-instance pad, so instanced meshes can frustum-cull. */
export function setMatrixBounds(geometry: Geometry, matrices: Float32Array, count: number, pad: number): void {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = matrices[i * 16 + 12];
    const y = matrices[i * 16 + 13];
    const z = matrices[i * 16 + 14];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!count || !Number.isFinite(minX)) {
    setBounds(geometry, 0, 0, 0, 1);
    return;
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  const hx = (maxX - minX) / 2 + pad, hy = (maxY - minY) / 2 + pad, hz = (maxZ - minZ) / 2 + pad;
  geometry.bounds = {
    center: new Vec3(cx, cy, cz),
    radius: Math.hypot(hx, hy, hz),
    min: new Vec3(minX - pad, minY - pad, minZ - pad),
    max: new Vec3(maxX + pad, maxY + pad, maxZ + pad),
    scale: new Vec3(hx * 2, hy * 2, hz * 2),
  };
}

export interface InstancedData {
  geometry: Geometry;
  matrices: Float32Array;
  colors: Float32Array | null;
  params: Float32Array | null;
  count: number;
  setMatrix(i: number, m: Mat4): void;
  setColor(i: number, hex: number): void;
  setColorRGB(i: number, r: number, g: number, b: number): void;
  setParam(i: number, a: number, b: number, c: number, d: number): void;
  flush(): void;
}

export function makeInstanced(gl: GL, raw: RawGeo, count: number, withColor: boolean, withParam = false): InstancedData {
  const matrices = new Float32Array(count * 16);
  const colors = withColor ? new Float32Array(count * 3) : null;
  const params = withParam ? new Float32Array(count * 4) : null;
  const attrs: Record<string, any> = {
    position: { size: 3, data: new Float32Array(raw.pos) },
    normal: { size: 3, data: new Float32Array(raw.nor) },
    instanceMatrix: { size: 16, data: matrices, instanced: 1 },
  };
  if (raw.idx.length) {
    attrs.index = { data: raw.pos.length / 3 > 65535 ? new Uint32Array(raw.idx) : new Uint16Array(raw.idx) };
  }
  if (colors) attrs.instanceColor = { size: 3, data: colors, instanced: 1 };
  if (params) attrs.instanceParam = { size: 4, data: params, instanced: 1 };
  // litInstColor multiplies vertex colour by the instance colour, so meshes without baked
  // colours still need a white aTint attribute instead of falling back to the WebGL default.
  if (raw.col) {
    attrs.aTint = { size: 4, data: new Float32Array(raw.col) };
  } else {
    const white = new Float32Array((raw.pos.length / 3) * 4);
    for (let i = 0; i < white.length; i += 4) white[i] = white[i + 1] = white[i + 2] = 1;
    attrs.aTint = { size: 4, data: white };
  }
  const geometry = new Geometry(gl, attrs);
  return {
    geometry,
    matrices,
    colors,
    params,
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
    setColorRGB(i, r, g, b) {
      if (!colors) return;
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    },
    setParam(i, a, b, c, d) {
      if (!params) return;
      params[i * 4] = a;
      params[i * 4 + 1] = b;
      params[i * 4 + 2] = c;
      params[i * 4 + 3] = d;
    },
    flush() {
      const a = geometry.attributes;
      if (a.instanceMatrix) a.instanceMatrix.needsUpdate = true;
      if (a.instanceColor) a.instanceColor.needsUpdate = true;
      if (a.instanceParam) a.instanceParam.needsUpdate = true;
    },
  };
}

export function instancedMesh(
  gfx: Gfx,
  data: InstancedData,
  program: Program,
  castShadow = true,
  bounds?: [number, number, number, number],
): GameMesh {
  const mesh = new Mesh(gfx.gl, { geometry: data.geometry, program, frustumCulled: !!bounds }) as GameMesh;
  mesh.castShadow = castShadow;
  // programs are shared, so every mesh resets the per-draw uniforms it does not set itself
  mesh.onBeforeRender(() => {
    program.uniforms.uColor.value = WHITE;
    program.uniforms.uDetail.value = 0;
    if (program.uniforms.uFade) program.uniforms.uFade.value = DEFAULT_LIT_FADE;
  });
  if (bounds) setBounds(data.geometry, bounds[0], bounds[1], bounds[2], bounds[3]);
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

const NOISE_GLSL = `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

/** Sky gradient + sun + clouds shared by the sky dome and by fog, so far geometry dissolves into the exact sky behind it. */
const SKY_GLSL = `
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform vec3 uSunGlow;
vec3 skyBase(vec3 dir) {
  float h = dir.y;
  vec3 c = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.26, h));
  c = mix(c, uSkyTop, smoothstep(0.16, 0.82, h));
  float sd = max(dot(dir, uSunDir), 0.0);
  c += uSunGlow * (pow(sd, 5.0) * 0.22 + pow(sd, 48.0) * 0.55);
  c = mix(c, uFogColor, smoothstep(0.02, -0.1, h));
  return c;
}
float fbm(vec2 p) {
  return vnoise(p) * 0.55 + vnoise(p * 2.13 + 3.7) * 0.28 + vnoise(p * 4.37 + 1.3) * 0.17;
}
vec3 skyColor(vec3 dir) {
  vec3 col = skyBase(dir);
  float sd = dot(dir, uSunDir);
  col += uSunGlow * smoothstep(0.99955, 0.99985, sd) * 9.0;
  if (dir.y > 0.015) {
    vec2 p = dir.xz / (dir.y + 0.16) * 1.35 + uTime * vec2(0.004, 0.0022);
    float n = fbm(p);
    float cover = smoothstep(0.5, 0.78, n) * smoothstep(0.015, 0.2, dir.y);
    float lit = 0.55 + 0.45 * smoothstep(0.5, 0.9, fbm(p + uSunDir.xz * 0.22));
    vec3 cloud = mix(vec3(0.62, 0.68, 0.8), vec3(1.0, 0.95, 0.88), lit);
    cloud += uSunGlow * 0.35 * pow(max(sd, 0.0), 6.0);
    col = mix(col, cloud, cover * 0.9);
  }
  return col;
}
/** Cheap cloudless sky used for distance haze; cloud noise only matters on the sky dome itself. */
vec3 skyFog(vec3 dir) {
  return skyBase(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.4 + 0.03, dir.z)));
}
`;

const ENV_GLSL = `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform float uFogDensity;
uniform float uFogHeight;
uniform float uExposure;
uniform float uPixelAngle;
uniform float uTime;
uniform mat4 uShadowMatrix;
uniform sampler2D uShadowMap;
uniform vec2 uShadowTexel;
uniform float uShadowBias;
uniform vec3 cameraPosition;
`;

const FOG_GLSL = `
vec3 applyFog(vec3 col, vec3 world, vec3 rayDir, float dist, vec2 fade) {
  float fd = dist * uFogDensity;
  float f = 1.0 - exp(-fd * fd);
  f *= mix(0.62, 1.0, exp(-max(world.y, 0.0) * uFogHeight));
  // distance ramp guarantees full dissolve into skyFog at fade.y, where geometry is culled/discarded
  f = max(f, smoothstep(fade.x, fade.y, dist));
  return mix(col, skyFog(rayDir), clamp(f, 0.0, 1.0));
}
`;

const SHADOW_GLSL = `
float unpackDepth(vec4 rgba) {
  return dot(rgba, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0));
}
float shadowTap(vec2 uv, float d) {
  return step(d, unpackDepth(texture2D(uShadowMap, uv)));
}
float shadowFactor(vec3 world, vec3 n) {
  vec4 sc = uShadowMatrix * vec4(world + n * uShadowBias, 1.0);
  vec3 p = sc.xyz * 0.5 + 0.5;
  vec2 e = abs(p.xy - 0.5);
  float edge = max(e.x, e.y);
  if (edge > 0.5 || p.z > 1.0 || p.z < 0.0) return 1.0;
  float d = p.z - 0.0007;
  // bilinear PCF: four taps weighted by the sub-texel position give a soft, stable edge
  vec2 st = p.xy / uShadowTexel - 0.5;
  vec2 f = fract(st);
  vec2 b = (floor(st) + 0.5) * uShadowTexel;
  float s00 = shadowTap(b, d);
  float s10 = shadowTap(b + vec2(uShadowTexel.x, 0.0), d);
  float s01 = shadowTap(b + vec2(0.0, uShadowTexel.y), d);
  float s11 = shadowTap(b + uShadowTexel, d);
  float s = mix(mix(s00, s10, f.x), mix(s01, s11, f.x), f.y);
  return mix(s, 1.0, smoothstep(0.4, 0.5, edge));
}
`;

function litVertex(opts: { inst?: boolean; instColor?: boolean; vcolor?: boolean; wind?: boolean; param?: boolean; tintMask?: boolean }): string {
  const { inst, instColor, vcolor, wind, param, tintMask } = opts;
  return `${inst ? '#define INSTANCED\n' : ''}${instColor ? '#define INSTANCED_COLOR\n' : ''}${vcolor ? '#define VCOLOR\n' : ''}${wind ? '#define WIND\n' : ''}${param ? '#define PARAM\n' : ''}${tintMask ? '#define TINT_MASK\n' : ''}
attribute vec3 position;
attribute vec3 normal;
#ifdef VCOLOR
attribute vec4 aTint;
#endif
#ifdef INSTANCED
attribute mat4 instanceMatrix;
#endif
#ifdef INSTANCED_COLOR
attribute vec3 instanceColor;
#endif
#ifdef PARAM
attribute vec4 instanceParam;
#endif
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 uColor;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormalV;
varying vec4 vBase;
#ifdef PARAM
varying vec4 vParam;
varying vec3 vLocal;
varying vec3 vSize;
#endif
void main() {
  mat4 world = modelMatrix;
#ifdef INSTANCED
  world = modelMatrix * instanceMatrix;
#endif
  vec4 wp = world * vec4(position, 1.0);
#ifdef WIND
  {
    float sway = sin(uTime * 1.3 + wp.x * 0.21 + wp.z * 0.17) * 0.6 + sin(uTime * 2.6 + wp.x * 0.55 + wp.z * 0.31) * 0.4;
    float lift = clamp(position.y + 0.55, 0.0, 1.6);
    wp.x += sway * 0.11 * lift;
    wp.z += sway * 0.07 * lift;
  }
#endif
  vWorld = wp.xyz;
  vNormalV = mat3(world) * normal;
  vec4 tint = vec4(1.0, 1.0, 1.0, 0.0);
#ifdef VCOLOR
  tint = aTint;
#endif
  vec3 inst = vec3(1.0);
#ifdef INSTANCED_COLOR
  inst = instanceColor;
#endif
  vBase = vec4(uColor * tint.rgb * inst, tint.a);
#ifdef TINT_MASK
  // crowd layers: aTint.a marks baked vertices (1) that keep their colour, while tinted ones (0)
  // still pick up the per-person instance colour. These meshes are unlit-emissive free.
  vBase = vec4(uColor * tint.rgb * mix(inst, vec3(1.0), tint.a), 0.0);
#endif
#ifdef PARAM
  vParam = instanceParam;
  vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vLocal = position;
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
}

const GROUND_GLSL = `
uniform float uDetail;
float gridLine(vec2 p, float cell, float px) {
  vec2 g = abs(fract(p / cell - 0.5) - 0.5) * cell;
  float d = min(g.x, g.y);
  float l = 1.0 - smoothstep(0.045 - px, 0.045 + px, d);
  return l * (1.0 - smoothstep(0.2, 0.6, px / cell));
}
vec3 groundDetail(vec3 base, vec3 world, float px) {
  vec2 p = world.xz;
  if (uDetail < 1.5) {
    // asphalt: broad wear patches plus a fine aggregate speckle that only survives close to the camera
    base *= 0.93 + 0.14 * vnoise(p * 0.21);
    float sp = hash21(floor(p * 18.0)) - 0.5;
    base *= 1.0 + sp * 0.06 * (1.0 - smoothstep(0.012, 0.06, px));
  } else if (uDetail < 2.5) {
    // sidewalk paving
    float l = gridLine(p, 1.6, px);
    float t = hash21(floor(p / 1.6));
    base *= (0.95 + 0.09 * t) * (1.0 - 0.17 * l);
    base *= 0.94 + 0.12 * vnoise(p * 0.27);
  } else if (uDetail < 3.5) {
    // lawn
    float n = vnoise(p * 0.065) * 0.6 + vnoise(p * 0.29) * 0.4;
    float fine = vnoise(p * 2.1);
    base *= 0.8 + 0.36 * n + (fine - 0.5) * 0.26 * (1.0 - smoothstep(0.03, 0.22, px));
  } else if (uDetail < 4.5) {
    // plaza pavers
    float l = gridLine(p, 3.2, px);
    vec2 c = floor(p / 3.2);
    float chk = mod(c.x + c.y, 2.0);
    base *= (0.96 + 0.07 * chk) * (1.0 - 0.15 * l);
    base *= 0.95 + 0.1 * vnoise(p * 0.19);
  } else {
    // open field beyond the city grid
    float n = vnoise(p * 0.021) * 0.62 + vnoise(p * 0.093) * 0.38;
    base *= 0.74 + 0.44 * n;
    float dry = smoothstep(0.58, 0.8, vnoise(p * 0.043 + 7.3));
    base = mix(base, base * vec3(1.22, 1.1, 0.74), dry * 0.55);
  }
  return base;
}
`;

const FACADE_GLSL = `
vec3 buildingFacade(vec3 base, vec3 N, vec3 V, vec3 world, vec3 unit, vec3 rawSize, vec4 param, float px, inout float emis) {
  // instance attributes reach the fragment stage through interpolation, so snap them to a grid first:
  // a hair of float drift in the seed or the bay count turns the window hash into per-pixel static
  float style = param.x;
  float seed = floor(param.y * 256.0 + 0.5) / 256.0;
  float bay = floor(param.z * 10.0 + 0.5) / 10.0;
  vec3 size = floor(rawSize * 16.0 + 0.5) / 16.0;
  vec3 local = unit * size;
  if (style > 5.5) return base;
  float isGlass = step(1.5, style) * step(style, 2.5);
  float isCampus = step(2.5, style) * step(style, 3.5);
  float isWare = step(3.5, style) * step(style, 4.5);
  float isMarket = step(4.5, style);

  if (N.y > 0.5) {
    vec3 roof = base * 0.42 + 0.035;
    roof *= 0.86 + 0.28 * vnoise(world.xz * 0.55);
    return roof;
  }

  vec3 R = reflect(-V, N);
  vec3 refl = skyBase(normalize(vec3(R.x, abs(R.y) + 0.06, R.z)));
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);

  // bays and floors are re-fitted to each box, so no window is ever cut off by a corner
  float sideX = step(0.5, abs(N.x));
  float faceW = mix(size.x, size.z, sideX);
  float u = mix(local.x, local.z, sideX) + faceW * 0.5;
  float v = local.y + size.y * 0.5;
  float floorH = 3.3;
  if (isGlass > 0.5) floorH = 3.9;
  else if (style > 0.5 && style < 1.5) floorH = 3.6;
  float bw = faceW / max(1.0, floor(faceW / bay + 0.5));
  float fh = size.y / max(1.0, floor(size.y / floorH + 0.5));

  vec2 g = vec2(u / bw, v / fh);
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float rnd = hash21(cell + seed * 57.0);

  float wx0 = 0.25;
  float wx1 = 0.75;
  float wy0 = 0.26;
  float wy1 = 0.78;
  if (style > 0.5 && style < 1.5) {
    wx0 = 0.13;
    wx1 = 0.87;
    wy0 = 0.2;
    wy1 = 0.8;
  } else if (isCampus > 0.5) {
    wx0 = 0.3;
    wx1 = 0.7;
    wy0 = 0.3;
    wy1 = 0.8;
  }
  wx0 = mix(wx0, 0.035, isGlass);
  wx1 = mix(wx1, 0.965, isGlass);
  wy0 = mix(wy0, 0.05, isGlass);
  wy1 = mix(wy1, 0.95, isGlass);
  if (isWare > 0.5) {
    wx0 = 0.12;
    wx1 = 0.88;
    wy0 = 0.66;
    wy1 = 0.88;
  }

  float ax = px / bw * 1.25;
  float ay = px / fh * 1.25;
  float win = smoothstep(wx0 - ax, wx0 + ax, f.x) * (1.0 - smoothstep(wx1 - ax, wx1 + ax, f.x))
            * smoothstep(wy0 - ay, wy0 + ay, f.y) * (1.0 - smoothstep(wy1 - ay, wy1 + ay, f.y));
  float cover = (wx1 - wx0) * (wy1 - wy0);
  // when a window cell shrinks below ~2 pixels the grid turns into shimmer, so converge to its average
  float lod = smoothstep(0.16, 0.5, px / bw);

  vec3 wall = base * (0.93 + 0.07 * step(0.5, fract(g.y * 0.5)));
  wall *= mix(0.82, 1.0, smoothstep(0.0, 9.0, v));
  if (isWare > 0.5) wall *= 0.9 + 0.1 * step(0.5, fract(u * 1.1));
  if (isGlass > 0.5) wall = base * 0.55;

  vec3 glassTint = mix(vec3(0.045, 0.07, 0.1), base * 0.3, isGlass);
  vec3 glass = mix(glassTint, refl, mix(0.3, 0.62, isGlass) + 0.38 * fres);
  float lit = step(mix(0.87, 0.93, isGlass), rnd);
  vec3 warm = mix(vec3(1.0, 0.72, 0.4), vec3(0.96, 0.9, 0.78), fract(rnd * 91.7));

  vec3 near = mix(wall, glass, win);
  // lit rooms read as interiors: bright ceiling, dimmer floor
  float glow = 0.5 + 0.5 * smoothstep(wy0, wy1, f.y);
  near = mix(near, warm * glow, lit * win * 0.85);
  vec3 far = mix(wall, mix(glassTint, refl, 0.42), cover * 0.82);
  vec3 col = mix(near, far, lod);
  emis = max(emis, lit * win * (1.0 - lod) * 0.5);

  // street level: shopfronts with a coloured fascia instead of the repeating window grid
  if (v < 4.4 && isWare < 0.5) {
    float open = smoothstep(0.05 - ax, 0.05 + ax, f.x) * (1.0 - smoothstep(0.95 - ax, 0.95 + ax, f.x))
               * smoothstep(0.4, 0.4 + ay, v) * (1.0 - smoothstep(3.2, 3.2 + ay, v));
    vec3 shopGlass = mix(vec3(0.02, 0.03, 0.04), refl, 0.22 + 0.5 * fres);
    float shopLit = step(0.55, hash21(cell + seed * 11.0 + 3.0));
    shopGlass = mix(shopGlass, warm * 0.85, shopLit * 0.5);
    vec3 hue = 0.5 + 0.5 * cos(6.2831 * (seed * 3.7 + vec3(0.0, 0.33, 0.67)));
    vec3 fascia = mix(vec3(0.18), hue, mix(0.6, 0.22, isGlass)) * mix(0.6, 0.45, isGlass);
    float band = smoothstep(3.3 - ay, 3.3 + ay, v) * (1.0 - smoothstep(4.02 - ay, 4.02 + ay, v));
    float trim = smoothstep(3.2 - ay, 3.2 + ay, v) * (1.0 - smoothstep(3.3 - ay, 3.3 + ay, v))
               + smoothstep(4.02 - ay, 4.02 + ay, v) * (1.0 - smoothstep(4.14 - ay, 4.14 + ay, v));
    vec3 street = mix(mix(wall * 0.8, shopGlass, open), fascia, band);
    street = mix(street, vec3(0.78), trim * 0.7);
    if (isMarket > 0.5) {
      float stripe = step(0.5, fract(u / 1.3));
      street = mix(street, mix(vec3(0.92), hue, 0.75) * 0.6, band * stripe);
    }
    col = mix(street, mix(col, street, 0.35), lod);
    emis = max(emis, shopLit * open * (1.0 - lod) * 0.4);
  }

  // roofline band
  col = mix(col, wall * 1.08, step(size.y - 0.75, v) * (1.0 - lod) * (1.0 - isGlass));
  return col;
}
`;

function litFragment(def: string): string {
  return `${def}
precision highp float;
varying vec3 vWorld;
varying vec3 vNormalV;
varying vec4 vBase;
#ifdef PARAM
varying vec4 vParam;
varying vec3 vLocal;
varying vec3 vSize;
#endif
uniform vec3 uColor;
uniform float uOpacity;
uniform vec2 uFade;
${ENV_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${TONEMAP_GLSL}
${SHADOW_GLSL}
${FOG_GLSL}
${GROUND_GLSL}
${FACADE_GLSL}
void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  if (dist >= uFade.y) discard;
  vec3 N = normalize(vNormalV);
  vec3 V = toCam / max(dist, 1e-4);
  float px = dist * uPixelAngle;
  vec3 base = vBase.rgb;
  float emis = vBase.a;
#ifdef PARAM
  base = buildingFacade(base, N, V, vWorld, vLocal, vSize, vParam, px, emis);
#endif
  if (uDetail > 0.5) base = groundDetail(base, vWorld, px);

  float ndl = max(dot(N, uSunDir), 0.0);
  float sh = ndl > 0.001 ? shadowFactor(vWorld, N) : 0.0;
  vec3 hemi = mix(uHemiGround, uHemiSky, 0.5 + 0.5 * N.y);
  // walls pick up less sky light near the pavement, which grounds buildings without an AO pass
  float ao = 1.0 - 0.26 * (1.0 - smoothstep(0.0, 5.0, vWorld.y)) * (1.0 - abs(N.y));
  vec3 col = base * (hemi * ao + uSunColor * ndl * sh) + base * emis;
#ifdef GLASS
  {
    vec3 refl = skyBase(normalize(reflect(-V, N) + vec3(0.0, 0.06, 0.0)));
    float fres = pow(1.0 - abs(dot(N, V)), 3.0);
    col = mix(col, refl, 0.22 + 0.68 * fres);
    emis = 0.0;
  }
#endif
  col = applyFog(col, vWorld, -V, dist, uFade);
  vec3 disp = toSrgb(aces(col));
#ifdef DECAL
  float a = uOpacity * (1.0 - smoothstep(uFade.x, uFade.y, dist));
  if (a < 0.02) discard;
  gl_FragColor = vec4(disp, a);
#elif defined(GLASS)
  {
    float fres2 = pow(1.0 - abs(dot(N, V)), 3.0);
    float ga = clamp(uOpacity + fres2 * 0.55, 0.0, 0.94) * (1.0 - smoothstep(uFade.x, uFade.y, dist));
    if (ga < 0.02) discard;
    gl_FragColor = vec4(disp, ga);
  }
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
varying vec3 vDir;
${ENV_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${TONEMAP_GLSL}
void main() {
  gl_FragColor = vec4(toSrgb(aces(skyColor(normalize(vDir)))), 1.0);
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
varying vec3 vWorld;
void main() {
  vUv = uv;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;

const TEX_FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform vec3 cameraPosition;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uFogDensity;
uniform float uExposure;
uniform vec2 uFade;
varying vec2 vUv;
varying vec3 vWorld;
${NOISE_GLSL}
${SKY_GLSL}
${TONEMAP_GLSL}
void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  float fadeA = 1.0 - smoothstep(uFade.x, uFade.y, dist);
  if (dist >= uFade.y || fadeA < 0.02) discard;
  vec4 c = texture2D(uTex, vUv);
  if (c.a < 0.03) discard;
  // sign art is already display-referred, so haze is blended in sRGB rather than through the tonemapper
  vec3 dir = -toCam / max(dist, 1e-4);
  float fd = dist * uFogDensity;
  float f = 1.0 - exp(-fd * fd);
  vec3 haze = toSrgb(aces(skyFog(dir)));
  gl_FragColor = vec4(mix(c.rgb, haze, clamp(f, 0.0, 1.0)), c.a * fadeA);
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
  skyTop: { value: number[] };
  skyMid: { value: number[] };
  skyHorizon: { value: number[] };
  fogColor: { value: number[] };
  sunGlow: { value: number[] };
  fogDensity: { value: number };
  fogHeight: { value: number };
  exposure: { value: number };
  pixelAngle: { value: number };
  time: { value: number };
  shadowMatrix: { value: Mat4 };
  shadowMap: { value: Texture };
  shadowTexel: { value: number[] };
  shadowBias: { value: number };
}

export interface Gfx {
  gl: GL;
  env: Env;
  lit: Program;
  litInst: Program;
  litInstColor: Program;
  building: Program;
  foliage: Program;
  glass: Program;
  decal: Program;
  unlit: Program;
  unlitTex: Program;
  sky: Program;
  depthPlain: Program;
  depthInst: Program;
  shadowTarget: RenderTarget;
  shadowCam: Camera;
  shadowSize: number;
  shadowExtent: number;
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

const DEFAULT_LIT_FADE = [VIEW.fadeStart, VIEW.fadeEnd];

function litUniforms(env: Env): Record<string, any> {
  return {
    ...baseUniforms(),
    uColor: { value: [1, 1, 1] },
    uOpacity: { value: 1 },
    uDetail: { value: 0 },
    uFade: { value: [VIEW.fadeStart, VIEW.fadeEnd] },
    uSunDir: env.sunDir,
    uSunColor: env.sunColor,
    uHemiSky: env.hemiSky,
    uHemiGround: env.hemiGround,
    uSkyTop: env.skyTop,
    uSkyMid: env.skyMid,
    uSkyHorizon: env.skyHorizon,
    uFogColor: env.fogColor,
    uSunGlow: env.sunGlow,
    uFogDensity: env.fogDensity,
    uFogHeight: env.fogHeight,
    uExposure: env.exposure,
    uPixelAngle: env.pixelAngle,
    uTime: env.time,
    uShadowMatrix: env.shadowMatrix,
    uShadowMap: env.shadowMap,
    uShadowTexel: env.shadowTexel,
    uShadowBias: env.shadowBias,
  };
}

export async function createGfx(gl: GL): Promise<Gfx> {
  // OGL caches depthFunc=LEQUAL from startup and never sets it, while real GL defaults to LESS;
  // sync the actual state so later layers pass on quantized depth ties at long range.
  gl.depthFunc(gl.LEQUAL);
  const shadowSize = 1024;
  const shadowExtent = 78;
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
  const shadowCam = new Camera(gl, {
    near: 10,
    far: 760,
    left: -shadowExtent,
    right: shadowExtent,
    bottom: -shadowExtent,
    top: shadowExtent,
  });

  // late-afternoon sun: low enough for long shadows, high enough to keep the streets readable
  const sunDir = new Vec3(-0.63, 0.6, 0.44).normalize();
  const sunOffset = new Vec3().copy(sunDir).multiply(400);

  const env: Env = {
    sunDir: { value: [sunDir[0], sunDir[1], sunDir[2]] },
    sunColor: { value: scale3(lin3(0xffe2b4), 2.85 / Math.PI) },
    hemiSky: { value: scale3(lin3(0xc4dcff), 1.85 / Math.PI) },
    hemiGround: { value: scale3(lin3(0x9c8a70), 1.3 / Math.PI) },
    skyTop: { value: lin3(0x2f6fc4) },
    skyMid: { value: lin3(0x7fb4e8) },
    skyHorizon: { value: lin3(0xe8dccb) },
    fogColor: { value: lin3(0xc9c4b4) },
    sunGlow: { value: scale3(lin3(0xffd9a0), 1.6) },
    fogDensity: { value: 0.00135 },
    fogHeight: { value: 0.012 },
    exposure: { value: 1.0 },
    pixelAngle: { value: 0.0012 },
    time: { value: 0 },
    shadowMatrix: { value: shadowCam.projectionViewMatrix },
    shadowMap: { value: shadowTarget.texture },
    shadowTexel: { value: [1 / shadowSize, 1 / shadowSize] },
    shadowBias: { value: 0.1 },
  };

  const co = createSlicer();
  const mk = async (opts: ConstructorParameters<typeof Program>[1]) => {
    if (co.due()) await co.wait();
    return new Program(gl, opts);
  };
  const gfx: Gfx = {
    gl,
    env,
    lit: await mk({
      vertex: litVertex({ vcolor: true }),
      fragment: litFragment(''),
      uniforms: litUniforms(env),
    }),
    litInst: await mk({
      vertex: litVertex({ inst: true }),
      fragment: litFragment(''),
      uniforms: litUniforms(env),
    }),
    litInstColor: await mk({
      // vertex colours let baked details (faces, hands, shoes) share an instanced draw with
      // tinted clothing: aTint.a = 1 marks baked vertices, aTint.a = 0 picks up instanceColor
      vertex: litVertex({ inst: true, instColor: true, vcolor: true, tintMask: true }),
      fragment: litFragment(''),
      uniforms: litUniforms(env),
    }),
    building: await mk({
      vertex: litVertex({ inst: true, instColor: true, param: true }),
      fragment: litFragment('#define PARAM'),
      uniforms: litUniforms(env),
    }),
    foliage: await mk({
      vertex: litVertex({ inst: true, instColor: true, vcolor: true, wind: true }),
      fragment: litFragment(''),
      uniforms: litUniforms(env),
    }),
    glass: await mk({
      vertex: litVertex({ vcolor: true }),
      fragment: litFragment('#define GLASS'),
      uniforms: litUniforms(env),
      transparent: true,
      depthWrite: false,
      cullFace: false,
    }),
    decal: await mk({
      vertex: litVertex({ vcolor: true }),
      fragment: litFragment('#define DECAL'),
      uniforms: litUniforms(env),
      transparent: true,
      depthWrite: false,
    }),
    unlit: await mk({
      vertex: UNLIT_VERT,
      fragment: UNLIT_FRAG,
      uniforms: { ...baseUniforms(), uColor: { value: [1, 1, 1] }, uOpacity: { value: 1 }, uExposure: env.exposure },
      transparent: true,
      depthWrite: false,
      cullFace: false,
    }),
    unlitTex: await mk({
      vertex: TEX_VERT,
      fragment: TEX_FRAG,
      uniforms: {
        ...baseUniforms(),
        uTex: { value: null },
        uSunDir: env.sunDir,
        uSkyTop: env.skyTop,
        uSkyMid: env.skyMid,
        uSkyHorizon: env.skyHorizon,
        uFogColor: env.fogColor,
        uSunGlow: env.sunGlow,
        uFogDensity: env.fogDensity,
        uExposure: env.exposure,
        uTime: env.time,
        uFade: { value: [VIEW.signFadeStart, VIEW.signFar] },
      },
      transparent: true,
      depthWrite: false,
    }),
    sky: await mk({
      vertex: SKY_VERT,
      fragment: SKY_FRAG,
      uniforms: {
        ...baseUniforms(),
        uSunDir: env.sunDir,
        uSkyTop: env.skyTop,
        uSkyMid: env.skyMid,
        uSkyHorizon: env.skyHorizon,
        uFogColor: env.fogColor,
        uSunGlow: env.sunGlow,
        uExposure: env.exposure,
        uTime: env.time,
      },
      // depth-tested against the opaque scene (drawn before the sky) to skip covered cloud pixels
      depthTest: true,
      depthWrite: false,
      cullFace: false,
    }),
    depthPlain: await mk({ vertex: depthVertex(false), fragment: DEPTH_FRAG, uniforms: baseUniforms() }),
    depthInst: await mk({ vertex: depthVertex(true), fragment: DEPTH_FRAG, uniforms: baseUniforms() }),
    shadowTarget,
    shadowCam,
    shadowSize,
    shadowExtent,
    sunOffset,
  };

  shadowCam.position.copy(sunOffset);
  shadowCam.lookAt(new Vec3(0, 0, 0));
  shadowCam.updateMatrixWorld();
  return gfx;
}

// ---------- mesh helpers ----------

/** Per-draw uniforms for instanced programs; `color` multiplies the instance/vertex tint. */
export function setLitMaterial(mesh: Mesh, prog: Program, color: number | number[] = [1, 1, 1]): Mesh {
  const c = typeof color === 'number' ? lin3(color) : color;
  mesh.onBeforeRender(() => {
    prog.uniforms.uColor.value = c;
  });
  return mesh;
}

/** Ground detail mode: 1 asphalt, 2 paving, 3 lawn, 4 plaza, 5 open field. */
export function setDetail(mesh: Mesh, prog: Program, detail: number): Mesh {
  mesh.onBeforeRender(() => {
    prog.uniforms.uDetail.value = detail;
  });
  return mesh;
}

export interface SolidOpts {
  emissive?: number;
  castShadow?: boolean;
}

export function solid(gfx: Gfx, raw: RawGeo, color: number | number[] = 0xffffff, opts: SolidOpts = {}): GameMesh {
  const geo = raw.col ? raw : tintGeo(raw, color, opts.emissive ?? 0);
  const mesh = new Mesh(gfx.gl, { geometry: makeGeometry(gfx.gl, geo), program: gfx.lit }) as GameMesh;
  mesh.castShadow = !!opts.castShadow;
  // programs are shared, so every mesh resets the per-draw uniforms it does not set itself
  mesh.onBeforeRender(() => {
    gfx.lit.uniforms.uColor.value = WHITE;
    gfx.lit.uniforms.uDetail.value = 0;
    gfx.lit.uniforms.uFade.value = DEFAULT_LIT_FADE;
  });
  return mesh;
}

/** Per-mesh haze/dissolve window. Culling a mesh at horizontal distance d requires uFade.y <= d (or fragment alpha fade). */
export function setFade(mesh: Mesh, prog: Program, start: number, end: number): Mesh {
  const fade = [start, end];
  mesh.onBeforeRender(() => {
    prog.uniforms.uFade.value = fade;
  });
  return mesh;
}

export function glassMesh(
  gfx: Gfx,
  raw: RawGeo,
  color: number = 0xbfe4ff,
  opacity = 0.24,
  fadeStart: number = VIEW.fadeStart,
  fadeEnd: number = VIEW.fadeEnd,
): Mesh {
  const mesh = new Mesh(gfx.gl, { geometry: makeGeometry(gfx.gl, raw.col ? raw : tintGeo(raw, color)), program: gfx.glass });
  const fade = [fadeStart, fadeEnd];
  mesh.onBeforeRender(() => {
    gfx.glass.uniforms.uOpacity.value = opacity;
    gfx.glass.uniforms.uFade.value = fade;
  });
  return mesh;
}

/** Flat marking that lies on the ground: polygon-offset so it never fights the surface underneath. */
export function decalMesh(
  gfx: Gfx,
  raw: RawGeo,
  fadeNear: number = VIEW.decalFadeStart,
  fadeFar: number = VIEW.decalFar,
): GameMesh {
  const mesh = new Mesh(gfx.gl, { geometry: makeGeometry(gfx.gl, raw), program: gfx.decal }) as GameMesh;
  const gl = gfx.gl;
  const far = Math.min(fadeFar, VIEW.fadeEnd);
  const fade = [Math.min(fadeNear, far - 1), far];
  mesh.onBeforeRender(() => {
    gfx.decal.uniforms.uFade.value = fade;
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-2, -6);
  });
  mesh.onAfterRender(() => {
    gl.disable(gl.POLYGON_OFFSET_FILL);
  });
  return mesh;
}

export function canvasTexture(gl: GL, canvas: HTMLCanvasElement): Texture {
  // Uploading a canvas straight to the GPU can pick up garbled pixels while the GPU process is busy,
  // so read the raster back synchronously and upload it as a plain data texture instead.
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const w = canvas.width;
  const h = canvas.height;
  const src = ctx.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    data.set(src.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  }
  const tex = new Texture(gl, {
    image: data,
    width: w,
    height: h,
    generateMipmaps: false,
    minFilter: gl.LINEAR,
    magFilter: gl.LINEAR,
    anisotropy: 4,
    flipY: false,
  });
  // Release the CPU pixel array as soon as the GPU upload finishes (OGL stores image === store.image
  // after onUpdate, so nulling both keeps the texture from re-uploading next frame).
  tex.onUpdate = () => {
    tex.image = null as unknown as Texture['image'];
    tex.store.image = null;
  };
  return tex;
}


