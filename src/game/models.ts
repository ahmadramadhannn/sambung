import { Mat4, Transform, type Mesh, type Texture } from 'ogl';
import type { LineDef, StopInfo } from './transit';
import type { DockDef, WarungDef } from './layout';
import {
  GeoBuilder,
  addChildren,
  boxGeo,
  canvasTexture,
  cssHex,
  cylGeo,
  glassMesh,
  lin3,
  scale3,
  solid,
  sphereGeo,
  texturedQuad,
  torusGeo,
  trs,
  tubeGeo,
  xformGeo,
  type Gfx,
  type GL,
  type RawGeo,
} from './render';

export const RIDE_FLOOR_Y = 0.86;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function setFittedFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  maxWidth: number,
  family: string,
): number {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && s > 10) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}

const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function makeSignTexture(gl: GL, text: string, bg: string, fg = '#ffffff', w = 512, h = 144): Texture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = bg;
  roundRect(ctx, 5, 5, w - 10, h - 10, 24);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 6;
  roundRect(ctx, 11, 11, w - 22, h - 22, 18);
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFittedFont(ctx, text, 800, Math.round(h * 0.46), w - 56, FONT);
  ctx.fillText(text, w / 2, h / 2 + 3);
  return canvasTexture(gl, c);
}

export function makeLabelSprite(gfx: Gfx, text: string, bg: string, fg: string, scale: number): Mesh {
  const w = 640;
  const h = 140;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = bg;
  roundRect(ctx, 4, 4, w - 8, h - 8, 34);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 5;
  roundRect(ctx, 9, 9, w - 18, h - 18, 28);
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFittedFont(ctx, text, 800, 72, w - 60, FONT);
  ctx.fillText(text, w / 2, h / 2 + 4);
  const tex = canvasTexture(gfx.gl, c);
  const mesh = texturedQuad(gfx, w / h, 1, tex);
  mesh.scale.set(scale, scale, scale);
  return mesh;
}

export interface CharacterModel {
  group: Transform;
  body: Transform;
  leftLeg: Transform;
  rightLeg: Transform;
  leftArm: Transform;
  rightArm: Transform;
  bike: Transform;
}

function addBikeGeos(frame: GeoBuilder, dark: GeoBuilder, m?: Mat4) {
  const add = (b: GeoBuilder, g: RawGeo, lm?: Mat4) => {
    if (m && lm) b.add(g, new Mat4().copy(m).multiply(lm));
    else b.add(g, m ?? lm);
  };
  add(frame, tubeGeo([0, 0.34, -0.56], [0, 0.36, -0.08], 0.035));
  add(frame, tubeGeo([0, 0.36, -0.08], [0, 0.93, -0.28], 0.035));
  add(frame, tubeGeo([0, 0.36, -0.08], [0, 0.98, 0.42], 0.04));
  add(frame, tubeGeo([0, 0.88, -0.26], [0, 0.95, 0.4], 0.035));
  add(frame, tubeGeo([0, 0.34, 0.56], [0, 0.86, 0.62], 0.035));
  add(frame, tubeGeo([0, 0.86, 0.62], [0, 1.02, 0.42], 0.035));
  add(frame, boxGeo(0.34, 0.24, 0.26), trs(0, 0.86, 0.66));
  const wheel = torusGeo(0.33, 0.05, 8, 20);
  add(dark, wheel, trs(0, 0.34, -0.56, Math.PI / 2));
  add(dark, wheel, trs(0, 0.34, 0.56, Math.PI / 2));
  add(dark, boxGeo(0.52, 0.06, 0.07), trs(0, 1.04, 0.42));
  add(dark, boxGeo(0.17, 0.07, 0.3), trs(0, 0.97, -0.3));
}

export function buildBikeMesh(gfx: Gfx): Transform {
  const g = new Transform();
  const frame = new GeoBuilder();
  const dark = new GeoBuilder();
  addBikeGeos(frame, dark);
  addChildren(
    g,
    solid(gfx, frame.build(), 0x22c55e, { castShadow: true }),
    solid(gfx, dark.build(), 0x1f2937, { castShadow: true }),
  );
  return g;
}

export function buildCharacter(gfx: Gfx): CharacterModel {
  const group = new Transform();
  const body = new Transform();
  group.addChild(body);

  const part = (parent: Transform, raw: RawGeo, color: number, x: number, y: number, z: number): Mesh => {
    const mesh = solid(gfx, raw, color, { castShadow: true });
    mesh.position.set(x, y, z);
    parent.addChild(mesh);
    return mesh;
  };

  const mkLeg = (side: number): Transform => {
    const pivot = new Transform();
    pivot.position.set(side * 0.16, 0.92, 0);
    part(pivot, boxGeo(0.26, 0.82, 0.28), 0x27324a, 0, -0.41, 0);
    part(pivot, boxGeo(0.26, 0.14, 0.4), 0xe8e8e8, 0, -0.84, 0.06);
    body.addChild(pivot);
    return pivot;
  };
  const leftLeg = mkLeg(-1);
  const rightLeg = mkLeg(1);

  part(body, boxGeo(0.52, 0.22, 0.33), 0x27324a, 0, 0.98, 0);
  part(body, boxGeo(0.62, 0.74, 0.36), 0xff7a2f, 0, 1.32, 0);

  const mkArm = (side: number): Transform => {
    const pivot = new Transform();
    pivot.position.set(side * 0.41, 1.58, 0);
    part(pivot, boxGeo(0.18, 0.62, 0.22), 0xff7a2f, 0, -0.31, 0);
    part(pivot, boxGeo(0.15, 0.16, 0.16), 0xf2c79b, 0, -0.69, 0);
    body.addChild(pivot);
    return pivot;
  };
  const leftArm = mkArm(-1);
  const rightArm = mkArm(1);

  part(body, cylGeo(0.08, 0.09, 0.12, 8), 0xf2c79b, 0, 1.72, 0);
  part(body, sphereGeo(0.22, 16, 12), 0xf2c79b, 0, 1.92, 0);
  const hair = part(body, sphereGeo(0.238, 16, 12), 0x1f1f24, 0, 1.975, -0.035);
  hair.scale.set(1.02, 0.92, 1.02);
  part(body, boxGeo(0.44, 0.5, 0.2), 0x2b3a55, 0, 1.34, -0.3);

  const bike = buildBikeMesh(gfx);
  bike.visible = false;
  group.addChild(bike);

  return { group, body, leftLeg, rightLeg, leftArm, rightArm, bike };
}

export function buildVehicle(gfx: Gfx, line: LineDef): Transform {
  const group = new Transform();
  const w = line.carW;
  const len = line.carLen;
  const h = line.carH;
  const roofColor = line.mode === 'tram' ? 0xf1e9d8 : line.mode === 'bus' ? 0xe5e7eb : 0xd5dde6;

  const wallTop = 1.82;
  const roofBottom = h - 0.16;
  const pillarH = roofBottom - wallTop;
  const pillarY = wallTop + pillarH / 2;
  const pillarZ = [-len / 2 + 0.08, -len / 6, len / 6, len / 2 - 0.08];

  const body = new GeoBuilder();
  const roof = new GeoBuilder();
  const dark = new GeoBuilder();
  const floor = new GeoBuilder();
  const stripe = new GeoBuilder();
  const glass = new GeoBuilder();
  const ceiling = new GeoBuilder();
  const head = new GeoBuilder();
  const tail = new GeoBuilder();
  const wheel = cylGeo(0.3, 0.3, 0.24, 12);

  for (let k = 0; k < line.cars; k++) {
    const z0 = -(k * (len + line.carGap) + len / 2);
    const at = (x: number, y: number, z: number) => trs(x, y, z0 + z);

    dark.add(boxGeo(w - 0.25, 0.3, len - 0.8), at(0, 0.24, 0));
    body.add(boxGeo(w, 0.52, len), at(0, 0.58, 0));
    floor.add(boxGeo(w - 0.24, 0.05, len - 0.24), at(0, 0.86, 0));

    for (const sx of [-1, 1]) {
      body.add(boxGeo(0.12, 1.0, len), at(sx * (w / 2 - 0.06), 1.32, 0));
    }
    for (const sz of [-1, 1]) {
      body.add(boxGeo(w, 1.0, 0.12), at(0, 1.32, sz * (len / 2 - 0.06)));
    }

    stripe.add(boxGeo(w + 0.04, 0.13, len + 0.03), at(0, 1.52, 0));

    for (const sx of [-1, 1]) {
      for (const pz of pillarZ) {
        body.add(boxGeo(0.15, pillarH, 0.17), at(sx * (w / 2 - 0.09), pillarY, pz));
      }
      glass.add(boxGeo(0.05, pillarH - 0.06, len - 0.3), at(sx * (w / 2 - 0.07), pillarY, 0));
    }
    for (const sz of [-1, 1]) {
      glass.add(boxGeo(w - 0.26, pillarH - 0.06, 0.05), at(0, pillarY, sz * (len / 2 - 0.07)));
    }

    roof.add(boxGeo(w + 0.1, 0.18, len + 0.06), at(0, h - 0.09, 0));
    ceiling.add(boxGeo(w - 0.2, 0.03, len - 0.3), at(0, h - 0.19, 0));
    roof.add(boxGeo(w * 0.46, 0.2, len * 0.3), at(0, h + 0.09, 0));

    for (const sx of [-1, 1]) {
      head.add(boxGeo(0.32, 0.14, 0.07), at(sx * (w / 4), 0.62, len / 2 + 0.02));
      tail.add(boxGeo(0.32, 0.14, 0.07), at(sx * (w / 4), 0.62, -len / 2 - 0.02));
      for (const wz of [-1, 1]) {
        dark.add(wheel, trs(sx * (w / 2 - 0.1), 0.3, z0 + wz * (len / 2 - 1.9), 0, 1, 0, Math.PI / 2));
      }
    }
  }

  addChildren(
    group,
    solid(gfx, body.build(), line.colorHex, { castShadow: true }),
    solid(gfx, dark.build(), 0x1c2027, { castShadow: true }),
    solid(gfx, floor.build(), 0x4b5563, { castShadow: true }),
    solid(gfx, stripe.build(), 0xf8fafc, { castShadow: true }),
    solid(gfx, roof.build(), roofColor, { castShadow: true }),
    solid(gfx, ceiling.build(), 0xdbe3ec, { emissive: 0x8fa3b8, emissiveIntensity: 0.35, castShadow: true }),
    solid(gfx, head.build(), 0xfff7d6, { emissive: 0xffedb0, emissiveIntensity: 1.4, castShadow: true }),
    solid(gfx, tail.build(), 0xef4444, { emissive: 0xb91c1c, emissiveIntensity: 0.8, castShadow: true }),
    glassMesh(gfx, glass.build()),
  );
  return group;
}

export function buildStopProp(gfx: Gfx, stop: StopInfo, groundY: number): Transform {
  const g = new Transform();
  g.position.set(stop.x, groundY, stop.z);
  const lc = cssHex(stop.lineColor);
  const lcLin = lin3(lc);
  const roofColor = scale3(lcLin, 0.92);

  const yaw = Math.atan2(stop.tangentX, stop.tangentZ);
  const trackDX = stop.px - stop.x;
  const trackDZ = stop.pz - stop.z;
  const sideSign = Math.sign(trackDX * stop.tangentZ - trackDZ * stop.tangentX) || 1;
  const rotY = (x: number, y: number, z: number) => trs(x, y, z, yaw);

  const padColor = stop.canopy ? 0xc7ced6 : scale3(lcLin, 0.5);
  g.addChild(solid(gfx, xformGeo(boxGeo(2.9, 0.1, stop.canopy ? 12.6 : 2.6), rotY(0, 0.05, 0)), padColor));

  const dark = new GeoBuilder();
  const bench = new GeoBuilder();

  if (stop.canopy) {
    g.addChild(solid(gfx, xformGeo(boxGeo(0.4, 0.13, 12.6), rotY(sideSign * 1.15, 0.065, 0)), lc));
    g.addChild(solid(gfx, xformGeo(boxGeo(3.5, 0.16, 12.8), rotY(0, 3.38, 0)), roofColor, { castShadow: true }));
    g.addChild(solid(gfx, xformGeo(boxGeo(3.56, 0.3, 12.86), rotY(0, 3.22, 0)), 0xf8fafc));
    for (const pz of [-5.6, 0, 5.6]) dark.add(boxGeo(0.14, 3.3, 0.14), rotY(-sideSign * 1.25, 1.65, pz));
    bench.add(boxGeo(0.45, 0.12, 2.2), rotY(-sideSign * 1.0, 0.58, 1.5));
  } else {
    bench.add(boxGeo(1.3, 0.12, 0.42), rotY(0, 0.56, 0.75));
    dark.add(boxGeo(0.1, 0.42, 0.36), trs(-0.5, 0.33, 0.75));
    dark.add(boxGeo(0.1, 0.42, 0.36), trs(0.5, 0.33, 0.75));
  }

  dark.add(cylGeo(0.06, 0.07, 3.0, 8), trs(0, 1.5, 0));
  g.addChild(solid(gfx, dark.build(), 0x334155, { castShadow: true }));
  g.addChild(solid(gfx, bench.build(), 0x9a6b45));

  const signTex = makeSignTexture(gfx.gl, `${stop.lineCode} · ${stop.name}`, stop.lineColor);
  const sign = texturedQuad(gfx, 2.5, 0.7, signTex);
  sign.position.set(0, 3.25, 0);
  sign.rotation.y = stop.facing;
  g.addChild(sign);
  return g;
}

export function buildDockProp(gfx: Gfx, dock: DockDef, groundY: number): Transform {
  const g = new Transform();
  g.position.set(dock.x, groundY, dock.z);
  g.rotation.y = dock.rot;

  g.addChild(solid(gfx, xformGeo(boxGeo(4.6, 0.1, 2.8), trs(0, 0.05, 0)), 0x2f855a));

  const frame = new GeoBuilder();
  const dark = new GeoBuilder();
  const bikeSpots: [number, number, number][] = [
    [-1.25, -0.35, 1.68],
    [0.05, 0.25, 1.5],
    [1.25, -0.2, 1.62],
  ];
  for (const [bx, bz, rot] of bikeSpots) addBikeGeos(frame, dark, trs(bx, 0.08, bz, rot));
  g.addChild(solid(gfx, frame.build(), 0x22c55e, { castShadow: true }));
  g.addChild(solid(gfx, dark.build(), 0x1f2937, { castShadow: true }));

  g.addChild(solid(gfx, xformGeo(cylGeo(0.055, 0.065, 2.9, 8), trs(-1.95, 1.45, -1.0)), 0x334155));
  const tex = makeSignTexture(gfx.gl, 'SEPEDA', '#059669');
  const sign = texturedQuad(gfx, 1.9, 0.56, tex);
  sign.position.set(-1.95, 3.05, -1.0);
  g.addChild(sign);
  return g;
}

export function buildWarungProp(gfx: Gfx, warung: WarungDef, groundY: number): Transform {
  const g = new Transform();
  g.position.set(warung.x, groundY, warung.z);
  g.rotation.y = warung.rot;

  g.addChild(solid(gfx, xformGeo(boxGeo(2.1, 0.95, 0.85), trs(0, 0.58, 0)), 0x8b5e3c, { castShadow: true }));
  g.addChild(solid(gfx, xformGeo(boxGeo(2.35, 0.08, 1.05), trs(0, 1.1, 0)), 0xdcb98a));
  const dark = new GeoBuilder();
  for (const sx of [-1.1, 1.1]) dark.add(cylGeo(0.05, 0.05, 2.3, 6), trs(sx, 1.25, -0.5));
  g.addChild(solid(gfx, dark.build(), 0x4b3524));
  g.addChild(solid(gfx, xformGeo(boxGeo(2.9, 0.1, 1.9), trs(0, 2.38, -0.05, 0, 1, 0.1)), 0xd9532b, { castShadow: true }));

  const tex = makeSignTexture(gfx.gl, 'KOPI', '#78350f', '#fde68a');
  const sign = texturedQuad(gfx, 1.6, 0.48, tex);
  sign.position.set(0, 2.78, 0.1);
  g.addChild(sign);
  return g;
}
