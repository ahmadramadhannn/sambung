import { GeoBuilder, boxGeo, torusGeo, trs, tubeGeo, type RawGeo } from './render';
import { ellipsoidGeo, loftGeo, type LoftSection } from './characters';

// ---------- NPC character parts ----------
//
// Every body region is split into two instanced layers:
//   tint   – white geometry that is multiplied by the per-person instance colour
//            (jacket, trousers, sleeve, hair, bike frame)
//   fixed  – fully baked colours that must survive the instance tint (skin, eyes, shoes,
//            shirt trim, hat colours)
// Mixing both colour models in one instanced mesh would tint faces and shoes, so each layer
// gets its own draw call while all 135 pedestrians still share the same geometry.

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

export interface PedPart {
  tint: RawGeo;
  fixed: RawGeo;
}

function tube(
  b: GeoBuilder,
  p: [number, number, number],
  q: [number, number, number],
  r: number,
  col: number,
  seg = 6,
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
  seg: [number, number] = [10, 7],
): void {
  b.add(ellipsoidGeo(rx, ry, rz, seg[0], seg[1]), trs(x, y, z, ryRot, 1, rxRot, rzRot), col);
}

function loft(b: GeoBuilder, col: number, sections: LoftSection[], seg = 14, power = 2.4): void {
  b.add(loftGeo(sections, seg, power), undefined, col);
}

// ---------- head + hair ----------
// Geometry sits at standing height: neck base 1.52, crown ~1.86.

export function buildPedHead(variant: number): PedPart {
  const t = new GeoBuilder();
  const f = new GeoBuilder();
  const hf = (col: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, ryRot = 0, rxRot = 0, rzRot = 0, seg?: [number, number]) =>
    ell(f, col, x, y, z, rx, ry, rz, ryRot, rxRot, rzRot, seg);
  const ht = (x: number, y: number, z: number, rx: number, ry: number, rz: number, ryRot = 0, rxRot = 0, rzRot = 0, seg?: [number, number]) =>
    ell(t, TINT, x, y, z, rx, ry, rz, ryRot, rxRot, rzRot, seg);
  const SH = PED_PAL.skinShade;

  // head volumes + neck
  hf(PED_PAL.skin, 0, 1.72, 0, 0.118, 0.132, 0.12, 0, 0, 0, [14, 10]);
  hf(PED_PAL.skin, 0, 1.675, 0.016, 0.096, 0.088, 0.1, 0, 0, 0, [12, 8]);
  loft(f, PED_PAL.skin, [{ y: 1.44, rx: 0.054, rz: 0.054 }, { y: 1.52, rx: 0.052, rz: 0.052 }, { y: 1.62, rx: 0.054, rz: 0.052 }], 10, 2);
  for (const sx of [-1, 1]) hf(SH, sx * 0.118, 1.725, 0.008, 0.023, 0.034, 0.026, 0, 0, sx * -0.12, [8, 6]);
  hf(SH, 0, 1.7, 0.123, 0.018, 0.027, 0.024, 0, 0, 0, [8, 6]);
  // face
  for (const sx of [-1, 1]) {
    hf(PED_PAL.eye, sx * 0.048, 1.738, 0.109, 0.012, 0.016, 0.011, 0, 0, 0, [8, 6]);
    f.add(boxGeo(0.04, 0.008, 0.01), trs(sx * 0.05, 1.765, 0.115, 0, 1, 0, sx * -0.08), PED_PAL.brow);
  }
  hf(PED_PAL.mouth, 0, 1.652, 0.116, 0.03, 0.006, 0.008, 0, 0, 0, [8, 5]);

  // hair or headwear
  const kind = variant % 6;
  if (kind === 0) {
    // short swept crop
    ht(0, 1.775, -0.018, 0.124, 0.09, 0.128, 0, 0, 0, [14, 8]);
    ht(0, 1.73, -0.085, 0.104, 0.075, 0.06, 0, 0, 0, [12, 8]);
    ht(-0.04, 1.83, 0.085, 0.065, 0.034, 0.05, 0, 0, 0.25, [10, 6]);
  } else if (kind === 1) {
    // baseball cap over short hair
    ht(0, 1.755, -0.02, 0.125, 0.078, 0.126, 0, 0, 0, [14, 8]);
    const cap = HATS[(variant * 2 + 1) % HATS.length];
    hf(cap, 0, 1.8, 0, 0.132, 0.08, 0.137, 0, 0, 0, [14, 8]);
    f.add(boxGeo(0.19, 0.018, 0.13), trs(0, 1.777, 0.125, 0, 1, -0.14), cap);
    f.add(boxGeo(0.05, 0.012, 0.02), trs(0, 1.86, 0.055, 0, 1, 0), PED_PAL.shirtShade);
  } else if (kind === 2) {
    // bob with side locks
    ht(0, 1.76, -0.02, 0.137, 0.12, 0.137, 0, 0, 0, [14, 10]);
    for (const sx of [-1, 1]) ht(sx * 0.122, 1.69, 0.01, 0.03, 0.095, 0.075, 0, 0, 0, [10, 8]);
    ht(0, 1.7, -0.1, 0.105, 0.11, 0.05, 0, 0, 0, [12, 8]);
  } else if (kind === 3) {
    // top bun
    ht(0, 1.77, -0.02, 0.126, 0.088, 0.13, 0, 0, 0, [14, 8]);
    ht(0, 1.88, -0.035, 0.055, 0.055, 0.055, 0, 0, 0, [10, 8]);
    f.add(torusGeo(0.05, 0.012, 6, 12), trs(0, 1.845, -0.03, 0, 1, Math.PI / 2), PED_PAL.dark);
  } else if (kind === 4) {
    // wide brim hat
    ht(0, 1.755, -0.02, 0.125, 0.078, 0.126, 0, 0, 0, [14, 8]);
    const hat = HATS[(variant * 2 + 2) % HATS.length];
    hf(hat, 0, 1.795, 0, 0.21, 0.023, 0.2, 0, 0, 0, [16, 8]);
    hf(hat, 0, 1.845, 0, 0.108, 0.075, 0.11, 0, 0, 0, [14, 8]);
    f.add(torusGeo(0.112, 0.018, 6, 16), trs(0, 1.805, 0, 0, 1, Math.PI / 2), PED_PAL.dark);
  } else {
    // knitted beanie with folded cuff
    ht(0, 1.77, -0.02, 0.126, 0.084, 0.13, 0, 0, 0, [14, 8]);
    const beanie = HATS[(variant * 2 + 3) % HATS.length];
    hf(beanie, 0, 1.79, -0.008, 0.125, 0.088, 0.13, 0, 0, 0, [14, 8]);
    f.add(torusGeo(0.122, 0.024, 6, 18), trs(0, 1.77, 0, 0, 1, Math.PI / 2), beanie);
  }
  return { tint: t.build(), fixed: f.build() };
}

// ---------- torso (origin at the waist, top ~0.7): jacket rides the instance tint ----------

export function buildPedTorso(): PedPart {
  const t = new GeoBuilder();
  const f = new GeoBuilder();
  // jacket body
  loft(t, TINT, [
    { y: 0.08, rx: 0.16, rz: 0.11 },
    { y: 0.15, rx: 0.154, rz: 0.104 },
    { y: 0.28, rx: 0.168, rz: 0.112 },
    { y: 0.43, rx: 0.184, rz: 0.118 },
    { y: 0.55, rx: 0.185, rz: 0.115 },
    { y: 0.63, rx: 0.15, rz: 0.1 },
    { y: 0.69, rx: 0.078, rz: 0.066 },
  ], 16, 2.45);
  // ribbed hem
  loft(t, 0xe4e4e4, [{ y: 0.058, rx: 0.162, rz: 0.115 }, { y: 0.105, rx: 0.166, rz: 0.113 }], 16, 2.45);
  // shirt opening, pockets and zip
  f.add(torusGeo(0.072, 0.02, 8, 16), trs(0, 0.7, -0.005, 0, 1, Math.PI / 2), PED_PAL.shirt);
  f.add(boxGeo(0.105, 0.45, 0.02), trs(0, 0.38, 0.11), PED_PAL.shirt);
  f.add(boxGeo(0.012, 0.44, 0.012), trs(0, 0.38, 0.122), PED_PAL.shirtShade);
  for (const sx of [-1, 1]) {
    f.add(boxGeo(0.018, 0.48, 0.018), trs(sx * 0.056, 0.39, 0.118), PED_PAL.shirtShade);
    f.add(boxGeo(0.07, 0.035, 0.022), trs(sx * 0.095, 0.17, 0.108, 0, 0, sx * 0.12), PED_PAL.shirtShade);
  }
  f.add(boxGeo(0.022, 0.04, 0.012), trs(0, 0.6, 0.125), PED_PAL.shirtShade);
  return { tint: t.build(), fixed: f.build() };
}

// ---------- leg (origin at the hip pivot, sole bottom ~ -0.782) ----------

export function buildPedLeg(): PedPart {
  const t = new GeoBuilder();
  const f = new GeoBuilder();
  const bottom = -0.755;
  loft(t, TINT, [
    { y: bottom, rx: 0.05, rz: 0.055 },
    { y: bottom + 0.14, rx: 0.058, rz: 0.064 },
    { y: -0.34, rx: 0.068, rz: 0.076 },
    { y: -0.12, rx: 0.078, rz: 0.086 },
    { y: 0, rx: 0.084, rz: 0.09 },
  ], 12, 2.2);
  loft(t, 0xdcdcdc, [{ y: bottom - 0.004, rx: 0.054, rz: 0.06 }, { y: bottom + 0.035, rx: 0.059, rz: 0.065 }], 12, 2.2);
  // cargo pocket + outer seam, shaded slightly darker than the trouser tint
  t.add(boxGeo(0.012, 0.13, 0.075), trs(-0.08, -0.32, 0.0), 0xb0b0b0);
  t.add(boxGeo(0.012, 0.16, 0.014), trs(-0.082, -0.16, 0.0), 0xc8c8c8);

  // shoe + sole
  const soleY = -0.77;
  f.add(boxGeo(0.125, 0.024, 0.25), trs(0, soleY, 0.045), PED_PAL.sole);
  ell(f, PED_PAL.shoe, 0, soleY + 0.05, 0.075, 0.063, 0.043, 0.11, 0, 0, 0, [10, 6]);
  ell(f, PED_PAL.shoe, 0, soleY + 0.062, -0.025, 0.061, 0.056, 0.075, 0, 0, 0, [10, 6]);
  f.add(boxGeo(0.075, 0.012, 0.08), trs(0, soleY + 0.096, 0.06), PED_PAL.lace);
  return { tint: t.build(), fixed: f.build() };
}

// ---------- arm (origin at the shoulder pivot, hand around y = -0.52) ----------

export function buildPedArm(): PedPart {
  const t = new GeoBuilder();
  const f = new GeoBuilder();
  ell(t, TINT, 0, -0.01, 0, 0.072, 0.07, 0.074, 0, 0, 0, [10, 7]);
  loft(t, TINT, [{ y: -0.42, rx: 0.048, rz: 0.053 }, { y: -0.28, rx: 0.058, rz: 0.063 }, { y: -0.08, rx: 0.066, rz: 0.072 }, { y: 0.01, rx: 0.07, rz: 0.07 }], 10, 2.2);
  // cuff
  loft(t, 0xdedede, [{ y: -0.47, rx: 0.05, rz: 0.055 }, { y: -0.41, rx: 0.055, rz: 0.06 }], 10, 2.2);
  // hand + thumb
  ell(f, PED_PAL.skin, 0, -0.505, 0.008, 0.035, 0.05, 0.042, 0, 0, 0, [8, 6]);
  ell(f, PED_PAL.skin, 0.03, -0.495, 0.028, 0.018, 0.03, 0.022, 0, 0, 0.3, [6, 5]);
  return { tint: t.build(), fixed: f.build() };
}

// ---------- cyclist geometry (rider is seated, bike root at ground) ----------

export interface CyclistGeometry {
  frame: PedPart;
  wheel: RawGeo;
  legs: PedPart;
  arms: PedPart;
  torso: PedPart;
}

export function buildCyclistGeometry(): CyclistGeometry {
  // wheels: tyres, spokes and hubs
  const wheelB = new GeoBuilder();
  const wheelTorus = torusGeo(0.33, 0.045, 8, 18);
  for (const wz of [-0.56, 0.56]) {
    wheelB.add(wheelTorus, trs(0, 0.34, wz, 0, 1, Math.PI / 2), PED_PAL.tire);
    for (let k = 0; k < 3; k++) {
      wheelB.add(boxGeo(0.014, 0.56, 0.012), trs(0, 0.34, wz, 0, 1, (k / 3) * Math.PI), PED_PAL.metal);
    }
    wheelB.add(torusGeo(0.045, 0.024, 6, 12), trs(0, 0.34, wz, 0, 1, Math.PI / 2), PED_PAL.metalDark);
    // tread blocks for a chunkier low-poly tyre
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      wheelB.add(boxGeo(0.06, 0.05, 0.03), trs(Math.cos(a) * 0.33, 0.34 + Math.sin(a) * 0.33, wz), PED_PAL.tire);
    }
  }
  const wheel = wheelB.build();

  // frame: the coloured tubes ride the instance tint, mechanical bits are baked
  const ft = new GeoBuilder();
  const ff = new GeoBuilder();
  tube(ft, [0, 0.34, -0.56], [0, 0.36, -0.08], 0.03, TINT, 8);
  tube(ft, [0, 0.36, -0.08], [0, 0.93, -0.28], 0.03, TINT, 8);
  tube(ft, [0, 0.36, -0.08], [0, 0.98, 0.42], 0.034, TINT, 8);
  tube(ft, [0, 0.88, -0.26], [0, 0.95, 0.4], 0.03, TINT, 8);
  tube(ft, [0, 0.34, 0.56], [0, 0.86, 0.62], 0.03, TINT, 8);
  tube(ft, [0, 0.86, 0.62], [0, 1.02, 0.42], 0.032, TINT, 8);
  tube(ff, [0, 0.36, 0.56], [0, 0.62, 0.56], 0.022, PED_PAL.metal, 6);
  tube(ff, [0, 0.62, 0.56], [0, 0.98, 0.42], 0.022, PED_PAL.metal, 6);
  ff.add(torusGeo(0.11, 0.018, 6, 16), trs(0, 0.36, -0.08), PED_PAL.metalDark);
  ff.add(boxGeo(0.32, 0.22, 0.24), trs(0, 0.86, 0.64, 0, 1, 0.05), 0x334155);
  ff.add(boxGeo(0.52, 0.05, 0.065), trs(0, 1.04, 0.42), PED_PAL.dark);
  ff.add(boxGeo(0.1, 0.04, 0.11), trs(0, 1.0, 0.42), PED_PAL.metalDark);
  ff.add(boxGeo(0.13, 0.055, 0.27), trs(0, 0.975, -0.29), PED_PAL.dark);
  // chain + pedals
  ff.add(boxGeo(0.025, 0.02, 0.46), trs(0.09, 0.38, 0.16), PED_PAL.metalDark);
  ff.add(boxGeo(0.12, 0.022, 0.06), trs(-0.13, 0.4, -0.1), PED_PAL.dark);
  ff.add(boxGeo(0.12, 0.022, 0.06), trs(0.13, 0.33, 0.1), PED_PAL.dark);

  // legs: trousers tinted, shoes baked
  const lt = new GeoBuilder();
  const lf = new GeoBuilder();
  const legs: [number[], number[], number[], boolean][] = [
    [[-0.12, 0.99, -0.18], [-0.135, 0.67, 0.1], [-0.135, 0.4, -0.02], false],
    [[0.12, 0.99, -0.18], [0.135, 0.7, 0.02], [0.135, 0.45, 0.06], true],
  ];
  for (const [hip, knee, ankle, forward] of legs) {
    tube(lt, hip as [number, number, number], knee as [number, number, number], 0.06, TINT, 8);
    tube(lt, knee as [number, number, number], ankle as [number, number, number], 0.048, TINT, 8);
    ell(lt, TINT, knee[0], knee[1], knee[2], 0.064, 0.064, 0.064, 0, 0, 0, [8, 6]);
    const fz = forward ? 0.04 : 0.0;
    ell(lf, PED_PAL.shoe, ankle[0], ankle[1] - 0.035, ankle[2] + fz, 0.052, 0.04, 0.11, 0, 0, 0, [8, 6]);
    lf.add(boxGeo(0.1, 0.018, 0.2), trs(ankle[0], ankle[1] - 0.075, ankle[2] + fz), PED_PAL.sole);
  }

  // arms: sleeves tinted, forearms + hands baked
  const at = new GeoBuilder();
  const af = new GeoBuilder();
  for (const sx of [-1, 1]) {
    ell(at, TINT, sx * 0.2, 1.37, 0.0, 0.072, 0.072, 0.075, 0, 0, 0, [8, 6]);
    const shoulder: [number, number, number] = [sx * 0.2, 1.36, 0.01];
    const elbow: [number, number, number] = [sx * 0.225, 1.15, 0.2];
    const grip: [number, number, number] = [sx * 0.235, 1.05, 0.38];
    tube(at, shoulder, elbow, 0.056, TINT, 8);
    ell(at, TINT, elbow[0], elbow[1], elbow[2], 0.058, 0.058, 0.058, 0, 0, 0, [8, 6]);
    tube(af, elbow, grip, 0.04, PED_PAL.skin, 8);
    ell(af, PED_PAL.skin, grip[0], grip[1] - 0.015, grip[2] + 0.035, 0.042, 0.045, 0.05, 0, 0, 0, [8, 6]);
  }

  // torso leaning forward over the bars; shirt strip baked
  const tt = new GeoBuilder();
  const tf = new GeoBuilder();
  loft(tt, TINT, [
    { y: 0.96, rx: 0.14, rz: 0.1, cz: -0.18 },
    { y: 1.04, rx: 0.155, rz: 0.11, cz: -0.15 },
    { y: 1.2, rx: 0.17, rz: 0.115, cz: -0.09 },
    { y: 1.34, rx: 0.175, rz: 0.11, cz: -0.035 },
    { y: 1.43, rx: 0.14, rz: 0.092, cz: 0.005 },
    { y: 1.48, rx: 0.075, rz: 0.066, cz: 0.025 },
  ], 16, 2.45);
  // hem + zip strip following the torso lean
  loft(tf, PED_PAL.shirtShade, [{ y: 0.95, rx: 0.145, rz: 0.104, cz: -0.18 }, { y: 1.0, rx: 0.152, rz: 0.109, cz: -0.16 }], 16, 2.45);
  tube(tf, [0, 1.0, 0.04], [0, 1.4, 0.11], 0.014, PED_PAL.shirt, 6);
  tube(tf, [-0.1, 1.42, 0.07], [0.1, 1.42, 0.07], 0.018, PED_PAL.shirt, 6);

  return {
    frame: { tint: ft.build(), fixed: ff.build() },
    wheel,
    legs: { tint: lt.build(), fixed: lf.build() },
    arms: { tint: at.build(), fixed: af.build() },
    torso: { tint: tt.build(), fixed: tf.build() },
  };
}
