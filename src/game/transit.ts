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
  /** service acceleration m/s² */
  accel: number;
  /** service braking m/s² */
  decel: number;
  /** top speed on open track m/s (higher than legacy constant speed to offset accel/brake time) */
  cruiseSpeed: number;
  /** comfortable lateral acceleration m/s² used for curve speed limits */
  latAccel: number;
  /** minimum curve speed m/s */
  curveMinSpeed: number;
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

interface MotionSpec {
  accel: number;
  decel: number;
  cruiseFactor: number;
  latAccel: number;
  curveMinRatio: number;
}

const LINE_MOTION: Record<string, MotionSpec> = {
  mrt: { accel: 16, decel: 20.5, cruiseFactor: 1.24, latAccel: 22, curveMinRatio: 0.45 },
  m2: { accel: 17, decel: 22, cruiseFactor: 1.33, latAccel: 34, curveMinRatio: 0.48 },
  lrt: { accel: 13, decel: 16.5, cruiseFactor: 1.26, latAccel: 20, curveMinRatio: 0.45 },
  k1: { accel: 11, decel: 14.5, cruiseFactor: 1.19, latAccel: 28, curveMinRatio: 0.5 },
  tram: { accel: 5.5, decel: 7, cruiseFactor: 1.2, latAccel: 6.5, curveMinRatio: 0.45 },
  bus: { accel: 8, decel: 10, cruiseFactor: 1.18, latAccel: 8, curveMinRatio: 0.45 },
  angkot: { accel: 8.5, decel: 11, cruiseFactor: 1.09, latAccel: 8, curveMinRatio: 0.45 },
};

export function vehicleWheelZ(mode: LineMode, len: number): number {
  if (mode === 'angkot') return len / 2 - 1.55;
  if (mode === 'tram') return Math.max(1.6, len / 2 - 1.6);
  return len / 2 - 2.4;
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
  const motion = LINE_MOTION[cfg.id] ?? LINE_MOTION[cfg.mode] ?? LINE_MOTION.bus;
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
    const trackOff = cfg.isLoop ? 0 : lineTrackOffset(cfg.id);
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
      px: p.x + p.tz * trackOff,
      pz: p.z - p.tx * trackOff,
      s,
      tangentX: p.tx,
      tangentZ: p.tz,
      facing: Math.atan2(p.x + p.tz * trackOff - sp.x, p.z - p.tx * trackOff - sp.z),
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
    accel: motion.accel,
    decel: motion.decel,
    cruiseSpeed: cfg.speed * motion.cruiseFactor,
    latAccel: motion.latAccel,
    curveMinSpeed: cfg.speed * motion.curveMinRatio,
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

/** Top of the running rail head at ground level (wheel tread contact height in vehicle local Y). */
export function atGradeRailTopY(mode: LineMode): number {
  return mode === 'train' ? 0.14 : 0.1;
}

/**
 * Contact wire center height so the pantograph strip sits flush against the underside of the wire.
 * Collector strip top in car local space is (h + 0.06) + 0.8425; wire half-thickness is 0.02.
 */
export function catenaryWireY(carH: number, railTopY: number): number {
  return railTopY + carH + 0.9225;
}

export type TrackCount = 2 | 4;

/** Visual half-gauge of one rail track (matches bogie wheel centres at ±TRACK_HALF_GAUGE m). */
export const TRACK_HALF_GAUGE = 1.05;

/** Center-to-center spacing between adjacent parallel tracks per rail line. */
export const RAIL_TRACK_SPACING = {
  mrt: 3.6,
  m2: 3.6,
  lrt: 3.4,
  k1: 3.8,
} as const;

/** Extra outer express track offset from centerline at 4-track M1/L1 stations (clears widened island platforms). */
export const EXPRESS_OUTER_OFFSET = {
  mrt: 9.6,
  lrt: 9.4,
} as const;

/** Half-width of a 4-track station zone (before tapered turnout throats). */
export const FOUR_TRACK_ZONE_HALF = 12.5;
/** Length of each angled turnout / switch throat connecting parallel tracks. */
export const FOUR_TRACK_TURNOUT_LEN = 14.0;

/**
 * Busy interchange / transit hub stations built with 4 parallel tracks (local + express/passing).
 * All other rail stations use a standard 2-track layout.
 */
export const FOUR_TRACK_STATIONS = new Set<string>([
  'Persatuan',
  'Stasiun Utara',
  'Stasiun Selatan',
  'Selatan Permai',
  'Alun-Alun Utara',
  'Kampus Utara',
  'Pusat Kota',
  'Harapan Barat',
]);

export function stationTrackCount(stationName: string): TrackCount {
  return FOUR_TRACK_STATIONS.has(stationName) ? 4 : 2;
}

export function isFourTrackStation(stop: Pick<StopInfo, 'name'>): boolean {
  return FOUR_TRACK_STATIONS.has(stop.name);
}

const FOUR_TRACK_BY_LINE: Record<string, Set<string>> = {
  mrt: new Set(['Stasiun Utara', 'Selatan Permai', 'Alun-Alun Utara', 'Persatuan', 'Stasiun Selatan']),
  lrt: new Set(['Kampus Utara', 'Persatuan', 'Pusat Kota']),
  m2: new Set(['Alun-Alun Utara', 'Stasiun Selatan', 'Pusat Kota', 'Kampus Utara']),
  k1: new Set(['Stasiun Utara', 'Selatan Permai', 'Harapan Barat']),
};

/** True only when that line actually lays four tracks at the named stop (e.g. L1 Harapan Barat is 2-track). */
export function stationHasFourTracks(stop: Pick<StopInfo, 'lineId' | 'name'>): boolean {
  return FOUR_TRACK_BY_LINE[stop.lineId]?.has(stop.name) ?? FOUR_TRACK_STATIONS.has(stop.name);
}

/**
 * Lateral right-hand offset (perpendicular to travel direction: nx = tz, nz = -tx)
 * used by opposing-direction double-track trains on M1 and L1.
 */
export function lineTrackOffset(lineId: string): number {
  if (lineId === 'mrt') return RAIL_TRACK_SPACING.mrt * 0.5;
  if (lineId === 'lrt') return RAIL_TRACK_SPACING.lrt * 0.5;
  return 0;
}

function buildMrt(): LineDef {
  const pts: Pt[] = [
    [0, -360],
    [0, 360],
  ];
  const LF = 720;
  const specs: StopSpec[] = [
    { name: 'Stasiun Utara', x: 5.0, z: -342, dir: 0, toward: 'Stasiun Utara', sFixed: 18, canopy: true },
  ];
  // every platform steps off its crossing: southbound stops before it, northbound stops after it
  const mid: { name: string; z: number; zPos?: number; zNeg?: number }[] = [
    { name: 'Alun-Alun Utara', z: -120, zPos: -136, zNeg: -104 },
    { name: 'Persatuan', z: 0, zPos: -16, zNeg: 16 },
    { name: 'Stasiun Selatan', z: 120, zPos: 104, zNeg: 136 },
  ];
  for (const st of mid) {
    specs.push({ name: st.name, x: 5.0, z: st.zPos ?? st.z, dir: 1, toward: 'Selatan Permai', sRange: [0, LF], canopy: true });
    specs.push({ name: st.name, x: -5.0, z: st.zNeg ?? st.z, dir: -1, toward: 'Stasiun Utara', sRange: [LF, LF * 2], canopy: true });
  }
  specs.push({ name: 'Selatan Permai', x: 5.0, z: 342, dir: 0, toward: 'Selatan Permai', sFixed: 702, canopy: true });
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
    vehicleCount: 4,
    phases: [0.06, 0.34, 0.56, 0.84],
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
      ringStop('Alun-Alun Utara', 30, -123.2),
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
    { name: 'Harapan Barat', x: -332 },
    { name: 'Kampus Utara', x: -180 },
    { name: 'Persatuan', x: 0, xPos: -16, xNeg: 16 },
    { name: 'Pusat Kota', x: 180 },
    { name: 'Harapan Timur', x: 332 },
  ];
  const specs: StopSpec[] = [];
  for (const st of stations) {
    specs.push({ name: st.name, x: st.xPos ?? st.x, z: -4.9, dir: 1, toward: 'Harapan Timur', sRange: [0, LF], canopy: true });
    specs.push({ name: st.name, x: st.xNeg ?? st.x, z: 4.9, dir: -1, toward: 'Harapan Barat', sRange: [LF, LF * 2], canopy: true });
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
    vehicleCount: 4,
    phases: [0.04, 0.32, 0.54, 0.82],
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
      { name: 'Pasar Lama', x: -128.5, z: 160, dir: 0, toward: 'Loop Trem' },
    ],
    speed: 11.5,
    dwell: 2.2,
    cars: 2,
    carLen: 7.2,
    carGap: 0.3,
    carW: 2.5,
    carH: 3.3,
    vehicleCount: 2,
    phases: [0.08, 0.58],
    cornerRadius: 9,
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
      { name: 'Harapan Utara', x: -150, z: -351.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Stasiun Utara', x: 30, z: -351.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Utara Timur', x: 150, z: -351.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Kawasan Gudang', x: 247.5, z: -200, dir: 0, toward: 'Loop Utara' },
      { name: 'Harapan Tengah', x: 180, z: -108.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Alun-Alun Utara', x: 40, z: -128.5, dir: 0, toward: 'Loop Utara' },
      { name: 'Kampus Selatan', x: -180, z: -108.5, dir: 0, toward: 'Loop Utara' },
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
      { name: 'Menara Lestari', x: 150, z: 111.5, dir: 0, toward: 'Loop Selatan' },
      { name: 'Selatan Timur', x: 351.5, z: 200, dir: 0, toward: 'Loop Selatan' },
      { name: 'Bundaran Selatan', x: 150, z: 351.5, dir: 0, toward: 'Loop Selatan' },
      { name: 'Selatan Permai', x: -20, z: 351.5, dir: 0, toward: 'Loop Selatan' },
      { name: 'Taman Selatan', x: -248.5, z: 350, dir: 0, toward: 'Loop Selatan' },
      { name: 'Pasar Barat', x: -231.5, z: 180, dir: 0, toward: 'Loop Selatan' },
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
      { name: 'Kampung Barat', x: -545, z: -368, dir: 0, toward: 'Loop Desa Utara' },
      { name: 'Bukit Kabut', x: -560, z: -608, dir: 0, toward: 'Loop Desa Utara' },
      { name: 'Kebun Sukamaju', x: -290, z: -608, dir: 0, toward: 'Loop Desa Utara' },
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
    vehicleCount: 5,
    phases: [0.04, 0.24, 0.44, 0.64, 0.84],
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
      { name: 'Perumahan Mekar', x: 232, z: -370, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Kebun Utara', x: 455, z: -608, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Perkebunan Teh', x: 668, z: -495, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Kebun Teh Selatan', x: 668, z: -225, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Desa Rawa Indah', x: 668, z: 0, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Desa Rawa Tengah', x: 668, z: 280, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Situ Rawa Biru', x: 668, z: 565, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Peternakan Selatan', x: 410, z: 608, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Desa Selatan Baru', x: 368, z: 430, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Selatan Timur', x: 368, z: 200, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Harapan Timur', x: 368, z: -18, dir: 0, toward: 'Loop Timur & Situ' },
      { name: 'Gerbang Timur', x: 368, z: -270, dir: 0, toward: 'Loop Timur & Situ' },
    ],
    speed: 13.5,
    dwell: 2.0,
    cars: 1,
    carLen: 6.8,
    carGap: 0,
    carW: 2.2,
    carH: 2.55,
    vehicleCount: 5,
    phases: [0.03, 0.23, 0.43, 0.63, 0.83],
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
      { name: 'Pasar Barat Daya', x: -368, z: 180, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Harapan Barat', x: -368, z: -18, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Gerbang Barat', x: -480, z: -128, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Desa Cibodas', x: -608, z: 10, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Hutan Lindung', x: -608, z: 220, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Sawah Barat', x: -608, z: 520, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Kampung Sawah', x: -360, z: 608, dir: 0, toward: 'Loop Barat & Selatan' },
      { name: 'Desa Cikaret', x: -32, z: 608, dir: 0, toward: 'Loop Barat & Selatan' },
    ],
    speed: 13.5,
    dwell: 2.0,
    cars: 1,
    carLen: 6.8,
    carGap: 0,
    carW: 2.2,
    carH: 2.55,
    vehicleCount: 5,
    phases: [0.04, 0.24, 0.44, 0.64, 0.84],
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
    cornerRadius: 26,
  });
}

export const LINES: LineDef[] = [buildMrt(), buildRing(), buildLrt(), buildK1(), buildTram(), buildB1(), buildB2(), buildD1(), buildD2(), buildD3()];

export function getLine(id: string): LineDef {
  return LINES.find((l) => l.id === id)!;
}

/** Terminal or loop-next-stop a stop's service is heading toward. */
export function stopDestination(stop: StopInfo): string {
  const line = LINES.find((l) => l.id === stop.lineId);
  if (!line) return stop.toward;
  // terminal stops carry their own name as `toward`; point signs at the opposite terminus
  if (stop.toward === stop.name && !line.isLoop) {
    const other = line.stops.find((s) => s.toward !== s.name && s.toward !== stop.name)?.toward;
    if (other) return other;
  }
  if (!stop.toward.startsWith('Loop ')) return stop.toward;
  const idx = line.stops.findIndex((s) => s.id === stop.id);
  for (let k = 1; k <= line.stops.length; k++) {
    const next = line.stops[(idx + k) % line.stops.length];
    if (next && next.name !== stop.name) return next.name;
  }
  return stop.toward;
}

/** Destination shown on a moving vehicle's next-stop LED sign. */
export function stopVehicleDestination(stop: StopInfo | null | undefined, line: LineDef): string {
  if (!stop) return line.name;
  if (!line.isLoop && stop.toward === stop.name) return stop.name;
  return stopDestination(stop);
}

/** Platform or concourse level label shown on hub/platform signage. */
export function stopPlatform(stop: StopInfo): string {
  const at = stop.name;
  if (stop.lineId === 'mrt') {
    if (at === 'Stasiun Selatan') return stop.dir > 0 ? 'Peron 1' : 'Peron 2';
    if (at === 'Stasiun Utara') return 'Peron 3-4';
    if (at === 'Persatuan') return 'Skydeck L1';
    return '';
  }
  if (stop.lineId === 'm2') return at === 'Stasiun Selatan' ? 'Peron 3-4' : '';
  if (stop.lineId === 'tram') return at === 'Stasiun Selatan' ? 'Peron 5' : '';
  if (stop.lineId === 'lrt' && at === 'Persatuan') return 'Mezzanine L2';
  if (stop.lineId === 'k1' && at === 'Stasiun Utara') return 'Peron 1-2';
  return '';
}

export function stopDirLabel(stop: StopInfo): string {
  return `→ ${stopDestination(stop)}`;
}

export function stopDirWithPlatform(stop: StopInfo): string {
  const p = stopPlatform(stop);
  return p ? `→ ${stopDestination(stop)} · ${p}` : `→ ${stopDestination(stop)}`;
}

export interface CarRigPose {
  x: number;
  z: number;
  yaw: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  pitch: number;
  roll: number;
}

export interface AltTrackStop {
  stop: StopInfo;
  s: number;
  /** World-space Peron 2 center where riders stand & alight */
  platX: number;
  platZ: number;
  /** Track center where the opposing train nose stops */
  trackX: number;
  trackZ: number;
}

export interface AltTrackDef {
  lineId: 'k1' | 'm2';
  path: PolyPath;
  stops: AltTrackStop[];
  phases: number[];
}

function buildAltStops(line: LineDef, path: PolyPath, platformOffsetOf: (st: StopInfo) => number): AltTrackStop[] {
  const out: AltTrackStop[] = [];
  for (const st of line.stops) {
    const off = platformOffsetOf(st);
    const trackDX = st.px - st.x;
    const trackDZ = st.pz - st.z;
    const sideSign = Math.sign(trackDX * st.tangentZ - trackDZ * st.tangentX) || 1;
    const yaw = Math.atan2(st.tangentX, st.tangentZ);
    const platX = st.x + Math.cos(yaw) * sideSign * off;
    const platZ = st.z - Math.sin(yaw) * sideSign * off;
    const proj = path.project(platX, platZ);
    const tp = path.pointAt(proj.s);
    out.push({ stop: st, s: proj.s, platX, platZ, trackX: tp.x, trackZ: tp.z });
  }
  out.sort((a, b) => a.s - b.s);
  return out;
}

/**
 * Counter-clockwise Track 2 / Track 4 loop path for K1 commuter trains.
 * Matches every rail drawn in cityView.ts and curves outward onto Track 4 directly beside Peron 2
 * at the 3 four-track hub stations (Stasiun Utara, Selatan Permai, Harapan Barat).
 */
export function buildK1AltTrack(k1Line: LineDef): AltTrackDef {
  const sp = RAIL_TRACK_SPACING.k1; // 3.8
  const pts: Pt[] = [
    // West leg going south (+z), curving out to Track 4 beside Harapan Barat Peron 2
    [-403, -418.8],
    [-411.2, -400],
    [-411.2, -57],
    [-411.2 + sp * 2, -45],
    [-411.2 + sp * 2, -19],
    [-411.2, -7],
    [-411.2, 411.2],
    // South leg going east (+x), curving out to Track 4 beside Selatan Permai Peron 2
    [-51, 411.2],
    [-39, 411.2 - sp * 2],
    [-13, 411.2 - sp * 2],
    [-2, 411.2],
    [611.2, 411.2],
    // East leg going north (-z)
    [611.2, -400],
    // North leg going west (-x), curving out to Track 4 beside Stasiun Utara Peron 2
    [603, -418.8],
    [50, -418.8],
    [39, -418.8 - sp * 2],
    [15, -418.8 - sp * 2],
    [6, -418.8],
  ];
  const path = new PolyPath(filletLoop(pts, 18, 8));
  const stops = buildAltStops(k1Line, path, (st) => 4.5 + (stationHasFourTracks(st) ? sp * 3 : sp) + 3.1);
  return { lineId: 'k1', path, stops, phases: [0.16, 0.41, 0.66, 0.91] };
}

/**
 * Counter-clockwise Track 2 / Track 4 loop path for M2 ring metro trains.
 * Sits inside the CW loop (-3.6 m) and curves inward onto Track 4 (-10.8 m) directly beside Peron 2
 * at the 4 four-track hub stations.
 */
export function buildM2AltTrack(m2Line: LineDef): AltTrackDef {
  const sp = RAIL_TRACK_SPACING.m2; // 3.6
  const basePts: Pt[] = [
    [-120, -120],
    [-120, 120],
    [120, 120],
    [120, -120],
  ];
  const loop = filletLoop(basePts, 16);
  // Shift every CCW point inward toward the origin (for CCW, right-hand normal points outward, so left = inward)
  const raw: Pt[] = [];
  const tmp = new PolyPath(loop);
  const step = 4;
  for (let s = 0; s < tmp.length; s += step) {
    const p = tmp.pointAt(s);
    // Inward normal for CCW loop [-120,-120]->[-120,120]->[120,120]->[120,-120] points right (+tz, -tx)
    const inX = p.tz;
    const inZ = -p.tx;
    let off = sp;
    const kick = (val: number, center: number) => {
      const d = Math.abs(val - center);
      if (d >= 21) return 0;
      if (d <= 10.5) return 1;
      return (21 - d) / 10.5;
    };
    // Smoothly kick inward to Track 4 (sp * 3 = 10.8 m) along the 4-track hub platforms
    // West leg: Kampus Utara (st.pz = 28, hub center = 32.2)
    if (p.x < -118 && Math.abs(p.z - 32.2) < 21) off = sp + sp * 2 * kick(p.z, 32.2);
    // South leg: Stasiun Selatan (st.px = 16, hub center = 20.2)
    else if (p.z > 118 && Math.abs(p.x - 20.2) < 21) off = sp + sp * 2 * kick(p.x, 20.2);
    // East leg: Pusat Kota (st.pz = 28, hub center = 23.8)
    else if (p.x > 118 && Math.abs(p.z - 23.8) < 21) off = sp + sp * 2 * kick(p.z, 23.8);
    // North leg: Alun-Alun Utara (st.px = 24, hub center = 19.8)
    else if (p.z < -118 && Math.abs(p.x - 19.8) < 21) off = sp + sp * 2 * kick(p.x, 19.8);
    raw.push([p.x + inX * off, p.z + inZ * off]);
  }
  const path = new PolyPath(raw);
  // Platform offset measured from Peron 1 (3.2m outside Track 1):
  // 2-track: Track 2 is 3.6m inside Track 1 -> Peron 2 is 3.2m inside Track 2 = 3.2 + 3.6 + 3.2 = 10.0m from Peron 1
  // 4-track: Track 4 is 10.8m inside Track 1 -> Peron 2 is 3.2m inside Track 4 = 3.2 + 10.8 + 3.2 = 17.2m from Peron 1
  const stops = buildAltStops(m2Line, path, (st) => 3.2 + (stationHasFourTracks(st) ? sp * 3 : sp) + 3.2);
  return { lineId: 'm2', path, stops, phases: [0.22, 0.56, 0.89] };
}

const curveTableCache = new WeakMap<PolyPath, Float32Array>();

function wrapPi(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Precomputed arc-length curve speed-limit table (2 m samples, braking-propagated backwards).
 * Computed once per path so per-frame physics only does a single array lookup.
 */
function curveSpeedTable(line: LineDef, path: PolyPath): Float32Array {
  const cached = curveTableCache.get(path);
  if (cached) return cached;
  const L = path.length;
  const N = Math.max(8, Math.ceil(L / 2));
  const ds = L / N;
  const v = new Float32Array(N);
  const vMax = line.cruiseSpeed * 1.12;
  for (let i = 0; i < N; i++) {
    const s = i * ds;
    const a = path.pointAt(s - 4);
    const b = path.pointAt(s + 4);
    const dAng = Math.abs(wrapPi(Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz)));
    const kappa = dAng > 1.4 ? 0 : dAng / 8;
    v[i] = Math.max(line.curveMinSpeed, Math.min(vMax, Math.sqrt(line.latAccel / Math.max(kappa, 1e-4))));
  }
  const brakeStep = 2 * line.decel * 0.85 * ds;
  for (let i = 0; i < N * 2; i++) {
    const idx = i % N;
    const nxt = (idx + 1) % N;
    v[idx] = Math.min(v[idx], Math.sqrt(v[nxt] * v[nxt] + brakeStep));
  }
  curveTableCache.set(path, v);
  return v;
}

export class VehicleSim {
  readonly line: LineDef;
  readonly altTrack: AltTrackDef | null;
  readonly trackNumber: 1 | 2;
  s: number;
  speed = 0;
  /** smoothed longitudinal acceleration m/s² used for body pitch */
  accelNow = 0;
  travelled = 0;
  dwell = 0;
  atStop: StopInfo | null = null;
  atAltStop: AltTrackStop | null = null;
  nextIdx = 0;
  active = true;
  offDuty = false;

  constructor(line: LineDef, phase: number, altTrack: AltTrackDef | null = null) {
    this.line = line;
    this.altTrack = altTrack;
    this.trackNumber = altTrack ? 2 : 1;
    const L = altTrack ? altTrack.path.length : line.length;
    this.s = (((phase % 1) + 1) % 1) * L;
    const stopList = altTrack ? altTrack.stops : line.stops;
    this.nextIdx = stopList.findIndex((st) => st.s > this.s + 0.05);
    if (this.nextIdx < 0) this.nextIdx = 0;
  }

  private activePath(): PolyPath {
    return this.altTrack ? this.altTrack.path : this.line.poly;
  }

  update(dt: number, speedMult = 1, inService = true) {
    if (!this.active) return;
    if (inService && this.offDuty) {
      this.offDuty = false;
    }
    if (this.offDuty) {
      this.speed = 0;
      this.accelNow = 0;
      return;
    }
    if (dt <= 0) return;

    const line = this.line;
    const path = this.activePath();
    const L = path.length;
    const stopCount = this.altTrack ? this.altTrack.stops.length : line.stops.length;
    if (this.dwell > 0) {
      this.dwell -= dt;
      this.speed = 0;
      this.accelNow *= Math.max(0, 1 - dt * 8);
      if (this.dwell <= 0) {
        this.dwell = 0;
        this.atStop = null;
        this.atAltStop = null;
        this.nextIdx = (this.nextIdx + 1) % stopCount;
        if (!inService) {
          this.offDuty = true;
        }
      }
      return;
    }

    const targetS = this.altTrack ? this.altTrack.stops[this.nextIdx].s : line.stops[this.nextIdx].s;
    let dist = targetS - this.s;
    if (dist <= 0) dist += L;

    const mult = Math.max(0, speedMult);
    const vCap = line.cruiseSpeed * mult;
    const table = curveSpeedTable(line, path);
    const n = table.length;
    const idx = Math.min(n - 1, Math.max(0, Math.floor((this.s / L) * n)));
    const vCurve = table[idx] * Math.min(1.15, Math.max(0.2, mult));
    const vBrake = Math.sqrt(2 * line.decel * Math.max(0, dist));
    const vTarget = Math.min(vCap, vCurve, vBrake);

    const prevSpeed = this.speed;
    let vNext: number;
    if (vTarget >= prevSpeed) vNext = Math.min(vTarget, prevSpeed + line.accel * dt);
    else vNext = Math.max(vTarget, prevSpeed - line.decel * dt);

    const step = ((prevSpeed + vNext) * 0.5) * dt;
    if (step >= dist || dist < 0.05 || (dist < 0.25 && vNext < 1)) {
      this.travelled += dist;
      this.s = targetS;
      this.speed = 0;
      this.accelNow = -Math.min(prevSpeed, line.decel * dt) / dt * 0.5;
      this.dwell = line.dwell;
      if (this.altTrack) {
        this.atAltStop = this.altTrack.stops[this.nextIdx];
        this.atStop = this.atAltStop.stop;
      } else {
        this.atAltStop = null;
        this.atStop = line.stops[this.nextIdx];
      }
      return;
    }

    this.travelled += step;
    this.s = (this.s + step) % L;
    this.speed = vNext;
    const instA = (vNext - prevSpeed) / dt;
    this.accelNow += (instA - this.accelNow) * Math.min(1, dt * 10);
  }

  carRigPose(k: number): CarRigPose {
    const line = this.line;
    const poly = this.activePath();
    const behind = k * (line.carLen + line.carGap) + line.carLen / 2;
    const wb = vehicleWheelZ(line.mode, line.carLen);
    const trackOff = line.isLoop || this.altTrack ? 0 : lineTrackOffset(line.id);
    const sc = this.s - behind;
    const cp = poly.pointAt(sc);
    const f0 = poly.pointAt(sc + wb);
    const r0 = poly.pointAt(sc - wb);
    const fx = f0.x + f0.tz * trackOff;
    const fz = f0.z - f0.tx * trackOff;
    const rx = r0.x + r0.tz * trackOff;
    const rz = r0.z - r0.tx * trackOff;
    const dx = fx - rx;
    const dz = fz - rz;
    const x = (fx + rx) * 0.5;
    const z = (fz + rz) * 0.5;
    const yaw = Math.hypot(dx, dz) > 0.2 ? Math.atan2(dx, dz) : Math.atan2(cp.tx, cp.tz);

    const rail = line.mode !== 'bus' && line.mode !== 'angkot';
    const aLat = (this.speed * this.speed * wrapPi(Math.atan2(f0.tx, f0.tz) - Math.atan2(r0.tx, r0.tz))) / (2 * wb);
    const roll = Math.max(-0.045, Math.min(0.045, aLat * (rail ? 0.0018 : 0.003)));
    const pitch = Math.max(-0.04, Math.min(0.04, -this.accelNow * (rail ? 0.0022 : 0.003)));
    return { x, z, yaw, fx, fz, rx, rz, pitch, roll };
  }

  carPose(k: number): { x: number; z: number; yaw: number } {
    const p = this.carRigPose(k);
    return { x: p.x, z: p.z, yaw: p.yaw };
  }

  nosePose(): { x: number; z: number; yaw: number } {
    const p = this.activePath().pointAt(this.s);
    const trackOff = this.line.isLoop || this.altTrack ? 0 : lineTrackOffset(this.line.id);
    return { x: p.x + p.tz * trackOff, z: p.z - p.tx * trackOff, yaw: Math.atan2(p.tx, p.tz) };
  }
}

export function isBoardable(sim: VehicleSim, stopId: string): boolean {
  return sim.active && !sim.offDuty && sim.atStop !== null && sim.atStop.id === stopId;
}
