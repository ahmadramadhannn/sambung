import { Mat4, Mesh, Transform, type Texture } from 'ogl';
import { isFourTrackStation, stationTrackCount, vehicleWheelZ, type LineDef, type LineMode, type StopInfo } from './transit';
import type { CircleCollider, ColliderDef, DockDef, WarungDef } from './layout';
import {
  GeoBuilder,
  addChildren,
  boxGeo,
  canvasTexture,
  cssHex,
  cylGeo,
  glassMesh,
  makeGeometry,
  planeXY,
  solid,
  trs,
  tubeGeo,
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

// ---------- station art atlas (headers, badges, route posters) ----------

export type ArtKind = 'header' | 'badge' | 'posterRoute' | 'posterBrand';

export interface ArtSpec {
  kind: ArtKind;
  /** world size of the board */
  w: number;
  h: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** station name (header) or line code (badge / posters) */
  text: string;
  /** line code (header) or line name (posters) */
  sub: string;
  /** line colour as css hex */
  bg: string;
  /** stop names drawn on the route poster */
  extra?: string[];
}

const ART_BASE: Record<ArtKind, [number, number]> = {
  header: [512, 90],
  badge: [128, 128],
  posterRoute: [256, 332],
  posterBrand: [256, 332],
};
const ART_PX: Record<ArtKind, [number, number]> = {
  header: [240, 42],
  badge: [96, 96],
  posterRoute: [192, 249],
  posterBrand: [192, 249],
};
const ART_PAD = 1.5;

function paintArt(ctx: CanvasRenderingContext2D, spec: ArtSpec, pw: number, ph: number) {
  const [w, h] = ART_BASE[spec.kind];
  ctx.save();
  ctx.scale(pw / w, ph / h);
  if (spec.kind === 'header') {
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 3, 3, w - 6, h - 6, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.3)';
    ctx.lineWidth = 3;
    roundRect(ctx, 3, 3, w - 6, h - 6, 16);
    ctx.stroke();
    ctx.fillStyle = spec.bg;
    roundRect(ctx, 10, 10, 70, 70, 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFittedFont(ctx, spec.sub, 800, 36, 56, FONT);
    ctx.fillText(spec.sub, 45, 46);
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'left';
    setFittedFont(ctx, spec.text, 800, 40, w - 96 - 16, FONT);
    ctx.fillText(spec.text, 93, 46);
  } else if (spec.kind === 'badge') {
    ctx.fillStyle = spec.bg;
    roundRect(ctx, 4, 4, w - 8, h - 8, 22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 5;
    roundRect(ctx, 11, 11, w - 22, h - 22, 16);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFittedFont(ctx, spec.text, 800, 58, w - 40, FONT);
    ctx.fillText(spec.text, w / 2, h / 2 + 3);
  } else if (spec.kind === 'posterRoute') {
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 3, 3, w - 6, h - 6, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.3)';
    ctx.lineWidth = 3;
    roundRect(ctx, 3, 3, w - 6, h - 6, 14);
    ctx.stroke();
    ctx.save();
    roundRect(ctx, 10, 10, w - 20, 60, 10);
    ctx.clip();
    ctx.fillStyle = spec.bg;
    ctx.fillRect(10, 10, w - 20, 60);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    roundRect(ctx, 17, 20, 52, 40, 8);
    ctx.fill();
    ctx.fillStyle = spec.bg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFittedFont(ctx, spec.text, 800, 27, 42, FONT);
    ctx.fillText(spec.text, 43, 41);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    setFittedFont(ctx, spec.sub, 700, 19, w - 88, FONT);
    ctx.fillText(spec.sub, 77, 41);
    ctx.restore();
    const stops = (spec.extra ?? []).slice(0, 8);
    const y0 = 97;
    const y1 = h - 26;
    const step = stops.length > 1 ? (y1 - y0) / (stops.length - 1) : 0;
    ctx.strokeStyle = spec.bg;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    if (stops.length > 1) {
      ctx.beginPath();
      ctx.moveTo(33, y0);
      ctx.lineTo(33, y1);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < stops.length; i++) {
      const y = y0 + i * step;
      ctx.beginPath();
      ctx.arc(33, y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = spec.bg;
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.fillStyle = '#1f2937';
      ctx.textAlign = 'left';
      setFittedFont(ctx, stops[i], 700, 19, w - 53 - 12, FONT);
      ctx.fillText(stops[i], 52, y + 1);
    }
  } else {
    ctx.save();
    roundRect(ctx, 3, 3, w - 6, h - 6, 14);
    ctx.clip();
    ctx.fillStyle = spec.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 46;
    for (const off of [-30, 78, 186]) {
      ctx.beginPath();
      ctx.moveTo(off, h + 30);
      ctx.lineTo(off + 170, -30);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFittedFont(ctx, spec.text, 900, 132, w - 56, FONT);
    ctx.fillText(spec.text, w / 2, 130);
    ctx.fillRect(w / 2 - 40, 204, 80, 5);
    setFittedFont(ctx, spec.sub, 700, 25, w - 40, FONT);
    ctx.fillText(spec.sub, w / 2, 242);
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    setFittedFont(ctx, 'JARINGAN TRANSIT · SAMBUNG', 700, 14, w - 48, FONT);
    ctx.fillText('JARINGAN TRANSIT · SAMBUNG', w / 2, 288);
    ctx.restore();
    ctx.strokeStyle = 'rgba(15,23,42,0.25)';
    ctx.lineWidth = 3;
    roundRect(ctx, 3, 3, w - 6, h - 6, 14);
    ctx.stroke();
  }
  ctx.restore();
}

function artKey(s: ArtSpec): string {
  return [s.kind, s.text, s.sub, s.bg, (s.extra ?? []).join('>')].join('|');
}

/** Shelf-packed atlas for the custom-painted station boards; one texture, one draw call. */
export class StopArtAtlas {
  private readonly cells = new Map<string, [number, number, number, number]>();
  private readonly canvas: HTMLCanvasElement;
  private readonly width: number;
  private readonly height: number;
  private tex: Texture | null = null;
  readonly size: number;

  constructor(private readonly gl: GL, specs: ArtSpec[]) {
    const uniq = new Map<string, ArtSpec>();
    for (const s of specs) {
      const k = artKey(s);
      if (!uniq.has(k)) uniq.set(k, s);
    }
    this.size = uniq.size;
    const MAXW = 1024;
    let cx = 0;
    let cy = 0;
    let rowH = 0;
    let usedW = 0;
    const placed: { key: string; spec: ArtSpec; x: number; y: number; w: number; h: number }[] = [];
    const ordered = [...uniq.entries()]
      .map(([key, spec]) => ({ key, spec, w: ART_PX[spec.kind][0], h: ART_PX[spec.kind][1] }))
      .sort((a, b) => b.h - a.h || b.w - a.w);
    for (const { key, spec, w, h } of ordered) {
      if (cx + w > MAXW) {
        cx = 0;
        cy += rowH;
        rowH = 0;
      }
      placed.push({ key, spec, x: cx, y: cy, w, h });
      usedW = Math.max(usedW, cx + w);
      cx += w;
      rowH = Math.max(rowH, h);
    }
    this.width = Math.max(1, usedW);
    this.height = Math.max(1, cy + rowH);
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    for (const p of placed) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(p.x, p.y, p.w, p.h);
      ctx.clip();
      ctx.translate(p.x, p.y);
      paintArt(ctx, p.spec, p.w, p.h);
      ctx.restore();
      const padX = ART_PAD / this.width;
      const padY = ART_PAD / this.height;
      this.cells.set(p.key, [
        p.x / this.width + padX,
        1 - (p.y + p.h) / this.height + padY,
        (p.x + p.w) / this.width - padX,
        1 - p.y / this.height - padY,
      ]);
    }
  }

  quad(spec: ArtSpec): RawGeo {
    const uv = this.cells.get(artKey(spec));
    if (!uv) throw new Error('station art cell missing');
    const [u0, v0, u1, v1] = uv;
    const face = (mirror: boolean) => {
      const q = planeXY(spec.w, spec.h);
      for (let i = 0; i < 4; i++) {
        const right = q.uv[i * 2] > 0.5;
        q.uv[i * 2] = right !== mirror ? u1 : u0;
        q.uv[i * 2 + 1] = q.uv[i * 2 + 1] > 0.5 ? v1 : v0;
      }
      return q;
    };
    const out = new GeoBuilder();
    out.add(face(false), trs(spec.x, spec.y, spec.z, spec.rotY));
    // back face mirrors u so text stays readable from behind
    out.add(face(true), trs(spec.x, spec.y, spec.z, spec.rotY + Math.PI));
    return out.build();
  }

  texture(): Texture {
    if (!this.tex) this.tex = canvasTexture(this.gl, this.canvas);
    return this.tex;
  }
}

// ---------- character ----------

export { buildCharacter, buildBikeMesh, BIKE_RIG, type CharacterModel, type BikeModel } from './characters';

// ---------- transit vehicles ----------

const DOOR_FRAME = 0x1b222c;
const GLASS_DARK = 0x2c4763;

/** Door centres in car-local z (0 = car centre) and clear widths. */
export function vehicleDoors(mode: LineMode, len: number): { z: number; w: number }[] {
  switch (mode) {
    case 'mrt':
    case 'train':
      return [
        { z: len / 4, w: 1.5 },
        { z: -len / 4, w: 1.5 },
      ];
    case 'lrt':
      return [
        { z: len / 4, w: 1.4 },
        { z: -len / 4, w: 1.4 },
      ];
    case 'tram':
      return [
        { z: len / 2 - 1.3, w: 1.3 },
        { z: 0, w: 1.3 },
        { z: -(len / 2 - 1.3), w: 1.3 },
      ];
    case 'angkot':
      return [{ z: 0.7, w: 1.05 }];
    default:
      return [
        { z: len / 2 - 1.4, w: 1.0 },
        { z: -1.5, w: 1.3 },
      ];
  }
}

export interface VehicleSeat {
  x: number;
  z: number;
}

/**
 * Forward-facing seat centres (car-local) shared by the interior seat meshes and the player's
 * seated pose.  Seats are laid out along both side walls and skip door clearances.
 */
export function vehicleSeatRows(mode: LineMode, len: number, w: number): VehicleSeat[] {
  if (mode === 'angkot') {
    const x = Math.min(0.42, w / 2 - 0.66);
    return [
      { x, z: -2.3 },
      { x: -x, z: -2.3 },
      { x, z: -1.2 },
      { x: -x, z: -1.2 },
    ];
  }
  const doors = vehicleDoors(mode, len);
  const x = w / 2 - 0.36;
  const rows: VehicleSeat[] = [];
  const start = -len / 2 + 1.35;
  const end = len / 2 - 1.35;
  const step = 1.55;
  for (let z = start; z <= end + 0.01; z += step) {
    if (doors.some((d) => Math.abs(z - d.z) < d.w / 2 + 0.58)) continue;
    rows.push({ x, z }, { x: -x, z });
  }
  return rows;
}

/** The seat the player rides in on the lead car (always on the +X side, near the middle). */
export function playerVehicleSeat(mode: LineMode, len: number, w: number): VehicleSeat {
  const rows = vehicleSeatRows(mode, len, w).filter((s) => s.x >= 0);
  if (!rows.length) return { x: 0, z: 0 };
  return rows.reduce((best, s) => (Math.abs(s.z - 1.35) < Math.abs(best.z - 1.35) ? s : best), rows[0]);
}

/** Stop-frame z (nose-relative, negative = behind the nose) of the closest door to the platform. */
export function frontDoorS(mode: LineMode, len: number): number {
  let maxZ = -Infinity;
  for (const d of vehicleDoors(mode, len)) maxZ = Math.max(maxZ, d.z);
  return -(len / 2 - maxZ);
}

const vehicleSignTextures = new WeakMap<Gfx, Map<string, Texture>>();

function buildVehicleSigns(gfx: Gfx, line: LineDef): Mesh {
  const gl = gfx.gl;
  const w = line.carW;
  const len = line.carLen;
  const h = line.carH;
  const winTop = h - 0.62;
  const bandY = winTop + (h - winTop) * 0.5;
  const W = 512;
  const H = 192;
  let cache = vehicleSignTextures.get(gfx);
  if (!cache) {
    cache = new Map();
    vehicleSignTextures.set(gfx, cache);
  }
  let tex = cache.get(line.id);
  if (!tex) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const label = `${line.code} · ${line.name}`;
    // top strip: front destination LED
    ctx.fillStyle = '#0a0d12';
    ctx.fillRect(0, 0, W, 96);
    ctx.fillStyle = '#ffb42e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFittedFont(ctx, label, 800, 54, W - 44, FONT);
    ctx.fillText(label, W / 2, 50);
    // bottom strip: side route plate
    ctx.fillStyle = line.color;
    ctx.fillRect(0, 96, W, 96);
    ctx.fillStyle = '#ffffff';
    setFittedFont(ctx, label, 800, 48, W - 44, FONT);
    ctx.fillText(label, W / 2, 146);
    tex = canvasTexture(gl, canvas);
    cache.set(line.id, tex);
  }
  const u0 = 2 / W;
  const u1 = 1 - 2 / W;
  const quad = (wq: number, hq: number, row: 0 | 1) => {
    const g = planeXY(wq, hq);
    const v0 = row === 0 ? 0.5 + 2 / H : 2 / H;
    const v1 = row === 0 ? 1 - 2 / H : 0.5 - 2 / H;
    for (let i = 0; i < 4; i++) {
      g.uv[i * 2] = g.uv[i * 2] > 0.5 ? u1 : u0;
      g.uv[i * 2 + 1] = g.uv[i * 2 + 1] > 0.5 ? v1 : v0;
    }
    return g;
  };
  const gb = new GeoBuilder();
  // nose LED panel sits just proud of its housing on the first car's front face (car-centered z = len / 2)
  gb.add(quad(1.6, 0.3, 0), trs(0, bandY, len / 2 + 0.052));
  const sideZ = Math.min(2.2, len / 2 - 1.45);
  gb.add(quad(2.5, 0.34, 1), trs(w / 2 + 0.02, bandY, sideZ, Math.PI / 2));
  gb.add(quad(2.5, 0.34, 1), trs(-(w / 2 + 0.02), bandY, sideZ, -Math.PI / 2));
  const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build()), program: gfx.unlitTex, frustumCulled: false });
  mesh.onBeforeRender(() => {
    gfx.unlitTex.uniforms.uTex.value = tex;
  });
  return mesh;
}

export interface VehicleCarRig {
  group: Transform;
  glass: Transform;
  frontSteerPivots: Transform[];
  rearSteerPivots: Transform[];
  spinWheels: Transform[];
  wheelRadius: number;
}

export interface VehicleRig {
  root: Transform;
  cars: VehicleCarRig[];
  gangways: Transform[];
}

const RIG_WHITE: [number, number, number] = [1, 1, 1];

export function buildVehicle(gfx: Gfx, line: LineDef): VehicleRig {
  const root = new Transform();
  const w = line.carW;
  const len = line.carLen;
  const h = line.carH;
  const lc = line.colorHex;
  const isTrain = line.mode === 'train';
  const isMrt = line.mode === 'mrt';
  const isLrt = line.mode === 'lrt';
  const rail = isMrt || isLrt || isTrain || line.mode === 'tram';
  const doors = vehicleDoors(line.mode, len);
  const wheelZ = vehicleWheelZ(line.mode, len);
  const wheelRadius = rail ? 0.38 : 0.32;
  const seatRows = vehicleSeatRows(line.mode, len, w);

  const winBottom = 1.14;
  const winTop = h - 0.62;
  const winH = winTop - winBottom;
  const winMid = (winTop + winBottom) / 2;

  const makeLitPart = (geometry: ReturnType<typeof makeGeometry>) => {
    const m = new Mesh(gfx.gl, { geometry, program: gfx.lit, frustumCulled: false });
    m.onBeforeRender(() => {
      gfx.lit.uniforms.uColor.value = RIG_WHITE;
      gfx.lit.uniforms.uDetail.value = 0;
    });
    return m;
  };

  let bogieFrameGeo: ReturnType<typeof makeGeometry> | null = null;
  let wheelSetGeo: ReturnType<typeof makeGeometry> | null = null;
  let roadWheelGeo: ReturnType<typeof makeGeometry> | null = null;

  if (rail) {
    const bogieB = new GeoBuilder();
    bogieB.add(boxGeo(w * 0.78, 0.22, 2.2), trs(0, 0.36, 0), 0x1e242c);
    bogieFrameGeo = makeGeometry(gfx.gl, bogieB.build());

    const wsB = new GeoBuilder();
    wsB.add(cylGeo(0.1, 0.1, 2.25, 8), trs(0, 0, 0, 0, 1, 0, Math.PI / 2), 0x475569);
    const steelWheel = cylGeo(0.38, 0.38, 0.18, 14);
    for (const sx of [-1.08, 1.08]) {
      wsB.add(steelWheel, trs(sx, 0, 0, 0, 1, 0, Math.PI / 2), 0x94a3b8);
    }
    wheelSetGeo = makeGeometry(gfx.gl, wsB.build());
  } else {
    const rwB = new GeoBuilder();
    rwB.add(cylGeo(0.32, 0.32, 0.26, 14), trs(0, 0, 0, 0, 1, 0, Math.PI / 2), 0x1c2027);
    rwB.add(cylGeo(0.15, 0.15, 0.28, 10), trs(0, 0, 0, 0, 1, 0, Math.PI / 2), 0x8d99a8);
    roadWheelGeo = makeGeometry(gfx.gl, rwB.build());
  }

  const at = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) => trs(x, y, z, ry, 1, rx, rz);

  const cars: VehicleCarRig[] = [];
  for (let k = 0; k < line.cars; k++) {
    const carGroup = new Transform();
    const solidB = new GeoBuilder();
    const glass = new GeoBuilder();

    const addPantograph = (zc: number, topY: number) => {
      solidB.add(boxGeo(0.9, 0.06, 0.5), trs(0, topY + 0.02, zc), 0x3b4350);
      for (const sx of [-1, 1]) solidB.add(cylGeo(0.07, 0.09, 0.12, 6), trs(sx * 0.3, topY + 0.1, zc), 0x9aa4b2);
      solidB.add(tubeGeo([0, topY + 0.14, zc - 0.85], [0, topY + 0.78, zc + 0.1], 0.028, 5), undefined, 0x475569);
      solidB.add(tubeGeo([0, topY + 0.14, zc + 0.85], [0, topY + 0.78, zc - 0.1], 0.028, 5), undefined, 0x475569);
      solidB.add(tubeGeo([0, topY + 0.78, zc - 0.1], [0, topY + 0.62, zc + 0.15], 0.024, 5), undefined, 0x475569);
      solidB.add(boxGeo(1.45, 0.045, 0.14), trs(0, topY + 0.82, zc + 0.02), 0x334155);
    };

    // underframe, line-coloured lower hull, interior floor
    solidB.add(boxGeo(w - 0.08, 0.36, len - 0.3), at(0, 0.3, 0), 0x20252c);
    solidB.add(boxGeo(w, 0.4, len - 0.02), at(0, 0.64, 0), isTrain ? 0x1e293b : lc);
    solidB.add(boxGeo(w - 0.24, 0.05, len - 0.26), at(0, 0.86, 0), 0x475569);

    // interior bench seats: cushion, backrest, headrest and pedestal aligned with the seated rig
    const seatFabric = line.mode === 'tram' ? 0x3d5168 : isTrain ? 0x465569 : line.mode === 'angkot' ? 0x4b5563 : 0x36465c;
    const seatBack = line.mode === 'tram' ? 0x2f4054 : 0x293748;
    for (const st of seatRows) {
      const fy = RIDE_FLOOR_Y;
      solidB.add(boxGeo(0.46, 0.11, 0.44), at(st.x, fy + 0.43, st.z), seatFabric);
      solidB.add(boxGeo(0.47, 0.025, 0.45), at(st.x, fy + 0.492, st.z), 0x8795a8);
      solidB.add(boxGeo(0.46, 0.58, 0.09), at(st.x, fy + 0.73, st.z - 0.2), seatBack);
      solidB.add(boxGeo(0.34, 0.16, 0.08), at(st.x, fy + 1.08, st.z - 0.2), seatFabric);
      solidB.add(boxGeo(0.36, 0.025, 0.015), at(st.x, fy + 0.83, st.z - 0.148), lc);
      solidB.add(boxGeo(0.08, 0.38, 0.3), at(st.x, fy + 0.17, st.z - 0.03), 0x64748b);
    }

    // belt ring (hollow so the cabin stays open) with a crisp accent stripe
    const beltColor = lc;
    const stripeColor = isTrain ? 0xfbbf24 : 0xf8fafc;
    for (const sx of [-1, 1]) {
      solidB.add(boxGeo(0.1, 0.3, len - 0.02), at(sx * (w / 2 - 0.05), 0.99, 0), beltColor);
      solidB.add(boxGeo(0.025, 0.09, len), at(sx * (w / 2 + 0.01), 1.1, 0), stripeColor);
    }
    for (const sz of [-1, 1]) {
      solidB.add(boxGeo(w, 0.3, 0.1), at(0, 0.99, sz * (len / 2 - 0.05)), beltColor);
      solidB.add(boxGeo(w + 0.03, 0.09, 0.025), at(0, 1.1, sz * (len / 2 + 0.01)), stripeColor);
    }

    // upper band framing the window strip (stainless steel look for train)
    const upperColor = isTrain ? 0xdbe2ea : 0xf1f5f9;
    for (const sx of [-1, 1]) {
      solidB.add(boxGeo(0.1, h - winTop, len), at(sx * (w / 2 - 0.05), (winTop + h) / 2, 0), upperColor);
      if (isTrain) {
        solidB.add(boxGeo(0.03, 0.14, len - 0.4), at(sx * (w / 2 + 0.01), winTop + 0.12, 0), lc);
      }
    }
    for (const sz of [-1, 1]) {
      solidB.add(boxGeo(w, h - winTop, 0.1), at(0, (winTop + h) / 2, sz * (len / 2 - 0.05)), upperColor);
    }

    // glass shell (kept as one mesh so the engine can hide it from inside)
    for (const sx of [-1, 1]) glass.add(boxGeo(0.05, winH, len - 0.24), at(sx * (w / 2 - 0.07), winMid, 0));
    for (const sz of [-1, 1]) glass.add(boxGeo(w - 0.26, winH, 0.05), at(0, winMid, sz * (len / 2 - 0.07)));

    // window pillars at car ends and door edges, slim mullions across the long spans
    const endsP: number[] = [-(len / 2 - 0.09), len / 2 - 0.09];
    for (const d of doors) {
      for (const edge of [d.z - d.w / 2 - 0.06, d.z + d.w / 2 + 0.06]) {
        if (Math.abs(edge) < len / 2 - 0.14) endsP.push(edge);
      }
    }
    endsP.sort((a, b) => a - b);
    const pillars: number[] = [];
    for (const p of endsP) {
      if (!pillars.length || p - pillars[pillars.length - 1] > 0.16) pillars.push(p);
    }
    const mullions: number[] = [];
    for (let i = 0; i < pillars.length - 1; i++) {
      const span = pillars[i + 1] - pillars[i];
      const n = Math.max(0, Math.round(span / 2.6) - 1);
      for (let j = 1; j <= n; j++) mullions.push(pillars[i] + (span * j) / (n + 1));
    }
    for (const sx of [-1, 1]) {
      for (const p of pillars) solidB.add(boxGeo(0.12, winH, 0.12), at(sx * (w / 2 - 0.05), winMid, p), isTrain ? 0xcbd5e1 : 0xe2e8f0);
      for (const m of mullions) solidB.add(boxGeo(0.1, winH, 0.07), at(sx * (w / 2 - 0.05), winMid, m), isTrain ? 0x94a3b8 : 0xcbd5e1);
    }

    // doors: dark surround with two tinted leaves per side
    const doorH = winTop + 0.02 - winBottom;
    for (const sx of [-1, 1]) {
      for (const d of doors) {
        solidB.add(boxGeo(0.07, doorH, d.w + 0.1), at(sx * (w / 2 - 0.06), winMid + 0.01, d.z), DOOR_FRAME);
        for (const s of [-1, 1]) {
          solidB.add(boxGeo(0.06, doorH - 0.14, d.w * 0.42), at(sx * w / 2, winMid + 0.01, d.z + s * d.w * 0.24), GLASS_DARK);
        }
        solidB.add(boxGeo(0.03, doorH - 0.1, 0.06), at(sx * (w / 2 + 0.032), winMid + 0.01, d.z), DOOR_FRAME);
        solidB.add(boxGeo(0.03, 0.1, d.w + 0.1), at(sx * (w / 2 + 0.008), winBottom - 0.02, d.z), DOOR_FRAME);
      }
    }

    // road wheel arch cutouts
    if (!rail) {
      for (const sx of [-1, 1]) {
        for (const wz of [-1, 1]) {
          solidB.add(boxGeo(0.05, 0.22, 1.02), at(sx * w / 2, 0.55, wz * wheelZ), 0x20252c);
        }
      }
    }

    // roof deck, livery edge stripes, AC pods and an interior light strip
    solidB.add(boxGeo(w + 0.03, 0.1, len), at(0, h - 0.1, 0), isTrain ? 0xdbe2ea : 0xf8fafc);
    solidB.add(boxGeo(w - 0.1, 0.06, len - 0.3), at(0, h - 0.02, 0), isTrain ? 0xcbd5e1 : 0xe2e8f0);
    solidB.add(boxGeo(w * 0.3, 0.03, len * 0.6), at(0, h - 0.19, 0), 0xfff4cf, 0.7);
    for (const sx of [-1, 1]) {
      solidB.add(boxGeo(0.09, 0.035, len - 0.8), at(sx * (w / 2 - 0.28), h + 0.015, 0), lc);
    }
    for (const pz of [-len * 0.22, len * 0.22]) {
      solidB.add(boxGeo(w * 0.56, 0.2, len * 0.2), at(0, h + 0.1, pz), 0xd3dae2);
      solidB.add(boxGeo(w * 0.4, 0.035, len * 0.14), at(0, h + 0.215, pz), 0x8b95a3);
    }

    const zf = len / 2;
    if (k === 0) {
      // nose: windshield, destination housing, headlights, grille, bumper and mirrors
      const wsh = winTop - 1.22;
      solidB.add(boxGeo(w - 0.2, winTop - 1.14 + 0.06, 0.06), at(0, (winTop + 1.14) / 2, zf - 0.02), 0x141a22);
      solidB.add(boxGeo(w - 0.38, wsh, 0.05), at(0, 1.22 + wsh / 2, zf), GLASS_DARK);
      solidB.add(boxGeo(1.74, 0.38, 0.09), at(0, winTop + (h - winTop) * 0.5, zf), 0x0a0d12);
      for (const sx of [-1, 1]) {
        solidB.add(boxGeo(0.4, 0.17, 0.07), at(sx * (w / 2 - 0.42), 0.86, zf + 0.02), 0xfff6d8, 1.5);
        solidB.add(boxGeo(0.13, 0.12, 0.05), at(sx * (w / 2 - 0.14), 0.86, zf + 0.01), 0xffa726, 0.7);
      }
      solidB.add(boxGeo(0.72, 0.2, 0.05), at(0, 0.86, zf + 0.005), 0x1b2027);
      solidB.add(boxGeo(w - 0.04, 0.24, 0.16), at(0, 0.54, zf + 0.01), 0x262c35);

      if (isTrain) {
        solidB.add(boxGeo(w - 0.16, 0.62, 0.42), at(0, 0.75, zf + 0.18, 0, -0.22), 0x1e293b);
        solidB.add(boxGeo(w - 0.24, 0.18, 0.46), at(0, 0.96, zf + 0.2), 0xfbbf24);
        solidB.add(boxGeo(w * 0.74, 0.3, 0.34), at(0, 0.26, zf + 0.22, 0, 0.38), 0x334155);
        solidB.add(boxGeo(0.46, 0.2, 0.1), at(0, h - 0.12, zf + 0.03), 0xfff6d8, 1.9);
      } else if (isMrt) {
        solidB.add(boxGeo(w - 0.22, 0.48, 0.3), at(0, 0.7, zf + 0.12, 0, -0.18), lc);
        solidB.add(boxGeo(w * 0.65, 0.08, 0.1), at(0, 1.06, zf + 0.08), 0x7dd3fc, 1.4);
      }

      if (!rail) {
        for (const sx of [-1, 1]) {
          solidB.add(
            tubeGeo([sx * (w / 2 - 0.04), winTop + 0.06, zf - 0.55], [sx * (w / 2 + 0.3), winTop - 0.02, zf - 0.02], 0.028, 5),
            at(0, 0, 0),
            0x1f2937,
          );
          solidB.add(boxGeo(0.08, 0.3, 0.16), at(sx * (w / 2 + 0.31), winTop - 0.04, zf + 0.06), 0x1f2937);
        }
      }
    }
    if (k === line.cars - 1) {
      // tail: rear pane, tail lights, plate and bumper
      const zr = -len / 2;
      solidB.add(boxGeo(w - 0.34, winH - 0.16, 0.06), at(0, winMid + 0.04, zr + 0.02), 0x141a22);
      solidB.add(boxGeo(w - 0.5, winH - 0.32, 0.05), at(0, winMid + 0.04, zr - 0.005), GLASS_DARK);
      for (const sx of [-1, 1]) {
        solidB.add(boxGeo(0.3, 0.22, 0.06), at(sx * (w / 2 - 0.42), 0.95, zr - 0.02), 0xe11d2a, 0.9);
        solidB.add(boxGeo(0.12, 0.12, 0.05), at(sx * (w / 2 - 0.14), 0.86, zr - 0.015), 0xffa726, 0.6);
      }
      solidB.add(boxGeo(0.5, 0.15, 0.03), at(0, 0.84, zr - 0.015), 0xe2e8f0);
      solidB.add(boxGeo(w - 0.04, 0.24, 0.14), at(0, 0.54, zr + 0.01), 0x262c35);
    }

    if ((line.mode === 'tram' || isLrt) && k === 0) {
      addPantograph(0, h + 0.03);
    }
    if (isTrain && (k === 0 || k === 2)) {
      addPantograph(0, h + 0.03);
    }
    if (line.mode === 'angkot' && k === 0) {
      const topY = h + 0.04;
      const rw = w * 0.68;
      const rl = len * 0.45;
      solidB.add(boxGeo(rw, 0.05, 0.08), trs(0, topY + 0.12, -rl / 2), 0x334155);
      solidB.add(boxGeo(rw, 0.05, 0.08), trs(0, topY + 0.12, rl / 2), 0x334155);
      for (const sx of [-rw / 2, rw / 2]) {
        solidB.add(boxGeo(0.08, 0.05, rl), trs(sx, topY + 0.12, 0), 0x334155);
        for (const sz of [-rl / 2, 0, rl / 2]) {
          solidB.add(cylGeo(0.035, 0.04, 0.14, 6), trs(sx, topY + 0.05, sz), 0x475569);
        }
      }
    }

    const bodyMesh = solid(gfx, solidB.build(), 0xffffff, { castShadow: true });
    bodyMesh.frustumCulled = false;
    const glassShell = glassMesh(gfx, glass.build(), 0x23384f, 0.6);
    glassShell.frustumCulled = false;
    glassShell.name = 'glass';
    addChildren(carGroup, bodyMesh, glassShell);
    if (k === 0) carGroup.addChild(buildVehicleSigns(gfx, line));

    const frontSteerPivots: Transform[] = [];
    const rearSteerPivots: Transform[] = [];
    const spinWheels: Transform[] = [];

    if (rail && bogieFrameGeo && wheelSetGeo) {
      for (const bz of [wheelZ, -wheelZ]) {
        const bogiePivot = new Transform();
        bogiePivot.position.set(0, 0, bz);
        bogiePivot.addChild(makeLitPart(bogieFrameGeo));
        for (const wz of [-0.72, 0.72]) {
          const wsNode = new Transform();
          wsNode.position.set(0, 0.38, wz);
          wsNode.addChild(makeLitPart(wheelSetGeo));
          bogiePivot.addChild(wsNode);
          spinWheels.push(wsNode);
        }
        carGroup.addChild(bogiePivot);
        if (bz > 0) frontSteerPivots.push(bogiePivot);
        else rearSteerPivots.push(bogiePivot);
      }
    } else if (roadWheelGeo) {
      for (const sx of [-1, 1]) {
        const steerPivot = new Transform();
        steerPivot.position.set(sx * (w / 2 - 0.1), 0.32, wheelZ);
        const fSpin = new Transform();
        fSpin.addChild(makeLitPart(roadWheelGeo));
        steerPivot.addChild(fSpin);
        carGroup.addChild(steerPivot);
        frontSteerPivots.push(steerPivot);
        spinWheels.push(fSpin);

        const rSpin = new Transform();
        rSpin.position.set(sx * (w / 2 - 0.1), 0.32, -wheelZ);
        rSpin.addChild(makeLitPart(roadWheelGeo));
        carGroup.addChild(rSpin);
        spinWheels.push(rSpin);
      }
    }

    root.addChild(carGroup);
    cars.push({ group: carGroup, glass: glassShell, frontSteerPivots, rearSteerPivots, spinWheels, wheelRadius });
  }

  const gangways: Transform[] = [];
  if (line.cars > 1) {
    const bh = winTop - 0.62;
    for (let k = 0; k < line.cars - 1; k++) {
      const gwB = new GeoBuilder();
      gwB.add(boxGeo(w * 0.66, bh, line.carGap + 0.24), trs(0, 0.62 + bh / 2, 0), 0x2a3038);
      gwB.add(boxGeo(w * 0.72, bh - 0.08, 0.14), trs(0, 0.62 + bh / 2, 0), 0x1d2229);
      const gwMesh = solid(gfx, gwB.build(), 0xffffff, { castShadow: true });
      gwMesh.frustumCulled = false;
      root.addChild(gwMesh);
      gangways.push(gwMesh);
    }
  }

  return { root, cars, gangways };
}

// ---------- static props (world-space geometry, merged per chunk by the city builder) ----------

export interface PropParts {
  solid: GeoBuilder;
  glass: GeoBuilder;
  signs: SignSpec[];
  art: ArtSpec[];
}

function emptyParts(): PropParts {
  return { solid: new GeoBuilder(), glass: new GeoBuilder(), signs: [], art: [] };
}

const MODE_CAR_DIM: Record<LineMode, { len: number; w: number }> = {
  mrt: { len: 16, w: 3.0 },
  lrt: { len: 12, w: 2.7 },
  train: { len: 15, w: 3.1 },
  tram: { len: 15, w: 2.5 },
  bus: { len: 11, w: 2.8 },
  angkot: { len: 6.8, w: 2.2 },
};

export function stopFrame(stop: StopInfo): { yaw: number; sideSign: number } {
  const yaw = Math.atan2(stop.tangentX, stop.tangentZ);
  const trackDX = stop.px - stop.x;
  const trackDZ = stop.pz - stop.z;
  const sideSign = Math.sign(trackDX * stop.tangentZ - trackDZ * stop.tangentX) || 1;
  return { yaw, sideSign };
}

/** Stop-local (x across the platform with +x toward the track, z along travel) to world x/z. */
export function stopLocal(stop: StopInfo, lx: number, lz: number): { x: number; z: number } {
  const { yaw } = stopFrame(stop);
  return {
    x: stop.x + lx * Math.cos(yaw) + lz * Math.sin(yaw),
    z: stop.z - lx * Math.sin(yaw) + lz * Math.cos(yaw),
  };
}

export interface StopPeopleSpots {
  wait: { x: number; z: number; yaw: number }[];
  /** where a boarding commuter steps to meet the vehicle */
  door: { x: number; z: number };
  /** platform end where commuters enter and leave the stage */
  exit: { x: number; z: number };
}

export function stopPeopleSpots(stop: StopInfo): StopPeopleSpots {
  const { yaw, sideSign } = stopFrame(stop);
  const face = yaw + (sideSign * Math.PI) / 2;
  const dim = MODE_CAR_DIM[stop.mode];
  const dz = stopDz(stop);
  const lx = stop.canopy ? 0.42 : 0.3;
  const lz = stop.canopy ? [-4.55, -2.85, 2.95] : [-1.75, 1.55];
  const tweak = [0.16, -0.12, 0.06];
  const wait = lz.map((z, i) => {
    const p = stopLocal(stop, sideSign * lx, dz + z);
    return { x: p.x, z: p.z, yaw: face + tweak[i % tweak.length] };
  });
  const distToTrack = Math.hypot(stop.px - stop.x, stop.pz - stop.z);
  const lateral = Math.max(0.8, distToTrack - dim.w / 2 - 0.12);
  const door = stopLocal(stop, sideSign * lateral, frontDoorS(stop.mode, dim.len));
  const exit = stopLocal(stop, sideSign * (stop.mode === 'train' ? 0.15 : 0.05), dz + (stop.mode === 'train' ? 7.45 : stop.canopy ? 6.15 : 2.75));
  return { wait, door, exit };
}

/** the shelter sits slightly behind the nose so the first car's doors land on the platform */
function stopDz(stop: StopInfo): number {
  return stop.canopy ? -4.2 : -2.4;
}

/** Street-level concourse offset outward from the track-side stop slot. */
export const STREET_HOUSE_OUT = 5.3;

export function isRailCanopyStop(stop: StopInfo): boolean {
  return stop.canopy && isRailMode(stop.mode) && stop.mode !== 'train';
}

/** Stop-local x offset of the ground concourse (0 when the station house stays on the track median). */
export function streetHouseLx(stop: StopInfo): number {
  if (!isRailCanopyStop(stop)) return 0;
  let out = STREET_HOUSE_OUT;
  if (stop.lineId === 'mrt') out = isFourTrackStation(stop) ? 6.5 : 3.5;
  else if (stop.lineId === 'lrt') out = isFourTrackStation(stop) ? 6.6 : 3.6;
  return -stopFrame(stop).sideSign * out;
}

/** World-space anchor (floor centre) of the street-level station house. */
export function stationHouseAnchor(stop: StopInfo): { x: number; z: number } {
  return stopLocal(stop, streetHouseLx(stop), stopDz(stop));
}

export interface GateFlapSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  side: number;
  w: number;
}

export interface RailStationLayout {
  gateX: number;
  gateZ: number;
  ticketX: number;
  ticketZ: number;
  signalX: number;
  signalZ: number;
  /** local z (relative to stop slot, not canopy base) of the fare-gate line */
  barrierLz: number;
  /** physical local-x span of the fare barrier (from back wall to track-side wall) */
  barrierMinLx: number;
  barrierMaxLx: number;
  flaps: GateFlapSpec[];
}

export function isRailMode(mode: LineMode): boolean {
  return mode === 'train' || mode === 'mrt' || mode === 'lrt';
}

/** Convert a world x/z position into stop-local (lx across platform toward track, lz along travel). */
export function worldToStopLocal(stop: StopInfo, x: number, z: number): { lx: number; lz: number } {
  const { yaw } = stopFrame(stop);
  const dx = x - stop.x;
  const dz = z - stop.z;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return { lx: dx * cos - dz * sin, lz: dx * sin + dz * cos };
}

/**
 * At-grade commuter rail station house dimensions in canopy-base coordinates (base z = stop slot + stopDz).
 * u is the signed across-platform coordinate: physical local x = sideSign * u (+u toward the track).
 */
export const TRAIN_HALL = {
  /** Paid open-air walking concourse spans between platform edge (4.8) and hall wall (wallZ0 = 9.4) */
  concourseZ0: 4.8,
  wallZ0: 9.4,
  frontZ: 18.8,
  gateZ: 10.65,
  roofZ0: 9.15,
  roofZ1: 20.1,
  wallTop: 4.6,
  floorTop: 0.14,
  backU: -5.0,
  trackU: 1.65,
  doorCenterU: -1.68,
  doorHalf: 1.4,
  wallThick: 0.24,
  gatePedU: [-2.85, -0.85, 1.15] as const,
  gatePedHalfW: 0.11,
  gatePedHalfD: 0.62,
  ticketU: -4.5,
  ticketZ: 14.3,
  loketU: -4.33,
  loketZ: 16.9,
  pylonU: -5.8,
  pylonZ: 20.75,
} as const;

export function railStationLayout(stop: StopInfo, groundY: number): RailStationLayout | null {
  if (!isRailMode(stop.mode)) return null;
  const { yaw, sideSign: s } = stopFrame(stop);
  const dz = stopDz(stop);
  const isTrain = stop.mode === 'train';
  const gateLz = isTrain ? TRAIN_HALL.gateZ : 7.45;
  const ticketLz = isTrain ? TRAIN_HALL.ticketZ : 9.85;
  const gateU = isTrain ? TRAIN_HALL.gatePedU[1] : -0.28;
  const ticketU = isTrain ? TRAIN_HALL.ticketU : -0.88;
  const shiftLx = streetHouseLx(stop);
  const gatePos = stopLocal(stop, shiftLx + s * gateU, dz + gateLz);
  const ticketPos = stopLocal(stop, shiftLx + s * ticketU, dz + ticketLz);
  const signalPos = stopLocal(stop, -s * 1.95, dz - 17.4);

  const pedU = isTrain ? TRAIN_HALL.gatePedU : ([-1.56, -0.28, 1.0] as const);
  const [u0, u1, u2] = pedU;
  const flapHalf = isTrain ? 0.84 : 0;
  const flapW = isTrain ? [flapHalf, flapHalf, flapHalf, flapHalf] : [0.42, 0.42, 0.42, 0.42];
  const hingeOff = isTrain ? TRAIN_HALL.gatePedHalfW + 0.01 : 0.11;
  const flapY = groundY + 0.62;
  const hinge = (lx: number, side: number, w: number): GateFlapSpec => {
    const p = stopLocal(stop, shiftLx + lx, dz + gateLz);
    return { x: p.x, y: flapY, z: p.z, yaw, side, w };
  };
  const barrierMinU = isTrain ? TRAIN_HALL.backU + TRAIN_HALL.wallThick / 2 : -2.35;
  const barrierMaxU = isTrain ? TRAIN_HALL.trackU - TRAIN_HALL.wallThick / 2 : 1.35;
  const barrierA = shiftLx + s * barrierMinU;
  const barrierB = shiftLx + s * barrierMaxU;

  return {
    gateX: gatePos.x,
    gateZ: gatePos.z,
    ticketX: ticketPos.x,
    ticketZ: ticketPos.z,
    signalX: signalPos.x,
    signalZ: signalPos.z,
    barrierLz: dz + gateLz,
    barrierMinLx: Math.min(barrierA, barrierB),
    barrierMaxLx: Math.max(barrierA, barrierB),
    flaps: [
      hinge(s * (u0 + hingeOff), s, flapW[0]),
      hinge(s * (u1 - hingeOff), -s, flapW[1]),
      hinge(s * (u1 + hingeOff), s, flapW[2]),
      hinge(s * (u2 - hingeOff), -s, flapW[3]),
    ],
  };
}

export function stopPropParts(stop: StopInfo, groundY: number, lineName = '', routeStops: string[] = []): PropParts {
  const parts = emptyParts();
  const lc = cssHex(stop.lineColor);
  const { yaw, sideSign: s } = stopFrame(stop);
  const base = trs(stop.x, groundY, stop.z, yaw).multiply(trs(streetHouseLx(stop), 0, stopDz(stop)));
  const L = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) =>
    new Mat4().copy(base).multiply(trs(x, y, z, ry, 1, rx, rz));
  const W = (x: number, y: number, z: number): [number, number, number] => {
    const m = new Mat4().copy(base).multiply(trs(x, y, z));
    return [m[12], m[13], m[14]];
  };
  const faceYaw = yaw + (s * Math.PI) / 2;
  const add = (g: RawGeo, m: Mat4, color?: number, emissive = 0) => parts.solid.add(g, m, color, emissive);

  const white = 0xf1f5f9;
  const steel = 0x334155;
  const steelMid = 0x64748b;
  const alu = 0x94a3b8;
  const wood = 0xb5885a;
  const dark = 0x1f2937;
  const canopy = stop.canopy;

  // platform pad with a darker kerb rim
  const isTrainStop = stop.mode === 'train';
  const isMrtStop = stop.mode === 'mrt';
  const pw = isTrainStop ? 3.5 : canopy ? 3.0 : 2.7;
  const pl = isTrainStop ? 24.0 : canopy ? 12.8 : 6.0;
  const padZ = isTrainStop ? -4.5 : 0;
  add(boxGeo(pw + 0.12, 0.06, pl + 0.12), L(0, 0.03, padZ), 0x9aa3ad);
  add(boxGeo(pw, 0.12, pl), L(0, 0.06, padZ), 0xc7cdd5);
  // tactile line-colour strip and white safety line on the track side
  add(boxGeo(0.34, 0.05, pl - 0.2), L(s * (pw / 2 - 0.26), 0.135, padZ), lc);
  add(boxGeo(0.12, 0.03, pl - 0.9), L(s * (pw / 2 - 0.68), 0.135, padZ), 0xf8fafc);

  const header = (lx: number, ly: number, lz: number, w: number, h: number) => {
    const [x, y, z] = W(lx, ly, lz);
    parts.art.push({ kind: 'header', w, h, x, y, z, rotY: faceYaw, text: stop.name, sub: stop.lineCode, bg: stop.lineColor });
  };
  const badge = (lx: number, ly: number, lz: number, size: number) => {
    const [x, y, z] = W(lx, ly, lz);
    parts.art.push({ kind: 'badge', w: size, h: size, x, y, z, rotY: yaw, text: stop.lineCode, sub: stop.lineCode, bg: stop.lineColor });
  };
  const poster = (kind: 'posterRoute' | 'posterBrand', lx: number, ly: number, lz: number, w: number, h: number) => {
    const [x, y, z] = W(lx, ly, lz);
    const extra = kind === 'posterRoute' ? routeStops : undefined;
    parts.art.push({ kind, w, h, x, y, z, rotY: faceYaw, text: stop.lineCode, sub: lineName, bg: stop.lineColor, extra });
  };
  const bench = (bx: number, bz: number, bl: number, back = -s) => {
    add(boxGeo(0.5, 0.08, bl), L(bx, 0.585, bz), wood);
    add(boxGeo(0.06, 0.4, bl), L(bx + back * 0.22, 0.86, bz, 0, 0, -back * 0.2), wood);
    for (const o of [-1, 1]) {
      add(boxGeo(0.46, 0.45, 0.07), L(bx + back * 0.02, 0.345, bz + o * (bl / 2 - 0.32)), 0x475569);
      add(boxGeo(0.055, 0.46, 0.055), L(bx + back * 0.19, 0.78, bz + o * (bl / 2 - 0.32), 0, 0, -back * 0.2), 0x475569);
    }
  };

  if (canopy) {
    // ---- station: grand rail / metro canopy ----
    const rw = isTrainStop ? 4.4 : 3.9;
    const rd = isTrainStop ? 20.0 : 13.2;
    const cz = isTrainStop ? -4.2 : 0;
    const colPosts = isTrainStop ? [-13.2, -8.2, -4.2, -0.2, 4.8] : [-5.75, -1.95, 1.95, 5.75];
    for (const pz of colPosts) {
      add(boxGeo(0.18, isTrainStop ? 3.5 : 3.04, 0.18), L(-s * (isTrainStop ? 1.52 : 1.32), isTrainStop ? 1.87 : 1.64, pz), steel);
      add(boxGeo(0.3, 0.14, 0.3), L(-s * (isTrainStop ? 1.52 : 1.32), 0.19, pz), steelMid);
      if (isTrainStop) {
        add(boxGeo(rw - 0.4, 0.14, 0.14), L(0, 3.55, pz), steel);
      }
    }
    add(boxGeo(0.18, 0.22, rd - 1.1), L(-s * (isTrainStop ? 1.52 : 1.32), isTrainStop ? 3.5 : 3.05, cz), steel);

    const bays: [number, number][] = [
      [-3.85, 3.5],
      [0, 3.6],
      [3.85, 3.5],
    ];
    for (const [bz, bl] of bays) {
      const bx = -s * (isTrainStop ? 1.5 : 1.31);
      parts.glass.add(boxGeo(0.05, 1.62, bl), L(bx, 1.68, bz));
      add(boxGeo(0.09, 0.08, bl + 0.12), L(bx, 0.84, bz), alu);
      add(boxGeo(0.09, 0.08, bl + 0.12), L(bx, 2.52, bz), alu);
      add(boxGeo(0.03, 0.28, bl - 0.06), L(bx + s * 0.045, 1.15, bz), 0xe6edf5);
    }

    const roofY = isTrainStop ? 3.76 : 3.3;
    add(boxGeo(rw, 0.28, rd), L(0, roofY, cz), white);
    if (isTrainStop) {
      // pitched railway station canopy ridge
      add(boxGeo(rw * 0.56, 0.38, rd - 0.2), L(0, roofY + 0.28, cz), 0x1e293b);
    }
    add(boxGeo(rw - 0.5, 0.07, rd - 0.5), L(0, roofY + (isTrainStop ? 0.49 : 0.165), cz), lc);
    add(boxGeo(0.8, 0.05, rd * 0.62), L(0, roofY + 0.22, cz), 0xdbeafe, 0.35);
    add(boxGeo(0.34, 0.045, rd - 2.4), L(0, roofY - 0.165, cz), 0xfff4cf, 0.85);
    header(s * (rw / 2 + 0.035), roofY, isTrainStop ? -1.8 : -1.2, 4.6, 0.8);

    bench(-s * 0.82, 0.7, 2.6);
    if (isTrainStop) bench(-s * 0.82, -7.8, 3.2);

    const wallX = -s * (isTrainStop ? 1.46 : 1.27);
    const posterX = -s * (isTrainStop ? 1.425 : 1.235);
    add(boxGeo(0.05, 1.64, 1.3), L(wallX, 1.68, -3.85), dark);
    poster('posterRoute', posterX, 1.68, -3.85, 1.18, 1.53);
    add(boxGeo(0.05, 1.64, 1.3), L(wallX, 1.68, 3.85), dark);
    poster('posterBrand', posterX, 1.68, 3.85, 1.18, 1.53);

    // tall station totem (outside the station house for K1, by the concourse for other rail modes)
    const isRail = isRailMode(stop.mode);
    const pylonLx = isTrainStop ? s * TRAIN_HALL.pylonU : -s * 1.15;
    const pylonZ = isTrainStop ? TRAIN_HALL.pylonZ : isRail ? 12.65 : 6.12;
    const pylonH = isMrtStop || isTrainStop ? 3.5 : 2.52;
    add(boxGeo(0.14, pylonH, 0.14), L(pylonLx, 0.12 + pylonH / 2, pylonZ), steel);
    add(boxGeo(0.28, 0.14, 0.28), L(pylonLx, 0.19, pylonZ), steelMid);
    badge(pylonLx, pylonH + 0.44, pylonZ, isMrtStop || isTrainStop ? 0.82 : 0.62);

    if (isMrtStop) {
      // half-height metro platform screen doors along the track edge (leaving door gaps clear)
      const edgeX = s * (pw / 2 - 0.14);
      for (const [z0, z1] of [
        [-6.1, -3.9],
        [-2.2, 2.2],
        [4.0, 6.1],
      ]) {
        const lenS = z1 - z0;
        const midZ = (z0 + z1) / 2;
        add(boxGeo(0.12, 0.42, lenS), L(edgeX, 0.33, midZ), steel);
        parts.glass.add(boxGeo(0.05, 0.72, lenS - 0.12), L(edgeX, 0.9, midZ));
        add(boxGeo(0.09, 0.06, lenS), L(edgeX, 1.28, midZ), lc);
      }
    }

    const trackBadge = isRail ? `${stationTrackCount(stop.name)} JALUR` : '';
    if (isTrainStop) {
      const [sx, sy, sz] = W(pylonLx, pylonH + 1.15, pylonZ);
      parts.signs.push({ text: stop.name.toUpperCase(), bg: '#0f172a', w: 2.4, h: 0.56, x: sx, y: sy, z: sz, rotY: yaw });
      const [tx, ty, tz] = W(pylonLx, pylonH + 1.66, pylonZ);
      parts.signs.push({
        text: trackBadge,
        bg: trackBadge === '4 JALUR' ? '#b45309' : '#334155',
        w: 1.55,
        h: 0.36,
        x: tx,
        y: ty,
        z: tz,
        rotY: yaw,
      });
    } else if (isMrtStop) {
      const [sx, sy, sz] = W(-s * 1.15, pylonH + 1.15, pylonZ);
      parts.signs.push({
        text: stop.lineId === 'm2' ? 'MRT LINGKAR' : 'METRO MRT',
        bg: stop.lineColor,
        w: 2.1,
        h: 0.56,
        x: sx,
        y: sy,
        z: sz,
        rotY: faceYaw,
      });
      const [tx, ty, tz] = W(-s * 1.15, pylonH + 1.64, pylonZ);
      parts.signs.push({
        text: trackBadge,
        bg: trackBadge === '4 JALUR' ? '#b45309' : '#334155',
        w: 1.45,
        h: 0.34,
        x: tx,
        y: ty,
        z: tz,
        rotY: faceYaw,
      });
    } else if (stop.mode === 'lrt') {
      const [sx, sy, sz] = W(-s * 1.15, pylonH + 0.98, pylonZ);
      parts.signs.push({ text: 'STASIUN LRT', bg: '#0d9488', w: 1.9, h: 0.5, x: sx, y: sy, z: sz, rotY: faceYaw });
      const [tx, ty, tz] = W(-s * 1.15, pylonH + 1.44, pylonZ);
      parts.signs.push({
        text: trackBadge,
        bg: trackBadge === '4 JALUR' ? '#b45309' : '#334155',
        w: 1.4,
        h: 0.34,
        x: tx,
        y: ty,
        z: tz,
        rotY: faceYaw,
      });
    }

    if (isRail) {
      // ---- overhead digital departure display board (Papan Jadwal) under the platform canopy ----
      const schedZ = isTrainStop ? 3.8 : 4.55;
      add(boxGeo(1.72, 0.48, 0.12), L(0, roofY - 0.52, schedZ), 0x0f172a);
      add(boxGeo(0.06, 0.32, 0.06), L(-0.62, roofY - 0.22, schedZ), steel);
      add(boxGeo(0.06, 0.32, 0.06), L(0.62, roofY - 0.22, schedZ), steel);
      for (const sy of [0.09, -0.05, -0.16]) {
        add(boxGeo(1.42, 0.055, 0.14), L(0, roofY - 0.52 + sy, schedZ), sy > 0 ? 0xfbbf24 : 0x38bdf8, 1.2);
      }

      if (isTrainStop) {
        // perimeter platform safety railings along back and north/south ends of K1 station
        const railBackX = -s * (pw / 2 - 0.14);
        add(boxGeo(0.08, 0.08, 21.8), L(railBackX, 0.98, -5.5), alu);
        add(boxGeo(0.08, 0.06, 21.8), L(railBackX, 0.55, -5.5), steelMid);
        for (let rz = -16.2; rz <= 5.2; rz += 2.65) {
          add(boxGeo(0.1, 0.92, 0.1), L(railBackX, 0.56, rz), steel);
        }
        add(boxGeo(pw - 0.3, 0.08, 0.08), L(0, 0.98, -16.35), alu);
        add(boxGeo(pw - 0.3, 0.06, 0.08), L(0, 0.55, -16.35), steelMid);

        // ================= K1 station house: entrance -> waiting hall -> fare gates -> platform =================
        const H = TRAIN_HALL;
        const Y = H.floorTop;
        const wallC = H.wallThick;
        const Lu = (u: number, y: number, z: number, ry = 0) => L(s * u, y, z, ry);
        const frontCz = H.frontZ - wallC / 2;
        const frontOuterZ = H.frontZ + 0.03;
        const doorL = H.doorCenterU - H.doorHalf;
        const doorR = H.doorCenterU + H.doorHalf;
        const sideZ0 = H.wallZ0;
        const sideZ1 = frontCz;
        const sideLen = sideZ1 - sideZ0;
        const sideMid = (sideZ0 + sideZ1) / 2;
        const sillY = 1.05;
        const headY = 3.0;
        const wallTop = H.wallTop;
        const cream = 0xe9eef5;
        const lowerWall = 0x475569;

        // floor slab, paid walking concourse (between gates & platform), steps and entrance plaza
        const concMidZ = (H.concourseZ0 + H.wallZ0) * 0.5;
        const concLen = H.wallZ0 - H.concourseZ0 + 0.4;
        // Paid open-air covered walking plaza separating the fare gates from Peron 1 and the JPO skybridge
        add(boxGeo(7.5, 0.08, concLen), Lu(-1.7, 0.04, concMidZ), 0x94a3b8);
        add(boxGeo(7.2, 0.12, concLen - 0.16), Lu(-1.7, 0.075, concMidZ), 0xd9e1ea);
        // subtle tiled walkway stripes & yellow tactile guiding lines leading to Peron 1 and JPO
        add(boxGeo(0.24, 0.02, concLen - 0.3), Lu(H.doorCenterU, 0.142, concMidZ), lc);
        add(boxGeo(4.8, 0.02, 0.22), Lu(-0.9, 0.142, H.concourseZ0 + 1.3), 0xfbbf24);
        add(boxGeo(0.22, 0.02, 2.2), Lu(0.0, 0.142, H.concourseZ0 + 0.3), 0xfbbf24);
        add(boxGeo(0.22, 0.02, 2.2), Lu(-3.1, 0.142, H.concourseZ0 + 0.3), 0x38bdf8);
        // Slim canopy roof over the walking concourse linking the station hall to Peron 1
        add(boxGeo(7.6, 0.2, concLen + 0.4), Lu(-1.7, 3.82, concMidZ), 0xf1f5f9);
        add(boxGeo(7.64, 0.08, concLen + 0.4), Lu(-1.7, 3.94, concMidZ), lc);
        add(boxGeo(0.32, 0.04, concLen - 0.6), Lu(-1.7, 3.7, concMidZ), 0xfff4cf, 0.85);
        for (const cu of [-5.1, 1.7]) {
          add(boxGeo(0.16, 3.7, 0.16), Lu(cu, 1.9, H.concourseZ0 + 0.4), steel);
          add(boxGeo(0.16, 3.7, 0.16), Lu(cu, 1.9, concMidZ + 0.4), steel);
        }
        // Overhead directional wayfinding sign in the paid walking concourse
        const [wx, wy, wz] = W(s * -1.7, 3.3, concMidZ - 0.3);
        parts.signs.push({ text: 'PERON 1  ·  JPO KE PERON 2', bg: '#0f172a', fg: '#fde68a', w: 3.1, h: 0.46, x: wx, y: wy, z: wz, rotY: yaw });
        const [w2x, w2y, w2z] = W(s * -1.7, 3.3, concMidZ - 0.42);
        parts.signs.push({ text: 'KELUAR · GERBANG TIKET', bg: '#1d4ed8', w: 2.9, h: 0.44, x: w2x, y: w2y, z: w2z, rotY: yaw + Math.PI });
        // Low side safety railing along the outer back edge of the walking concourse (leaving JPO access open)
        add(boxGeo(0.08, 0.08, concLen - 2.0), Lu(H.backU, 0.96, concMidZ + 1.0), alu);
        add(boxGeo(0.08, 0.06, concLen - 2.0), Lu(H.backU, 0.54, concMidZ + 1.0), steelMid);

        // Station hall slab, front steps and entrance forecourt plaza
        const hallMidZ = (H.wallZ0 + H.frontZ) * 0.5;
        const hallLen = H.frontZ - H.wallZ0 + 0.55;
        add(boxGeo(7.4, 0.1, hallLen), Lu(-1.7, 0.04, hallMidZ), 0x94a3b8);
        add(boxGeo(7.16, 0.14, hallLen - 0.2), Lu(-1.7, Y - 0.07, hallMidZ), 0xdbe2ea);
        add(boxGeo(8.4, 0.08, 0.5), Lu(-1.95, 0.09, H.frontZ + 2.1), 0xcbd5e1);
        add(boxGeo(8.5, 0.12, 2.3), Lu(-1.95, 0.06, H.frontZ + 1.15), 0xc7cdd5);
        add(boxGeo(8.6, 0.06, 0.66), Lu(-1.95, 0.03, H.frontZ + 2.62), 0xaeb7c2);
        add(boxGeo(8.52, 0.025, 0.16), Lu(-1.95, 0.125, H.frontZ + 2.28), lc);
        add(boxGeo(0.22, 0.025, 2.15), Lu(H.doorCenterU, 0.126, H.frontZ + 1.2), lc);

        // side walls with glazing and wall-colour bands
        const addSideWall = (u: number) => {
          add(boxGeo(wallC, sillY - Y, sideLen), Lu(u, (sillY + Y) / 2, sideMid), cream);
          parts.glass.add(boxGeo(0.07, headY - sillY, sideLen - 0.22), Lu(u, (sillY + headY) / 2, sideMid));
          add(boxGeo(wallC, wallTop - headY, sideLen), Lu(u, (headY + wallTop) / 2, sideMid), cream);
          add(boxGeo(wallC + 0.05, 0.35, sideLen + 0.02), Lu(u, Y + 0.175, sideMid), lowerWall);
          add(boxGeo(wallC + 0.04, 0.1, sideLen + 0.04), Lu(u, sillY, sideMid), alu);
          add(boxGeo(wallC + 0.04, 0.1, sideLen + 0.04), Lu(u, headY, sideMid), alu);
          add(boxGeo(wallC + 0.04, 0.17, sideLen + 0.02), Lu(u, wallTop - 0.1, sideMid), lc);
          const bays = Math.max(2, Math.round(sideLen / 2.3));
          for (let i = 1; i < bays; i++) {
            add(boxGeo(0.12, headY - sillY, 0.1), Lu(u, (sillY + headY) / 2, sideZ0 + (sideLen * i) / bays), steel);
          }
        };
        addSideWall(H.backU);
        addSideWall(H.trackU);

        // front facade, split around a wide open entrance
        const addFrontSeg = (u0: number, u1: number) => {
          const w = Math.abs(u1 - u0);
          const mid = (u0 + u1) / 2;
          add(boxGeo(w, sillY - Y, wallC), Lu(mid, (sillY + Y) / 2, frontCz), cream);
          parts.glass.add(boxGeo(w - 0.2, headY - sillY, 0.07), Lu(mid, (sillY + headY) / 2, frontCz));
          add(boxGeo(w, wallTop - headY, wallC), Lu(mid, (headY + wallTop) / 2, frontCz), cream);
          add(boxGeo(w + 0.02, 0.35, wallC + 0.04), Lu(mid, Y + 0.175, frontCz), lowerWall);
          add(boxGeo(w + 0.02, 0.1, wallC + 0.06), Lu(mid, sillY, frontCz), alu);
          add(boxGeo(w + 0.02, 0.1, wallC + 0.06), Lu(mid, headY, frontCz), alu);
          add(boxGeo(w + 0.02, 0.17, wallC + 0.06), Lu(mid, wallTop - 0.1, frontCz), lc);
          add(boxGeo(0.1, headY - sillY, 0.12), Lu(mid, (sillY + headY) / 2, frontCz), steel);
          // slim vertical battens for facade rhythm
          for (const du of [-w * 0.28, w * 0.28]) {
            add(boxGeo(0.06, sillY - Y - 0.35, 0.05), Lu(mid + du, Y + 0.35 + (sillY - Y - 0.35) / 2, frontCz), steelMid);
          }
        };
        addFrontSeg(H.backU, doorL);
        addFrontSeg(doorR, H.trackU);

        // entrance lintel, pilasters and open glass door leaves
        add(boxGeo(2 * H.doorHalf + 0.32, wallTop - 3.02, wallC), Lu(H.doorCenterU, (wallTop + 3.02) / 2, frontCz), cream);
        add(boxGeo(2 * H.doorHalf + 0.34, 0.14, wallC + 0.06), Lu(H.doorCenterU, 3.02, frontCz), lc);
        add(boxGeo(2 * H.doorHalf + 0.34, 0.17, wallC + 0.06), Lu(H.doorCenterU, wallTop - 0.1, frontCz), lc);
        for (const du of [doorL - 0.06, doorR + 0.06]) {
          add(boxGeo(0.16, 3.06 - Y, wallC + 0.08), Lu(du, (3.06 + Y) / 2, frontCz), steel);
        }
        for (const du of [doorL + 0.3, doorR - 0.3]) {
          parts.glass.add(boxGeo(0.42, 2.4, 0.05), Lu(du, Y + 1.36, frontCz - 0.04));
          for (const fu of [-0.21, 0.21]) add(boxGeo(0.055, 2.54, 0.07), Lu(du + fu, Y + 1.41, frontCz - 0.04), alu);
          add(boxGeo(0.48, 0.06, 0.07), Lu(du, Y + 2.66, frontCz - 0.04), alu);
          add(boxGeo(0.42, 0.06, 0.07), Lu(du, Y + 0.16, frontCz - 0.04), alu);
        }
        for (const cu of [H.backU, H.trackU]) {
          add(boxGeo(0.34, wallTop - Y, 0.38), Lu(cu, (wallTop + Y) / 2, H.frontZ - 0.05), lowerWall);
        }
        // facade clock between the entrance and the track-side corner
        const clockU = 0.78;
        add(cylGeo(0.31, 0.31, 0.07, 20), L(s * clockU, 2.45, frontOuterZ, 0, Math.PI / 2), steel);
        add(cylGeo(0.26, 0.26, 0.035, 20), L(s * clockU, 2.45, frontOuterZ + 0.05, 0, Math.PI / 2), 0xf8fafc);
        add(boxGeo(0.035, 0.16, 0.025), L(s * clockU, 2.5, frontOuterZ + 0.09), 0x0f172a);
        add(boxGeo(0.11, 0.03, 0.025), L(s * clockU + 0.045, 2.45, frontOuterZ + 0.09), 0x0f172a);

        // main roof slabs with a raised glazed lantern ridge
        const roofMinU = H.backU - 0.4;
        const roofMaxU = H.trackU + 0.3;
        const roofY = wallTop + 0.19;
        const roofMidZ = (H.roofZ0 + H.roofZ1) / 2;
        const roofLen = H.roofZ1 - H.roofZ0;
        const roofSeg = (u0: number, u1: number) =>
          add(boxGeo(u1 - u0, 0.28, roofLen), Lu((u0 + u1) / 2, roofY, roofMidZ), 0xf1f5f9);
        const lantU0 = -2.75;
        const lantU1 = -0.65;
        roofSeg(roofMinU, lantU0);
        roofSeg(lantU1, roofMaxU);
        add(boxGeo(lantU1 - lantU0, 0.28, 0.55), Lu((lantU0 + lantU1) / 2, roofY, H.roofZ0 + 0.26), 0xf1f5f9);
        add(boxGeo(lantU1 - lantU0, 0.28, 0.55), Lu((lantU0 + lantU1) / 2, roofY, H.roofZ1 - 0.26), 0xf1f5f9);
        // perimeter fascia in the line colour
        add(boxGeo(roofMaxU - roofMinU, 0.23, 0.16), Lu((roofMinU + roofMaxU) / 2, roofY, H.roofZ1), lc);
        add(boxGeo(roofMaxU - roofMinU, 0.23, 0.16), Lu((roofMinU + roofMaxU) / 2, roofY, H.roofZ0), lc);
        for (const eu of [roofMinU, roofMaxU]) add(boxGeo(0.16, 0.23, roofLen), Lu(eu, roofY, roofMidZ), lc);
        // glazed lantern
        const lantZ0 = H.roofZ0 + 0.52;
        const lantZ1 = H.roofZ1 - 0.52;
        const lantLen = lantZ1 - lantZ0;
        const lantMid = (lantZ0 + lantZ1) / 2;
        for (const lu of [lantU0, lantU1]) {
          parts.glass.add(boxGeo(0.07, 0.55, lantLen), Lu(lu, roofY + 0.42, lantMid));
          add(boxGeo(0.11, 0.08, lantLen + 0.04), Lu(lu, roofY + 0.17, lantMid), lc);
          add(boxGeo(0.11, 0.08, lantLen + 0.04), Lu(lu, roofY + 0.68, lantMid), lc);
          for (let i = 0; i <= 5; i++) {
            add(boxGeo(0.12, 0.58, 0.1), Lu(lu, roofY + 0.42, lantZ0 + (lantLen * i) / 5), steel);
          }
        }
        for (const lz of [lantZ0, lantZ1]) {
          parts.glass.add(boxGeo(lantU1 - lantU0, 0.55, 0.07), Lu((lantU0 + lantU1) / 2, roofY + 0.42, lz));
          add(boxGeo(lantU1 - lantU0, 0.1, 0.11), Lu((lantU0 + lantU1) / 2, roofY + 0.68, lz), lc);
        }
        const capY = roofY + 0.82;
        add(boxGeo(lantU1 - lantU0 + 0.34, 0.18, lantLen + 0.36), Lu((lantU0 + lantU1) / 2, capY, lantMid), 0xf8fafc);
        add(boxGeo(lantU1 - lantU0 - 0.05, 0.06, lantLen + 0.2), Lu((lantU0 + lantU1) / 2, capY + 0.12, lantMid), lc);

        // portico columns supporting the front roof overhang, set wide of the entrance sign
        for (const cu of [H.backU + 0.55, H.trackU - 0.45]) {
          add(boxGeo(0.2, wallTop - Y, 0.2), Lu(cu, (wallTop + Y) / 2, H.frontZ + 1.0), steel);
          add(boxGeo(0.32, 0.14, 0.32), Lu(cu, Y + 0.07, H.frontZ + 1.0), steelMid);
          add(boxGeo(0.28, 0.12, 0.28), Lu(cu, wallTop - 0.08, H.frontZ + 1.0), steel);
        }

        // illuminated ceiling fixtures
        for (const lz of [11.6, 13.9, 16.2, 18.0]) {
          add(boxGeo(1.2, 0.07, 1.55), Lu(-1.7, 4.44, lz), 0xfff3c9, 1.15);
          add(boxGeo(0.9, 0.05, 1.4), Lu(-3.65, 4.44, lz), 0xfff3c9, 0.9);
          add(boxGeo(0.9, 0.05, 1.4), Lu(0.7, 4.44, lz), 0xfff3c9, 0.9);
        }

        // main station name sign over the entrance (faces arriving passengers)
        const [hx, hy, hz] = W(s * H.doorCenterU, 3.78, frontOuterZ);
        parts.art.push({
          kind: 'header',
          w: 4.65,
          h: 0.83,
          x: hx,
          y: hy,
          z: hz,
          rotY: yaw,
          text: stop.name,
          sub: stop.lineCode,
          bg: stop.lineColor,
        });
        // marquee lettering on the entrance canopy fascia
        const [mx, my, mz] = W(s * H.doorCenterU, roofY, H.roofZ1 + 0.1);
        parts.signs.push({ text: 'STASIUN KA', bg: '#db2777', w: 2.35, h: 0.55, x: mx, y: my, z: mz, rotY: yaw });

        // -------------------- fare-gate line: 2 lanes with full partition to the walls --------------------
        const gateZ = H.gateZ;
        const gateMinU = H.backU + wallC / 2;
        const gateMaxU = H.trackU - wallC / 2;
        for (const pu of H.gatePedU) {
          add(boxGeo(0.24, 0.94, 1.24), Lu(pu, Y + 0.47, gateZ), 0xcbd5e1);
          add(boxGeo(0.27, 0.12, 1.28), Lu(pu, 0.2, gateZ), steel);
          add(boxGeo(0.27, 0.08, 1.26), Lu(pu, Y + 0.96, gateZ), 0x1e293b);
          // glowing contactless readers on both approach sides
          add(boxGeo(0.15, 0.035, 0.24), Lu(pu, Y + 1.03, gateZ + 0.42), 0x38bdf8, 1.2);
          add(boxGeo(0.15, 0.035, 0.24), Lu(pu, Y + 1.03, gateZ - 0.42), 0x22c55e, 1.2);
          add(boxGeo(0.1, 0.2, 0.035), Lu(pu, Y + 0.86, gateZ + 0.635), 0x22c55e, 1.5);
          add(boxGeo(0.1, 0.2, 0.035), Lu(pu, Y + 0.86, gateZ - 0.635), 0x38bdf8, 1.2);
        }
        const addPartition = (u0: number, u1: number) => {
          const w = u1 - u0;
          const mid = (u0 + u1) / 2;
          add(boxGeo(w, 0.14, 0.1), Lu(mid, Y + 0.07, gateZ), steelMid);
          add(boxGeo(w, 0.08, 0.1), Lu(mid, 1.13, gateZ), steel);
          parts.glass.add(boxGeo(Math.max(0.05, w - 0.08), 0.82, 0.06), Lu(mid, 0.59, gateZ));
          add(boxGeo(0.09, 1.04, 0.12), Lu(u0 + 0.045, 0.64, gateZ), steel);
          add(boxGeo(0.09, 1.04, 0.12), Lu(u1 - 0.045, 0.64, gateZ), steel);
        };
        addPartition(gateMinU, H.gatePedU[0] - H.gatePedHalfW);
        addPartition(H.gatePedU[2] + H.gatePedHalfW, gateMaxU);

        // overhead gate portal arch + clear TAP KARTU sign
        for (const pu of [gateMinU, gateMaxU]) {
          add(boxGeo(0.1, 1.55, 0.12), Lu(pu, 1.9, gateZ), steel);
        }
        add(boxGeo(gateMaxU - gateMinU, 0.13, 0.16), Lu((gateMinU + gateMaxU) / 2, 2.72, gateZ), steel);
        const [gx, gy, gz] = W(s * ((gateMinU + gateMaxU) / 2), 2.99, gateZ);
        parts.signs.push({ text: 'TAP KARTU', bg: '#0f766e', w: 2.0, h: 0.52, x: gx, y: gy, z: gz, rotY: yaw });
        const [ex, ey, ez] = W(s * ((gateMinU + gateMaxU) / 2), 2.99, gateZ - 0.12);
        parts.signs.push({ text: 'KELUAR · TAP-OUT', bg: '#1d4ed8', w: 2.2, h: 0.5, x: ex, y: ey, z: ez, rotY: yaw + Math.PI });

        // floor guidance from the entrance to the fare lanes
        add(boxGeo(0.22, 0.02, 7.2), Lu(H.doorCenterU, Y + 0.011, 15.1), lc);
        add(boxGeo(3.65, 0.02, 0.22), Lu(-1.7, Y + 0.011, 11.65), lc);
        add(boxGeo(0.16, 0.026, 1.4), Lu(-1.85, Y + 0.014, 12.05), 0xfbbf24);
        add(boxGeo(0.16, 0.026, 1.4), Lu(0.15, Y + 0.014, 12.05), 0xfbbf24);

        // -------------------- ticket hall furnishings --------------------
        // Mesin Tiket KMT against the back wall, screen facing into the hall
        const tkBase = new Mat4().copy(base).multiply(trs(s * H.ticketU, 0, H.ticketZ, s * Math.PI * 0.5));
        const TL = (x: number, y: number, z: number) => new Mat4().copy(tkBase).multiply(trs(x, y, z));
        add(boxGeo(0.76, 1.72, 0.56), TL(0, Y + 0.86, 0), 0x1e293b);
        add(boxGeo(0.8, 0.18, 0.6), TL(0, Y + 1.79, 0), lc);
        add(boxGeo(0.46, 0.48, 0.04), TL(0, Y + 1.3, 0.29), 0x38bdf8, 1.15);
        add(boxGeo(0.18, 0.16, 0.05), TL(0.2, Y + 0.86, 0.29), 0xfbbf24, 0.9);
        add(boxGeo(0.28, 0.08, 0.04), TL(-0.14, Y + 0.82, 0.29), 0x0f172a);
        const [tx, ty, tz] = W(s * H.ticketU, 2.3, H.ticketZ);
        parts.signs.push({ text: 'TIKET', bg: '#0284c7', w: 1.05, h: 0.36, x: tx, y: ty, z: tz, rotY: faceYaw });

        // Loket / ticket counter built into the back wall
        const lkU = H.loketU;
        const lkZ = H.loketZ;
        const lkDepth = 1.1;
        const lkLen = 2.2;
        const lkFrontU = lkU + lkDepth / 2 + 0.02;
        add(boxGeo(lkDepth, 0.98, lkLen), Lu(lkU, Y + 0.49, lkZ), cream);
        add(boxGeo(lkDepth + 0.14, 0.08, lkLen + 0.14), Lu(lkU, Y + 1.0, lkZ), wood);
        parts.glass.add(boxGeo(0.05, 1.1, lkLen - 0.2), Lu(lkFrontU, Y + 1.65, lkZ));
        for (const oz of [-lkLen / 2 + 0.08, -0.42, 0.42, lkLen / 2 - 0.08]) {
          add(boxGeo(0.08, 1.26, 0.08), Lu(lkFrontU, Y + 1.66, lkZ + oz), lc);
        }
        add(boxGeo(0.08, 1.26, lkLen - 0.2), Lu(lkFrontU, Y + 1.64, lkZ), lc);
        add(boxGeo(lkDepth + 0.2, 0.46, lkLen + 0.26), Lu(lkU, Y + 2.38, lkZ), 0xbe185d);
        const [lx, ly, lz] = W(s * (lkFrontU + 0.05), Y + 2.38, lkZ);
        parts.signs.push({ text: 'LOKET TIKET', bg: '#be185d', w: 1.75, h: 0.4, x: lx, y: ly, z: lz, rotY: faceYaw });

        // waiting benches (back wall and track-side wall)
        bench(s * -4.42, 12.4, 2.8);
        bench(s * 1.08, 15.2, 3.0, s);

        // route map poster inside the hall above the back-wall bench
        add(boxGeo(0.05, 1.56, 1.24), Lu(H.backU + wallC / 2 + 0.03, 1.96, 12.2), dark);
        poster('posterRoute', s * (H.backU + wallC / 2 + 0.07), 1.96, 12.2, 1.15, 1.5);

        // indoor departure board and waiting-area sign hanging from the ceiling
        const hbZ = 13.6;
        add(boxGeo(1.85, 0.5, 0.12), Lu(H.doorCenterU, 3.55, hbZ), 0x0f172a);
        for (const sy of [0.12, -0.02, -0.15]) {
          add(boxGeo(1.5, 0.055, 0.14), Lu(H.doorCenterU, 3.55 + sy, hbZ), sy > 0 ? 0xfbbf24 : 0x38bdf8, 1.2);
        }
        for (const du of [-0.66, 0.66]) add(boxGeo(0.06, 0.68, 0.06), Lu(H.doorCenterU + du, 4.14, hbZ), steel);
        const swZ = 15.8;
        add(boxGeo(1.94, 0.46, 0.08), Lu(H.doorCenterU, 3.44, swZ), 0x0f766e);
        const [sx, sy, sz] = W(s * H.doorCenterU, 3.44, swZ + 0.05);
        parts.signs.push({ text: 'RUANG TUNGGU', bg: '#0f766e', w: 1.86, h: 0.42, x: sx, y: sy, z: sz, rotY: yaw });
        for (const du of [-0.72, 0.72]) add(boxGeo(0.06, 0.72, 0.06), Lu(H.doorCenterU + du, 3.95, swZ), steel);
      } else {
        // ---- MRT / LRT ground concourse: separated entrance -> ticket lobby -> fare gates -> walking area ----
        const concourseW = 4.0;
        const concourseCx = -s * 0.5;
        // Paid walking concourse between platform edge (6.4) & fare gates (7.45)
        add(boxGeo(concourseW + 0.16, 0.06, 8.7), L(concourseCx, 0.03, 8.15), 0x9aa3ad);
        add(boxGeo(concourseW, 0.12, 8.5), L(concourseCx, 0.06, 8.15), 0xd4dae2);
        // Distinct tiled zone between platform (4.2..6.7) and fare gates (7.45)
        add(boxGeo(concourseW - 0.12, 0.025, 2.75), L(concourseCx, 0.132, 5.45), 0xe2e8f0);
        add(boxGeo(0.2, 0.025, 2.6), L(s * 0.02, 0.138, 5.45), lc);
        add(boxGeo(concourseW - 0.6, 0.025, 0.18), L(concourseCx, 0.138, 5.9), 0xfbbf24);

        const gateZ = 7.45;
        const pedX = [-s * 1.56, -s * 0.28, s * 1.0];
        for (const px of pedX) {
          add(boxGeo(0.22, 0.96, 1.0), L(px, 0.6, gateZ), 0xcbd5e1);
          add(boxGeo(0.24, 0.12, 1.04), L(px, 0.18, gateZ), steel);
          add(boxGeo(0.24, 0.06, 1.02), L(px, 1.09, gateZ), 0x1e293b);
          add(boxGeo(0.14, 0.03, 0.22), L(px, 1.13, gateZ + 0.32), 0x38bdf8, 1.1);
          add(boxGeo(0.14, 0.03, 0.22), L(px, 1.13, gateZ - 0.32), 0x22c55e, 1.1);
          add(boxGeo(0.1, 0.08, 0.05), L(px, 1.02, gateZ + 0.515), 0x22c55e, 1.4);
        }
        // Full glass barrier screens filling the gaps beside the outer pedestals
        parts.glass.add(boxGeo(0.71, 0.86, 0.06), L(-s * 2.045, 0.58, gateZ));
        add(boxGeo(0.75, 0.07, 0.1), L(-s * 2.045, 1.08, gateZ), steel);
        add(boxGeo(0.08, 0.98, 0.1), L(-s * 2.42, 0.6, gateZ), steel);
        parts.glass.add(boxGeo(0.29, 0.86, 0.06), L(s * 1.275, 0.58, gateZ));
        add(boxGeo(0.33, 0.07, 0.1), L(s * 1.275, 1.08, gateZ), steel);
        add(boxGeo(0.08, 0.98, 0.1), L(s * 1.44, 0.6, gateZ), steel);
        // Overhead gate portal arch + clear TAP KARTU / KELUAR signs
        add(boxGeo(0.09, 1.62, 0.1), L(-s * 2.42, 1.88, gateZ), steel);
        add(boxGeo(0.09, 1.62, 0.1), L(s * 1.44, 1.88, gateZ), steel);
        add(boxGeo(3.96, 0.14, 0.16), L(-s * 0.49, 2.68, gateZ), steel);
        const [gx, gy, gz] = W(-s * 0.28, 2.94, gateZ + 0.04);
        parts.signs.push({ text: 'TAP KARTU', bg: '#0f766e', w: 1.75, h: 0.44, x: gx, y: gy, z: gz, rotY: yaw });
        const [gex, gey, gez] = W(-s * 0.13, 2.94, gateZ - 0.08);
        parts.signs.push({ text: 'PERON · KELUAR', bg: '#1d4ed8', w: 1.85, h: 0.42, x: gex, y: gey, z: gez, rotY: yaw + Math.PI });

        // Overhead entrance pavilion roof covering ticket lobby (lz = 7.45..12.15)
        const pavMidZ = 9.8;
        const pavLen = 4.9;
        add(boxGeo(concourseW + 0.25, 0.22, pavLen), L(concourseCx, 3.22, pavMidZ), white);
        add(boxGeo(concourseW + 0.29, 0.08, pavLen + 0.04), L(concourseCx, 3.36, pavMidZ), lc);
        add(boxGeo(0.32, 0.04, pavLen - 0.8), L(concourseCx, 3.09, pavMidZ), 0xfff4cf, 0.85);
        // Side glazed walls & front entrance portal columns framing the ticket lobby
        for (const sideU of [-s * 2.42, s * 1.44]) {
          add(boxGeo(0.1, 3.1, 0.1), L(sideU, 1.65, 12.1), steel);
          parts.glass.add(boxGeo(0.06, 2.1, 4.35), L(sideU, 1.85, pavMidZ));
          add(boxGeo(0.12, 0.55, 4.45), L(sideU, 0.42, pavMidZ), 0x475569);
        }
        // Main entrance header facing approaching street passengers
        const [ex, ey, ez] = W(concourseCx, 3.0, 12.22);
        parts.signs.push({
          text: stop.mode === 'lrt' ? `MASUK LRT · ${stop.name.toUpperCase()}` : `MASUK MRT · ${stop.name.toUpperCase()}`,
          bg: stop.lineColor,
          w: 3.6,
          h: 0.48,
          x: ex,
          y: ey,
          z: ez,
          rotY: yaw,
        });
        // Floor path guiding from entrance into fare gates
        add(boxGeo(0.2, 0.025, 3.85), L(s * 0.02, 0.132, 10.1), lc);

        const tkX = -s * 0.88;
        const tkZ = 9.85;
        add(boxGeo(0.76, 1.82, 0.56), L(tkX, 1.03, tkZ), 0x1e293b);
        add(boxGeo(0.78, 0.22, 0.58), L(tkX, 1.86, tkZ), lc);
        add(boxGeo(0.46, 0.48, 0.04), L(tkX, 1.38, tkZ + 0.28), 0x38bdf8, 1.15);
        add(boxGeo(0.18, 0.16, 0.05), L(tkX + s * 0.2, 0.95, tkZ + 0.28), 0xfbbf24, 0.9);
        add(boxGeo(0.28, 0.08, 0.04), L(tkX - s * 0.14, 0.92, tkZ + 0.28), 0x0f172a);
        const [tx, ty, tz] = W(tkX, 2.24, tkZ);
        parts.signs.push({ text: 'TIKET', bg: '#0284c7', w: 1.05, h: 0.36, x: tx, y: ty, z: tz, rotY: yaw });

        // Waiting bench in the ticket lobby across from the kiosk
        bench(s * 0.96, 10.2, 2.0, s);
      }
    }

    add(cylGeo(0.24, 0.21, 0.62, 10), L(-s * 1.02, 0.43, -5.95), steel);
    add(cylGeo(0.26, 0.26, 0.06, 10), L(-s * 1.02, 0.77, -5.95), steelMid);
  } else {
    // ---- curbside stop: 6 m shelter for buses and trams ----
    const rw = 2.3;
    const rd = 4.64;
    const rx = -s * 0.15;
    const edgeX = rx + s * (rw / 2);
    for (const pz of [-2.05, 2.05]) {
      add(boxGeo(0.12, 2.46, 0.12), L(-s * 0.98, 1.33, pz), steel);
      add(boxGeo(0.22, 0.12, 0.22), L(-s * 0.98, 0.18, pz), steelMid);
    }
    add(boxGeo(0.14, 0.18, 4.2), L(-s * 0.98, 2.43, 0), steel);

    parts.glass.add(boxGeo(0.05, 1.5, 3.7), L(-s * 0.97, 1.56, 0));
    add(boxGeo(0.08, 0.07, 3.82), L(-s * 0.97, 0.78, 0), alu);
    add(boxGeo(0.08, 0.07, 3.82), L(-s * 0.97, 2.35, 0), alu);
    add(boxGeo(0.03, 0.26, 3.6), L(-s * 0.925, 1.06, 0), 0xe6edf5);

    add(boxGeo(rw, 0.24, rd), L(rx, 2.64, 0), white);
    add(boxGeo(rw - 0.4, 0.07, rd - 0.4), L(rx, 2.79, 0), lc);
    add(boxGeo(0.6, 0.04, 2.9), L(rx, 2.835, 0), 0xdbeafe, 0.3);
    add(boxGeo(0.3, 0.04, 3.6), L(rx, 2.5, 0), 0xfff4cf, 0.8);
    header(edgeX + s * 0.035, 2.64, -0.3, 3.4, 0.597);

    bench(-s * 0.58, 0, 2.3);

    add(boxGeo(0.05, 1.31, 1.07), L(-s * 0.915, 1.6, 1.42), dark);
    poster('posterBrand', -s * 0.885, 1.6, 1.42, 0.95, 1.232);

    add(boxGeo(0.1, 2.3, 0.1), L(-s * 1.0, 1.27, 2.82), steel);
    add(boxGeo(0.2, 0.12, 0.2), L(-s * 1.0, 0.18, 2.82), steelMid);
    badge(-s * 1.0, 2.68, 2.82, 0.56);

    add(cylGeo(0.22, 0.19, 0.58, 10), L(-s * 0.95, 0.41, -2.55), steel);
    add(cylGeo(0.24, 0.24, 0.05, 10), L(-s * 0.95, 0.725, -2.55), steelMid);
  }
  return parts;
}

export function stationColliders(stops: readonly StopInfo[]): { boxes: ColliderDef[]; circles: CircleCollider[] } {
  const boxes: ColliderDef[] = [];
  const circles: CircleCollider[] = [];

  for (const stop of stops) {
    const { yaw, sideSign: s } = stopFrame(stop);
    const dz = stopDz(stop);
    const shiftLx = streetHouseLx(stop);
    const at = (lx: number, lz: number) => stopLocal(stop, shiftLx + lx, dz + lz);
    const addBox = (lx: number, lz: number, hw: number, hd: number) => {
      const p = at(lx, lz);
      boxes.push({ x: p.x, z: p.z, hw, hd, rot: yaw });
    };
    const addCircle = (lx: number, lz: number, r: number) => {
      const p = at(lx, lz);
      circles.push({ x: p.x, z: p.z, r });
    };

    const isTrain = stop.mode === 'train';
    const isMrt = stop.mode === 'mrt';
    const pw = isTrain ? 3.5 : stop.canopy ? 3.0 : 2.7;

    if (stop.canopy) {
      // rear glass windscreen & poster wall
      addBox(-s * (isTrain ? 1.52 : 1.32), 0, 0.14, isTrain ? 5.8 : 5.75);
      // platform bench(es)
      addBox(-s * 0.82, 0.7, 0.26, 1.3);
      if (isTrain) {
        addBox(-s * 0.82, -7.8, 0.26, 1.6);
        for (const pz of [-13.2, -8.2]) addCircle(-s * 1.52, pz, 0.16);
      }
      // station totem & trash bin
      if (isTrain) {
        addCircle(s * TRAIN_HALL.pylonU, TRAIN_HALL.pylonZ, 0.16);
      } else {
        const pylonZ = isRailMode(stop.mode) ? 12.65 : 6.12;
        addCircle(-s * 1.15, pylonZ, 0.15);
      }
      addCircle(-s * 1.02, -5.95, 0.25);

      if (isMrt) {
        const edgeX = s * (pw / 2 - 0.14);
        for (const [z0, z1] of [
          [-6.1, -3.9],
          [-2.2, 2.2],
          [4.0, 6.1],
        ]) {
          addBox(edgeX, (z0 + z1) / 2, 0.08, (z1 - z0) / 2);
        }
      }

      if (isTrain) {
        const H = TRAIN_HALL;
        const wallC = H.wallThick;
        const sideZ0 = H.wallZ0;
        const sideZ1 = H.frontZ - wallC / 2;
        const sideMid = (sideZ0 + sideZ1) / 2;
        const sideHalf = (sideZ1 - sideZ0) / 2;
        const frontCz = H.frontZ - wallC / 2;
        const doorL = H.doorCenterU - H.doorHalf;
        const doorR = H.doorCenterU + H.doorHalf;

        // station house walls (back, track-side, and front facade with an open entrance bay)
        addBox(s * H.backU, sideMid, wallC / 2, sideHalf);
        addBox(s * H.trackU, sideMid, wallC / 2, sideHalf);
        addBox(s * ((H.backU + doorL) / 2), frontCz, (doorL - H.backU) / 2, wallC / 2);
        addBox(s * ((doorR + H.trackU) / 2), frontCz, (H.trackU - doorR) / 2, wallC / 2);
        // entrance portico columns
        for (const cu of [H.backU + 0.55, H.trackU - 0.45]) addCircle(s * cu, H.frontZ + 1.0, 0.13);
        // walking concourse canopy columns
        for (const cu of [-5.1, 1.7]) {
          addCircle(s * cu, H.concourseZ0 + 0.4, 0.12);
          addCircle(s * cu, (H.concourseZ0 + H.wallZ0) * 0.5 + 0.4, 0.12);
        }

        // fare-gate line: pedestals plus full glass partitions to both walls (no bypass)
        const gateMinU = H.backU + wallC / 2;
        const gateMaxU = H.trackU - wallC / 2;
        const leftEdge = H.gatePedU[0] - H.gatePedHalfW;
        const rightEdge = H.gatePedU[2] + H.gatePedHalfW;
        addBox(s * ((gateMinU + leftEdge) / 2), H.gateZ, (leftEdge - gateMinU) / 2, 0.09);
        addBox(s * ((rightEdge + gateMaxU) / 2), H.gateZ, (gateMaxU - rightEdge) / 2, 0.09);
        for (const pu of H.gatePedU) addBox(s * pu, H.gateZ, 0.115, 0.62);

        // Mesin Tiket KMT (rotated against the back wall)
        addBox(s * H.ticketU, H.ticketZ, 0.32, 0.42);
        // Loket ticket counter built into the back wall
        addBox(s * H.loketU, H.loketZ, 0.6, 1.16);
        // hall waiting benches
        addBox(s * -4.42, 12.4, 0.26, 1.4);
        addBox(s * 1.08, 15.2, 0.26, 1.5);

        // K1 perimeter safety railings
        addBox(-s * (pw / 2 - 0.14), -5.5, 0.08, 10.9);
        addBox(0, -16.35, (pw - 0.3) / 2, 0.08);
      } else if (isRailMode(stop.mode)) {
        // 3 turnstile fare-gate pedestals at the separated gate line (lz = 7.45), 1.06 m clear lanes
        for (const px of [-s * 1.56, -s * 0.28, s * 1.0]) {
          addBox(px, 7.45, 0.11, 0.5);
        }
        // side screens beside the outer pedestals + side lobby glass walls
        addBox(-s * 2.045, 7.45, 0.375, 0.06);
        addBox(s * 1.275, 7.45, 0.165, 0.06);
        addBox(-s * 2.42, 9.8, 0.08, 2.25);
        addBox(s * 1.44, 9.8, 0.08, 2.25);
        // Mesin Tiket KMT vending kiosk & lobby bench
        addBox(-s * 0.88, 9.85, 0.39, 0.29);
        addBox(s * 0.96, 10.2, 0.26, 1.0);
      }
    } else {
      // curbside bus / angkot / tram shelter back windscreen, bench, totem, and bin
      addBox(-s * 0.98, 0, 0.12, 2.12);
      addBox(-s * 0.58, 0, 0.26, 1.15);
      addCircle(-s * 1.0, 2.82, 0.12);
      addCircle(-s * 0.95, -2.55, 0.23);
    }
  }

  return { boxes, circles };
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
