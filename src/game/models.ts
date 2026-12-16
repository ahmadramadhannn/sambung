import { Mat4, Transform, type Texture } from 'ogl';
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
  planeXY,
  scale3,
  solid,
  trs,
  xformGeo,
  type Gfx,
  type GL,
  type RawGeo,
} from './render';
import { addBikeGeos } from './characters';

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

// ---------- sign atlas ----------

// Signs and landmark labels share one texture atlas so the whole set costs a single GPU texture:
// signs keep the 4-column grid, billboards use a pair of wider rows below it.
const SIGN_W = 320;
const SIGN_H = 90;
const SIGN_COLS = 4;
const SIGN_ART_W = 512;
const SIGN_ART_H = 144;
const SIGN_PAINT_SCALE = SIGN_W / SIGN_ART_W;
const LABEL_W = 480;
const LABEL_H = 105;
const LABEL_COLS = 2;
export const LABEL_ASPECT = 640 / 140;
const LABEL_ART_W = 640;
const LABEL_ART_H = 140;
const LABEL_PAINT_SCALE = LABEL_W / LABEL_ART_W;

export interface SignSpec {
  text: string;
  bg: string;
  fg?: string;
  w: number;
  h: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

/** Packs every sign and landmark label into one texture so the set costs one atlas upload. */
export class SpriteAtlas {
  private canvas: HTMLCanvasElement | null;
  private ctx: CanvasRenderingContext2D | null;
  private readonly signRows: number;
  private readonly width: number;
  private readonly height: number;
  private readonly slots = new Map<string, [number, number, number, number]>();
  private readonly pendingSigns: [number, number, string, string, string][] = [];
  private readonly pendingLabels: [number, number, string, string, string][] = [];
  private labelCount = 0;
  private used = 0;
  private tex: Texture | null = null;

  constructor(private readonly gl: GL, signCount: number, labelCount: number) {
    this.signRows = Math.max(1, Math.ceil(signCount / SIGN_COLS));
    this.width = SIGN_W * SIGN_COLS;
    const labelRows = Math.max(1, Math.ceil(labelCount / LABEL_COLS));
    this.height = this.signRows * SIGN_H + (labelCount ? labelRows * LABEL_H : 0);
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    // CPU-backed: these canvases are only ever drawn once and then uploaded as textures
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  }

  private cellUv(x: number, y: number, w: number, h: number): [number, number, number, number] {
    const W = this.width;
    const H = this.height;
    const pad = 2 / W;
    const padV = 2 / H;
    return [x / W + pad, 1 - (y + h) / H + padV, (x + w) / W - pad, 1 - y / H - padV];
  }

  private rect(text: string, bg: string, fg: string): [number, number, number, number] {
    const key = `${text}|${bg}|${fg}`;
    const hit = this.slots.get(key);
    if (hit) return hit;
    const col = this.used % SIGN_COLS;
    const row = Math.floor(this.used / SIGN_COLS);
    if (row >= this.signRows) throw new Error('sign atlas full');
    this.used++;
    const x = col * SIGN_W;
    const y = row * SIGN_H;
    this.pendingSigns.push([x, y, text, bg, fg]);
    const uv = this.cellUv(x, y, SIGN_W, SIGN_H);
    this.slots.set(key, uv);
    return uv;
  }

  /** Reserves one billboard cell in the bottom rows; returns its uv rectangle. */
  label(text: string, bg: string, fg: string): [number, number, number, number] {
    const idx = this.labelCount++;
    const col = idx % LABEL_COLS;
    const row = Math.floor(idx / LABEL_COLS);
    const x = col * LABEL_W;
    const y = this.signRows * SIGN_H + row * LABEL_H;
    this.pendingLabels.push([x, y, text, bg, fg]);
    return this.cellUv(x, y, LABEL_W, LABEL_H);
  }

  /** World-space quad, readable from both sides. */
  quad(spec: SignSpec): RawGeo {
    const [u0, v0, u1, v1] = this.rect(spec.text, spec.bg, spec.fg ?? '#ffffff');
    const front = planeXY(spec.w, spec.h);
    for (let i = 0; i < 4; i++) {
      front.uv[i * 2] = front.uv[i * 2] > 0.5 ? u1 : u0;
      front.uv[i * 2 + 1] = front.uv[i * 2 + 1] > 0.5 ? v1 : v0;
    }
    const out = new GeoBuilder();
    out.add(front, trs(spec.x, spec.y, spec.z, spec.rotY));
    out.add(front, trs(spec.x, spec.y, spec.z, spec.rotY + Math.PI));
    return out.build();
  }

  private paint() {
    const ctx = this.ctx!;
    for (const [x, y, text, bg, fg] of this.pendingSigns) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(SIGN_PAINT_SCALE, SIGN_PAINT_SCALE);
      ctx.clearRect(0, 0, SIGN_ART_W, SIGN_ART_H);
      ctx.fillStyle = bg;
      roundRect(ctx, 5, 5, SIGN_ART_W - 10, SIGN_ART_H - 10, 24);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 6;
      roundRect(ctx, 11, 11, SIGN_ART_W - 22, SIGN_ART_H - 22, 18);
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      setFittedFont(ctx, text, 800, Math.round(SIGN_ART_H * 0.46), SIGN_ART_W - 56, FONT);
      ctx.fillText(text, SIGN_ART_W / 2, SIGN_ART_H / 2 + 3);
      ctx.restore();
    }
    this.pendingSigns.length = 0;

    for (const [x, y, text, bg, fg] of this.pendingLabels) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(LABEL_PAINT_SCALE, LABEL_PAINT_SCALE);
      ctx.clearRect(0, 0, LABEL_ART_W, LABEL_ART_H);
      ctx.fillStyle = bg;
      roundRect(ctx, 4, 4, LABEL_ART_W - 8, LABEL_ART_H - 8, 34);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 5;
      roundRect(ctx, 9, 9, LABEL_ART_W - 18, LABEL_ART_H - 18, 28);
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      setFittedFont(ctx, text, 800, 72, LABEL_ART_W - 60, FONT);
      ctx.fillText(text, LABEL_ART_W / 2, LABEL_ART_H / 2 + 4);
      ctx.restore();
    }
    this.pendingLabels.length = 0;
  }

  texture(): Texture {
    if (!this.tex) {
      this.paint();
      this.tex = canvasTexture(this.gl, this.canvas!);
      // the texture owns a flipped pixel copy for upload; drop the canvas and its backing store
      this.canvas = null;
      this.ctx = null;
    }
    return this.tex;
  }
}

// ---------- character ----------

export { buildCharacter, buildBikeMesh, type CharacterModel } from './characters';

// ---------- transit vehicles ----------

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

  const solidB = new GeoBuilder();
  const glass = new GeoBuilder();
  const wheel = cylGeo(0.3, 0.3, 0.24, 12);
  const tint = scale3(lin3(line.colorHex), 0.8);

  for (let k = 0; k < line.cars; k++) {
    const z0 = -(k * (len + line.carGap) + len / 2);
    const at = (x: number, y: number, z: number) => trs(x, y, z0 + z);

    solidB.add(boxGeo(w - 0.25, 0.3, len - 0.8), at(0, 0.24, 0), 0x1c2027);
    solidB.add(boxGeo(w, 0.52, len), at(0, 0.58, 0), tint);
    solidB.add(boxGeo(w - 0.24, 0.05, len - 0.24), at(0, 0.86, 0), 0x4b5563);

    for (const sx of [-1, 1]) {
      solidB.add(boxGeo(0.12, 1.0, len), at(sx * (w / 2 - 0.06), 1.32, 0), tint);
    }
    for (const sz of [-1, 1]) {
      solidB.add(boxGeo(w, 1.0, 0.12), at(0, 1.32, sz * (len / 2 - 0.06)), tint);
    }

    solidB.add(boxGeo(w + 0.04, 0.13, len + 0.03), at(0, 1.52, 0), 0xf8fafc);

    for (const sx of [-1, 1]) {
      for (const pz of pillarZ) {
        solidB.add(boxGeo(0.15, pillarH, 0.17), at(sx * (w / 2 - 0.09), pillarY, pz), tint);
      }
      glass.add(boxGeo(0.05, pillarH - 0.06, len - 0.3), at(sx * (w / 2 - 0.07), pillarY, 0));
    }
    for (const sz of [-1, 1]) {
      glass.add(boxGeo(w - 0.26, pillarH - 0.06, 0.05), at(0, pillarY, sz * (len / 2 - 0.07)));
    }

    solidB.add(boxGeo(w + 0.1, 0.18, len + 0.06), at(0, h - 0.09, 0), roofColor);
    solidB.add(boxGeo(w - 0.2, 0.03, len - 0.3), at(0, h - 0.19, 0), 0xdbe3ec, 0.35);
    solidB.add(boxGeo(w * 0.46, 0.2, len * 0.3), at(0, h + 0.09, 0), roofColor);

    for (const sx of [-1, 1]) {
      solidB.add(boxGeo(0.32, 0.14, 0.07), at(sx * (w / 4), 0.62, len / 2 + 0.02), 0xfff7d6, 1.4);
      solidB.add(boxGeo(0.32, 0.14, 0.07), at(sx * (w / 4), 0.62, -len / 2 - 0.02), 0xef4444, 0.8);
      for (const wz of [-1, 1]) {
        solidB.add(wheel, trs(sx * (w / 2 - 0.1), 0.3, z0 + wz * (len / 2 - 1.9), 0, 1, 0, Math.PI / 2), 0x1c2027);
      }
    }
  }

  const glassShell = glassMesh(gfx, glass.build(), 0x1f3147, 0.66);
  glassShell.name = 'glass';
  addChildren(group, solid(gfx, solidB.build(), 0xffffff, { castShadow: true }), glassShell);
  return group;
}

// ---------- static props (world-space geometry, merged per chunk by the city builder) ----------

export interface PropParts {
  solid: GeoBuilder;
  glass: GeoBuilder;
  signs: SignSpec[];
}

function emptyParts(): PropParts {
  return { solid: new GeoBuilder(), glass: new GeoBuilder(), signs: [] };
}

export function stopPropParts(stop: StopInfo, groundY: number): PropParts {
  const parts = emptyParts();
  const lc = cssHex(stop.lineColor);
  const lcLin = lin3(lc);
  const roofColor = scale3(lcLin, 0.92);

  const yaw = Math.atan2(stop.tangentX, stop.tangentZ);
  const trackDX = stop.px - stop.x;
  const trackDZ = stop.pz - stop.z;
  const sideSign = Math.sign(trackDX * stop.tangentZ - trackDZ * stop.tangentX) || 1;
  const at = (x: number, y: number, z: number, ry = yaw) => trs(stop.x + x, groundY + y, stop.z + z, ry);
  const local = (x: number, y: number, z: number) => trs(x, y, z, yaw);

  const padColor = stop.canopy ? 0xc7ced6 : scale3(lcLin, 0.3);
  parts.solid.add(boxGeo(2.9, 0.1, stop.canopy ? 12.6 : 2.6), at(0, 0.05, 0), padColor);

  if (stop.canopy) {
    parts.solid.add(boxGeo(0.4, 0.13, 12.6), local(sideSign * 1.15, 0.065, 0), lc);
    parts.solid.add(boxGeo(3.5, 0.16, 12.8), local(0, 3.38, 0), roofColor);
    parts.solid.add(boxGeo(3.56, 0.3, 12.86), local(0, 3.22, 0), 0xf8fafc);
    for (const pz of [-5.6, 0, 5.6]) parts.solid.add(boxGeo(0.14, 3.3, 0.14), local(-sideSign * 1.25, 1.65, pz), 0x334155);
    parts.solid.add(boxGeo(0.45, 0.12, 2.2), local(-sideSign * 1.0, 0.58, 1.5), 0x9a6b45);
    parts.glass.add(boxGeo(0.06, 1.5, 11.4), local(-sideSign * 1.32, 1.55, 0));
  } else {
    parts.solid.add(boxGeo(1.3, 0.12, 0.42), local(0, 0.56, 0.75), 0x9a6b45);
    parts.solid.add(boxGeo(0.1, 0.42, 0.36), trs(stop.x - 0.5, groundY + 0.33, stop.z + 0.75), 0x334155);
    parts.solid.add(boxGeo(0.1, 0.42, 0.36), trs(stop.x + 0.5, groundY + 0.33, stop.z + 0.75), 0x334155);
  }

  parts.solid.add(cylGeo(0.06, 0.07, 3.0, 8), trs(stop.x, groundY + 1.5, stop.z), 0x334155);
  parts.signs.push({
    text: `${stop.lineCode} · ${stop.name}`,
    bg: stop.lineColor,
    w: 2.5,
    h: 0.7,
    x: stop.x,
    y: groundY + 3.25,
    z: stop.z,
    rotY: stop.facing,
  });
  return parts;
}

export function dockPropParts(dock: DockDef, groundY: number): PropParts {
  const parts = emptyParts();
  const base = trs(dock.x, groundY, dock.z, dock.rot);
  const local = (x: number, y: number, z: number, ry = 0) => new Mat4().copy(base).multiply(trs(x, y, z, ry));

  parts.solid.add(boxGeo(4.6, 0.1, 2.8), local(0, 0.05, 0), 0x2f855a);

  const frame = new GeoBuilder();
  const dark = new GeoBuilder();
  const bikeSpots: [number, number, number][] = [
    [-1.25, -0.35, 1.68],
    [0.05, 0.25, 1.5],
    [1.25, -0.2, 1.62],
  ];
  for (const [bx, bz, rot] of bikeSpots) addBikeGeos(frame, dark, trs(bx, 0.08, bz, rot));
  // dock bikes keep the leaning/rotation passed above; colours are baked per part below
  parts.solid.add(frame.build(), base);
  parts.solid.add(dark.build(), base);

  parts.solid.add(cylGeo(0.055, 0.065, 2.9, 8), local(-1.95, 1.45, -1.0), 0x334155);
  const p = new Mat4().copy(base).multiply(trs(-1.95, 3.05, -1.0));
  parts.signs.push({
    text: 'SEPEDA',
    bg: '#059669',
    w: 1.9,
    h: 0.56,
    x: p[12],
    y: p[13],
    z: p[14],
    rotY: dock.rot,
  });
  return parts;
}

export function warungPropParts(warung: WarungDef, groundY: number): PropParts {
  const parts = emptyParts();
  const base = trs(warung.x, groundY, warung.z, warung.rot);
  const local = (x: number, y: number, z: number, rx = 0) => new Mat4().copy(base).multiply(trs(x, y, z, 0, 1, rx));

  parts.solid.add(boxGeo(2.1, 0.95, 0.85), local(0, 0.58, 0), 0x8b5e3c);
  parts.solid.add(boxGeo(2.35, 0.08, 1.05), local(0, 1.1, 0), 0xdcb98a);
  for (const sx of [-1.1, 1.1]) parts.solid.add(cylGeo(0.05, 0.05, 2.3, 6), local(sx, 1.25, -0.5), 0x4b3524);
  parts.solid.add(boxGeo(2.9, 0.1, 1.9), local(0, 2.38, -0.05, 0.1), 0xd9532b);
  // striped awning edge
  for (let i = 0; i < 6; i++) {
    parts.solid.add(boxGeo(0.48, 0.06, 0.34), local(-1.2 + i * 0.48, 2.24, 0.86, 0.1), i % 2 ? 0xf8fafc : 0xd9532b);
  }

  const p = new Mat4().copy(base).multiply(trs(0, 2.78, 0.1));
  parts.signs.push({
    text: 'KOPI',
    bg: '#78350f',
    fg: '#fde68a',
    w: 1.6,
    h: 0.48,
    x: p[12],
    y: p[13],
    z: p[14],
    rotY: warung.rot,
  });
  return parts;
}

export function xformRaw(g: RawGeo, m: Mat4): RawGeo {
  return xformGeo(g, m);
}
