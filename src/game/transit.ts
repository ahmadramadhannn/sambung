export type Pt = [number, number];
export type LineMode = 'mrt' | 'lrt' | 'tram' | 'bus' | 'angkot' | 'train';

export interface StopInfo {
  id: string;
  lineId: string;
  lineCode: string;
  lineColor: string;
  mode: LineMode;
  name: string;
  toward: string;
  dir: number;
  /** stop slot: where the passenger stands */
  x: number;
  z: number;
  /** point on the track where the vehicle nose stops */
  px: number;
  pz: number;
  s: number;
  tangentX: number;
  tangentZ: number;
  /** yaw for the sign board to face the track */
  facing: number;
  canopy: boolean;
}

export interface LineDef {
  id: string;
  code: string;
  name: string;
  mode: LineMode;
  color: string;
  colorHex: number;
  isLoop: boolean;
  pts: Pt[];
  length: number;
  stops: StopInfo[];
  speed: number;
  dwell: number;
  cars: number;
  carLen: number;
  carGap: number;
  carW: number;
  carH: number;
  vehicleCount: number;
  phases: number[];
  poly: PolyPath;
}

export class PolyPath {
  readonly pts: Pt[];
  readonly cum: number[];
  readonly length: number;

  constructor(pts: Pt[]) {
    this.pts = pts;
    this.cum = [0];
    let l = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      l += Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.cum.push(l);
    }
    this.length = l;
  }

  pointAt(s: number): { x: number; z: number; tx: number; tz: number } {
    const L = this.length;
    s = ((s % L) + L) % L;
    let lo = 0;
    let hi = this.pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cum[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    const i = lo;
    const a = this.pts[i];
    const b = this.pts[(i + 1) % this.pts.length];
    const segLen = this.cum[i + 1] - this.cum[i] || 1;
    const t = (s - this.cum[i]) / segLen;
    return {
      x: a[0] + (b[0] - a[0]) * t,
      z: a[1] + (b[1] - a[1]) * t,
      tx: (b[0] - a[0]) / segLen,
      tz: (b[1] - a[1]) / segLen,
    };
  }

  project(x: number, z: number, sMin = 0, sMax = Number.POSITIVE_INFINITY): { s: number; dist: number } {
    let best = { s: 0, dist: Number.POSITIVE_INFINITY };
    const n = this.pts.length;
    for (let i = 0; i < n; i++) {
      const a = this.pts[i];
      const b = this.pts[(i + 1) % n];
      const abx = b[0] - a[0];
      const abz = b[1] - a[1];
      const len2 = abx * abx + abz * abz || 1;
      let t = ((x - a[0]) * abx + (z - a[1]) * abz) / len2;
      t = Math.max(0, Math.min(1, t));
      const s = this.cum[i] + t * (this.cum[i + 1] - this.cum[i]);
      if (s < sMin - 0.001 || s > sMax + 0.001) continue;
      const px = a[0] + abx * t;
      const pz = a[1] + abz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < best.dist) best = { s, dist: d };
    }
    return best;
  }
}

interface StopSpec {
  name: string;
  x: number;
  z: number;
  dir: number;
  toward: string;
  sRange?: [number, number];
  sFixed?: number;
  canopy?: boolean;
}

interface LineConfig {
  id: string;
  code: string;
  name: string;
  mode: LineMode;
  color: string;
  isLoop: boolean;
  pts: Pt[];
  stopSpecs: StopSpec[];
  speed: number;
  dwell: number;
  cars: number;
  carLen: number;
  carGap: number;
  carW: number;
  carH: number;
  vehicleCount: number;
  phases: number[];
  cornerRadius?: number;
}

export function vehicleWheelZ(mode: LineMode, len: number): number {
  return mode === 'angkot' ? len / 2 - 1.55 : len / 2 - 2.4;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function filletLoop(pts: Pt[], radius: number, segs = 6): Pt[] {
  if (radius <= 0 || pts.length < 3) return pts;
  const n = pts.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const d1x = curr[0] - prev[0];
    const d1z = curr[1] - prev[1];
    const l1 = Math.hypot(d1x, d1z) || 1;
    const d2x = next[0] - curr[0];
    const d2z = next[1] - curr[1];
    const l2 = Math.hypot(d2x, d2z) || 1;
    const u1x = d1x / l1;
    const u1z = d1z / l1;
    const u2x = d2x / l2;
    const u2z = d2z / l2;
    if (u1x * u2x + u1z * u2z > 0.995) {
      out.push(curr);
      continue;
    }
    const r = Math.min(radius, l1 * 0.4, l2 * 0.4);
    const p0x = curr[0] - u1x * r;
    const p0z = curr[1] - u1z * r;
    const p1x = curr[0] + u2x * r;
    const p1z = curr[1] + u2z * r;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const it = 1 - t;
      out.push([
        it * it * p0x + 2 * it * t * curr[0] + t * t * p1x,
        it * it * p0z + 2 * it * t * curr[1] + t * t * p1z,
      ]);
    }
  }
  return out;
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function buildLine(cfg: LineConfig): LineDef {
  const pts = cfg.isLoop && cfg.cornerRadius ? filletLoop(cfg.pts, cfg.cornerRadius) : cfg.pts;
  const poly = new PolyPath(pts);
  const stops: StopInfo[] = cfg.stopSpecs.map((sp) => {
    let s: number;
    if (sp.sFixed !== undefined) s = sp.sFixed;
    else {
      const range = sp.sRange ?? [0, poly.length];
      s = poly.project(sp.x, sp.z, range[0], range[1]).s;
    }
    const p = poly.pointAt(s);
    return {
      id: `${cfg.id}-${slug(sp.name)}-${sp.dir > 0 ? 'p' : sp.dir < 0 ? 'm' : 'l'}`,
      lineId: cfg.id,
      lineCode: cfg.code,
      lineColor: cfg.color,
      mode: cfg.mode,
      name: sp.name,
      toward: sp.toward,
      dir: sp.dir,
      x: sp.x,
      z: sp.z,
      px: p.x,
      pz: p.z,
      s,
      tangentX: p.tx,
      tangentZ: p.tz,
      facing: Math.atan2(p.x - sp.x, p.z - sp.z),
      canopy: sp.canopy ?? false,
    };
  });
  stops.sort((a, b) => a.s - b.s);
  return {
    id: cfg.id,
    code: cfg.code,
    name: cfg.name,
    mode: cfg.mode,
    color: cfg.color,
    colorHex: parseInt(cfg.color.slice(1), 16),
    isLoop: cfg.isLoop,
    pts,
    length: poly.length,
    stops,
    speed: cfg.speed,
    dwell: cfg.dwell,
    cars: cfg.cars,
    carLen: cfg.carLen,
    carGap: cfg.carGap,
    carW: cfg.carW,
    carH: cfg.carH,
    vehicleCount: cfg.vehicleCount,
    phases: cfg.phases,
    poly,
  };
}

export const LINE_COLORS = {
  mrt: '#2563eb',
  m2: '#7c3aed',
  lrt: '#0d9488',
  tram: '#dc2626',
  b1: '#ea580c',
  b2: '#c98a0b',
  d1: '#16a34a',
  d2: '#0284c7',
  d3: '#9333ea',
  k1: '#db2777',
} as const;

// grade-separated rail heights, stacked where loops cross:
// M1 clears the at-grade L1 catenary (4.25 m); M2 ring clears M1 elevated stations;
// L1 elevated sits on top so it clears the M2 ring train roof at the inner-city crossings
export const ELEVATED_DECK_Y = { mrt: 5.45, m2: 10.9, lrt: 15.8 } as const;
export const ELEVATED_RAIL_Y = { mrt: 5.52, m2: 10.97, lrt: 15.87 } as const;

export function elevatedRailY(lineId: string): number {
  if (lineId === 'lrt') return ELEVATED_RAIL_Y.lrt;
  if (lineId === 'm2') return ELEVATED_RAIL_Y.m2;
  return ELEVATED_RAIL_Y.mrt;
}

function buildMrt(): LineDef {
  const pts: Pt[] = [
    [0, -360],
    [0, 360],
  ];
  const LF = 720;
  const specs: StopSpec[] = [
    { name: 'Stasiun Utara', x: 3.2, z: -342, dir: 0, toward: 'Stasiun Utara', sFixed: 18, canopy: true },
  ];
  // every platform steps off its crossing: southbound stops before it, northbound stops after it
  const mid: { name: string; z: number; zPos?: number; zNeg?: number }[] = [
    { name: 'Alun-Alun Utara', z: -120, zPos: -136, zNeg: -104 },
    { name: 'Persatuan', z: 0, zPos: -16, zNeg: 16 },
    { name: 'Stasiun Selatan', z: 120, zPos: 104, zNeg: 136 },
  ];
  for (const st of mid) {
    specs.push({ name: st.name, x: 3.2, z: st.zPos ?? st.z, dir: 1, toward: 'Selatan Permai', sRange: [0, LF], canopy: true });
    specs.push({ name: st.name, x: -3.2, z: st.zNeg ?? st.z, dir: -1, toward: 'Stasiun Utara', sRange: [LF, LF * 2], canopy: true });
  }
  specs.push({ name: 'Selatan Permai', x: 3.2, z: 342, dir: 0, toward: 'Selatan Permai', sFixed: 702, canopy: true });
  return buildLine({
    id: 'mrt',
    code: 'M1',
    name: 'MRT Lin Utara–Selatan',
    mode: 'mrt',
    color: LINE_COLORS.mrt,
    isLoop: false,
    pts,
    stopSpecs: specs,
    speed: 24.5,
    dwell: 2.6,
    cars: 3,
    carLen: 16,
    carGap: 0.8,
    carW: 3.0,
    carH: 3.5,
    vehicleCount: 2,
    phases: [0.16, 0.66],
  });
}

function buildRing(): LineDef {
  const ringStop = (name: string, x: number, z: number): StopSpec => ({
    name,
    x,
    z,
    dir: 0,
    toward: 'Loop Lingkar Kota',
    canopy: true,
  });
  return buildLine({
    id: 'm2',
    code: 'M2',
    name: 'MRT Lingkar Kota',
    mode: 'mrt',
    color: LINE_COLORS.m2,
    isLoop: true,
    pts: [
      [-120, -120],
      [120, -120],
      [120, 120],
      [-120, 120],
    ],
    stopSpecs: [
      ringStop('Alun-Alun Utara', 24, -123.2),
      ringStop('Harapan Tengah', 123.2, -68),
      ringStop('Pusat Kota', 123.2, 28),
      ringStop('Menara Lestari', 84, 123.2),
      ringStop('Stasiun Selatan', 16, 123.2),
      ringStop('Pasar Lama', -84, 123.2),
      ringStop('Kampus Utara', -123.2, 28),
      ringStop('Taman Utara', -96, -123.2),
    ],
    speed: 23.0,
    dwell: 2.4,
    cars: 2,
    carLen: 14,
    carGap: 0.7,
    carW: 3.0,
    carH: 3.5,
    vehicleCount: 3,
    phases: [0.06, 0.4, 0.74],
    cornerRadius: 16,
  });
}

function buildLrt(): LineDef {
  const pts: Pt[] = [
    [-360, 0],
    [360, 0],
  ];
  const LF = 720;
  // at Persatuan the two platforms slide to either side of the MRT corridor
  const stations: { name: string; x: number; xPos?: number; xNeg?: number }[] = [
    { name: 'Harapan Barat', x: -300 },
    { name: 'Kampus Utara', x: -180 },
    { name: 'Persatuan', x: 0, xPos: -16, xNeg: 16 },
    { name: 'Pusat Kota', x: 180 },
    { name: 'Harapan Timur', x: 300 },
  ];
  const specs: StopSpec[] = [];
  for (const st of stations) {
    specs.push({ name: st.name, x: st.xPos ?? st.x, z: -3.2, dir: 1, toward: 'Harapan Timur', sRange: [0, LF], canopy: true });
    specs.push({ name: st.name, x: st.xNeg ?? st.x, z: 3.2, dir: -1, toward: 'Harapan Barat', sRange: [LF, LF * 2], canopy: true });
  }
  return buildLine({
    id: 'lrt',
    code: 'L1',
    name: 'LRT Lin Timur–Barat',
    mode: 'lrt',
    color: LINE_COLORS.lrt,
    isLoop: false,
    pts,
    stopSpecs: specs,
    speed: 20.0,
    dwell: 2.4,
    cars: 2,
    carLen: 12,
    carGap: 0.6,
    carW: 2.7,
    carH: 3.3,
    vehicleCount: 2,
    phases: [0.1, 0.6],
  });
}

function buildTram(): LineDef {
  return buildLine({
    id: 'tram',
    code: 'T1',
    name: 'Trem Selatan',
    mode: 'tram',
    color: LINE_COLORS.tram,
    isLoop: true,
    pts: [
      [-120, 120],
      [120, 120],
      [120, 240],
      [-120, 240],
    ],
    stopSpecs: [
      { name: 'Stasiun Selatan', x: 26, z: 111.5, dir: 0, toward: 'Loop Trem' },
      { name: 'Menara Lestari', x: 128.5, z: 170, dir: 0, toward: 'Loop Trem' },
      { name: 'Taman Kota', x: 60, z: 248, dir: 0, toward: 'Loop Trem' },
      { name: 'Pasar Lama', x: -128.5, z: 180, dir: 0, toward: 'Loop Trem' },
    ],
    speed: 11.5,
    dwell: 2.2,
    cars: 1,
    carLen: 15,
    carGap: 0,
    carW: 2.5,
    carH: 3.3,
    vehicleCount: 2,
    phases: [0.08, 0.58],
    cornerRadius: 6.2,
  });
}

function buildB1(): LineDef {
  return buildLine({
    id: 'b1',
    code: 'B1',
    name: 'TransKota Lingkar Utara',
    mode: 'bus',
    color: LINE_COLORS.b1,
    isLoop: true,
    pts: [
      [-240, -120],
      [-240, -360],
      [240, -360],
      [240, -120],
    ],
    stopSpecs: [
      { name: 'Harapan Barat', x: -150, z: -351.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Stasiun Utara', x: 30, z: -351.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Harapan Timur', x: 150, z: -351.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Kawasan Gudang', x: 247.5, z: -200, dir: 0, toward: 'Loop Utara' },
      { name: 'Harapan Tengah', x: 180, z: -108.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Alun-Alun Utara', x: 40, z: -128.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Kampus Utara', x: -180, z: -108.5, dir: 0, toward: 'Loop Utara' },
    ],
    speed: 15.5,
    dwell: 2.0,
    cars: 1,
    carLen: 11,
    carGap: 0,
    carW: 2.8,
    carH: 3.1,
    vehicleCount: 3,
    phases: [0.04, 0.37, 0.7],
    cornerRadius: 6.0,
  });
}

function buildB2(): LineDef {
  return buildLine({
    id: 'b2',
    code: 'B2',
    name: 'TransKota Lingkar Selatan',
    mode: 'bus',
    color: LINE_COLORS.b2,
    isLoop: true,
    pts: [
      [-242.6, 122.6],
      [357.4, 122.6],
      [357.4, 357.4],
      [-242.6, 357.4],
    ],
    stopSpecs: [
      { name: 'Stasiun Selatan', x: 36, z: 111.5, dir: 0, toward: 'Loop Selatan' },
      { name: 'Menara Lestari', x: 180, z: 111.5, dir: 0, toward: 'Loop Selatan' },
      { name: 'Selatan Timur', x: 351.5, z: 200, dir: 0, toward: 'Loop Selatan' },
      { name: 'Bundaran Selatan', x: 150, z: 351.5, dir: 0, toward: 'Loop Selatan' },
      { name: 'Selatan Permai', x: -20, z: 351.5, dir: 0, toward: 'Loop Selatan' },
      { name: 'Taman Selatan', x: -300, z: 351.5, dir: 0, toward: 'Loop Selatan', sFixed: 1429.5 },
      { name: 'Pasar Lama', x: -231.5, z: 180, dir: 0, toward: 'Loop Selatan' },
    ],
    speed: 15.5,
    dwell: 2.0,
    cars: 1,
    carLen: 11,
    carGap: 0,
    carW: 2.8,
    carH: 3.1,
    vehicleCount: 3,
    phases: [0.02, 0.35, 0.68],
    cornerRadius: 4.2,
  });
}

function buildD1(): LineDef {
  return buildLine({
    id: 'd1',
    code: 'D1',
    name: 'Angkutan Desa Utara & Bukit',
    mode: 'angkot',
    color: LINE_COLORS.d1,
    isLoop: true,
    pts: [
      [0, -360],
      [-240, -360],
      [-600, -360],
      [-600, -600],
      [0, -600],
    ],
    stopSpecs: [
      { name: 'Stasiun Utara', x: -28, z: -368, dir: 0, toward: 'Loop Desa Utara' },
      { name: 'Hutan Kota Utara', x: -260, z: -368, dir: 0, toward: 'Loop Desa Utara' },
      { name: 'Kampung Lereng', x: -545, z: -368, dir: 0, toward: 'Loop Desa Utara' },
      { name: 'Bukit Kabut', x: -560, z: -608, dir: 0, toward: 'Loop Desa Utara' },
      { name: 'Desa Sukamaju', x: -18, z: -608, dir: 0, toward: 'Loop Desa Utara' },
      { name: 'Sawah Utara', x: -8, z: -490, dir: 0, toward: 'Loop Desa Utara' },
    ],
    speed: 13.5,
    dwell: 2.0,
    cars: 1,
    carLen: 6.8,
    carGap: 0,
    carW: 2.2,
    carH: 2.55,
    vehicleCount: 3,
    phases: [0.05, 0.38, 0.72],
    cornerRadius: 5.0,
  });
}

function buildD2(): LineDef {
  return buildLine({
    id: 'd2',
    code: 'D2',
    name: 'Angkutan Timur & Situ',
    mode: 'angkot',
    color: LINE_COLORS.d2,
    isLoop: true,
    pts: [
      [360, -360],
      [240, -360],
      [240, -600],
      [660, -600],
      [660, 600],
      [360, 600],
    ],
    stopSpecs: [
      { name: 'Desa Mekar Jaya', x: 232, z: -560, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Perkebunan Teh', x: 668, z: -495, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Desa Rawa Indah', x: 668, z: 0, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Situ Rawa Biru', x: 668, z: 565, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Peternakan Selatan', x: 410, z: 608, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Selatan Timur', x: 368, z: 200, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Harapan Timur', x: 368, z: -18, dir: 0, toward: 'Loop Timur & Situ' },
    ],
    speed: 13.5,
    dwell: 2.0,
    cars: 1,
    carLen: 6.8,
    carGap: 0,
    carW: 2.2,
    carH: 2.55,
    vehicleCount: 3,
    phases: [0.04, 0.37, 0.7],
    cornerRadius: 5.0,
  });
}

function buildD3(): LineDef {
  return buildLine({
    id: 'd3',
    code: 'D3',
    name: 'Angkutan Barat & Selatan',
    mode: 'angkot',
    color: LINE_COLORS.d3,
    isLoop: true,
    pts: [
      [0, 360],
      [-360, 360],
      [-360, -120],
      [-600, -120],
      [-600, 600],
      [0, 600],
    ],
    stopSpecs: [
      { name: 'Selatan Permai', x: -20, z: 368, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Taman Selatan', x: -300, z: 368, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Pasar Lama', x: -368, z: 180, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Harapan Barat', x: -368, z: -18, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Desa Cibodas', x: -608, z: 10, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Hutan Lindung', x: -608, z: 220, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Sawah Barat', x: -608, z: 520, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Desa Cikaret', x: -32, z: 608, dir: 0, toward: 'Loop Barat & Selatan' },
    ],
    speed: 13.5,
    dwell: 2.0,
    cars: 1,
    carLen: 6.8,
    carGap: 0,
    carW: 2.2,
    carH: 2.55,
    vehicleCount: 3,
    phases: [0.06, 0.39, 0.72],
    cornerRadius: 5.0,
  });
}

function buildK1(): LineDef {
  return buildLine({
    id: 'k1',
    code: 'K1',
    name: 'Kereta Komuter Banten',
    mode: 'train',
    color: LINE_COLORS.k1,
    isLoop: true,
    pts: [
      [-415, -415],
      [615, -415],
      [615, 415],
      [-415, 415],
    ],
    stopSpecs: [
      { name: 'Stasiun Utara', x: 30, z: -410.5, dir: 0, toward: 'Loop Komuter', canopy: true },
      { name: 'Gerbang Kebun', x: 295, z: -410.5, dir: 0, toward: 'Loop Komuter', canopy: true },
      { name: 'Desa Rawa Indah', x: 619.5, z: 32, dir: 0, toward: 'Loop Komuter', canopy: true },
      { name: 'Gerbang Situ', x: 619.5, z: 320, dir: 0, toward: 'Loop Komuter', canopy: true },
      { name: 'Lembah Cisambung', x: 320, z: 419.5, dir: 0, toward: 'Loop Komuter', canopy: true },
      { name: 'Selatan Permai', x: -26, z: 419.5, dir: 0, toward: 'Loop Komuter', canopy: true },
      { name: 'Taman Selatan', x: -295, z: 419.5, dir: 0, toward: 'Loop Komuter', canopy: true },
      { name: 'Harapan Barat', x: -419.5, z: -32, dir: 0, toward: 'Loop Komuter', canopy: true },
      { name: 'Kampung Lereng', x: -419.5, z: -320, dir: 0, toward: 'Loop Komuter', canopy: true },
    ],
    speed: 29.5,
    dwell: 3.0,
    cars: 4,
    carLen: 15,
    carGap: 0.8,
    carW: 3.1,
    carH: 3.85,
    vehicleCount: 4,
    phases: [0.04, 0.29, 0.54, 0.79],
  });
}

export const LINES: LineDef[] = [buildMrt(), buildRing(), buildLrt(), buildK1(), buildTram(), buildB1(), buildB2(), buildD1(), buildD2(), buildD3()];

export function getLine(id: string): LineDef {
  return LINES.find((l) => l.id === id)!;
}

export interface CarRigPose {
  x: number;
  z: number;
  yaw: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  frontSteer: number;
  rearSteer: number;
}

export class VehicleSim {
  readonly line: LineDef;
  s: number;
  travelled = 0;
  dwell = 0;
  atStop: StopInfo | null = null;
  nextIdx = 0;
  active = true;
  offDuty = false;

  constructor(line: LineDef, phase: number) {
    this.line = line;
    const L = line.length;
    this.s = (((phase % 1) + 1) % 1) * L;
    this.nextIdx = line.stops.findIndex((st) => st.s > this.s + 0.05);
    if (this.nextIdx < 0) this.nextIdx = 0;
  }

  update(dt: number, speedMult = 1, inService = true) {
    if (!this.active) return;
    if (inService && this.offDuty) {
      this.offDuty = false;
    }
    if (this.offDuty) return;

    const line = this.line;
    const L = line.length;
    if (this.dwell > 0) {
      this.dwell -= dt;
      if (this.dwell <= 0) {
        this.dwell = 0;
        this.atStop = null;
        this.nextIdx = (this.nextIdx + 1) % line.stops.length;
        if (!inService) {
          this.offDuty = true;
        }
      }
      return;
    }
    const target = line.stops[this.nextIdx];
    let dist = target.s - this.s;
    if (dist <= 0) dist += L;
    const step = line.speed * speedMult * dt;
    if (dist <= step) {
      this.travelled += dist;
      this.s = target.s;
      this.dwell = line.dwell;
      this.atStop = target;
    } else {
      this.travelled += step;
      this.s += step;
      if (this.s >= L) this.s -= L;
    }
  }

  carRigPose(k: number): CarRigPose {
    const line = this.line;
    const behind = k * (line.carLen + line.carGap) + line.carLen / 2;
    const wb = vehicleWheelZ(line.mode, line.carLen);
    if (!line.isLoop) {
      const nose = line.poly.pointAt(this.s);
      const yaw = Math.atan2(nose.tx, nose.tz);
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      const x = nose.x - sin * behind;
      const z = nose.z - cos * behind;
      return {
        x,
        z,
        yaw,
        fx: x + sin * wb,
        fz: z + cos * wb,
        rx: x - sin * wb,
        rz: z - cos * wb,
        frontSteer: 0,
        rearSteer: 0,
      };
    }
    const sc = this.s - behind;
    const cp = line.poly.pointAt(sc);
    const fp = line.poly.pointAt(sc + wb);
    const rp = line.poly.pointAt(sc - wb);
    const dx = fp.x - rp.x;
    const dz = fp.z - rp.z;
    const x = (fp.x + rp.x) * 0.5;
    const z = (fp.z + rp.z) * 0.5;
    const yaw = Math.hypot(dx, dz) > 0.2 ? Math.atan2(dx, dz) : Math.atan2(cp.tx, cp.tz);
    const fyaw = Math.atan2(fp.tx, fp.tz);
    const ryaw = Math.atan2(rp.tx, rp.tz);
    return {
      x,
      z,
      yaw,
      fx: fp.x,
      fz: fp.z,
      rx: rp.x,
      rz: rp.z,
      frontSteer: Math.max(-0.58, Math.min(0.58, wrapAngle(fyaw - yaw))),
      rearSteer: Math.max(-0.48, Math.min(0.48, wrapAngle(ryaw - yaw))),
    };
  }

  carPose(k: number): { x: number; z: number; yaw: number } {
    const p = this.carRigPose(k);
    return { x: p.x, z: p.z, yaw: p.yaw };
  }

  nosePose(): { x: number; z: number; yaw: number } {
    const p = this.line.poly.pointAt(this.s);
    return { x: p.x, z: p.z, yaw: Math.atan2(p.tx, p.tz) };
  }
}

export function isBoardable(sim: VehicleSim, stopId: string): boolean {
  return sim.active && !sim.offDuty && sim.atStop !== null && sim.atStop.id === stopId;
}
