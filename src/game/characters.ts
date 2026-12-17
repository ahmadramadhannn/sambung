import { Mat4, Transform } from 'ogl';
import { RIG } from './rig';
import {
  GeoBuilder,
  boxGeo,
  cylGeo,
  sphereGeo,
  solid,
  torusGeo,
  trs,
  tubeGeo,
  xformGeo,
  type Gfx,
  type RawGeo,
} from './render';

// ---------- shared geometry helpers ----------

export interface LoftSection {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
}

/**
 * Lofts a stack of superellipse rings along Y. `power` 2 gives a smooth ellipse,
 * higher values square the section off into a softly rounded rectangle.
 */
export function loftGeo(sections: LoftSection[], seg = 18, power = 2.4): RawGeo {
  const rings: number[][][] = [];
  for (const s of sections) {
    const ring: number[][] = [];
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const sn = Math.sin(a);
      const cs = Math.cos(a);
      const sx = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / power);
      const sz = Math.sign(cs) * Math.pow(Math.abs(cs), 2 / power);
      ring.push([(s.cx ?? 0) + s.rx * sx, s.y, (s.cz ?? 0) + s.rz * sz]);
    }
    rings.push(ring);
  }

  const gridN: number[][][] = [];
  for (let i = 0; i < sections.length; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(sections.length - 1, i + 1);
    const row: number[][] = [];
    for (let j = 0; j < seg; j++) {
      const j0 = (j - 1 + seg) % seg;
      const j1 = (j + 1) % seg;
      const pj0 = rings[i][j0];
      const pj1 = rings[i][j1];
      const pi0 = rings[i0][j];
      const pi1 = rings[i1][j];
      const tx = pj1[0] - pj0[0];
      const ty = pj1[1] - pj0[1];
      const tz = pj1[2] - pj0[2];
      const ux = pi1[0] - pi0[0];
      const uy = pi1[1] - pi0[1];
      const uz = pi1[2] - pi0[2];
      // dTheta x dY points outward for this ring winding
      let nx = ty * uz - tz * uy;
      let ny = tz * ux - tx * uz;
      let nz = tx * uy - ty * ux;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      row.push([nx, ny, nz]);
    }
    gridN.push(row);
  }

  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const totalH = Math.max(1e-4, sections[sections.length - 1].y - sections[0].y);
  for (let i = 0; i < sections.length; i++) {
    for (let j = 0; j <= seg; j++) {
      const jj = j % seg;
      const p = rings[i][jj];
      const n = gridN[i][jj];
      pos.push(p[0], p[1], p[2]);
      nor.push(n[0], n[1], n[2]);
      uv.push(j / seg, (p[1] - sections[0].y) / totalH);
    }
  }
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j;
      const b = a + 1;
      const c = a + seg + 1;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }

  const cap = (i: number, up: boolean) => {
    const s = sections[i];
    if (s.rx <= 0 || s.rz <= 0) return;
    const ring = rings[i];
    const center = pos.length / 3;
    pos.push(s.cx ?? 0, s.y, s.cz ?? 0);
    nor.push(0, up ? 1 : -1, 0);
    uv.push(0.5, up ? 1 : 0);
    const start = pos.length / 3;
    for (let j = 0; j <= seg; j++) {
      const p = ring[j % seg];
      pos.push(p[0], p[1], p[2]);
      nor.push(0, up ? 1 : -1, 0);
      uv.push(j / seg, up ? 1 : 0);
    }
    for (let j = 0; j < seg; j++) {
      if (up) idx.push(center, start + j, start + j + 1);
      else idx.push(center, start + j + 1, start + j);
    }
  };
  cap(0, false);
  cap(sections.length - 1, true);
  return { pos, nor, uv, idx };
}

export function ellipsoidGeo(rx: number, ry: number, rz: number, wSeg = 14, hSeg = 10): RawGeo {
  return xformGeo(sphereGeo(1, wSeg, hSeg), trs(0, 0, 0, 0, [rx, ry, rz]));
}

function addEll(
  b: GeoBuilder,
  color: number,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  rot?: { ry?: number; rx?: number; rz?: number },
  seg: [number, number] = [12, 8],
): void {
  b.add(ellipsoidGeo(rx, ry, rz, seg[0], seg[1]), trs(x, y, z, rot?.ry ?? 0, 1, rot?.rx ?? 0, rot?.rz ?? 0), color);
}

function addTube(
  b: GeoBuilder,
  color: number,
  a: [number, number, number],
  c: [number, number, number],
  r: number,
  seg = 8,
): void {
  b.add(tubeGeo(a, c, r, seg), undefined, color);
}

function addStrap(
  b: GeoBuilder,
  color: number,
  points: [number, number, number][],
  r: number,
): void {
  for (let i = 0; i < points.length - 1; i++) {
    addTube(b, color, points[i], points[i + 1], r, 8);
    addEll(b, color, points[i + 1][0], points[i + 1][1], points[i + 1][2], r, r, r, undefined, [8, 6]);
  }
}

// ---------- bike ----------

/**
 * Shared dimensions for the bicycle rig so the rider's hands and feet can be planted on the
 * grips and pedals without magic numbers drifting apart from the frame geometry.
 */
export const BIKE_RIG = {
  saddleY: 0.975,
  saddleZ: -0.29,
  gripX: 0.235,
  gripY: 1.04,
  gripZ: 0.42,
  bracketY: 0.36,
  bracketZ: -0.08,
  crankR: 0.15,
  pedalX: 0.13,
  wheelR: 0.34,
  wheelZ: 0.56,
} as const;

/** Builds the static frame, saddle, bars, rack and crankset ring of a city bike. */
function addBikeFrameGeos(frame: GeoBuilder, dark: GeoBuilder, m?: Mat4) {
  const add = (b: GeoBuilder, g: RawGeo, col?: number, lm?: Mat4) => {
    if (m) b.add(xformGeo(g, m), lm ? lm : undefined, col);
    else b.add(g, lm, col);
  };
  const at = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) => {
    const t = trs(x, y, z, ry, 1, rx, rz);
    return m ? new Mat4().copy(m).multiply(t) : t;
  };
  const frameCol = 0x22c55e;
  const tire = 0x1f2937;
  const addTubeCol = (a: [number, number, number], c: [number, number, number], r: number) =>
    add(frame, tubeGeo(a, c, r, 8), frameCol);
  addTubeCol([0, 0.34, -0.56], [0, 0.36, -0.08], 0.035);
  addTubeCol([0, 0.36, -0.08], [0, 0.93, -0.28], 0.035);
  addTubeCol([0, 0.36, -0.08], [0, 0.98, 0.42], 0.04);
  addTubeCol([0, 0.88, -0.26], [0, 0.95, 0.4], 0.035);
  addTubeCol([0, 0.34, 0.56], [0, 0.86, 0.62], 0.035);
  addTubeCol([0, 0.86, 0.62], [0, 1.02, 0.42], 0.035);
  add(frame, boxGeo(0.34, 0.24, 0.26), 0x334155, at(0, 0.86, 0.66));
  // fork crown + crank spider ring
  add(frame, tubeGeo([0, 0.36, 0.56], [0, 0.62, 0.56], 0.024, 6), frameCol, at(0, 0, 0));
  add(frame, tubeGeo([0, 0.62, 0.56], [0, 0.98, 0.42], 0.024, 6), frameCol, at(0, 0, 0));
  add(frame, torusGeo(0.085, 0.018, 6, 14), 0x94a3b8, at(0, 0.36, -0.08, Math.PI / 2));
  // handlebar, saddle and cargo rack
  add(dark, boxGeo(0.52, 0.055, 0.065), tire, at(0, 1.04, 0.42));
  add(dark, boxGeo(0.1, 0.04, 0.12), 0x334155, at(0, 1.0, 0.42));
  add(dark, boxGeo(0.13, 0.055, 0.27), tire, at(0, 0.975, -0.29));
  add(dark, boxGeo(0.21, 0.045, 0.07), 0x334155, at(0, 0.42, -0.08));
}

/** Adds a complete parked bicycle (frame + upright wheels) to world geometry builders. */
export function addBikeGeos(frame: GeoBuilder, dark: GeoBuilder, m?: Mat4) {
  addBikeFrameGeos(frame, dark, m);
  const add = (b: GeoBuilder, g: RawGeo, col: number, lm: Mat4) => {
    if (m) b.add(xformGeo(g, m), lm, col);
    else b.add(g, lm, col);
  };
  const at = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) => {
    const t = trs(x, y, z, ry, 1, rx, rz);
    return m ? new Mat4().copy(m).multiply(t) : t;
  };
  const wheel = torusGeo(0.33, 0.05, 8, 20);
  for (const wz of [-BIKE_RIG.wheelZ, BIKE_RIG.wheelZ]) {
    add(dark, wheel, 0x1f2937, at(0, 0.34, wz, Math.PI / 2));
    add(frame, torusGeo(0.065, 0.028, 8, 14), 0xcbd5e1, at(0, 0.34, wz, Math.PI / 2));
    for (let k = 0; k < 3; k++) {
      add(frame, boxGeo(0.014, 0.6, 0.016), 0x64748b, at(0, 0.34, wz, 0, (k / 3) * Math.PI));
    }
  }
}

export interface BikeModel {
  group: Transform;
  wheels: Transform[];
  crank: Transform;
  pedalL: Transform;
  pedalR: Transform;
}

/** Dynamic bicycle with independently spinning wheels and a rotating crank/pedal assembly. */
export function buildBikeMesh(gfx: Gfx): BikeModel {
  const group = new Transform();
  const frame = new GeoBuilder();
  const dark = new GeoBuilder();
  addBikeFrameGeos(frame, dark);
  const merged = new GeoBuilder();
  merged.add(frame.build());
  merged.add(dark.build());
  group.addChild(solid(gfx, merged.build(), 0xffffff, { castShadow: true }));

  // wheel geometry authored around the axle, wheel plane = YZ so rotation.x rolls it forward
  const wheelB = new GeoBuilder();
  wheelB.add(torusGeo(BIKE_RIG.wheelR, 0.05, 8, 20), trs(0, 0, 0, Math.PI / 2), 0x1f2937);
  wheelB.add(torusGeo(0.065, 0.028, 8, 14), trs(0, 0, 0, Math.PI / 2), 0xcbd5e1);
  for (let k = 0; k < 4; k++) {
    wheelB.add(boxGeo(0.014, BIKE_RIG.wheelR * 1.78, 0.016), trs(0, 0, 0, 0, 1, (k / 4) * Math.PI), 0x64748b);
  }
  const wheelRaw = wheelB.build();
  const wheels: Transform[] = [];
  for (const wz of [-BIKE_RIG.wheelZ, BIKE_RIG.wheelZ]) {
    const w = new Transform();
    w.position.set(0, BIKE_RIG.wheelR, wz);
    w.addChild(solid(gfx, wheelRaw, 0xffffff, { castShadow: true }));
    group.addChild(w);
    wheels.push(w);
  }

  // crank arms + axle rotate around the bottom bracket; pedal cages counter-rotate to stay flat
  const crank = new Transform();
  crank.position.set(0, BIKE_RIG.bracketY, BIKE_RIG.bracketZ);
  group.addChild(crank);
  const crankB = new GeoBuilder();
  crankB.add(cylGeo(0.035, 0.035, BIKE_RIG.pedalX * 2 + 0.04, 10), trs(0, 0, 0, 0, 1, 0, Math.PI / 2), 0x475569);
  crankB.add(boxGeo(0.026, BIKE_RIG.crankR + 0.025, 0.044), trs(-BIKE_RIG.pedalX, BIKE_RIG.crankR / 2, 0), 0x94a3b8);
  crankB.add(boxGeo(0.026, BIKE_RIG.crankR + 0.025, 0.044), trs(BIKE_RIG.pedalX, -BIKE_RIG.crankR / 2, 0), 0x94a3b8);
  crankB.add(torusGeo(0.075, 0.016, 6, 12), trs(-BIKE_RIG.pedalX, 0, 0, Math.PI / 2), 0x64748b);
  crank.addChild(solid(gfx, crankB.build(), 0xffffff, { castShadow: true }));
  const makePedal = (x: number, y: number): Transform => {
    const p = new Transform();
    p.position.set(x, y, 0);
    const pb = new GeoBuilder();
    pb.add(boxGeo(0.15, 0.032, 0.085), undefined, 0x1f2937);
    pb.add(boxGeo(0.12, 0.012, 0.062), trs(0, 0.021, 0), 0x64748b);
    p.addChild(solid(gfx, pb.build(), 0xffffff, { castShadow: true }));
    crank.addChild(p);
    return p;
  };
  const pedalL = makePedal(-BIKE_RIG.pedalX, BIKE_RIG.crankR);
  const pedalR = makePedal(BIKE_RIG.pedalX, -BIKE_RIG.crankR);
  return { group, wheels, crank, pedalL, pedalR };
}

// ---------- player character ----------

export interface CharacterModel {
  group: Transform;
  /** pelvis pivot (origin at hip height); whole-body lean and vertical bounce live here */
  body: Transform;
  /** torso pivot at the waist (child of body) */
  upper: Transform;
  head: Transform;
  leftLeg: Transform;
  rightLeg: Transform;
  leftKnee: Transform;
  rightKnee: Transform;
  leftFoot: Transform;
  rightFoot: Transform;
  leftArm: Transform;
  rightArm: Transform;
  leftForearm: Transform;
  rightForearm: Transform;
  bike: BikeModel;
}

const HERO = {
  hipY: RIG.hipHeight,
  hipX: 0.1,
  thigh: RIG.thigh,
  /** knee height above the ground when standing */
  kneeY: RIG.hipHeight - RIG.thigh,
  ankleY: RIG.ankleHeight,
  shoulderY: RIG.armY,
  shoulderX: RIG.armX,
  upperArm: RIG.upperArm,
  headPivotY: 1.55,
  headY: 1.655,
};

const SKIN = 0xf0bd8e;
const SKIN_SHADE = 0xdba074;
const ORANGE = 0xff7a2f;
const ORANGE_DARK = 0xd95d1b;
const ORANGE_LIGHT = 0xff9149;
const PANTS = 0x27324a;
const PANTS_LIGHT = 0x3b4d70;
const SHOE = 0xf5f5f2;
const SOLE = 0xe3e1db;
const LACE = 0xcfd4dc;
const PACK = 0x22314a;
const PACK_DARK = 0x1a2639;
const PACK_TRIM = 0x7dd3fc;
const HAIR = 0x1d1a20;
const HAIR_LIGHT = 0x2a252c;
const CREAM = 0xfff1dd;

function buildHeroShoe(b: GeoBuilder, side: number, localY: number, scale = 1): void {
  const s = scale;
  const y0 = localY;
  // outsole + midsole
  b.add(boxGeo(0.148 * s, 0.032 * s, 0.285 * s), trs(0, y0 + 0.016 * s, 0.045 * s), SOLE);
  b.add(boxGeo(0.142 * s, 0.018 * s, 0.275 * s), trs(0, y0 + 0.04 * s, 0.045 * s), SHOE);
  // rounded toe box and heel counter
  addEll(b, SHOE, 0, y0 + 0.073 * s, 0.092 * s, 0.071 * s, 0.048 * s, 0.125 * s);
  addEll(b, SHOE, 0, y0 + 0.083 * s, -0.025 * s, 0.068 * s, 0.064 * s, 0.082 * s);
  addEll(b, SHOE, 0, y0 + 0.11 * s, -0.02 * s, 0.055 * s, 0.055 * s, 0.062 * s);
  // orange side flash
  addEll(b, ORANGE, side * 0.066 * s, y0 + 0.058 * s, 0.02 * s, 0.012 * s, 0.026 * s, 0.075 * s);
  // tongue + laces
  addEll(b, PANTS_LIGHT, 0, y0 + 0.105 * s, 0.055 * s, 0.032 * s, 0.018 * s, 0.048 * s);
  for (let k = 0; k < 3; k++) {
    b.add(
      boxGeo(0.064 * s, 0.007 * s, 0.012 * s),
      trs(0, y0 + 0.113 * s - k * 0.008 * s, 0.05 * s - k * 0.032 * s),
      LACE,
    );
  }
  // heel pull tab
  b.add(boxGeo(0.03 * s, 0.045 * s, 0.014 * s), trs(0, y0 + 0.14 * s, -0.092 * s), ORANGE_DARK);
}

function buildHeroTorso(): RawGeo {
  const b = new GeoBuilder();

  // pelvis / trousers top
  b.add(
    loftGeo(
      [
        { y: 0.8, rx: 0.13, rz: 0.092 },
        { y: 0.87, rx: 0.153, rz: 0.107 },
        { y: 0.93, rx: 0.157, rz: 0.108 },
      ],
      18,
      2.5,
    ),
    undefined,
    PANTS,
  );

  // hoodie body: tapered waist, broad chest, soft rounded shoulders
  b.add(
    loftGeo(
      [
        { y: 0.89, rx: 0.166, rz: 0.114 },
        { y: 0.95, rx: 0.16, rz: 0.108 },
        { y: 1.08, rx: 0.172, rz: 0.115 },
        { y: 1.24, rx: 0.192, rz: 0.123 },
        { y: 1.37, rx: 0.198, rz: 0.122 },
        { y: 1.445, rx: 0.166, rz: 0.105 },
        { y: 1.48, rx: 0.088, rz: 0.076 },
      ],
      20,
      2.45,
    ),
    undefined,
    ORANGE,
  );

  // ribbed hem
  b.add(
    loftGeo(
      [
        { y: 0.86, rx: 0.168, rz: 0.116 },
        { y: 0.882, rx: 0.175, rz: 0.12 },
        { y: 0.918, rx: 0.173, rz: 0.119 },
        { y: 0.93, rx: 0.166, rz: 0.113 },
      ],
      20,
      2.45,
    ),
    undefined,
    ORANGE_DARK,
  );

  // folded hood behind the neck + collar
  addEll(b, ORANGE_DARK, 0, 1.445, -0.09, 0.155, 0.088, 0.085);
  addEll(b, ORANGE, 0, 1.505, -0.062, 0.105, 0.055, 0.062);
  b.add(torusGeo(0.086, 0.026, 10, 22), trs(0, 1.475, -0.012, 0, 1, Math.PI / 2), ORANGE_LIGHT);
  // inner tee collar (tilted forwards so it reads as a neckline)
  b.add(torusGeo(0.062, 0.016, 8, 18), trs(0, 1.505, 0.012, 0, 1, 0.34), PANTS);

  // kangaroo pocket and center placket
  addEll(b, ORANGE_DARK, 0, 1.055, 0.121, 0.112, 0.066, 0.022);
  b.add(boxGeo(0.018, 0.48, 0.018), trs(0, 1.18, 0.124), ORANGE_LIGHT);
  for (const sx of [-1, 1]) {
    b.add(boxGeo(0.012, 0.36, 0.022), trs(sx * 0.11, 1.14, 0.098, 0, 1, 0, sx * 0.1), ORANGE_DARK);
  }

  // drawstrings
  for (const sx of [-1, 1]) {
    const points: [number, number, number][] = [
      [sx * 0.042, 1.452, 0.094],
      [sx * 0.046, 1.405, 0.123],
      [sx * 0.051, 1.31, 0.131],
    ];
    for (let i = 0; i < points.length - 1; i++) addTube(b, CREAM, points[i], points[i + 1], 0.0075, 6);
    addEll(b, CREAM, sx * 0.051, 1.302, 0.132, 0.011, 0.011, 0.011, undefined, [8, 6]);
    addTube(b, CREAM, [sx * 0.051, 1.302, 0.132], [sx * 0.051, 1.255, 0.133], 0.0085, 6);
  }

  // neck
  b.add(
    loftGeo(
      [
        { y: 1.47, rx: 0.06, rz: 0.058 },
        { y: 1.52, rx: 0.056, rz: 0.055 },
        { y: 1.575, rx: 0.059, rz: 0.058 },
      ],
      14,
      2,
    ),
    undefined,
    SKIN,
  );

  // backpack main body
  b.add(
    loftGeo(
      [
        { y: 1.005, rx: 0.1, rz: 0.06, cz: -0.185 },
        { y: 1.05, rx: 0.142, rz: 0.082, cz: -0.19 },
        { y: 1.2, rx: 0.155, rz: 0.09, cz: -0.192 },
        { y: 1.34, rx: 0.148, rz: 0.086, cz: -0.19 },
        { y: 1.41, rx: 0.115, rz: 0.068, cz: -0.18 },
        { y: 1.44, rx: 0.06, rz: 0.04, cz: -0.17 },
      ],
      18,
      2.7,
    ),
    undefined,
    PACK,
  );
  // rear pocket, zipper line and reflective tab
  b.add(
    loftGeo(
      [
        { y: 1.06, rx: 0.086, rz: 0.032, cz: -0.28 },
        { y: 1.12, rx: 0.108, rz: 0.04, cz: -0.282 },
        { y: 1.25, rx: 0.108, rz: 0.04, cz: -0.282 },
        { y: 1.3, rx: 0.085, rz: 0.03, cz: -0.28 },
      ],
      16,
      2.8,
    ),
    undefined,
    PACK_DARK,
  );
  b.add(boxGeo(0.15, 0.012, 0.012), trs(0, 1.285, -0.315), PACK_TRIM);
  b.add(boxGeo(0.06, 0.022, 0.012), trs(0, 1.21, -0.323), PACK_TRIM);
  // top grab handle
  addStrap(
    b,
    PACK_DARK,
    [
      [-0.045, 1.425, -0.185],
      [-0.038, 1.472, -0.185],
      [0.038, 1.472, -0.185],
      [0.045, 1.425, -0.185],
    ],
    0.012,
  );
  // shoulder straps hugging the chest
  for (const sx of [-1, 1]) {
    addStrap(
      b,
      PACK,
      [
        [sx * 0.12, 1.475, 0.0],
        [sx * 0.126, 1.455, 0.07],
        [sx * 0.128, 1.36, 0.121],
        [sx * 0.14, 1.24, 0.124],
        [sx * 0.148, 1.14, 0.103],
      ],
      0.021,
    );
    // buckle
    b.add(boxGeo(0.05, 0.038, 0.02), trs(sx * 0.136, 1.255, 0.139), PACK_TRIM);
    // small side pocket
    addEll(b, PACK_DARK, sx * 0.152, 1.095, -0.19, 0.022, 0.07, 0.055);
  }

  return b.build();
}

function buildHeroUpperLeg(side: number): RawGeo {
  const b = new GeoBuilder();
  b.add(
    loftGeo(
      [
        { y: -HERO.thigh, rx: 0.066, rz: 0.076 },
        { y: -0.33, rx: 0.074, rz: 0.085 },
        { y: -0.18, rx: 0.082, rz: 0.093 },
        { y: -0.05, rx: 0.087, rz: 0.098 },
        { y: 0.03, rx: 0.083, rz: 0.094 },
      ],
      16,
      2.2,
    ),
    undefined,
    PANTS,
  );
  // outer track-stripe
  b.add(boxGeo(0.014, 0.34, 0.058), trs(side * 0.079, -0.21, 0.0), PANTS_LIGHT);
  // thigh pocket seam
  b.add(boxGeo(0.012, 0.13, 0.06), trs(side * 0.08, -0.13, -0.015, 0, 1, 0, side * 0.04), PANTS_LIGHT);
  return b.build();
}

function buildHeroLowerLeg(): RawGeo {
  const b = new GeoBuilder();
  // geometry is local to the knee pivot: knee at y=0, ankle at -(kneeY - ankleY)
  const ankleLocal = -(HERO.kneeY - HERO.ankleY);
  b.add(
    loftGeo(
      [
        { y: ankleLocal, rx: 0.049, rz: 0.053 },
        { y: ankleLocal + 0.11, rx: 0.058, rz: 0.064 },
        { y: -0.21, rx: 0.064, rz: 0.071 },
        { y: -0.05, rx: 0.068, rz: 0.076 },
        { y: 0.0, rx: 0.064, rz: 0.073 },
      ],
      16,
      2.2,
    ),
    undefined,
    PANTS,
  );
  // cuff resting above the sneaker
  b.add(
    loftGeo(
      [
        { y: ankleLocal - 0.005, rx: 0.052, rz: 0.056 },
        { y: ankleLocal + 0.04, rx: 0.057, rz: 0.061 },
      ],
      16,
      2.2,
    ),
    undefined,
    PANTS_LIGHT,
  );
  // knee support band
  b.add(
    loftGeo(
      [
        { y: -0.03, rx: 0.068, rz: 0.076 },
        { y: 0.025, rx: 0.07, rz: 0.078 },
      ],
      16,
      2.2,
    ),
    undefined,
    PANTS_LIGHT,
  );
  return b.build();
}

/** Shoe geometry authored relative to the ankle pivot (sole bottom hangs 0.1 m below it). */
function buildHeroFoot(side: number): RawGeo {
  const b = new GeoBuilder();
  buildHeroShoe(b, side, -HERO.ankleY, 1);
  return b.build();
}

function buildHeroUpperArm(side: number): RawGeo {
  const b = new GeoBuilder();
  addEll(b, ORANGE, 0, -0.005, 0, 0.077, 0.076, 0.081, undefined, [16, 10]);
  b.add(
    loftGeo(
      [
        { y: -HERO.upperArm, rx: 0.058, rz: 0.064 },
        { y: -0.19, rx: 0.064, rz: 0.07 },
        { y: -0.06, rx: 0.07, rz: 0.076 },
        { y: 0.015, rx: 0.073, rz: 0.078 },
      ],
      16,
      2.2,
    ),
    undefined,
    ORANGE,
  );
  // shoulder seam + outer sleeve stripe
  b.add(boxGeo(0.012, 0.21, 0.04), trs(side * 0.069, -0.13, 0.008), ORANGE_DARK);
  return b.build();
}

function buildHeroForearm(side: number): RawGeo {
  const b = new GeoBuilder();
  // rolled cuff
  b.add(
    loftGeo(
      [
        { y: -0.036, rx: 0.061, rz: 0.066 },
        { y: 0.0, rx: 0.064, rz: 0.07 },
        { y: 0.025, rx: 0.06, rz: 0.066 },
      ],
      16,
      2.2,
    ),
    undefined,
    ORANGE_DARK,
  );
  // forearm
  b.add(
    loftGeo(
      [
        { y: -0.235, rx: 0.033, rz: 0.037 },
        { y: -0.14, rx: 0.04, rz: 0.045 },
        { y: -0.035, rx: 0.048, rz: 0.053 },
        { y: 0.004, rx: 0.046, rz: 0.051 },
      ],
      14,
      2.0,
    ),
    undefined,
    SKIN,
  );
  // hand + thumb
  addEll(b, SKIN, 0, -0.275, 0.008, 0.041, 0.06, 0.047, undefined, [12, 8]);
  addEll(b, SKIN, -side * 0.036, -0.262, 0.024, 0.021, 0.038, 0.025, { rz: side * 0.35 }, [10, 6]);
  return b.build();
}

function buildHeroHead(): RawGeo {
  const b = new GeoBuilder();
  const y0 = HERO.headPivotY;
  const hy = HERO.headY - y0;
  const h = (x: number, y: number, z: number, rx: number, ry: number, rz: number, col: number, rot?: { ry?: number; rx?: number; rz?: number }, seg?: [number, number]) =>
    addEll(b, col, x, y - y0, z, rx, ry, rz, rot, seg);

  // head + jaw volume
  h(0, HERO.headY, 0, 0.136, 0.152, 0.141, SKIN, undefined, [20, 14]);
  h(0, HERO.headY - 0.042, 0.018, 0.113, 0.102, 0.117, SKIN, undefined, [16, 10]);
  // ears
  for (const sx of [-1, 1]) {
    h(sx * 0.132, HERO.headY - 0.008, 0.004, 0.024, 0.038, 0.028, SKIN_SHADE, { rz: sx * -0.12 });
  }
  // nose
  h(0, HERO.headY - 0.018, 0.136, 0.02, 0.03, 0.026, SKIN_SHADE, undefined, [12, 8]);
  // eyes: sclera, iris and catchlight
  for (const sx of [-1, 1]) {
    h(sx * 0.053, HERO.headY + 0.012, 0.127, 0.032, 0.0235, 0.014, 0xf8f4ec, undefined, [12, 8]);
    h(sx * 0.053, HERO.headY + 0.011, 0.136, 0.018, 0.0215, 0.012, 0x2a2320, undefined, [12, 8]);
    h(sx * 0.053 - 0.006, HERO.headY + 0.019, 0.146, 0.0048, 0.0058, 0.004, 0xffffff, undefined, [8, 6]);
    // eyebrows
    b.add(
      boxGeo(0.052, 0.011, 0.014),
      trs(sx * 0.053, y0 + hy + 0.045, 0.131, 0, 1, 0, sx * -0.1),
      HAIR,
    );
    // tiny cheek blush
    h(sx * 0.088, HERO.headY - 0.03, 0.094, 0.026, 0.015, 0.02, 0xe8a07e, undefined, [10, 6]);
  }
  // smile: soft center line with raised corners
  h(0, HERO.headY - 0.068, 0.132, 0.033, 0.0075, 0.011, 0x8b4a3a, undefined, [12, 6]);
  for (const sx of [-1, 1]) {
    h(sx * 0.031, HERO.headY - 0.064, 0.127, 0.011, 0.0075, 0.009, 0x8b4a3a, { rz: sx * 0.45 }, [8, 6]);
  }

  // sculpted hair: volume at the crown, tapered sides and a side-swept fringe
  h(0, HERO.headY + 0.048, -0.02, 0.145, 0.128, 0.153, HAIR, undefined, [20, 14]);
  h(0, HERO.headY - 0.01, -0.092, 0.123, 0.09, 0.075, HAIR, undefined, [16, 10]);
  for (const sx of [-1, 1]) {
    h(sx * 0.126, HERO.headY + 0.008, 0.02, 0.018, 0.06, 0.04, HAIR, { rz: sx * 0.08 });
  }
  // swept fringe pieces, kept above the eyebrows
  h(-0.048, HERO.headY + 0.1, 0.094, 0.084, 0.046, 0.062, HAIR, { rz: 0.28 }, [16, 10]);
  h(0.042, HERO.headY + 0.103, 0.089, 0.074, 0.043, 0.058, HAIR_LIGHT, { rz: -0.2 }, [16, 10]);
  h(0.0, HERO.headY + 0.09, 0.116, 0.088, 0.03, 0.034, HAIR, { rz: 0.05 }, [16, 8]);
  h(-0.087, HERO.headY + 0.075, 0.07, 0.038, 0.042, 0.04, HAIR, { rz: 0.5 }, [12, 8]);
  h(0.088, HERO.headY + 0.074, 0.062, 0.034, 0.04, 0.038, HAIR, { rz: -0.45 }, [12, 8]);
  // slim hair band highlight
  h(0.0, HERO.headY + 0.12, -0.005, 0.115, 0.03, 0.1, HAIR_LIGHT, undefined, [16, 8]);

  return b.build();
}

export function buildCharacter(gfx: Gfx): CharacterModel {
  const group = new Transform();
  // body origin = pelvis/hip joint height.  Pitching the body now leans from the hips rather
  // than from the ground, and the torso pivots around the waist via `upper`.
  const body = new Transform();
  body.position.set(0, HERO.hipY, 0);
  group.addChild(body);

  const upper = new Transform();
  body.addChild(upper);

  const addPart = (parent: Transform, raw: RawGeo, x = 0, y = 0, z = 0): Transform => {
    const mesh = solid(gfx, raw, 0xffffff, { castShadow: true });
    mesh.position.set(x, y, z);
    parent.addChild(mesh);
    return mesh;
  };

  // torso mesh was authored around standing world heights, offset it back to the waist pivot
  addPart(upper, buildHeroTorso(), 0, -HERO.hipY, 0);

  const makeLeg = (side: number): [Transform, Transform, Transform] => {
    const hip = new Transform();
    hip.position.set(side * HERO.hipX, 0, 0);
    body.addChild(hip);
    addPart(hip, buildHeroUpperLeg(side));

    const knee = new Transform();
    knee.position.set(0, -HERO.thigh, 0);
    hip.addChild(knee);
    addPart(knee, buildHeroLowerLeg());

    const foot = new Transform();
    foot.position.set(0, -(HERO.kneeY - HERO.ankleY), 0);
    knee.addChild(foot);
    addPart(foot, buildHeroFoot(side));
    return [hip, knee, foot];
  };
  const [leftLeg, leftKnee, leftFoot] = makeLeg(-1);
  const [rightLeg, rightKnee, rightFoot] = makeLeg(1);

  const makeArm = (side: number): [Transform, Transform] => {
    const arm = new Transform();
    arm.position.set(side * HERO.shoulderX, HERO.shoulderY - HERO.hipY, 0);
    upper.addChild(arm);
    addPart(arm, buildHeroUpperArm(side));

    const forearm = new Transform();
    forearm.position.set(0, -HERO.upperArm, 0);
    arm.addChild(forearm);
    addPart(forearm, buildHeroForearm(side));
    return [arm, forearm];
  };
  const [leftArm, leftForearm] = makeArm(-1);
  const [rightArm, rightForearm] = makeArm(1);

  const head = new Transform();
  head.position.set(0, HERO.headPivotY - HERO.hipY, 0);
  upper.addChild(head);
  addPart(head, buildHeroHead());

  const bike = buildBikeMesh(gfx);
  bike.group.visible = false;
  group.addChild(bike.group);

  return {
    group,
    body,
    upper,
    head,
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    leftFoot,
    rightFoot,
    leftArm,
    rightArm,
    leftForearm,
    rightForearm,
    bike,
  };
}
