import { GeoBuilder, boxGeo, cylGeo, torusGeo, trs, tubeGeo, type RawGeo } from './render';
import { ellipsoidGeo, loftGeo, type LoftSection } from './characters';

// ---------- NPC character parts ----------
//
// Each body region is baked into ONE geometry shared by every pedestrian / cyclist:
//   tinted vertices have white albedo and aTint.a = 0, so the shader multiplies them by the
//   per-person instance colour (jacket, trousers, sleeve, hair, bike frame);
//   baked vertices carry their own colour with aTint.a = 1, so the crowd shader uses them
//   as-is (skin, eyes, shoes, shirt trim, hat colours).
// That lets both colour models share a single instanced draw per body region instead of a
// separate tinted + fixed mesh pair.

export const PED_PAL = {
  skin: 0xe6b08a,
  skinShade: 0xd49b75,
  shirt: 0xe9e6df,
  shirtShade: 0xd6d2c9,
  shoe: 0x333842,
  sole: 0x1b1e24,
  lace: 0xd9dde3,
  eye: 0x1b1715,
  brow: 0x241c17,
  mouth: 0x7d3b2e,
  metal: 0x94a3b8,
  metalDark: 0x475569,
  dark: 0x1f2937,
  tire: 0x1a1a1a,
} as const;

const TINT = 0xffffff;
const HATS = [0x16a085, 0xc2410c, 0x1d4ed8, 0xb91c1c, 0x475569];

function tube(
  b: GeoBuilder,
  p: [number, number, number],
  q: [number, number, number],
  r: number,
  col: number,
  seg = 5,
): void {
  b.add(tubeGeo(p, q, r, seg), undefined, col);
}

function ell(
  b: GeoBuilder,
  col: number,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  ryRot = 0,
  rxRot = 0,
  rzRot = 0,
  seg: [number, number] = [5, 3],
): void {
  b.add(ellipsoidGeo(rx, ry, rz, seg[0], seg[1]), trs(x, y, z, ryRot, 1, rxRot, rzRot), col);
}

function loft(b: GeoBuilder, col: number, sections: LoftSection[], seg = 8, power = 2.4): void {
  b.add(loftGeo(sections, seg, power), undefined, col);
}

/** Joins the tinted and baked builders of one body region, flagging baked vertices with aTint.a = 1. */
function mergePart(t: GeoBuilder, f: GeoBuilder): RawGeo {
  const a = t.build();
  const b = f.build();
  const base = a.pos.length / 3;
  const total = base + b.pos.length / 3;
  const col = new Array<number>(total * 4);
  if (a.col) {
    for (let i = 0; i < a.col.length; i += 4) {
      col[i] = a.col[i];
      col[i + 1] = a.col[i + 1];
      col[i + 2] = a.col[i + 2];
      col[i + 3] = 0;
    }
  } else {
    for (let i = 0; i < base * 4; i += 4) col[i] = col[i + 1] = col[i + 2] = 1;
  }
  if (b.col) {
    for (let i = 0, o = base * 4; i < b.col.length; i += 4, o += 4) {
      col[o] = b.col[i];
      col[o + 1] = b.col[i + 1];
      col[o + 2] = b.col[i + 2];
      col[o + 3] = 1;
    }
  } else {
    for (let i = base * 4; i < total * 4; i += 4) {
      col[i] = col[i + 1] = col[i + 2] = col[i + 3] = 1;
    }
  }
  for (let i = 0; i < b.idx.length; i++) b.idx[i] += base;
  return {
    pos: a.pos.concat(b.pos),
    nor: a.nor.concat(b.nor),
    uv: a.uv.concat(b.uv),
    idx: a.idx.concat(b.idx),
    col,
  };
}

// ---------- head + hair ----------
// Geometry sits at standing height: neck base 1.52, crown ~1.86.

export function buildPedHead(variant: number): RawGeo {
  const t = new GeoBuilder();
  const f = new GeoBuilder();
  const hf = (col: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, ryRot = 0, rxRot = 0, rzRot = 0, seg?: [number, number]) =>
    ell(f, col, x, y, z, rx, ry, rz, ryRot, rxRot, rzRot, seg);
  const ht = (x: number, y: number, z: number, rx: number, ry: number, rz: number, ryRot = 0, rxRot = 0, rzRot = 0, seg?: [number, number]) =>
    ell(t, TINT, x, y, z, rx, ry, rz, ryRot, rxRot, rzRot, seg);
  const SH = PED_PAL.skinShade;

  // head volumes + neck
  hf(PED_PAL.skin, 0, 1.72, 0, 0.118, 0.132, 0.12, 0, 0, 0, [8, 6]);
  hf(PED_PAL.skin, 0, 1.675, 0.016, 0.096, 0.088, 0.1, 0, 0, 0, [6, 4]);
  loft(f, PED_PAL.skin, [{ y: 1.44, rx: 0.054, rz: 0.054 }, { y: 1.52, rx: 0.052, rz: 0.052 }, { y: 1.62, rx: 0.054, rz: 0.052 }], 6, 2);
  for (const sx of [-1, 1]) hf(SH, sx * 0.118, 1.725, 0.008, 0.023, 0.034, 0.026, 0, 0, sx * -0.12, [4, 3]);
  hf(SH, 0, 1.7, 0.123, 0.018, 0.027, 0.024, 0, 0, 0, [4, 3]);
  // face
  for (const sx of [-1, 1]) {
    hf(PED_PAL.eye, sx * 0.048, 1.738, 0.109, 0.012, 0.016, 0.011, 0, 0, 0, [4, 3]);
    f.add(boxGeo(0.04, 0.008, 0.01), trs(sx * 0.05, 1.765, 0.115, 0, 1, 0, sx * -0.08), PED_PAL.brow);
  }
  hf(PED_PAL.mouth, 0, 1.652, 0.116, 0.03, 0.006, 0.008, 0, 0, 0, [4, 2]);

  // hair or headwear
  const kind = variant % 6;
  if (kind === 0) {
    // short swept crop
    ht(0, 1.775, -0.018, 0.124, 0.09, 0.128, 0, 0, 0, [7, 4]);
    ht(0, 1.73, -0.085, 0.104, 0.075, 0.06, 0, 0, 0, [6, 4]);
    ht(-0.04, 1.83, 0.085, 0.065, 0.034, 0.05, 0, 0, 0.25, [7, 4]);
  } else if (kind === 1) {
    // baseball cap over short hair
    ht(0, 1.755, -0.02, 0.125, 0.078, 0.126, 0, 0, 0, [7, 4]);
    const cap = HATS[(variant * 2 + 1) % HATS.length];
    hf(cap, 0, 1.8, 0, 0.132, 0.08, 0.137, 0, 0, 0, [7, 4]);
    f.add(boxGeo(0.19, 0.018, 0.13), trs(0, 1.777, 0.125, 0, 1, -0.14), cap);
    f.add(boxGeo(0.05, 0.012, 0.02), trs(0, 1.86, 0.055, 0, 1, 0), PED_PAL.shirtShade);
  } else if (kind === 2) {
    // bob with side locks
    ht(0, 1.76, -0.02, 0.137, 0.12, 0.137, 0, 0, 0, [7, 5]);
    for (const sx of [-1, 1]) ht(sx * 0.122, 1.69, 0.01, 0.03, 0.095, 0.075, 0, 0, 0, [6, 4]);
    ht(0, 1.7, -0.1, 0.105, 0.11, 0.05, 0, 0, 0, [6, 4]);
  } else if (kind === 3) {
    // top bun
    ht(0, 1.77, -0.02, 0.126, 0.088, 0.13, 0, 0, 0, [7, 4]);
    ht(0, 1.88, -0.035, 0.055, 0.055, 0.055, 0, 0, 0, [5, 4]);
    f.add(torusGeo(0.05, 0.012, 4, 8), trs(0, 1.845, -0.03, 0, 1, Math.PI / 2), PED_PAL.dark);
  } else if (kind === 4) {
    // wide brim hat
    ht(0, 1.755, -0.02, 0.125, 0.078, 0.126, 0, 0, 0, [7, 4]);
    const hat = HATS[(variant * 2 + 2) % HATS.length];
    hf(hat, 0, 1.795, 0, 0.21, 0.023, 0.2, 0, 0, 0, [8, 4]);
    hf(hat, 0, 1.845, 0, 0.108, 0.075, 0.11, 0, 0, 0, [7, 4]);
    f.add(torusGeo(0.112, 0.018, 4, 10), trs(0, 1.805, 0, 0, 1, Math.PI / 2), PED_PAL.dark);
  } else {
    // knitted beanie with folded cuff
    ht(0, 1.77, -0.02, 0.126, 0.084, 0.13, 0, 0, 0, [7, 4]);
    const beanie = HATS[(variant * 2 + 3) % HATS.length];
    hf(beanie, 0, 1.79, -0.008, 0.125, 0.088, 0.13, 0, 0, 0, [7, 4]);
    f.add(torusGeo(0.122, 0.024, 4, 10), trs(0, 1.77, 0, 0, 1, Math.PI / 2), beanie);
  }
  return mergePart(t, f);
}

// ---------- torso (origin at the waist, top ~0.7): jacket rides the instance tint ----------

export function buildPedTorso(): RawGeo {
  const t = new GeoBuilder();
  const f = new GeoBuilder();
  // jacket body
  loft(t, TINT, [
    { y: 0.08, rx: 0.16, rz: 0.11 },
    { y: 0.17, rx: 0.155, rz: 0.105 },
    { y: 0.32, rx: 0.17, rz: 0.113 },
    { y: 0.47, rx: 0.185, rz: 0.118 },
    { y: 0.59, rx: 0.176, rz: 0.112 },
    { y: 0.69, rx: 0.078, rz: 0.066 },
  ], 8, 2.45);
  // shirt opening, zip and pocket flaps
  f.add(torusGeo(0.072, 0.02, 4, 8), trs(0, 0.7, -0.005, 0, 1, Math.PI / 2), PED_PAL.shirt);
  f.add(boxGeo(0.105, 0.45, 0.02), trs(0, 0.38, 0.11), PED_PAL.shirt);
  f.add(boxGeo(0.012, 0.44, 0.012), trs(0, 0.38, 0.122), PED_PAL.shirtShade);
  for (const sx of [-1, 1]) {
    f.add(boxGeo(0.07, 0.035, 0.022), trs(sx * 0.095, 0.17, 0.108, 0, 0, sx * 0.12), PED_PAL.shirtShade);
  }
  return mergePart(t, f);
}

// ---------- leg (origin at the hip pivot, sole bottom ~ -0.782) ----------

export function buildPedLeg(): RawGeo {
  const t = new GeoBuilder();
  const f = new GeoBuilder();
  const bottom = -0.755;
  loft(t, TINT, [
    { y: bottom, rx: 0.052, rz: 0.058 },
    { y: bottom + 0.15, rx: 0.06, rz: 0.066 },
    { y: -0.34, rx: 0.068, rz: 0.076 },
    { y: -0.14, rx: 0.079, rz: 0.087 },
    { y: 0, rx: 0.084, rz: 0.09 },
  ], 7, 2.2);
  // cargo pocket + outer seam, shaded slightly darker than the trouser tint
  t.add(boxGeo(0.012, 0.13, 0.075), trs(-0.08, -0.32, 0.0), 0xb0b0b0);
  t.add(boxGeo(0.012, 0.16, 0.014), trs(-0.082, -0.16, 0.0), 0xc8c8c8);

  // shoe + sole
  const soleY = -0.77;
  f.add(boxGeo(0.125, 0.024, 0.25), trs(0, soleY, 0.045), PED_PAL.sole);
  ell(f, PED_PAL.shoe, 0, soleY + 0.05, 0.075, 0.063, 0.043, 0.11, 0, 0, 0, [6, 4]);
  ell(f, PED_PAL.shoe, 0, soleY + 0.062, -0.025, 0.061, 0.056, 0.075, 0, 0, 0, [5, 3]);
  f.add(boxGeo(0.075, 0.012, 0.08), trs(0, soleY + 0.096, 0.06), PED_PAL.lace);
  return mergePart(t, f);
}

// ---------- arm (origin at the shoulder pivot, hand around y = -0.52) ----------

export function buildPedArm(): RawGeo {
  const t = new GeoBuilder();
  const f = new GeoBuilder();
  ell(t, TINT, 0, -0.01, 0, 0.072, 0.07, 0.074, 0, 0, 0, [6, 4]);
  loft(t, TINT, [{ y: -0.43, rx: 0.05, rz: 0.055 }, { y: -0.26, rx: 0.06, rz: 0.065 }, { y: -0.05, rx: 0.069, rz: 0.074 }], 6, 2.2);
  // cuff
  loft(t, 0xdedede, [{ y: -0.47, rx: 0.05, rz: 0.055 }, { y: -0.42, rx: 0.055, rz: 0.06 }], 6, 2.2);
  // hand + thumb
  ell(f, PED_PAL.skin, 0, -0.505, 0.008, 0.035, 0.05, 0.042, 0, 0, 0, [5, 3]);
  ell(f, PED_PAL.skin, 0.03, -0.495, 0.028, 0.018, 0.03, 0.022, 0, 0, 0.3, [4, 3]);
  return mergePart(t, f);
}

// ---------- articulated cyclist parts (shared rig dimensions with BIKE_RIG) ----------

export const NPC_CYC_RIG = {
  saddleY: 0.975,
  saddleZ: -0.29,
  hipsY: 0.99,
  hipsZ: -0.24,
  hipX: 0.112,
  thigh: 0.41,
  shin: 0.38,
  ankleOffset: 0.088,
  gripX: 0.235,
  gripY: 1.04,
  gripZ: 0.42,
  bracketY: 0.36,
  bracketZ: -0.08,
  crankR: 0.15,
  pedalX: 0.13,
  wheelR: 0.34,
  wheelZ: 0.56,
  armX: 0.2,
  shoulderY: 0.5,
  upperArm: 0.27,
  forearm: 0.27,
  neckY: 0.58,
  neckZ: 0.005,
  headOriginY: 1.5,
} as const;

export interface CyclistParts {
  frame: RawGeo;
  wheel: RawGeo;
  crank: RawGeo;
  pedal: RawGeo;
  torso: RawGeo;
  thigh: RawGeo;
  shin: RawGeo;
  foot: RawGeo;
  upperArm: RawGeo;
  forearm: RawGeo;
}

export function buildCyclistParts(): CyclistParts {
  // bike frame (tubes tinted per cyclist; mechanical bits baked)
  const ft = new GeoBuilder();
  const ff = new GeoBuilder();
  tube(ft, [0, NPC_CYC_RIG.wheelR, -NPC_CYC_RIG.wheelZ], [0, NPC_CYC_RIG.bracketY, NPC_CYC_RIG.bracketZ], 0.032, TINT, 6);
  tube(ft, [0, NPC_CYC_RIG.bracketY, NPC_CYC_RIG.bracketZ], [0, 0.93, -0.28], 0.032, TINT, 6);
  tube(ft, [0, NPC_CYC_RIG.bracketY, NPC_CYC_RIG.bracketZ], [0, 0.98, 0.42], 0.036, TINT, 6);
  tube(ft, [0, 0.88, -0.26], [0, 0.95, 0.4], 0.032, TINT, 6);
  tube(ft, [0, NPC_CYC_RIG.wheelR, NPC_CYC_RIG.wheelZ], [0, 0.86, 0.62], 0.03, TINT, 6);
  tube(ft, [0, 0.86, 0.62], [0, 1.02, 0.42], 0.032, TINT, 6);
  // chainring lies in YZ plane (ry = Math.PI / 2)
  ff.add(torusGeo(0.09, 0.017, 5, 12), trs(0, NPC_CYC_RIG.bracketY, NPC_CYC_RIG.bracketZ, Math.PI / 2), PED_PAL.metalDark);
  ff.add(cylGeo(0.032, 0.032, 0.22, 8), trs(0, NPC_CYC_RIG.bracketY, NPC_CYC_RIG.bracketZ, 0, 1, 0, Math.PI / 2), PED_PAL.metalDark);
  // front basket, stem, handlebar and saddle
  ff.add(boxGeo(0.32, 0.22, 0.24), trs(0, 0.86, 0.64, 0, 1, 0.05), 0x334155);
  ff.add(boxGeo(0.52, 0.05, 0.065), trs(0, NPC_CYC_RIG.gripY, NPC_CYC_RIG.gripZ), PED_PAL.dark);
  ff.add(boxGeo(0.09, 0.04, 0.11), trs(0, 1.0, NPC_CYC_RIG.gripZ), 0x334155);
  ff.add(boxGeo(0.13, 0.055, 0.27), trs(0, NPC_CYC_RIG.saddleY, NPC_CYC_RIG.saddleZ), PED_PAL.dark);

  // single upright wheel centered at (0, 0, 0) in YZ plane (ry = Math.PI / 2)
  const wt = new GeoBuilder();
  const wf = new GeoBuilder();
  wf.add(torusGeo(NPC_CYC_RIG.wheelR, 0.048, 8, 16), trs(0, 0, 0, Math.PI / 2), PED_PAL.tire);
  wf.add(torusGeo(0.06, 0.024, 6, 12), trs(0, 0, 0, Math.PI / 2), 0xcbd5e1);
  wf.add(cylGeo(0.05, 0.05, 0.07, 8), trs(0, 0, 0, 0, 1, 0, Math.PI / 2), PED_PAL.metalDark);
  for (let k = 0; k < 4; k++) {
    wf.add(boxGeo(0.014, NPC_CYC_RIG.wheelR * 1.78, 0.015), trs(0, 0, 0, 0, 1, (k / 4) * Math.PI), PED_PAL.metal);
  }

  // crankset centered at bottom bracket (0, 0, 0), rotation.x pedals
  const ct = new GeoBuilder();
  const cf = new GeoBuilder();
  cf.add(cylGeo(0.028, 0.028, NPC_CYC_RIG.pedalX * 2 + 0.03, 8), trs(0, 0, 0, 0, 1, 0, Math.PI / 2), PED_PAL.metalDark);
  cf.add(boxGeo(0.024, NPC_CYC_RIG.crankR + 0.022, 0.04), trs(-NPC_CYC_RIG.pedalX, NPC_CYC_RIG.crankR / 2, 0), PED_PAL.metal);
  cf.add(boxGeo(0.024, NPC_CYC_RIG.crankR + 0.022, 0.04), trs(NPC_CYC_RIG.pedalX, -NPC_CYC_RIG.crankR / 2, 0), PED_PAL.metal);

  // single pedal cage centered at (0, 0, 0)
  const pt = new GeoBuilder();
  const pf = new GeoBuilder();
  pf.add(boxGeo(0.13, 0.026, 0.078), undefined, PED_PAL.dark);
  pf.add(boxGeo(0.1, 0.01, 0.056), trs(0, 0.016, 0), PED_PAL.metal);

  // rider torso centered at hip/pelvis origin (0, 0, 0); neck collar sits at y = 0.59
  const tt = new GeoBuilder();
  const tf = new GeoBuilder();
  loft(tt, TINT, [
    { y: -0.02, rx: 0.145, rz: 0.105 },
    { y: 0.1, rx: 0.155, rz: 0.108 },
    { y: 0.28, rx: 0.168, rz: 0.114 },
    { y: 0.44, rx: 0.184, rz: 0.118 },
    { y: 0.54, rx: 0.172, rz: 0.11 },
    { y: 0.6, rx: 0.078, rz: 0.068 },
  ], 10, 2.45);
  tf.add(torusGeo(0.072, 0.02, 5, 10), trs(0, 0.6, -0.004, 0, 1, Math.PI / 2), PED_PAL.shirt);
  tf.add(boxGeo(0.095, 0.4, 0.018), trs(0, 0.34, 0.11), PED_PAL.shirt);
  tf.add(boxGeo(0.012, 0.39, 0.012), trs(0, 0.34, 0.12), PED_PAL.shirtShade);

  // articulated thigh: hip pivot (0, 0, 0) down to knee (0, -thigh, 0)
  const thT = new GeoBuilder();
  const thF = new GeoBuilder();
  ell(thT, TINT, 0, 0.005, 0, 0.084, 0.086, 0.09, 0, 0, 0, [6, 4]);
  loft(thT, TINT, [
    { y: -NPC_CYC_RIG.thigh, rx: 0.062, rz: 0.07 },
    { y: -0.27, rx: 0.071, rz: 0.08 },
    { y: -0.1, rx: 0.08, rz: 0.088 },
    { y: 0.0, rx: 0.082, rz: 0.09 },
  ], 8, 2.2);
  ell(thT, TINT, 0, -NPC_CYC_RIG.thigh, 0, 0.064, 0.064, 0.068, 0, 0, 0, [6, 4]);

  // articulated shin: knee pivot (0, 0, 0) down to ankle (0, -shin, 0)
  const shT = new GeoBuilder();
  const shF = new GeoBuilder();
  loft(shT, TINT, [
    { y: -NPC_CYC_RIG.shin, rx: 0.046, rz: 0.05 },
    { y: -NPC_CYC_RIG.shin + 0.09, rx: 0.054, rz: 0.058 },
    { y: -0.18, rx: 0.06, rz: 0.066 },
    { y: 0.0, rx: 0.062, rz: 0.068 },
  ], 8, 2.2);
  loft(shT, 0xc8c8c8, [
    { y: -NPC_CYC_RIG.shin - 0.004, rx: 0.049, rz: 0.053 },
    { y: -NPC_CYC_RIG.shin + 0.036, rx: 0.053, rz: 0.057 },
  ], 8, 2.2);

  // articulated foot: ankle pivot (0, 0, 0), sole rests at -ankleOffset
  const foT = new GeoBuilder();
  const foF = new GeoBuilder();
  const soleY = -NPC_CYC_RIG.ankleOffset + 0.011;
  foF.add(boxGeo(0.114, 0.022, 0.23), trs(0, soleY, 0.045), PED_PAL.sole);
  ell(foF, PED_PAL.shoe, 0, soleY + 0.042, 0.072, 0.056, 0.038, 0.098, 0, 0, 0, [6, 4]);
  ell(foF, PED_PAL.shoe, 0, soleY + 0.05, -0.022, 0.054, 0.048, 0.068, 0, 0, 0, [5, 3]);
  foF.add(boxGeo(0.068, 0.01, 0.07), trs(0, soleY + 0.08, 0.055), PED_PAL.lace);

  // articulated upper arm: shoulder pivot (0, 0, 0) down to elbow (0, -upperArm, 0)
  const uaT = new GeoBuilder();
  const uaF = new GeoBuilder();
  ell(uaT, TINT, 0, -0.005, 0, 0.07, 0.068, 0.074, 0, 0, 0, [6, 4]);
  loft(uaT, TINT, [
    { y: -NPC_CYC_RIG.upperArm, rx: 0.052, rz: 0.058 },
    { y: -0.15, rx: 0.06, rz: 0.066 },
    { y: -0.04, rx: 0.068, rz: 0.072 },
    { y: 0.01, rx: 0.07, rz: 0.074 },
  ], 8, 2.2);
  ell(uaT, TINT, 0, -NPC_CYC_RIG.upperArm, 0, 0.054, 0.054, 0.056, 0, 0, 0, [6, 4]);

  // articulated forearm + hand: elbow pivot (0, 0, 0) down to grip (~ -forearm)
  const faT = new GeoBuilder();
  const faF = new GeoBuilder();
  loft(faT, 0xd8d8d8, [
    { y: -0.045, rx: 0.052, rz: 0.056 },
    { y: 0.0, rx: 0.056, rz: 0.06 },
    { y: 0.02, rx: 0.052, rz: 0.056 },
  ], 8, 2.2);
  loft(faF, PED_PAL.skin, [
    { y: -0.235, rx: 0.031, rz: 0.035 },
    { y: -0.14, rx: 0.038, rz: 0.042 },
    { y: -0.04, rx: 0.044, rz: 0.048 },
    { y: 0.0, rx: 0.042, rz: 0.046 },
  ], 8, 2.0);
  ell(faF, PED_PAL.skin, 0, -NPC_CYC_RIG.forearm, 0.01, 0.038, 0.048, 0.045, 0, 0, 0, [5, 4]);

  return {
    frame: mergePart(ft, ff),
    wheel: mergePart(wt, wf),
    crank: mergePart(ct, cf),
    pedal: mergePart(pt, pf),
    torso: mergePart(tt, tf),
    thigh: mergePart(thT, thF),
    shin: mergePart(shT, shF),
    foot: mergePart(foT, foF),
    upperArm: mergePart(uaT, uaF),
    forearm: mergePart(faT, faF),
  };
}
