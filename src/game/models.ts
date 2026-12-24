import { Mat4, Mesh, Transform, type Texture } from 'ogl';
import {
  TRACK_HALF_GAUGE,
  stationHasFourTracks,
  stationTrackCount,
  stopDestination,
  stopDirLabel,
  stopDirWithPlatform,
  stopVehicleDestination,
  vehicleWheelZ,
  type LineDef,
  type LineMode,
  type StopInfo,
} from './transit';
import type { CircleCollider, ColliderDef, DockDef, WarungDef } from './layout';
import type { PlaceDef } from './places';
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
  setFade,
  solid,
  trs,
  tubeGeo,
  xformGeo,
  type Gfx,
  type GL,
  type RawGeo,
} from './render';
import { VIEW } from './worldMeta';
import { addBikeGeos } from './characters';

export const RIDE_FLOOR_Y = 0.86;

function quadRaw(
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
): RawGeo {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  return {
    pos: [...a, ...b, ...c, ...d],
    nor: [nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz],
    uv: [0, 0, 1, 0, 1, 1, 0, 1],
    idx: [0, 1, 2, 0, 2, 3],
  };
}

/** Extrudes a counter-clockwise XY profile along Z from z0 to z1 with flat outward normals. */
function extrudeZ(profile: readonly (readonly [number, number])[], z0: number, z1: number): RawGeo {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
  ) => {
    const base = pos.length / 3;
    const q = quadRaw(a, b, c, d);
    for (let i = 0; i < 12; i++) pos.push(q.pos[i]);
    for (let i = 0; i < 12; i++) nor.push(q.nor[i]);
    for (let i = 0; i < 8; i++) uv.push(q.uv[i]);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const n = profile.length;
  for (let i = 0; i < n; i++) {
    const p = profile[i];
    const q = profile[(i + 1) % n];
    pushQuad([p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1]);
  }
  for (let i = 1; i < n - 1; i++) {
    const p0 = profile[0];
    const pi = profile[i];
    const pj = profile[i + 1];
    const fBase = pos.length / 3;
    for (const [x, y] of [p0, pi, pj]) {
      pos.push(x, y, z1);
      nor.push(0, 0, 1);
      uv.push(0, 0);
    }
    idx.push(fBase, fBase + 1, fBase + 2);
    const bBase = pos.length / 3;
    for (const [x, y] of [p0, pj, pi]) {
      pos.push(x, y, z0);
      nor.push(0, 0, -1);
      uv.push(0, 0);
    }
    idx.push(bBase, bBase + 1, bBase + 2);
  }
  return { pos, nor, uv, idx };
}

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
      // the texture owns a flipped pixel copy for upload; zero and drop the canvas backing store
      if (this.canvas) {
        this.canvas.width = 0;
        this.canvas.height = 0;
      }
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
  private canvas: HTMLCanvasElement | null;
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
    if (!this.tex) {
      this.tex = canvasTexture(this.gl, this.canvas!);
      if (this.canvas) {
        this.canvas.width = 0;
        this.canvas.height = 0;
      }
      this.canvas = null;
    }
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
      return [
        { z: len * 0.28, w: 1.55 },
        { z: 0, w: 1.55 },
        { z: -len * 0.28, w: 1.55 },
      ];
    case 'train':
      return [
        { z: len / 4, w: 1.65 },
        { z: -len / 4, w: 1.65 },
      ];
    case 'lrt':
      return [
        { z: len / 4, w: 1.4 },
        { z: -len / 4, w: 1.4 },
      ];
    case 'tram':
      return [
        { z: len / 2 - 1.15, w: 1.25 },
        { z: -(len / 2 - 1.15), w: 1.25 },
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
  /** Car-local yaw the seated passenger faces (0 = forward +Z, ±PI/2 = inward across aisle). */
  rotY?: number;
  /** Priority / elderly / accessible seat marker. */
  priority?: boolean;
  /** Floor offset above RIDE_FLOOR_Y (e.g. raised rear bus deck). */
  dy?: number;
}

/**
 * Seat centres (car-local) shared by the interior seat meshes and the player's seated pose.
 * Each transit mode uses its own authentic seating layout and clears door openings.
 */
export function vehicleSeatRows(mode: LineMode, len: number, w: number): VehicleSeat[] {
  const doors = vehicleDoors(mode, len);
  const clearOfDoor = (z: number, pad = 0.56) => doors.some((d) => Math.abs(z - d.z) < d.w / 2 + pad);
  const sideX = w / 2 - 0.36;
  const rows: VehicleSeat[] = [];

  if (mode === 'angkot') {
    // Two facing longitudinal benches along the left & right walls, clear of the open side door (+X, z=0.7)
    const benchX = w / 2 - 0.34;
    for (const z of [-2.35, -1.55, -0.75]) {
      rows.push({ x: -benchX, z, rotY: Math.PI / 2 });
      rows.push({ x: benchX, z, rotY: -Math.PI / 2 });
    }
    // Single seat on left wall opposite the open door
    rows.push({ x: -benchX, z: 0.25, rotY: Math.PI / 2 });
    // Rear short bench spot facing forward? Keep aisle open & unobstructed out the back
    return rows;
  }

  if (mode === 'mrt' || mode === 'lrt') {
    // Longitudinal metro benches facing inward along both walls between doors
    const benchX = w / 2 - 0.35;
    const start = -len / 2 + 1.15;
    const end = len / 2 - 1.15;
    const step = 0.72;
    let idx = 0;
    for (let z = start; z <= end + 0.01; z += step) {
      if (clearOfDoor(z, 0.52)) continue;
      // Reserve front-left bay beside first door for wheelchair space on MRT/LRT
      const inWheelchairBay = z > len * 0.28 - 1.8 && z < len * 0.28 - 0.8;
      const priority = z > end - 1.4 || z < start + 1.4;
      if (!inWheelchairBay) rows.push({ x: -benchX, z, rotY: Math.PI / 2, priority });
      rows.push({ x: benchX, z, rotY: -Math.PI / 2, priority });
      idx++;
    }
    void idx;
    return rows;
  }

  if (mode === 'train') {
    // Commuter train: longitudinal benches near doors + paired transverse seats in the mid bay
    const start = -len / 2 + 1.25;
    const end = len / 2 - 1.25;
    for (let z = start; z <= end + 0.01; z += 0.9) {
      if (clearOfDoor(z, 0.52)) continue;
      const isCenter = Math.abs(z) < len * 0.16;
      const priority = z > end - 1.5;
      if (isCenter) {
        // Paired transverse seats leaving a wide centre aisle
        for (const sx of [-1, 1]) {
          rows.push({ x: sx * (w / 2 - 0.42), z, rotY: 0, priority: false });
          rows.push({ x: sx * (w / 2 - 0.9), z, rotY: 0, priority: false });
        }
      } else {
        rows.push({ x: -sideX, z, rotY: Math.PI / 2, priority });
        rows.push({ x: sideX, z, rotY: -Math.PI / 2, priority });
      }
    }
    return rows;
  }

  if (mode === 'bus') {
    // City bus: forward-facing side seats + raised rear seating deck + priority bay near front
    const start = -len / 2 + 1.1;
    const end = len / 2 - 2.0;
    for (let z = start; z <= end + 0.01; z += 1.05) {
      if (clearOfDoor(z, 0.52)) continue;
      const raised = z < -len * 0.24;
      const dy = raised ? 0.24 : 0;
      const priority = z > 1.2 && z < 3.0;
      // Leave small wheelchair bay on -X opposite rear door
      if (!raised && Math.abs(z + 1.5) < 1.15) {
        rows.push({ x: sideX, z, rotY: 0, priority: true, dy: 0 });
        continue;
      }
      rows.push({ x: -sideX, z, rotY: 0, priority, dy });
      rows.push({ x: sideX, z, rotY: 0, priority, dy });
    }
    return rows;
  }

  // Tram: low-floor, generous open standing area around doors, sleek side seats
  const start = -len / 2 + 1.4;
  const end = len / 2 - 1.4;
  for (let z = start; z <= end + 0.01; z += 1.6) {
    if (clearOfDoor(z, 0.65)) continue;
    // Open standing bay in the middle of the tram
    if (Math.abs(z) < 1.2) continue;
    const priority = z > end - 2.0;
    rows.push({ x: -sideX, z, rotY: 0, priority });
    rows.push({ x: sideX, z, rotY: 0, priority });
  }
  return rows;
}

/** The seat the player rides in on the lead car (always on the +X side, near the middle). */
export function playerVehicleSeat(mode: LineMode, len: number, w: number): VehicleSeat {
  const rows = vehicleSeatRows(mode, len, w).filter((s) => s.x >= 0);
  if (!rows.length) return { x: 0, z: 0 };
  const targetZ = mode === 'angkot' ? -0.75 : 1.35;
  return rows.reduce((best, s) => (Math.abs(s.z - targetZ) < Math.abs(best.z - targetZ) ? s : best), rows[0]);
}

/** Stop-frame z (nose-relative, negative = behind the nose) of the closest door to the platform. */
export function frontDoorS(mode: LineMode, len: number): number {
  let maxZ = -Infinity;
  for (const d of vehicleDoors(mode, len)) maxZ = Math.max(maxZ, d.z);
  return -(len / 2 - maxZ);
}

const vehicleSignTextures = new WeakMap<Gfx, Map<string, Texture>>();

function vehicleWindow(mode: LineMode, h: number): { bottom: number; top: number } {
  switch (mode) {
    case 'tram':
      return { bottom: 0.78, top: h - 0.4 };
    case 'angkot':
      return { bottom: 1.04, top: h - 0.52 };
    case 'bus':
      return { bottom: 1.18, top: h - 0.48 };
    case 'lrt':
      return { bottom: 1.08, top: h - 0.52 };
    case 'mrt':
      return { bottom: 1.12, top: h - 0.54 };
    default:
      return { bottom: 1.16, top: h - 0.55 };
  }
}

function vehicleSignMetrics(line: LineDef) {
  const { top } = vehicleWindow(line.mode, line.carH);
  const band = line.carH - top;
  return {
    bandY: top + band * 0.52,
    signH: Math.min(0.36, band * 0.72),
    frontW: Math.min(1.86, line.carW - 0.36),
    sideW: Math.min(2.75, line.carLen * (line.mode === 'tram' ? 0.42 : 0.3)),
  };
}

function vehicleSignTexture(gfx: Gfx, line: LineDef, dest: string): Texture {
  const gl = gfx.gl;
  const W = 512;
  const H = 192;
  let cache = vehicleSignTextures.get(gfx);
  if (!cache) {
    cache = new Map();
    vehicleSignTextures.set(gfx, cache);
  }
  const key = `${line.id}|${dest}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const label = `${line.code} → ${dest}`;
  // top strip: front destination LED
  ctx.fillStyle = '#0a0d12';
  ctx.fillRect(0, 0, W, 96);
  ctx.fillStyle = '#ffb42e';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFittedFont(ctx, label, 800, 54, W - 44, FONT);
  ctx.fillText(label, W / 2, 50);
  // bottom strip: side direction plate
  ctx.fillStyle = line.color;
  ctx.fillRect(0, 96, W, 96);
  ctx.fillStyle = '#ffffff';
  setFittedFont(ctx, label, 800, 48, W - 44, FONT);
  ctx.fillText(label, W / 2, 146);
  const tex = canvasTexture(gl, canvas);
  canvas.width = 0;
  canvas.height = 0;
  cache.set(key, tex);
  return tex;
}

function buildVehicleSigns(gfx: Gfx, line: LineDef, initialDest: string): { mesh: Mesh; setDest: (dest: string) => void } {
  const gl = gfx.gl;
  const w = line.carW;
  const len = line.carLen;
  const { bandY, signH, frontW, sideW } = vehicleSignMetrics(line);
  const W = 512;
  const H = 192;
  let curDest = initialDest;
  let tex = vehicleSignTexture(gfx, line, curDest);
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
  gb.add(quad(frontW, signH, 0), trs(0, bandY, len / 2 + 0.066));
  const sideZ = line.mode === 'tram' ? 0 : Math.min(2.2, len / 2 - 1.45);
  gb.add(quad(sideW, signH, 1), trs(w / 2 + 0.035, bandY, sideZ, Math.PI / 2));
  gb.add(quad(sideW, signH, 1), trs(-(w / 2 + 0.035), bandY, sideZ, -Math.PI / 2));
  const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build(), { uv: true, tint: false }), program: gfx.unlitTex, frustumCulled: true });
  mesh.onBeforeRender(() => {
    gfx.unlitTex.uniforms.uTex.value = tex;
    gfx.unlitTex.uniforms.uFade.value = LED_FADE;
  });
  const setDest = (dest: string) => {
    if (dest === curDest) return;
    curDest = dest;
    tex = vehicleSignTexture(gfx, line, dest);
  };
  return { mesh, setDest };
}

export interface VehicleCarRig {
  group: Transform;
  glass: Transform;
  doorsClosed: Mesh;
  doorsOpen: Mesh;
  ridersDay: Mesh;
  ridersPeak: Mesh;
  head: Mesh | null;
  brake: Mesh | null;
}

export interface VehicleRig {
  root: Transform;
  cars: VehicleCarRig[];
  setDest: (dest: string) => void;
}

const LED_FADE = [VIEW.signFadeStart, VIEW.signFar];
const VEHICLE_FADE = [VIEW.vehicleFadeStart, VIEW.vehicleFadeEnd];

export function buildVehicle(gfx: Gfx, line: LineDef): VehicleRig {
  const root = new Transform();
  const w = line.carW;
  const len = line.carLen;
  const h = line.carH;
  const lc = line.colorHex;
  const isTrain = line.mode === 'train';
  const isMrt = line.mode === 'mrt';
  const isLrt = line.mode === 'lrt';
  const isTram = line.mode === 'tram';
  const isBus = line.mode === 'bus';
  const isAngkot = line.mode === 'angkot';
  const rail = isMrt || isLrt || isTrain || isTram;
  const doors = vehicleDoors(line.mode, len);
  const wheelZ = vehicleWheelZ(line.mode, len);
  const seatRows = vehicleSeatRows(line.mode, len, w);

  const { bottom: winBottom, top: winTop } = vehicleWindow(line.mode, h);
  const winH = winTop - winBottom;
  const winMid = (winTop + winBottom) / 2;
  const signM = vehicleSignMetrics(line);

  const at = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) => trs(x, y, z, ry, 1, rx, rz);

  const cars: VehicleCarRig[] = [];
  let setDest: (dest: string) => void = () => {};
  for (let k = 0; k < line.cars; k++) {
    const carGroup = new Transform();
    const solidB = new GeoBuilder();
    const glass = new GeoBuilder();
    const doorClosedB = new GeoBuilder();
    const doorOpenB = new GeoBuilder();
    const ridersDayB = new GeoBuilder();
    const ridersPeakB = new GeoBuilder();
    const headB = new GeoBuilder();
    const brakeB = new GeoBuilder();

    const addPantograph = (zc: number, topY: number) => {
      solidB.add(boxGeo(0.9, 0.06, 0.5), trs(0, topY + 0.02, zc), 0x3b4350);
      for (const sx of [-1, 1]) solidB.add(cylGeo(0.07, 0.09, 0.12, 6), trs(sx * 0.3, topY + 0.1, zc), 0x9aa4b2);
      solidB.add(tubeGeo([0, topY + 0.14, zc - 0.85], [0, topY + 0.78, zc + 0.1], 0.028, 5), undefined, 0x475569);
      solidB.add(tubeGeo([0, topY + 0.14, zc + 0.85], [0, topY + 0.78, zc - 0.1], 0.028, 5), undefined, 0x475569);
      solidB.add(tubeGeo([0, topY + 0.78, zc - 0.1], [0, topY + 0.62, zc + 0.15], 0.024, 5), undefined, 0x475569);
      solidB.add(boxGeo(1.45, 0.045, 0.14), trs(0, topY + 0.82, zc + 0.02), 0x334155);
    };

    // underframe, line-coloured lower hull, mode-specific interior floor
    solidB.add(boxGeo(w - 0.08, 0.36, len - 0.3), at(0, 0.3, 0), 0x20252c);
    solidB.add(boxGeo(w, 0.4, len - 0.02), at(0, 0.64, 0), isTrain ? 0x1e293b : lc);
    const floorCol = isAngkot
      ? 0x6b5b4b
      : isMrt
        ? 0x516072
        : isLrt
          ? 0x5c6670
          : isTrain
            ? 0x5e6268
            : isTram
              ? 0x6e7885
              : 0x3f4752;
    const aisleCol = isAngkot ? 0x4b3f35 : isTram ? 0x8792a0 : isBus ? 0x525b66 : 0x64748b;
    const fy = RIDE_FLOOR_Y;
    solidB.add(boxGeo(w - 0.24, 0.05, len - 0.26), at(0, fy, 0), floorCol);
    // distinct non-slip aisle runner down the centre
    solidB.add(boxGeo(Math.min(0.95, w * 0.42), 0.015, len - 0.9), at(0, fy + 0.032, 0), aisleCol);
    // bright yellow/accent door threshold strips inside every doorway
    for (const d of doors) {
      const matCol = isTram ? 0x2563eb : isBus ? 0xf59e0b : 0xfacc15;
      for (const sx of isAngkot ? [1] : [-1, 1]) {
        solidB.add(boxGeo(0.26, 0.018, d.w - 0.06), at(sx * (w / 2 - 0.28), fy + 0.034, d.z), matCol);
      }
    }

    // raised rear deck for city buses
    if (isBus) {
      const rearDeckLen = len * 0.28;
      const rearDeckZ = -len / 2 + rearDeckLen / 2 + 0.14;
      solidB.add(boxGeo(w - 0.26, 0.24, rearDeckLen), at(0, fy + 0.12, rearDeckZ), 0x475569);
      solidB.add(boxGeo(w - 0.28, 0.03, 0.12), at(0, fy + 0.245, rearDeckZ + rearDeckLen / 2 - 0.06), 0xfacc15);
      // step riser leading up to rear deck
      solidB.add(boxGeo(Math.min(0.95, w * 0.44), 0.12, 0.28), at(0, fy + 0.06, rearDeckZ + rearDeckLen / 2 + 0.14), 0x64748b);
      solidB.add(boxGeo(Math.min(0.95, w * 0.44), 0.025, 0.06), at(0, fy + 0.125, rearDeckZ + rearDeckLen / 2 + 0.25), 0xfacc15);
    }

    // interior seats aligned with vehicleSeatRows (supporting longitudinal benches, transverse seats, priority & raised deck)
    const seatFabric = isAngkot
      ? 0x8b452e
      : isMrt
        ? 0x2f5f9e
        : isLrt
          ? 0x1e6f73
          : isTrain
            ? 0x4b5563
            : isTram
              ? 0x3b6078
              : 0x334e6f;
    const seatBack = isAngkot ? 0x6e3522 : isMrt ? 0x1e40af : isLrt ? 0x115e59 : isTram ? 0x2c485c : 0x243447;
    const priorityFabric = 0xd97706;
    const priorityBack = 0xb45309;
    const seatFrame = isAngkot ? 0x4a3b30 : 0x64748b;
    for (const st of seatRows) {
      const sy = fy + (st.dy ?? 0);
      const ry = st.rotY ?? 0;
      const fab = st.priority ? priorityFabric : seatFabric;
      const bak = st.priority ? priorityBack : seatBack;
      const sw = ry !== 0 ? 0.62 : 0.44;
      const sd = ry !== 0 ? 0.44 : 0.42;
      const S = (lx: number, ly: number, lz: number) => {
        const c = Math.cos(ry);
        const s = Math.sin(ry);
        return at(st.x + lx * c + lz * s, sy + ly, st.z - lx * s + lz * c, ry);
      };
      // cushion, subtle front lip, backrest, headrest (transverse only), accent trim, pedestal
      solidB.add(boxGeo(sw, 0.11, sd), S(0, 0.41, 0), fab);
      solidB.add(boxGeo(sw + 0.01, 0.025, sd + 0.01), S(0, 0.47, 0), st.priority ? 0xfcd34d : 0x94a3b8);
      solidB.add(boxGeo(sw, ry !== 0 ? 0.44 : 0.56, 0.09), S(0, ry !== 0 ? 0.66 : 0.72, -sd * 0.44), bak);
      if (ry === 0) {
        solidB.add(boxGeo(0.32, 0.14, 0.08), S(0, 1.04, -sd * 0.44), fab);
      }
      solidB.add(boxGeo(sw * 0.78, 0.025, 0.016), S(0, 0.76, -sd * 0.44 + 0.052), st.priority ? 0xfde047 : lc);
      solidB.add(boxGeo(sw * 0.24, 0.36, 0.26), S(0, 0.18, -0.02), seatFrame);
    }

    // per-mode interior fittings: poles, overhead rails, straps, route maps, next-stop LED, wheelchair bay, driver cab
    const railCol = isBus ? 0xfbbf24 : isTram ? 0xe2e8f0 : 0xcbd5e1;
    const strapCol = isBus ? 0xf59e0b : isMrt ? 0x38bdf8 : isLrt ? 0x2dd4bf : isTram ? 0xfb7185 : 0xfacc15;
    const ceilingY = Math.min(h - 0.25, winTop + 0.08);
    const addPole = (px: number, pz: number, botY = fy, topY = ceilingY, col = railCol) => {
      const ph = Math.max(0.4, topY - botY);
      solidB.add(cylGeo(0.026, 0.026, ph, 6), at(px, botY + ph / 2, pz), col);
    };
    const addStrap = (px: number, pz: number, barY: number) => {
      solidB.add(boxGeo(0.022, 0.22, 0.022), at(px, barY - 0.11, pz), 0x334155);
      solidB.add(boxGeo(0.11, 0.03, 0.04), at(px, barY - 0.22, pz), strapCol);
      solidB.add(boxGeo(0.03, 0.1, 0.04), at(px - 0.04, barY - 0.26, pz), strapCol);
      solidB.add(boxGeo(0.03, 0.1, 0.04), at(px + 0.04, barY - 0.26, pz), strapCol);
      solidB.add(boxGeo(0.11, 0.03, 0.04), at(px, barY - 0.31, pz), strapCol);
    };
    const addNextStopDisplay = (dz: number) => {
      const dy = Math.min(winTop - 0.06, ceilingY - 0.12);
      solidB.add(boxGeo(Math.min(1.3, w * 0.56), 0.18, 0.08), at(0, dy, dz), 0x0f172a);
      solidB.add(boxGeo(Math.min(1.16, w * 0.48), 0.09, 0.02), at(0, dy, dz - 0.045), 0xfbbf24, 1.3);
    };
    const addRouteMapAboveDoor = (sx: number, dz: number, dw: number) => {
      const my = winTop + 0.02;
      solidB.add(boxGeo(0.03, 0.22, dw + 0.25), at(sx * (w / 2 - 0.13), my, dz), 0xf8fafc);
      solidB.add(boxGeo(0.02, 0.045, dw + 0.05), at(sx * (w / 2 - 0.145), my, dz), lc, 0.35);
      for (const f of [-0.36, -0.18, 0, 0.18, 0.36]) {
        solidB.add(boxGeo(0.025, 0.06, 0.06), at(sx * (w / 2 - 0.148), my, dz + f * dw), 0x1e293b);
      }
    };

    if (isAngkot) {
      // Warm cream cabin lining, open-door grab handle & step, driver seat + steering wheel + fare tray
      solidB.add(boxGeo(w - 0.28, 0.04, len - 0.5), at(0, ceilingY + 0.06, -0.2), 0xfef3c7);
      solidB.add(boxGeo(0.32, 0.04, 0.22), at(0, ceilingY + 0.035, -0.6), 0xfff8dc, 1.2);
      // Chrome grab bar beside open right-side door (z=0.7)
      addPole(w / 2 - 0.22, 0.15, fy, ceilingY, 0xe2e8f0);
      addPole(w / 2 - 0.22, 1.25, fy, ceilingY, 0xe2e8f0);
      // Yellow step edge inside the open side doorway
      solidB.add(boxGeo(0.32, 0.12, 1.0), at(w / 2 - 0.22, fy - 0.09, 0.7), 0xfacc15);
      // Driver seat (front right) + steering wheel + coin/fare tray (bayar di sopir)
      const driverZ = len / 2 - 0.95;
      solidB.add(boxGeo(0.46, 0.12, 0.44), at(0.48, fy + 0.42, driverZ), 0x374151);
      solidB.add(boxGeo(0.46, 0.56, 0.09), at(0.48, fy + 0.72, driverZ - 0.2), 0x1f2937);
      // Driver silhouette so you can tell who to pay
      solidB.add(boxGeo(0.34, 0.44, 0.22), at(0.48, fy + 0.78, driverZ + 0.02), 0x2563eb);
      solidB.add(boxGeo(0.2, 0.2, 0.19), at(0.48, fy + 1.12, driverZ + 0.02), 0x9c724f);
      // Steering column & rim
      solidB.add(cylGeo(0.03, 0.03, 0.42, 6), at(0.48, fy + 0.68, driverZ + 0.48, 0, -0.55), 0x1f2937);
      solidB.add(cylGeo(0.18, 0.18, 0.035, 10), at(0.48, fy + 0.85, driverZ + 0.36, 0, 1.02), 0x111827);
      // Fare / coin tray beside driver on the dashboard console
      solidB.add(boxGeo(0.32, 0.08, 0.24), at(0.02, fy + 0.56, driverZ + 0.46), 0xb45309);
      solidB.add(boxGeo(0.24, 0.03, 0.16), at(0.02, fy + 0.61, driverZ + 0.46), 0xfbbf24);
      // Front co-driver seat (left)
      solidB.add(boxGeo(0.44, 0.12, 0.42), at(-0.48, fy + 0.42, driverZ), 0x6e3522);
      solidB.add(boxGeo(0.44, 0.54, 0.09), at(-0.48, fy + 0.71, driverZ - 0.19), 0x4a2316);
      // Simple overhead handrail along the two facing benches (never blocking the center windshield view)
      for (const sx of [-1, 1]) {
        solidB.add(boxGeo(0.035, 0.035, 2.2), at(sx * 0.48, ceilingY - 0.16, -1.55), 0xcbd5e1);
      }
    } else {
      // Overhead twin grab rails & straps (offset cleanly away from center aisle)
      const railX = w * 0.26;
      const barY = ceilingY - 0.22;
      const railSpan = len - 1.8;
      for (const sx of [-1, 1]) {
        solidB.add(boxGeo(0.04, 0.04, railSpan), at(sx * railX, barY, 0), railCol);
        // side stanchion poles beside doors (never blocking center sightline)
        for (const d of doors) {
          for (const sz of [-1, 1]) {
            const pz = d.z + sz * (d.w / 2 + 0.14);
            if (Math.abs(pz) < len / 2 - 0.45) {
              addPole(sx * (railX + 0.12), pz, fy, barY + 0.04, railCol);
              // red stop-request button on bus poles
              if (isBus && sz === 1) {
                solidB.add(boxGeo(0.06, 0.1, 0.05), at(sx * (railX + 0.12), fy + 1.25, pz + 0.03), 0xef4444, 0.8);
              }
            }
          }
        }
        // hanging straps spaced along overhead rails
        const strapStep = isTram ? 1.05 : 1.2;
        for (let z = -railSpan / 2 + 0.5; z <= railSpan / 2 - 0.4; z += strapStep) {
          addStrap(sx * railX, z, barY);
        }
      }

      // Route map strips above doors (MRT, LRT, Train, Tram)
      if (isMrt || isLrt || isTrain || isTram) {
        for (const d of doors) {
          for (const sx of [-1, 1]) addRouteMapAboveDoor(sx, d.z, d.w);
        }
      }

      // Next-stop LED display at car front
      addNextStopDisplay(len / 2 - 0.34);
      if (isMrt || isLrt || isTrain) {
        // Wheelchair space marked with blue floor decal & fold-up handrail
        const wcZ = isMrt || isLrt ? len * 0.28 - 1.3 : len / 4 - 1.25;
        solidB.add(boxGeo(0.75, 0.018, 0.95), at(-(w / 2 - 0.55), fy + 0.035, wcZ), 0x1d4ed8);
        solidB.add(boxGeo(0.32, 0.02, 0.32), at(-(w / 2 - 0.55), fy + 0.038, wcZ), 0xf8fafc);
        solidB.add(boxGeo(0.04, 0.04, 0.85), at(-(w / 2 - 0.18), fy + 0.82, wcZ), 0x94a3b8);
      }

      // Commuter train overhead brushed-metal luggage racks
      if (isTrain) {
        const rackY = winTop - 0.04;
        for (const sx of [-1, 1]) {
          solidB.add(boxGeo(0.38, 0.03, len - 2.6), at(sx * (w / 2 - 0.32), rackY, 0), 0xcbd5e1);
          solidB.add(boxGeo(0.03, 0.06, len - 2.6), at(sx * (w / 2 - 0.51), rackY + 0.02, 0), 0x94a3b8);
        }
      }

      // City bus: card reader (tap-in) at front door + driver partition + wheelchair bay
      if (isBus) {
        const frontD = doors[0];
        solidB.add(boxGeo(0.14, 0.28, 0.18), at(w / 2 - 0.38, fy + 1.05, frontD.z + frontD.w * 0.42), 0x1e293b);
        solidB.add(boxGeo(0.02, 0.12, 0.12), at(w / 2 - 0.455, fy + 1.1, frontD.z + frontD.w * 0.42), 0x38bdf8, 1.3);
        // Low driver partition behind cab
        solidB.add(boxGeo(w * 0.48, 1.05, 0.06), at(-w * 0.22, fy + 0.55, len / 2 - 1.55), 0x334155);
        // Wheelchair bay near middle door
        solidB.add(boxGeo(0.7, 0.018, 1.1), at(-(w / 2 - 0.52), fy + 0.035, -1.5), 0x1d4ed8);
        solidB.add(boxGeo(0.3, 0.02, 0.3), at(-(w / 2 - 0.52), fy + 0.038, -1.5), 0xf8fafc);
        // Extra rear raised-deck grab rail
        solidB.add(boxGeo(w - 0.9, 0.04, 0.04), at(0, fy + 1.06, -len / 2 + len * 0.28 + 0.08), 0xfbbf24);
      }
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

    // contrasting door surrounds; leaves and lit open doorways are separate meshes toggled at stops
    const doorBot = isAngkot ? 0.44 : winBottom;
    const doorTop = winTop + 0.02;
    const doorH = doorTop - doorBot;
    const doorMid = (doorTop + doorBot) / 2;
    const trimColor = isBus || isAngkot ? 0xf8fafc : 0xfbbf24;
    for (const sx of [-1, 1]) {
      for (const d of doors) {
        if (isAngkot && sx === -1) continue; // Angkot only has its open side doorway on the right (+X)
        solidB.add(boxGeo(0.075, doorH + 0.02, d.w + 0.12), at(sx * (w / 2 + 0.005), doorMid, d.z), DOOR_FRAME);
        solidB.add(boxGeo(0.09, 0.055, d.w + 0.2), at(sx * (w / 2 + 0.012), doorTop + 0.04, d.z), trimColor);
        solidB.add(boxGeo(0.09, 0.055, d.w + 0.2), at(sx * (w / 2 + 0.012), doorBot - 0.035, d.z), trimColor);
        for (const s of [-1, 1]) {
          solidB.add(boxGeo(0.09, doorH + 0.01, 0.05), at(sx * (w / 2 + 0.012), doorMid, d.z + s * (d.w / 2 + 0.07)), trimColor);
          if (!isAngkot) {
            doorClosedB.add(boxGeo(0.05, doorH - 0.16, d.w * 0.41), at(sx * (w / 2 + 0.048), doorMid + 0.02, d.z + s * d.w * 0.225), GLASS_DARK);
          }
        }
        if (!isAngkot) {
          doorClosedB.add(boxGeo(0.03, doorH - 0.12, 0.055), at(sx * (w / 2 + 0.068), doorMid + 0.02, d.z), DOOR_FRAME);
        } else {
          // Angkot iconic open side doorway with interior threshold light & step
          solidB.add(boxGeo(0.04, doorH - 0.18, d.w * 0.88), at(sx * (w / 2 + 0.03), doorMid, d.z), 0x1e293b);
        }
        // open doorway: warm cabin light, slid leaf parked beside it and a bright threshold step
        doorOpenB.add(boxGeo(0.03, doorH - 0.14, d.w * 0.9), at(sx * (w / 2 + 0.04), doorMid + 0.02, d.z), 0xffe6a3, 1.35);
        if (!isAngkot) {
          doorOpenB.add(boxGeo(0.05, doorH - 0.16, d.w * 0.41), at(sx * (w / 2 + 0.056), doorMid + 0.02, d.z + d.w * 0.72), GLASS_DARK);
        }
        doorOpenB.add(boxGeo(0.09, 0.055, d.w * 0.93), at(sx * (w / 2 + 0.05), doorBot - 0.02, d.z), 0xfbbf24);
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

    // chamfered roof cap, livery edge stripes, AC pods and interior light strips
    const roofProfile: [number, number][] = [
      [-w / 2 - 0.01, winTop - 0.01],
      [w / 2 + 0.01, winTop - 0.01],
      [w / 2 + 0.01, winTop + 0.2],
      [w / 2 - 0.3, h + 0.03],
      [-w / 2 + 0.3, h + 0.03],
      [-w / 2 - 0.01, winTop + 0.2],
    ];
    const roofCap = isTrain ? 0xdbe2ea : isTram ? 0x3b4655 : 0xf8fafc;
    solidB.add(extrudeZ(roofProfile, -len / 2, len / 2), undefined, roofCap);
    // dual bright ceiling light diffusers (clear warm/cool strips matching vehicle type)
    if (!isAngkot) {
      const stripCol = isMrt || isLrt ? 0xe0f2fe : isTram ? 0xf1f5f9 : 0xfff4cf;
      for (const sx of [-1, 1]) {
        solidB.add(boxGeo(0.18, 0.03, len * 0.72), at(sx * (w * 0.16), h - 0.19, 0), stripCol, isTram ? 0.55 : 0.9);
      }
    }
    for (const sx of [-1, 1]) {
      solidB.add(boxGeo(0.09, 0.03, len - 0.8), at(sx * (w / 2 - 0.42), h + 0.042, 0), lc);
    }
    if (isTram) {
      solidB.add(boxGeo(w * 0.52, 0.14, len * 0.55), at(0, h + 0.1, 0), 0x2a333f);
      solidB.add(boxGeo(w * 0.36, 0.05, len * 0.42), at(0, h + 0.195, 0), 0x64748b);
    } else if (isAngkot) {
      solidB.add(boxGeo(w * 0.46, 0.13, len * 0.2), at(0, h + 0.095, -len * 0.14), 0xd3dae2);
      solidB.add(boxGeo(w * 0.34, 0.035, len * 0.14), at(0, h + 0.175, -len * 0.14), 0x8b95a3);
    } else if (isBus) {
      solidB.add(boxGeo(w * 0.66, 0.22, len * 0.52), at(0, h + 0.14, 0), 0xd3dae2);
      solidB.add(boxGeo(w * 0.48, 0.04, len * 0.4), at(0, h + 0.265, 0), 0x8b95a3);
    } else {
      for (const pz of [-len * 0.22, len * 0.22]) {
        solidB.add(boxGeo(w * 0.56, 0.2, len * 0.2), at(0, h + 0.13, pz), 0xd3dae2);
        solidB.add(boxGeo(w * 0.4, 0.035, len * 0.14), at(0, h + 0.245, pz), 0x8b95a3);
      }
    }

    // passenger silhouettes: sparse off-peak, fuller cabins during commute hours
    // standing riders always stand to the side holding poles — NEVER blocking the centre aisle view!
    {
      const tones = [0x334155, 0x475569, 0x7c5a3c, 0xb45309, 0x64748b, 0x1e293b, 0x9f5f3b];
      const pantsTones = [0x1e293b, 0x273244, 0x334155, 0x3f3f46];
      const figure = (b: GeoBuilder, st: VehicleSeat, i: number, standing: boolean) => {
        const tone = tones[i % tones.length];
        const pants = pantsTones[i % pantsTones.length];
        const dims = isAngkot || isBus ? 0.86 : 1;
        const sy = fy + (st.dy ?? 0);
        const ry = st.rotY ?? 0;
        if (standing) {
          // Grounded standing commuter beside a pole (legs + torso + head)
          b.add(boxGeo(0.11, 0.78, 0.12), at(st.x - 0.065, sy + 0.41, st.z, ry), pants);
          b.add(boxGeo(0.11, 0.78, 0.12), at(st.x + 0.065, sy + 0.41, st.z, ry), pants);
          b.add(boxGeo(0.28 * dims, 0.56, 0.2), at(st.x, sy + 1.08, st.z, ry), tone);
          b.add(boxGeo(0.19, 0.2, 0.18), at(st.x, sy + 1.48, st.z, ry), 0x8c6a52);
        } else {
          b.add(boxGeo(0.3 * dims, 0.42, 0.2), at(st.x, sy + 0.76, st.z, ry), tone);
          b.add(boxGeo(0.19, 0.2, 0.18), at(st.x, sy + 1.1, st.z, ry), 0x8c6a52);
        }
      };
      seatRows.forEach((st, i) => {
        figure(ridersPeakB, st, i, false);
        if (i % 4 === 0 || i % 9 === 0) figure(ridersDayB, st, i, false);
      });
      if (!isAngkot) {
        const standX = Math.max(0.46, w * 0.24);
        const standSpots: { x: number; z: number }[] =
          isTram || isLrt
            ? [
                { x: -standX, z: -len * 0.14 },
                { x: standX, z: len * 0.14 },
              ]
            : isBus
              ? [
                  { x: -standX, z: -1.1 },
                  { x: standX, z: 0.4 },
                ]
              : [
                  { x: -standX, z: -len * 0.28 },
                  { x: standX, z: 0.15 },
                  { x: -standX, z: len * 0.26 },
                ];
        standSpots.forEach((sp, i) => {
          figure(ridersPeakB, sp, i + 1, true);
          // Only show 1 off-peak standing commuter off to the far side in trains/LRT
          if (i === 0 && (isMrt || isTrain)) figure(ridersDayB, sp, i + 2, true);
        });
      }
    }

    // telescoping gangway bellows bridging the leading end of each trailing car (no extra draw calls)
    if (k > 0 && line.carGap > 0) {
      const bh = h - 0.66;
      const by = 0.62 + bh / 2;
      const zc = len / 2 + line.carGap * 0.5;
      const depth = line.carGap + 0.24;
      solidB.add(boxGeo(w * 0.94, bh, depth), at(0, by, zc), 0x2a3038);
      for (const f of [-0.32, 0, 0.32]) {
        solidB.add(boxGeo(w * 0.97, bh + 0.04, 0.07), at(0, by, zc + depth * f), 0x1d2229);
      }
    }

    const zf = len / 2;
    let hasHead = false;
    if (k === 0) {
      // raked panoramic cab windshield, per-family nose fascia, destination housing, lights & mirrors
      const noseExt = isTrain ? 0.58 : isMrt ? 0.44 : isLrt ? 0.5 : isTram ? 0.36 : isBus ? 0.08 : isAngkot ? 0.12 : 0.24;
      const zFace = zf + noseExt;
      const yBot = 1.2;
      const zBot = zFace - 0.01;
      const zTop = isTrain ? zf + 0.02 : isMrt ? zf - 0.3 : isLrt ? zf - 0.42 : isTram ? zf - 0.16 : isBus ? zf + 0.01 : isAngkot ? zf - 0.05 : zf - 0.02;
      const wb = w - 0.34;
      const wt = w - 0.44;
      // transparent windshield in glass shell so riders get an unobstructed view forward
      glass.add(quadRaw([-wb / 2, yBot, zBot], [wb / 2, yBot, zBot], [wt / 2, winTop, zTop], [-wt / 2, winTop, zTop]));
      for (const sx of [-1, 1]) {
        solidB.add(
          tubeGeo([sx * (wb / 2 + 0.02), yBot - 0.02, zBot - 0.02], [sx * (wt / 2 + 0.02), winTop + 0.01, zTop - 0.02], 0.045, 6),
          at(0, 0, 0),
          0x141a22,
        );
      }
      solidB.add(boxGeo(wb + 0.1, 0.08, 0.1), at(0, yBot, zBot - 0.03), 0x141a22);
      // interior dashboard console under windshield
      solidB.add(boxGeo(w - 0.36, 0.26, 0.42), at(0, yBot - 0.14, zf + 0.04), 0x1b222c);

      solidB.add(boxGeo(w - 0.12, 0.96, noseExt + 0.12), at(0, 0.72, zFace - (noseExt + 0.12) / 2), isTrain ? 0x1e293b : lc);
      solidB.add(boxGeo(signM.frontW + 0.14, signM.signH + 0.08, 0.09), at(0, signM.bandY, zf + 0.012), 0x0a0d12);
      for (const sx of [-1, 1]) {
        solidB.add(boxGeo(0.4, 0.17, 0.05), at(sx * (w / 2 - 0.4), 0.86, zFace + 0.015), 0xfff6d8, 0.35);
        solidB.add(boxGeo(0.13, 0.12, 0.05), at(sx * (w / 2 - 0.15), 0.86, zFace + 0.015), 0xffa726, 0.5);
        headB.add(boxGeo(0.41, 0.16, 0.04), at(sx * (w / 2 - 0.4), 0.86, zFace + 0.035), 0xfffbe6, 2.6);
        headB.add(boxGeo(0.13, 0.12, 0.04), at(sx * (w / 2 - 0.15), 0.86, zFace + 0.035), 0xffb340, 1.6);
      }
      hasHead = true;
      solidB.add(boxGeo(w - 0.08, 0.24, 0.16), at(0, 0.42, zFace - 0.03), 0x262c35);

      if (isTrain) {
        solidB.add(boxGeo(w - 0.3, 0.22, 0.05), at(0, 1.07, zFace + 0.01), 0xfbbf24);
        solidB.add(boxGeo(w * 0.72, 0.3, 0.34), at(0, 0.24, zFace - 0.1, 0, 0.35), 0x334155);
        solidB.add(boxGeo(0.46, 0.2, 0.1), at(0, h - 0.12, zf + 0.06), 0xfff6d8, 0.6);
        solidB.add(boxGeo(w - 0.02, 0.26, 0.18), at(0, 0.46, zFace - 0.02), 0x1e242c);
      } else if (isMrt) {
        solidB.add(boxGeo(w * 0.62, 0.05, 0.04), at(0, 1.08, zFace + 0.012), 0x7dd3fc, 1.3);
        solidB.add(boxGeo(w - 0.14, 0.07, 0.03), at(0, 0.66, zFace + 0.01), lc);
        solidB.add(boxGeo(w - 0.18, 0.22, 0.2), at(0, 0.5, zFace - 0.06), 0xe2e8f0);
        for (const sx of [-1, 1]) {
          solidB.add(boxGeo(0.32, 0.82, 0.36), at(sx * (w / 2 - 0.27), 0.94, zf + 0.18, sx * -0.55), upperColor);
        }
      } else if (isLrt) {
        solidB.add(boxGeo(w * 0.62, 0.05, 0.04), at(0, 1.08, zFace + 0.012), 0x7dd3fc, 1.3);
        solidB.add(boxGeo(w - 0.14, 0.07, 0.03), at(0, 0.66, zFace + 0.01), 0x1e293b);
        solidB.add(boxGeo(w - 0.42, 0.12, noseExt * 0.78), at(0, winTop - 0.05, zf + noseExt * 0.34, 0, 0.28), upperColor);
        solidB.add(boxGeo(w - 0.5, 0.1, 0.24), at(0, 0.62, zFace - 0.01), 0x1e293b);
      } else if (isTram) {
        solidB.add(boxGeo(w * 0.62, 0.05, 0.04), at(0, 1.08, zFace + 0.012), 0x7dd3fc, 1.3);
        solidB.add(boxGeo(w - 0.14, 0.07, 0.03), at(0, 0.66, zFace + 0.01), 0x1e293b);
        for (const sx of [-1, 1]) {
          solidB.add(boxGeo(0.34, 1.18, 0.34), at(sx * (w / 2 - 0.2), 1.26, zFace - 0.04, sx * 0.58), 0xf1f5f9);
          solidB.add(boxGeo(0.3, 0.5, 0.3), at(sx * (w / 2 - 0.18), 0.66, zFace - 0.04, sx * 0.58), lc);
        }
        solidB.add(boxGeo(w - 0.56, 0.18, 0.22), at(0, 0.5, zFace - 0.05), 0x1e293b);
        solidB.add(boxGeo(w - 0.66, 0.06, 0.16), at(0, 0.62, zFace + 0.02), lc);
      } else {
        solidB.add(boxGeo(0.72, 0.2, 0.04), at(0, 0.74, zFace + 0.012), 0x1b2027);
        if (isBus) {
          solidB.add(boxGeo(w - 0.12, 0.12, 0.08), at(0, winTop + 0.05, zFace - 0.02), 0x0f172a);
          solidB.add(boxGeo(w - 0.06, 0.14, 0.06), at(0, 0.56, zFace + 0.01), 0x334155);
        } else if (isAngkot) {
          solidB.add(boxGeo(w * 0.78, 0.08, 0.2), at(0, 1.02, zFace - 0.05), 0xf1f5f9);
        }
      }

      for (const sx of [-1, 1]) {
        const mSpan = rail ? 0.2 : 0.28;
        solidB.add(
          tubeGeo([sx * (w / 2 - 0.06), winTop - 0.06, zBot - 0.12], [sx * (w / 2 + mSpan), winTop - 0.1, zBot + 0.06], 0.024, 5),
          at(0, 0, 0),
          0x1f2937,
        );
        solidB.add(boxGeo(0.08, 0.28, 0.15), at(sx * (w / 2 + mSpan + 0.02), winTop - 0.13, zBot + 0.09), 0x1f2937);
      }
    }
    let hasBrake = false;
    if (k === line.cars - 1) {
      // tail: rear pane, tail lights, plate and bumper
      const zr = -len / 2;
      solidB.add(boxGeo(w - 0.34, winH - 0.16, 0.06), at(0, winMid + 0.04, zr + 0.02), 0x141a22);
      solidB.add(boxGeo(w - 0.5, winH - 0.32, 0.05), at(0, winMid + 0.04, zr - 0.005), GLASS_DARK);
      for (const sx of [-1, 1]) {
        solidB.add(boxGeo(0.3, 0.22, 0.06), at(sx * (w / 2 - 0.42), 0.95, zr - 0.02), 0xe11d2a, 0.5);
        solidB.add(boxGeo(0.12, 0.12, 0.05), at(sx * (w / 2 - 0.14), 0.86, zr - 0.015), 0xffa726, 0.45);
        brakeB.add(boxGeo(0.3, 0.2, 0.04), at(sx * (w / 2 - 0.42), 0.95, zr - 0.035), 0xff2b36, 2.4);
        brakeB.add(boxGeo(0.12, 0.1, 0.04), at(sx * (w / 2 - 0.14), 0.86, zr - 0.032), 0xffb340, 1.5);
      }
      hasBrake = true;
      solidB.add(boxGeo(0.5, 0.15, 0.03), at(0, 0.84, zr - 0.015), 0xe2e8f0);
      solidB.add(boxGeo(w - 0.04, 0.24, 0.14), at(0, 0.54, zr + 0.01), 0x262c35);
      if (isTram) {
        solidB.add(boxGeo(w - 0.36, 0.18, 0.18), at(0, 0.5, zr - 0.06), 0x1e293b);
        for (const sx of [-1, 1]) {
          solidB.add(boxGeo(0.3, 0.44, 0.28), at(sx * (w / 2 - 0.17), 0.68, zr - 0.02, sx * -0.58), lc);
        }
      }
    }

    if ((line.mode === 'tram' || isLrt) && k === 0) {
      addPantograph(0, h + 0.06);
    }
    if (isTrain && (k === 0 || k === 2)) {
      addPantograph(0, h + 0.06);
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

    // bogies, flanged rail wheels (gauge-matched) and road wheels merged into the hull: one draw call per car
    if (rail) {
      const gauge = TRACK_HALF_GAUGE;
      for (const bz of [wheelZ, -wheelZ]) {
        solidB.add(boxGeo(1.86, 0.2, 2.5), at(0, 0.43, bz), 0x1e242c);
        for (const bx of [-0.78, 0.78]) {
          solidB.add(boxGeo(0.14, 0.24, 1.9), at(bx, 0.42, bz), 0x2b333e);
        }
        for (const wz of [-0.72, 0.72]) {
          const az = bz + wz;
          solidB.add(cylGeo(0.075, 0.075, gauge * 2, 8), trs(0, 0.38, az, 0, 1, 0, Math.PI / 2), 0x475569);
          for (const s of [-1, 1]) {
            const wx = s * gauge;
            solidB.add(cylGeo(0.38, 0.38, 0.13, 16), trs(wx, 0.38, az, 0, 1, 0, Math.PI / 2), 0xb8c4d2);
            solidB.add(
              cylGeo(0.41, 0.41, 0.03, 16),
              trs(wx - s * 0.08, 0.38, az, 0, 1, 0, Math.PI / 2),
              0x64748b,
            );
            solidB.add(cylGeo(0.2, 0.2, 0.14, 10), trs(wx, 0.38, az, 0, 1, 0, Math.PI / 2), 0x334155);
          }
        }
      }
    } else {
      const wr = line.mode === 'bus' ? 0.36 : 0.32;
      for (const sx of [-1, 1]) {
        for (const wz of [wheelZ, -wheelZ]) {
          const wx = sx * (w / 2 - 0.12);
          solidB.add(cylGeo(wr, wr, 0.28, 16), trs(wx, wr, wz, 0, 1, 0, Math.PI / 2), 0x1c2027);
          solidB.add(cylGeo(wr * 0.56, wr * 0.56, 0.3, 12), trs(wx, wr, wz, 0, 1, 0, Math.PI / 2), 0xcbd5e1);
          solidB.add(cylGeo(wr * 0.24, wr * 0.24, 0.32, 8), trs(wx, wr, wz, 0, 1, 0, Math.PI / 2), 0x475569);
        }
      }
    }

    const part = (b: GeoBuilder, shadow = false) => {
      const m = setFade(solid(gfx, b.build(), 0xffffff, { castShadow: shadow }), gfx.lit, VEHICLE_FADE[0], VEHICLE_FADE[1]);
      m.frustumCulled = true;
      return m;
    };
    const bodyMesh = part(solidB, true);
    const glassShell = glassMesh(gfx, glass.build(), 0x23384f, 0.6, VIEW.vehicleFadeStart, VIEW.vehicleFadeEnd);
    glassShell.frustumCulled = true;
    glassShell.name = 'glass';
    const doorsClosed = part(doorClosedB);
    const doorsOpen = part(doorOpenB);
    doorsOpen.visible = false;
    const ridersDay = part(ridersDayB);
    const ridersPeak = part(ridersPeakB);
    ridersPeak.visible = false;
    const head = hasHead ? part(headB) : null;
    if (head) head.visible = false;
    const brake = hasBrake ? part(brakeB) : null;
    if (brake) brake.visible = false;
    addChildren(carGroup, bodyMesh, glassShell, doorsClosed, doorsOpen, ridersDay, ridersPeak);
    if (head) carGroup.addChild(head);
    if (brake) carGroup.addChild(brake);
    if (k === 0) {
      const signs = buildVehicleSigns(gfx, line, stopVehicleDestination(line.stops[0], line));
      carGroup.addChild(signs.mesh);
      setDest = signs.setDest;
    }

    root.addChild(carGroup);
    cars.push({ group: carGroup, glass: glassShell, doorsClosed, doorsOpen, ridersDay, ridersPeak, head, brake });
  }

  return { root, cars, setDest };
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
  tram: { len: 7.2, w: 2.5 },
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
  // Keep waiting commuters beside the door threshold so the platform walking lane stays clear.
  const lx = stop.canopy ? 1.05 : 0.58;
  const doors = vehicleDoors(stop.mode, dim.len);
  const lz = stop.canopy
    ? [doors[0].z - dz - 0.65, doors[doors.length - 1].z - dz + 0.65, (doors[0].z + doors[doors.length - 1].z) * 0.5 - dz + 0.85]
    : [-1.75, 1.55];
  const tweak = [0.12, -0.08, 0.04];
  const wait = lz.map((z, i) => {
    const p = stopLocal(stop, sideSign * lx, dz + z);
    return { x: p.x, z: p.z, yaw: face + tweak[i % tweak.length] };
  });
  const distToTrack = Math.hypot(stop.px - stop.x, stop.pz - stop.z);
  const lateral = Math.max(0.8, distToTrack - dim.w / 2 - 0.12);
  const door = stopLocal(stop, sideSign * lateral, frontDoorS(stop.mode, dim.len));
  const exit = stopLocal(
    stop,
    streetHouseLx(stop) + sideSign * (stop.mode === 'train' ? TRAIN_HALL.exitCenterU : stop.canopy ? 0.8 : 0.05),
    dz + (stop.mode === 'train' ? 7.45 : stop.canopy ? 6.15 : 2.75),
  );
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
  if (stop.lineId === 'mrt') out = stationHasFourTracks(stop) ? 6.5 : 3.5;
  else if (stop.lineId === 'lrt') out = stationHasFourTracks(stop) ? 6.6 : 3.6;
  else if (stop.lineId === 'm2') out = 7.0;
  return -stopFrame(stop).sideSign * out;
}

/** World-space anchor (floor centre) of the street-level station house. */
export function stationHouseAnchor(stop: StopInfo): { x: number; z: number } {
  if (stop.mode === 'train') return stopLocal(stop, -stopFrame(stop).sideSign * 2.1, stopDz(stop) + 12.0);
  if (isRailCanopyStop(stop)) return stopLocal(stop, streetHouseLx(stop) - stopFrame(stop).sideSign * 1.9, stopDz(stop) + 8.6);
  return stopLocal(stop, streetHouseLx(stop), stopDz(stop));
}

export interface GateFlapSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  side: number;
  w: number;
  role: 'in' | 'out';
}

export interface RailStationLayout {
  gateX: number;
  gateZ: number;
  gateOutX: number;
  gateOutZ: number;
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
 * K1 uses physically separate Entrance (Masuk) and Exit (Keluar) wing buildings split by a 2.2 m outdoor breezeway.
 * u is the signed across-platform coordinate: physical local x = sideSign * u (+u toward the track).
 */
export const TRAIN_HALL = {
  /** Paid open-air walking concourse spans between platform edge (4.8) and hall wall (wallZ0 = 9.4) */
  concourseZ0: 4.8,
  wallZ0: 9.4,
  frontZ: 18.8,
  exitFrontZ: 17.6,
  gateZ: 10.65,
  roofZ0: 9.15,
  roofZ1: 20.1,
  exitRoofZ1: 18.9,
  wallTop: 4.6,
  floorTop: 0.14,
  // Entrance (Masuk) Wing: u = -7.6 .. -2.1
  backU: -7.6,
  inInnerU: -2.1,
  doorCenterU: -4.85,
  doorHalf: 1.4,
  // Exit (Keluar) Wing: u = 0.1 .. 2.7 (physically separated by a 2.2 m courtyard breezeway -2.1 .. +0.1, clears Track 1 trains)
  outInnerU: 0.1,
  trackU: 2.7,
  exitCenterU: 1.4,
  exitDoorHalf: 0.95,
  wallThick: 0.24,
  // Dedicated Entrance vs Exit gate pedestal lines
  inGatePedU: [-6.95, -5.05, -3.15] as const,
  outGatePedU: [0.42, 1.4, 2.38] as const,
  gatePedHalfW: 0.11,
  gatePedHalfD: 0.62,
  ticketU: -7.1,
  ticketZ: 14.3,
  loketU: -6.93,
  loketZ: 16.9,
  pylonU: -8.25,
  pylonZ: 20.75,
} as const;

export const METRO_CONCOURSE = {
  gateZ: 8.2,
  // Entry Pavilion (Masuk): u = -6.2 .. -2.5
  inU0: -6.2,
  inU1: -2.5,
  inCenterU: -4.35,
  inFrontZ: 12.2,
  inGatePedU: [-5.75, -4.35, -2.95] as const,
  ticketU: -5.75,
  ticketZ: 10.2,
  // Open courtyard breezeway gap: u = -2.5 .. -0.7 (1.8 m open daylight between pavilions)
  // Exit Pavilion (Keluar): u = -0.7 .. +2.3 (aligned directly behind platform & elevated stairs!)
  outU0: -0.7,
  outU1: 2.3,
  outCenterU: 0.8,
  outFrontZ: 11.7,
  outGatePedU: [-0.45, 0.8, 2.05] as const,
  benchU: 1.92,
  benchZ: 10.2,
  pylonU: -6.0,
  pylonZ: 12.75,
} as const;

export function railStationLayout(stop: StopInfo, groundY: number): RailStationLayout | null {
  if (!isRailMode(stop.mode)) return null;
  const { yaw, sideSign: s } = stopFrame(stop);
  const dz = stopDz(stop);
  const isTrain = stop.mode === 'train';
  const gateLz = isTrain ? TRAIN_HALL.gateZ : METRO_CONCOURSE.gateZ;
  const ticketLz = isTrain ? TRAIN_HALL.ticketZ : METRO_CONCOURSE.ticketZ;
  const gateInU = isTrain ? TRAIN_HALL.doorCenterU : METRO_CONCOURSE.inCenterU;
  const gateOutU = isTrain ? TRAIN_HALL.exitCenterU : METRO_CONCOURSE.outCenterU;
  const ticketU = isTrain ? TRAIN_HALL.ticketU : METRO_CONCOURSE.ticketU;
  const shiftLx = streetHouseLx(stop);
  const gateInPos = stopLocal(stop, shiftLx + s * gateInU, dz + gateLz);
  const gateOutPos = stopLocal(stop, shiftLx + s * gateOutU, dz + gateLz);
  const ticketPos = stopLocal(stop, shiftLx + s * ticketU, dz + ticketLz);
  const signalPos = stopLocal(stop, -s * 1.95, dz - 17.4);

  const inPeds = isTrain ? TRAIN_HALL.inGatePedU : METRO_CONCOURSE.inGatePedU;
  const outPeds = isTrain ? TRAIN_HALL.outGatePedU : METRO_CONCOURSE.outGatePedU;
  const hingeOff = isTrain ? TRAIN_HALL.gatePedHalfW + 0.01 : 0.11;
  const flapWIn = isTrain ? 0.8 : 0.56;
  const flapWOut = isTrain ? 0.36 : 0.48;
  const flapY = groundY + 0.62;
  const hinge = (lx: number, side: number, w: number, role: 'in' | 'out'): GateFlapSpec => {
    const p = stopLocal(stop, shiftLx + lx, dz + gateLz);
    return { x: p.x, y: flapY, z: p.z, yaw, side, w, role };
  };
  const barrierMinU = isTrain ? TRAIN_HALL.backU + TRAIN_HALL.wallThick / 2 : METRO_CONCOURSE.inU0 + 0.08;
  const barrierMaxU = isTrain ? TRAIN_HALL.trackU - TRAIN_HALL.wallThick / 2 : METRO_CONCOURSE.outU1 - 0.08;
  const barrierA = shiftLx + s * barrierMinU;
  const barrierB = shiftLx + s * barrierMaxU;

  return {
    gateX: gateInPos.x,
    gateZ: gateInPos.z,
    gateOutX: gateOutPos.x,
    gateOutZ: gateOutPos.z,
    ticketX: ticketPos.x,
    ticketZ: ticketPos.z,
    signalX: signalPos.x,
    signalZ: signalPos.z,
    barrierLz: dz + gateLz,
    barrierMinLx: Math.min(barrierA, barrierB),
    barrierMaxLx: Math.max(barrierA, barrierB),
    flaps: [
      hinge(s * (inPeds[0] + hingeOff), s, flapWIn, 'in'),
      hinge(s * (inPeds[1] - hingeOff), -s, flapWIn, 'in'),
      hinge(s * (inPeds[1] + hingeOff), s, flapWIn, 'in'),
      hinge(s * (inPeds[2] - hingeOff), -s, flapWIn, 'in'),
      hinge(s * (outPeds[0] + hingeOff), s, flapWOut, 'out'),
      hinge(s * (outPeds[1] - hingeOff), -s, flapWOut, 'out'),
      hinge(s * (outPeds[1] + hingeOff), s, flapWOut, 'out'),
      hinge(s * (outPeds[2] - hingeOff), -s, flapWOut, 'out'),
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
    parts.art.push({ kind: 'header', w, h, x, y, z, rotY: faceYaw, text: stopDirWithPlatform(stop), sub: stop.lineCode, bg: stop.lineColor });
  };
  const badge = (lx: number, ly: number, lz: number, size: number) => {
    const [x, y, z] = W(lx, ly, lz);
    parts.art.push({ kind: 'badge', w: size, h: size, x, y, z, rotY: yaw, text: stop.lineCode, sub: stop.lineCode, bg: stop.lineColor });
  };
  const poster = (kind: 'posterRoute' | 'posterBrand', lx: number, ly: number, lz: number, w: number, h: number) => {
    const [x, y, z] = W(lx, ly, lz);
    const extra = kind === 'posterRoute' ? routeStops : undefined;
    parts.art.push({ kind, w, h, x, y, z, rotY: faceYaw, text: stop.lineCode, sub: kind === 'posterRoute' ? stopDirLabel(stop) : lineName, bg: stop.lineColor, extra });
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
    poster('posterRoute', posterX, 1.68, 3.85, 1.18, 1.53);

    // tall station totem (beside the Entrance building on all rail stations)
    const isRail = isRailMode(stop.mode);
    const pylonLx = isTrainStop ? s * TRAIN_HALL.pylonU : s * METRO_CONCOURSE.pylonU;
    const pylonZ = isTrainStop ? TRAIN_HALL.pylonZ : isRail ? METRO_CONCOURSE.pylonZ : 6.12;
    const pylonH = isMrtStop || isTrainStop ? 3.5 : 2.52;
    add(boxGeo(0.14, pylonH, 0.14), L(pylonLx, 0.12 + pylonH / 2, pylonZ), steel);
    add(boxGeo(0.28, 0.14, 0.28), L(pylonLx, 0.19, pylonZ), steelMid);
    badge(pylonLx, pylonH + 0.44, pylonZ, isMrtStop || isTrainStop ? 0.82 : 0.62);

    if (isMrtStop) {
      // half-height metro platform screen doors along the track edge (plus glazed door panels so track edge stays enclosed)
      const edgeX = s * (pw / 2 - 0.14);
      for (const [z0, z1] of [
        [-6.32, -3.9],
        [-2.2, 2.2],
        [4.0, 6.32],
      ]) {
        const lenS = z1 - z0;
        const midZ = (z0 + z1) / 2;
        add(boxGeo(0.12, 0.42, lenS), L(edgeX, 0.33, midZ), steel);
        parts.glass.add(boxGeo(0.05, 0.72, lenS - 0.12), L(edgeX, 0.9, midZ));
        add(boxGeo(0.09, 0.06, lenS), L(edgeX, 1.28, midZ), lc);
      }
      if (stationHasFourTracks(stop)) {
        for (const [z0, z1] of [
          [-3.9, -2.2],
          [2.2, 4.0],
        ]) {
          const lenS = z1 - z0;
          const midZ = (z0 + z1) / 2;
          add(boxGeo(0.1, 0.36, lenS), L(edgeX, 0.3, midZ), steel);
          parts.glass.add(boxGeo(0.05, 0.74, lenS - 0.06), L(edgeX, 0.86, midZ));
          add(boxGeo(0.08, 0.06, lenS), L(edgeX, 1.24, midZ), lc);
        }
      }
    }

    const trackBadge = isRail ? `${stationTrackCount(stop.name)} JALUR` : '';
    if (isTrainStop) {
      const [sx, sy, sz] = W(pylonLx, pylonH + 1.15, pylonZ);
      parts.signs.push({ text: `${stop.lineCode} → ${stopDestination(stop)}`, bg: '#0f172a', w: 2.4, h: 0.56, x: sx, y: sy, z: sz, rotY: yaw });
      const [tx, ty, tz] = W(pylonLx, pylonH + 1.66, pylonZ);
      parts.signs.push({
        text: `${stop.name.toUpperCase()} · ${trackBadge}`,
        bg: trackBadge === '4 JALUR' ? '#b45309' : '#334155',
        w: 1.85,
        h: 0.36,
        x: tx,
        y: ty,
        z: tz,
        rotY: yaw,
      });
    } else if (isMrtStop) {
      const [sx, sy, sz] = W(pylonLx, pylonH + 1.15, pylonZ);
      parts.signs.push({
        text: `${stop.lineCode} → ${stopDestination(stop)}`,
        bg: stop.lineColor,
        w: 2.1,
        h: 0.56,
        x: sx,
        y: sy,
        z: sz,
        rotY: faceYaw,
      });
      const [tx, ty, tz] = W(pylonLx, pylonH + 1.64, pylonZ);
      parts.signs.push({
        text: `${stop.name.toUpperCase()} · ${trackBadge}`,
        bg: trackBadge === '4 JALUR' ? '#b45309' : '#334155',
        w: 1.75,
        h: 0.34,
        x: tx,
        y: ty,
        z: tz,
        rotY: faceYaw,
      });
    } else if (stop.mode === 'lrt') {
      const [sx, sy, sz] = W(pylonLx, pylonH + 0.98, pylonZ);
      parts.signs.push({ text: `${stop.lineCode} → ${stopDestination(stop)}`, bg: '#0d9488', w: 1.9, h: 0.5, x: sx, y: sy, z: sz, rotY: faceYaw });
      const [tx, ty, tz] = W(pylonLx, pylonH + 1.44, pylonZ);
      parts.signs.push({
        text: `${stop.name.toUpperCase()} · ${trackBadge}`,
        bg: trackBadge === '4 JALUR' ? '#b45309' : '#334155',
        w: 1.65,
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
        // ================= K1 station complex: ENCLOSED PERIMETER + SEPARATE ENTRANCE WING & EXIT PAVILION =================
        const H = TRAIN_HALL;
        const Y = H.floorTop;
        const wallC = H.wallThick;
        const Lu = (u: number, y: number, z: number, ry = 0) => L(s * u, y, z, ry);
        const sillY = 1.05;
        const headY = 3.0;
        const wallTop = H.wallTop;
        const cream = 0xe9eef5;
        const exitWall = 0xe2e8f0;
        const lowerWall = 0x475569;

        const addSafetyFence = (u0: number, z0: number, u1: number, z1: number, accent = lc, topY = 1.28) => {
          const du = u1 - u0;
          const dzSpan = z1 - z0;
          const alongU = Math.abs(du) >= Math.abs(dzSpan);
          const lenF = alongU ? Math.abs(du) : Math.abs(dzSpan);
          if (lenF < 0.08) return;
          const mu = (u0 + u1) * 0.5;
          const mz = (z0 + z1) * 0.5;
          const sx = alongU ? lenF : 0.1;
          const sz = alongU ? 0.1 : lenF;
          add(boxGeo(sx, 0.38, sz), Lu(mu, 0.31, mz), steel);
          parts.glass.add(boxGeo(alongU ? Math.max(0.05, sx - 0.08) : 0.05, topY - 0.56, alongU ? 0.05 : Math.max(0.05, sz - 0.08)), Lu(mu, 0.5 + (topY - 0.56) * 0.5, mz));
          add(boxGeo(sx + 0.02, 0.07, sz + 0.02), Lu(mu, topY - 0.035, mz), accent);
          const posts = Math.max(2, Math.round(lenF / 2.6) + 1);
          for (let i = 0; i < posts; i++) {
            const t = posts === 1 ? 0.5 : i / (posts - 1);
            add(boxGeo(0.1, topY - 0.12, 0.1), Lu(u0 + du * t, 0.12 + (topY - 0.12) * 0.5, z0 + dzSpan * t), steel);
          }
        };

        // Perimeter safety barriers on Peron 1: back fence, north end fence, & full track-facing PSD safety screen
        const backRailU = -(pw / 2 - 0.14);
        const frontPsdU = pw / 2 - 0.09;
        addSafetyFence(backRailU, -16.4, backRailU, 5.8, lc, 1.28);
        addSafetyFence(backRailU, -16.35, frontPsdU, -16.35, lc, 1.28);
        addSafetyFence(frontPsdU, -16.35, frontPsdU, 7.4, lc, 1.22);

        // 1. Wide shared paid walking concourse linking Peron 1 + JPO to BOTH separate wing buildings
        const concMidU = (H.backU + H.trackU) * 0.5;
        const concW = H.trackU - H.backU + 0.6;
        const concMidZ = (H.concourseZ0 + H.wallZ0) * 0.5;
        const concLen = H.wallZ0 - H.concourseZ0 + 0.4;
        add(boxGeo(concW + 0.3, 0.08, concLen), Lu(concMidU, 0.04, concMidZ), 0x94a3b8);
        add(boxGeo(concW, 0.12, concLen - 0.16), Lu(concMidU, 0.075, concMidZ), 0xd9e1ea);
        // Paved courtyard landing connecting Paid Concourse to JPO Stair 1 (u = -7.6 .. -1.61, z = 2.4 .. 4.8)
        const jpoCourtW = Math.abs(-1.61 - H.backU);
        add(boxGeo(jpoCourtW + 0.2, 0.12, 2.6), Lu((H.backU - 1.61) * 0.5, 0.06, 3.6), 0xd9e1ea);
        // Wayfinding floor strips inside paid concourse: green from MASUK gate, blue toward KELUAR gate, amber to Peron 1 / JPO
        add(boxGeo(1.6, 0.022, concLen - 0.4), Lu(H.doorCenterU, 0.141, concMidZ), 0x16a34a);
        add(boxGeo(1.3, 0.022, concLen - 0.4), Lu(H.exitCenterU, 0.141, concMidZ), 0x2563eb);
        add(boxGeo(7.0, 0.022, 0.24), Lu(-2.1, 0.142, H.concourseZ0 + 1.3), 0xfbbf24);
        add(boxGeo(0.24, 0.022, 2.2), Lu(0.0, 0.142, H.concourseZ0 + 0.3), 0xfbbf24);
        add(boxGeo(0.24, 0.022, 2.2), Lu(-6.15, 0.142, H.concourseZ0 + 0.3), 0x38bdf8);
        // Covered concourse canopy bridging both wings cleanly
        add(boxGeo(concW + 0.4, 0.2, concLen + 0.4), Lu(concMidU, 3.82, concMidZ), 0xf1f5f9);
        add(boxGeo(concW + 0.44, 0.08, concLen + 0.4), Lu(concMidU, 3.94, concMidZ), lc);
        add(boxGeo(0.32, 0.04, concLen - 0.6), Lu(concMidU, 3.7, concMidZ), 0xfff4cf, 0.85);
        for (const cu of [H.backU, H.inInnerU, H.outInnerU, H.trackU]) {
          add(boxGeo(0.16, 3.7, 0.16), Lu(cu, 1.9, H.concourseZ0 + 0.4), steel);
          add(boxGeo(0.16, 3.7, 0.16), Lu(cu, 1.9, concMidZ + 0.4), steel);
        }
        const [wx, wy, wz] = W(s * H.doorCenterU, 3.3, concMidZ - 0.2);
        parts.signs.push({ text: 'PERON 1  ·  JPO KE PERON 2', bg: '#0f172a', fg: '#fde68a', w: 3.1, h: 0.46, x: wx, y: wy, z: wz, rotY: yaw });
        const [w2x, w2y, w2z] = W(s * H.exitCenterU, 3.3, concMidZ - 0.3);
        parts.signs.push({ text: '→ PINTU KELUAR', bg: '#1d4ed8', w: 2.3, h: 0.44, x: w2x, y: w2y, z: w2z, rotY: yaw + Math.PI });
        // Seal Paid Concourse & JPO Stair 1 outer perimeter so access is strictly through Entrance/Exit gates
        addSafetyFence(H.backU, 2.4, H.backU, H.wallZ0, lc, 1.42);
        addSafetyFence(H.trackU, H.concourseZ0, H.trackU, H.wallZ0, lc, 1.42);
        addSafetyFence(frontPsdU, H.concourseZ0, H.trackU, H.concourseZ0, lc, 1.32);
        addSafetyFence(H.backU, 2.4, -7.1, 2.4, lc, 1.35);
        addSafetyFence(-5.2, 2.4, backRailU, 2.4, lc, 1.35);
        addSafetyFence(-7.12, 0.2, -7.12, 2.4, steelMid, 1.15);
        addSafetyFence(-5.18, 0.2, -5.18, 2.4, steelMid, 1.15);
        addSafetyFence(-7.12, 0.2, -5.18, 0.2, steelMid, 0.96);

        // Shared glazed wall helper
        const buildHallSideWall = (u: number, z0: number, z1: number, wallCol: number) => {
          const sLen = z1 - z0;
          const sMid = (z0 + z1) * 0.5;
          add(boxGeo(wallC, sillY - Y, sLen), Lu(u, (sillY + Y) / 2, sMid), wallCol);
          parts.glass.add(boxGeo(0.07, headY - sillY, sLen - 0.22), Lu(u, (sillY + headY) / 2, sMid));
          add(boxGeo(wallC, wallTop - headY, sLen), Lu(u, (headY + wallTop) / 2, sMid), wallCol);
          add(boxGeo(wallC + 0.05, 0.35, sLen + 0.02), Lu(u, Y + 0.175, sMid), lowerWall);
          add(boxGeo(wallC + 0.04, 0.1, sLen + 0.04), Lu(u, sillY, sMid), alu);
          add(boxGeo(wallC + 0.04, 0.1, sLen + 0.04), Lu(u, headY, sMid), alu);
          add(boxGeo(wallC + 0.04, 0.17, sLen + 0.02), Lu(u, wallTop - 0.1, sMid), lc);
          const bays = Math.max(2, Math.round(sLen / 2.3));
          for (let i = 1; i < bays; i++) {
            add(boxGeo(0.12, headY - sillY, 0.1), Lu(u, (sillY + headY) / 2, z0 + (sLen * i) / bays), steel);
          }
        };
        const buildFrontWallSeg = (u0: number, u1: number, fCz: number, wallCol: number) => {
          const w = Math.abs(u1 - u0);
          if (w < 0.08) return;
          const mid = (u0 + u1) / 2;
          add(boxGeo(w, sillY - Y, wallC), Lu(mid, (sillY + Y) / 2, fCz), wallCol);
          parts.glass.add(boxGeo(Math.max(0.06, w - 0.2), headY - sillY, 0.07), Lu(mid, (sillY + headY) / 2, fCz));
          add(boxGeo(w, wallTop - headY, wallC), Lu(mid, (headY + wallTop) / 2, fCz), wallCol);
          add(boxGeo(w + 0.02, 0.35, wallC + 0.04), Lu(mid, Y + 0.175, fCz), lowerWall);
          add(boxGeo(w + 0.02, 0.1, wallC + 0.06), Lu(mid, sillY, fCz), alu);
          add(boxGeo(w + 0.02, 0.1, wallC + 0.06), Lu(mid, headY, fCz), alu);
          add(boxGeo(w + 0.02, 0.17, wallC + 0.06), Lu(mid, wallTop - 0.1, fCz), lc);
        };
        const buildDoorFrame = (cU: number, dHalf: number, fCz: number, wallCol: number, frameCol: number) => {
          const dL = cU - dHalf;
          const dR = cU + dHalf;
          add(boxGeo(2 * dHalf + 0.32, wallTop - 3.02, wallC), Lu(cU, (wallTop + 3.02) / 2, fCz), wallCol);
          add(boxGeo(2 * dHalf + 0.34, 0.14, wallC + 0.06), Lu(cU, 3.02, fCz), frameCol);
          add(boxGeo(2 * dHalf + 0.34, 0.17, wallC + 0.06), Lu(cU, wallTop - 0.1, fCz), lc);
          for (const du of [dL - 0.06, dR + 0.06]) {
            add(boxGeo(0.16, 3.06 - Y, wallC + 0.08), Lu(du, (3.06 + Y) / 2, fCz), steel);
          }
          for (const du of [dL + 0.28, dR - 0.28]) {
            parts.glass.add(boxGeo(0.38, 2.4, 0.05), Lu(du, Y + 1.36, fCz - 0.04));
            for (const fu of [-0.19, 0.19]) add(boxGeo(0.055, 2.54, 0.07), Lu(du + fu, Y + 1.41, fCz - 0.04), alu);
            add(boxGeo(0.44, 0.06, 0.07), Lu(du, Y + 2.66, fCz - 0.04), alu);
          }
        };

        // 2. WING 1 — GEDUNG MASUK (Departure Entrance & Ticket Building: u = -7.6 .. -2.1)
        const inW = H.inInnerU - H.backU;
        const inMidZ = (H.wallZ0 + H.frontZ) * 0.5;
        const inLen = H.frontZ - H.wallZ0 + 0.55;
        const inFrontCz = H.frontZ - wallC / 2;
        const inFrontOuterZ = H.frontZ + 0.03;
        add(boxGeo(inW + 0.4, 0.1, inLen), Lu(H.doorCenterU, 0.04, inMidZ), 0x94a3b8);
        add(boxGeo(inW + 0.16, 0.14, inLen - 0.2), Lu(H.doorCenterU, Y - 0.07, inMidZ), 0xdbe2ea);
        // Entrance plaza steps + green arrival runner
        add(boxGeo(inW + 1.2, 0.12, 2.4), Lu(H.doorCenterU, 0.06, H.frontZ + 1.2), 0xcbd5e1);
        add(boxGeo(inW + 1.3, 0.06, 0.7), Lu(H.doorCenterU, 0.03, H.frontZ + 2.7), 0xaeb7c2);
        add(boxGeo(1.75, 0.025, 2.5), Lu(H.doorCenterU, 0.126, H.frontZ + 1.35), 0x16a34a);
        buildHallSideWall(H.backU, H.wallZ0, inFrontCz, cream);
        buildHallSideWall(H.inInnerU, H.wallZ0, inFrontCz, cream);
        buildFrontWallSeg(H.backU, H.doorCenterU - H.doorHalf, inFrontCz, cream);
        buildFrontWallSeg(H.doorCenterU + H.doorHalf, H.inInnerU, inFrontCz, cream);
        buildDoorFrame(H.doorCenterU, H.doorHalf, inFrontCz, cream, 0x15803d);
        for (const cu of [H.backU, H.inInnerU]) {
          add(boxGeo(0.32, wallTop - Y, 0.36), Lu(cu, (wallTop + Y) / 2, H.frontZ - 0.05), lowerWall);
        }
        // Entrance Hall Clock
        const clockU = H.doorCenterU + 2.05;
        add(cylGeo(0.28, 0.28, 0.07, 20), L(s * clockU, 2.45, inFrontOuterZ, 0, Math.PI / 2), steel);
        add(cylGeo(0.23, 0.23, 0.035, 20), L(s * clockU, 2.45, inFrontOuterZ + 0.05, 0, Math.PI / 2), 0xf8fafc);
        add(boxGeo(0.035, 0.14, 0.025), L(s * clockU, 2.5, inFrontOuterZ + 0.09), 0x0f172a);
        add(boxGeo(0.1, 0.03, 0.025), L(s * clockU + 0.04, 2.45, inFrontOuterZ + 0.09), 0x0f172a);
        // Entrance Roof & Glazed Lantern
        const inRoofY = wallTop + 0.19;
        const inRoofMidZ = (H.roofZ0 + H.roofZ1) * 0.5;
        const inRoofLen = H.roofZ1 - H.roofZ0;
        add(boxGeo(inW + 0.7, 0.28, inRoofLen), Lu(H.doorCenterU, inRoofY, inRoofMidZ), 0xf1f5f9);
        add(boxGeo(inW + 0.74, 0.22, 0.16), Lu(H.doorCenterU, inRoofY, H.roofZ1), 0x15803d);
        add(boxGeo(inW + 0.74, 0.22, 0.16), Lu(H.doorCenterU, inRoofY, H.roofZ0), lc);
        add(boxGeo(2.4, 0.56, inRoofLen - 1.4), Lu(H.doorCenterU, inRoofY + 0.36, inRoofMidZ), 0xe2e8f0);
        add(boxGeo(2.5, 0.12, inRoofLen - 1.2), Lu(H.doorCenterU, inRoofY + 0.68, inRoofMidZ), 0x15803d);
        for (const cu of [H.backU + 0.5, H.inInnerU - 0.5]) {
          add(boxGeo(0.2, wallTop - Y, 0.2), Lu(cu, (wallTop + Y) / 2, H.frontZ + 1.0), steel);
          add(boxGeo(0.32, 0.14, 0.32), Lu(cu, Y + 0.07, H.frontZ + 1.0), steelMid);
        }
        for (const lz of [11.8, 14.3, 16.9]) {
          add(boxGeo(1.4, 0.06, 1.5), Lu(H.doorCenterU, 4.44, lz), 0xfff3c9, 1.15);
        }
        const [dInX, dInY, dInZ] = W(s * H.doorCenterU, 3.16, inFrontOuterZ + 0.01);
        parts.signs.push({ text: '↑ PINTU MASUK', bg: '#15803d', fg: '#ffffff', w: 2.35, h: 0.42, x: dInX, y: dInY, z: dInZ, rotY: yaw });
        const [hx, hy, hz] = W(s * H.doorCenterU, 3.88, inFrontOuterZ);
        parts.art.push({
          kind: 'header',
          w: 4.35,
          h: 0.78,
          x: hx,
          y: hy,
          z: hz,
          rotY: yaw,
          text: stopDirWithPlatform(stop),
          sub: stop.lineCode,
          bg: stop.lineColor,
        });
        const [mx, my, mz] = W(s * H.doorCenterU, inRoofY, H.roofZ1 + 0.1);
        parts.signs.push({ text: `K1 · ${stopDirLabel(stop).toUpperCase()}`, bg: '#db2777', w: 3.4, h: 0.5, x: mx, y: my, z: mz, rotY: yaw });

        // Dedicated MASUK Turnstile Bank inside Entrance Building (gateZ = 10.65)
        const gateZ = H.gateZ;
        const inGateMinU = H.backU + wallC / 2;
        const inGateMaxU = H.inInnerU - wallC / 2;
        const addPartition = (u0: number, u1: number) => {
          const w = u1 - u0;
          if (w < 0.04) return;
          const mid = (u0 + u1) / 2;
          add(boxGeo(w, 0.14, 0.1), Lu(mid, Y + 0.07, gateZ), steelMid);
          add(boxGeo(w, 0.08, 0.1), Lu(mid, 1.13, gateZ), steel);
          parts.glass.add(boxGeo(Math.max(0.05, w - 0.08), 0.82, 0.06), Lu(mid, 0.59, gateZ));
          add(boxGeo(0.09, 1.04, 0.12), Lu(u0 + 0.045, 0.64, gateZ), steel);
          add(boxGeo(0.09, 1.04, 0.12), Lu(u1 - 0.045, 0.64, gateZ), steel);
        };
        for (const pu of H.inGatePedU) {
          add(boxGeo(0.24, 0.94, 1.24), Lu(pu, Y + 0.47, gateZ), 0xcbd5e1);
          add(boxGeo(0.27, 0.12, 1.28), Lu(pu, 0.2, gateZ), steel);
          add(boxGeo(0.27, 0.08, 1.26), Lu(pu, Y + 0.96, gateZ), 0x1e293b);
          add(boxGeo(0.15, 0.035, 0.24), Lu(pu, Y + 1.03, gateZ + 0.42), 0x22c55e, 1.25);
          add(boxGeo(0.14, 0.22, 0.04), Lu(pu, Y + 0.84, gateZ + 0.635), 0x22c55e, 1.5);
          add(boxGeo(0.15, 0.035, 0.24), Lu(pu, Y + 1.03, gateZ - 0.42), 0xef4444, 1.25);
          add(boxGeo(0.14, 0.22, 0.04), Lu(pu, Y + 0.84, gateZ - 0.635), 0xef4444, 1.5);
        }
        addPartition(inGateMinU, H.inGatePedU[0] - H.gatePedHalfW);
        addPartition(H.inGatePedU[2] + H.gatePedHalfW, inGateMaxU);
        for (const pu of [inGateMinU, inGateMaxU]) add(boxGeo(0.1, 1.55, 0.12), Lu(pu, 1.9, gateZ), steel);
        add(boxGeo(inGateMaxU - inGateMinU, 0.13, 0.16), Lu(H.doorCenterU, 2.72, gateZ), 0x15803d);
        const [giX, giY, giZ] = W(s * H.doorCenterU, 2.98, gateZ + 0.05);
        parts.signs.push({ text: '↑ MASUK · TAP KARTU', bg: '#15803d', fg: '#ffffff', w: 2.8, h: 0.48, x: giX, y: giY, z: giZ, rotY: yaw });
        const [pInX, pInY, pInZ] = W(s * H.doorCenterU, 2.98, gateZ - 0.1);
        parts.signs.push({ text: '✕ KHUSUS MASUK', bg: '#991b1b', fg: '#ffffff', w: 2.5, h: 0.46, x: pInX, y: pInY, z: pInZ, rotY: yaw + Math.PI });
        // Green floor lanes & directional chevrons inside Entrance Hall
        add(boxGeo(3.2, 0.022, 6.4), Lu(H.doorCenterU, Y + 0.011, 14.7), 0x16a34a);
        for (const az of [12.3, 14.3, 16.3]) {
          for (const laneU of [-6.0, -3.9]) {
            add(boxGeo(0.45, 0.028, 0.15), L(s * laneU - 0.16, Y + 0.014, az, 0.55), 0xf8fafc);
            add(boxGeo(0.45, 0.028, 0.15), L(s * laneU + 0.16, Y + 0.014, az, -0.55), 0xf8fafc);
          }
        }

        // Mesin Tiket KMT & Loket Tiket inside the Entrance Hall
        const tkBase = new Mat4().copy(base).multiply(trs(s * H.ticketU, 0, H.ticketZ, s * Math.PI * 0.5));
        const TL = (x: number, y: number, z: number) => new Mat4().copy(tkBase).multiply(trs(x, y, z));
        add(boxGeo(0.76, 1.72, 0.56), TL(0, Y + 0.86, 0), 0x1e293b);
        add(boxGeo(0.8, 0.18, 0.6), TL(0, Y + 1.79, 0), lc);
        add(boxGeo(0.46, 0.48, 0.04), TL(0, Y + 1.3, 0.29), 0x38bdf8, 1.15);
        add(boxGeo(0.18, 0.16, 0.05), TL(0.2, Y + 0.86, 0.29), 0xfbbf24, 0.9);
        add(boxGeo(0.28, 0.08, 0.04), TL(-0.14, Y + 0.82, 0.29), 0x0f172a);
        const [tx, ty, tz] = W(s * H.ticketU, 2.3, H.ticketZ);
        parts.signs.push({ text: 'TIKET', bg: '#0284c7', w: 1.05, h: 0.36, x: tx, y: ty, z: tz, rotY: faceYaw });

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
        bench(s * -2.65, 14.8, 2.8, s);
        add(boxGeo(0.05, 1.56, 1.24), Lu(H.backU + wallC / 2 + 0.03, 1.96, 12.2), dark);
        poster('posterRoute', s * (H.backU + wallC / 2 + 0.07), 1.96, 12.2, 1.15, 1.5);
        const swZ = 15.8;
        add(boxGeo(1.94, 0.46, 0.08), Lu(H.doorCenterU, 3.44, swZ), 0x0f766e);
        const [sx, sy, sz] = W(s * H.doorCenterU, 3.44, swZ + 0.05);
        parts.signs.push({ text: 'LOKET & MASUK', bg: '#0f766e', w: 1.86, h: 0.42, x: sx, y: sy, z: sz, rotY: yaw });

        // 3. OPEN-AIR LANDSCAPED BREEZEWAY COURTYARD separating Entrance Building & Exit Pavilion (u = -2.1 .. +0.1)
        const gapU = (H.inInnerU + H.outInnerU) * 0.5; // -1.0
        const gapW = H.outInnerU - H.inInnerU; // 2.2m
        add(boxGeo(gapW - 0.1, 0.08, 9.6), Lu(gapU, 0.04, 14.6), 0xcbd5e1);
        // Glass security fence along gateZ closing the paid/unpaid gap between the two separate buildings
        addPartition(H.inInnerU, H.outInnerU);
        // Decorative stone planter courtyard island between the two entrances
        add(boxGeo(1.2, 0.44, 3.6), Lu(gapU, 0.24, 15.2), 0x94a3b8);
        add(boxGeo(0.95, 0.06, 3.3), Lu(gapU, 0.45, 15.2), 0x4b3b2c);
        for (const pz of [14.0, 15.2, 16.4]) {
          add(boxGeo(0.82, 0.42, 0.9), Lu(gapU, 0.68, pz), pz === 15.2 ? 0x3f8f47 : 0x5aad52);
        }

        // 4. WING 2 — PAVILIUN KELUAR (Physically Separate Arrival Exit Pavilion: u = 0.1 .. 3.3)
        const outW = H.trackU - H.outInnerU;
        const outMidZ = (H.wallZ0 + H.exitFrontZ) * 0.5;
        const outLen = H.exitFrontZ - H.wallZ0 + 0.5;
        const outFrontCz = H.exitFrontZ - wallC / 2;
        const outFrontOuterZ = H.exitFrontZ + 0.03;
        add(boxGeo(outW + 0.3, 0.1, outLen), Lu(H.exitCenterU, 0.04, outMidZ), 0x94a3b8);
        add(boxGeo(outW + 0.12, 0.14, outLen - 0.18), Lu(H.exitCenterU, Y - 0.07, outMidZ), 0xe2e8f0);
        // Dedicated Arrival Exit forecourt steps & blue arrival carpet
        add(boxGeo(outW + 0.9, 0.12, 2.2), Lu(H.exitCenterU, 0.06, H.exitFrontZ + 1.1), 0xcbd5e1);
        add(boxGeo(outW + 1.0, 0.06, 0.65), Lu(H.exitCenterU, 0.03, H.exitFrontZ + 2.5), 0xaeb7c2);
        add(boxGeo(1.5, 0.025, 2.3), Lu(H.exitCenterU, 0.126, H.exitFrontZ + 1.2), 0x2563eb);
        buildHallSideWall(H.outInnerU, H.wallZ0, outFrontCz, exitWall);
        buildHallSideWall(H.trackU, H.wallZ0, outFrontCz, exitWall);
        buildFrontWallSeg(H.outInnerU, H.exitCenterU - H.exitDoorHalf, outFrontCz, exitWall);
        buildFrontWallSeg(H.exitCenterU + H.exitDoorHalf, H.trackU, outFrontCz, exitWall);
        buildDoorFrame(H.exitCenterU, H.exitDoorHalf, outFrontCz, exitWall, 0x1d4ed8);
        // Distinct lower modern flat-arch roof over Exit Pavilion (clearly separate silhouette from Entrance Hall!)
        const outRoofY = wallTop - 0.25;
        const outRoofMidZ = (H.roofZ0 + H.exitRoofZ1) * 0.5;
        const outRoofLen = H.exitRoofZ1 - H.roofZ0;
        add(boxGeo(outW + 0.6, 0.24, outRoofLen), Lu(H.exitCenterU, outRoofY, outRoofMidZ), 0xf8fafc);
        add(boxGeo(outW + 0.64, 0.2, 0.16), Lu(H.exitCenterU, outRoofY, H.exitRoofZ1), 0x1d4ed8);
        add(boxGeo(outW + 0.64, 0.2, 0.16), Lu(H.exitCenterU, outRoofY, H.roofZ0), 0x1d4ed8);
        for (const cu of [H.outInnerU + 0.35, H.trackU - 0.35]) {
          add(boxGeo(0.18, outRoofY - Y - 0.1, 0.18), Lu(cu, (outRoofY + Y) / 2, H.exitFrontZ + 0.9), steel);
        }
        for (const lz of [12.0, 15.2]) {
          add(boxGeo(1.1, 0.05, 1.3), Lu(H.exitCenterU, outRoofY - 0.22, lz), 0xe0f2fe, 0.95);
        }
        const [dOutX, dOutY, dOutZ] = W(s * H.exitCenterU, 3.16, outFrontOuterZ + 0.01);
        parts.signs.push({ text: 'PINTU KELUAR · KEDATANGAN', bg: '#b91c1c', fg: '#ffffff', w: 2.85, h: 0.44, x: dOutX, y: dOutY, z: dOutZ, rotY: yaw });

        // Dedicated KELUAR Turnstile Bank inside Exit Pavilion (gateZ = 10.65)
        const outGateMinU = H.outInnerU + wallC / 2;
        const outGateMaxU = H.trackU - wallC / 2;
        for (const pu of H.outGatePedU) {
          add(boxGeo(0.24, 0.94, 1.24), Lu(pu, Y + 0.47, gateZ), 0xcbd5e1);
          add(boxGeo(0.27, 0.12, 1.28), Lu(pu, 0.2, gateZ), steel);
          add(boxGeo(0.27, 0.08, 1.26), Lu(pu, Y + 0.96, gateZ), 0x1e293b);
          // Platform side (-Z): bright cyan/green tap-out go; street side (+Z): red stop
          add(boxGeo(0.15, 0.035, 0.24), Lu(pu, Y + 1.03, gateZ - 0.42), 0x38bdf8, 1.25);
          add(boxGeo(0.14, 0.22, 0.04), Lu(pu, Y + 0.84, gateZ - 0.635), 0x38bdf8, 1.5);
          add(boxGeo(0.15, 0.035, 0.24), Lu(pu, Y + 1.03, gateZ + 0.42), 0xef4444, 1.25);
          add(boxGeo(0.14, 0.22, 0.04), Lu(pu, Y + 0.84, gateZ + 0.635), 0xef4444, 1.5);
        }
        addPartition(outGateMinU, H.outGatePedU[0] - H.gatePedHalfW);
        addPartition(H.outGatePedU[2] + H.gatePedHalfW, outGateMaxU);
        for (const pu of [outGateMinU, outGateMaxU]) add(boxGeo(0.1, 1.55, 0.12), Lu(pu, 1.9, gateZ), steel);
        add(boxGeo(outGateMaxU - outGateMinU, 0.13, 0.16), Lu(H.exitCenterU, 2.72, gateZ), 0x1d4ed8);
        const [pOutX, pOutY, pOutZ] = W(s * H.exitCenterU, 2.98, gateZ - 0.1);
        parts.signs.push({ text: '↑ KELUAR · TAP-OUT', bg: '#1d4ed8', fg: '#ffffff', w: 2.35, h: 0.48, x: pOutX, y: pOutY, z: pOutZ, rotY: yaw + Math.PI });
        const [goX, goY, goZ] = W(s * H.exitCenterU, 2.98, gateZ + 0.05);
        parts.signs.push({ text: '✕ KHUSUS KELUAR', bg: '#b91c1c', fg: '#ffffff', w: 2.35, h: 0.46, x: goX, y: goY, z: goZ, rotY: yaw });
        // Blue floor lanes & directional exit chevrons
        add(boxGeo(2.05, 0.022, 5.4), Lu(H.exitCenterU, Y + 0.011, 14.1), 0x2563eb);
        for (const az of [12.3, 14.1, 15.9]) {
          for (const laneU of [0.88, 1.92]) {
            add(boxGeo(0.36, 0.028, 0.14), L(s * laneU - 0.13, Y + 0.014, az, -0.55), 0xf8fafc);
            add(boxGeo(0.36, 0.028, 0.14), L(s * laneU + 0.13, Y + 0.014, az, 0.55), 0xf8fafc);
          }
        }
        bench(s * 2.25, 14.2, 2.4, s);
      } else {
        // ---- MRT / LRT ground station: ENCLOSED CONCOURSE + SEPARATE PINTU MASUK & PINTU KELUAR PAVILIONS ----
        const M = METRO_CONCOURSE;
        const gateZ = M.gateZ;
        const concourseU0 = M.inU0;
        const concourseU1 = stop.lineId === 'm2' ? 4.0 : M.outU1;
        const concourseW = concourseU1 - concourseU0;
        const concourseCx = s * (concourseU0 + concourseU1) * 0.5;
        const is4 = stationHasFourTracks(stop);

        // Helper for glazed safety fence enclosing paid concourse & street-level pad edges
        const addConcourseFence = (u0: number, z0: number, u1: number, z1: number, topY = 1.28) => {
          const du = u1 - u0;
          const dzSpan = z1 - z0;
          const alongU = Math.abs(du) >= Math.abs(dzSpan);
          const lenF = alongU ? Math.abs(du) : Math.abs(dzSpan);
          if (lenF < 0.08) return;
          const mu = (u0 + u1) * 0.5;
          const mz = (z0 + z1) * 0.5;
          const sx = alongU ? lenF : 0.1;
          const sz = alongU ? 0.1 : lenF;
          add(boxGeo(sx, 0.38, sz), L(s * mu, 0.31, mz), steel);
          parts.glass.add(boxGeo(alongU ? Math.max(0.05, sx - 0.08) : 0.05, topY - 0.56, alongU ? 0.05 : Math.max(0.05, sz - 0.08)), L(s * mu, 0.5 + (topY - 0.56) * 0.5, mz));
          add(boxGeo(sx + 0.02, 0.07, sz + 0.02), L(s * mu, topY - 0.035, mz), lc);
          const posts = Math.max(2, Math.round(lenF / 2.4) + 1);
          for (let i = 0; i < posts; i++) {
            const t = posts === 1 ? 0.5 : i / (posts - 1);
            add(boxGeo(0.09, topY - 0.12, 0.09), L(s * (u0 + du * t), 0.12 + (topY - 0.12) * 0.5, z0 + dzSpan * t), steel);
          }
        };

        // 1. Wide covered Paid Concourse Plaza linking Platform 1 + Stairs + JPO/Tunnel to BOTH Entrance & Exit Pavilions
        add(boxGeo(concourseW + 0.24, 0.06, 4.1), L(concourseCx, 0.03, 6.25), 0x9aa3ad);
        add(boxGeo(concourseW, 0.12, 3.9), L(concourseCx, 0.06, 6.25), 0xd4dae2);
        add(boxGeo(concourseW - 0.2, 0.022, 2.8), L(concourseCx, 0.132, 6.25), 0xe2e8f0);
        add(boxGeo(concourseW - 0.5, 0.025, 0.2), L(concourseCx, 0.138, 5.45), 0xfbbf24);
        add(boxGeo(1.8, 0.025, 2.8), L(s * M.inCenterU, 0.136, 6.8), 0x16a34a);
        add(boxGeo(1.8, 0.025, 2.8), L(s * M.outCenterU, 0.136, 6.8), 0x2563eb);
        // Connecting light weather canopy over paid concourse apron (between platform edge & gates)
        add(boxGeo(concourseW + 0.2, 0.18, 2.45), L(concourseCx, 3.22, 7.15), white);
        add(boxGeo(concourseW + 0.24, 0.07, 2.49), L(concourseCx, 3.34, 7.15), lc);
        for (const postU of [M.inU0, M.inU1, M.outU0, M.outU1]) {
          add(boxGeo(0.11, 3.12, 0.11), L(s * postU, 1.65, 6.1), steel);
        }

        // Helper for full glass partition across gateZ
        const addMetroBarrier = (u0: number, u1: number) => {
          const w = u1 - u0;
          if (w < 0.04) return;
          const mid = (u0 + u1) * 0.5;
          add(boxGeo(w, 0.14, 0.09), L(s * mid, 0.18, gateZ), steelMid);
          add(boxGeo(w, 0.08, 0.1), L(s * mid, 1.08, gateZ), steel);
          parts.glass.add(boxGeo(Math.max(0.05, w - 0.06), 0.84, 0.06), L(s * mid, 0.59, gateZ));
          add(boxGeo(0.08, 0.98, 0.1), L(s * (u0 + 0.04), 0.6, gateZ), steel);
          add(boxGeo(0.08, 0.98, 0.1), L(s * (u1 - 0.04), 0.6, gateZ), steel);
        };
        if (concourseU1 > M.outU1) addMetroBarrier(M.outU1, concourseU1);

        // Seal Paid Concourse perimeter sides & back edge + ground shelter pad ends
        addConcourseFence(M.inU0, 4.3, M.inU0, gateZ, 1.35);
        const eastWallZ0 = is4 && stop.lineId !== 'm2' ? 4.3 : 6.32;
        addConcourseFence(concourseU1, eastWallZ0, concourseU1, gateZ, 1.35);
        const backEndU = is4 && stop.lineId !== 'm2' ? concourseU1 : stop.lineId === 'm2' ? 3.2 : stop.lineId === 'mrt' ? 1.4 : 1.5;
        addConcourseFence(M.inU0, 4.3, -5.05, 4.3, 1.32);
        addConcourseFence(-3.35, 4.3, backEndU, 4.3, 1.32);
        addConcourseFence(-1.42, -6.32, 1.42, -6.32, 1.24);
        addConcourseFence(-1.32, -6.32, -1.32, -5.75, 1.24);
        if ((is4 && stop.lineId !== 'm2') || (!isMrtStop && stop.lineId === 'm2')) {
          addConcourseFence(1.36, -6.32, 1.36, stop.lineId === 'm2' ? 4.3 : 6.32, 1.22);
        } else if (isMrtStop && stop.lineId === 'm2') {
          for (const [z0, z1] of [
            [-3.9, -2.2],
            [2.2, 4.0],
          ]) {
            const lenS = z1 - z0;
            const midZ = (z0 + z1) * 0.5;
            add(boxGeo(0.1, 0.36, lenS), L(s * 1.36, 0.3, midZ), steel);
            parts.glass.add(boxGeo(0.05, 0.74, lenS - 0.06), L(s * 1.36, 0.86, midZ));
            add(boxGeo(0.08, 0.06, lenS), L(s * 1.36, 1.24, midZ), lc);
          }
        }

        // 2. PAVILION A — PINTU MASUK (Dedicated Entrance & Ticket Pavilion: u = -6.2 .. -2.5)
        const inW = M.inU1 - M.inU0;
        const inMidZ = (gateZ + M.inFrontZ) * 0.5;
        const inLen = M.inFrontZ - gateZ + 0.35;
        add(boxGeo(inW + 0.2, 0.06, inLen + 0.6), L(s * M.inCenterU, 0.03, inMidZ + 0.2), 0x9aa3ad);
        add(boxGeo(inW, 0.12, inLen + 0.5), L(s * M.inCenterU, 0.06, inMidZ + 0.2), 0xdbe2ea);
        // Dedicated Entrance Roof + Side Glazing
        add(boxGeo(inW + 0.36, 0.22, inLen + 0.55), L(s * M.inCenterU, 3.24, inMidZ + 0.15), white);
        add(boxGeo(inW + 0.4, 0.09, inLen + 0.6), L(s * M.inCenterU, 3.38, inMidZ + 0.15), 0x15803d);
        add(boxGeo(0.32, 0.04, inLen - 0.4), L(s * M.inCenterU, 3.11, inMidZ), 0xfff4cf, 0.85);
        for (const sideU of [M.inU0, M.inU1]) {
          add(boxGeo(0.11, 3.12, 0.11), L(s * sideU, 1.65, M.inFrontZ), steel);
          parts.glass.add(boxGeo(0.06, 2.1, inLen - 0.3), L(s * sideU, 1.85, inMidZ));
          add(boxGeo(0.12, 0.55, inLen - 0.2), L(s * sideU, 0.42, inMidZ), 0x475569);
        }
        const [ex, ey, ez] = W(s * M.inCenterU, 3.18, M.inFrontZ + 0.35);
        parts.signs.push({
          text: `${stop.lineCode} → ${stopDestination(stop).toUpperCase()}`,
          bg: stop.lineColor,
          w: 3.55,
          h: 0.44,
          x: ex,
          y: ey,
          z: ez,
          rotY: yaw,
        });
        const [eInX, eInY, eInZ] = W(s * M.inCenterU, 2.66, M.inFrontZ + 0.37);
        parts.signs.push({ text: '↑ PINTU MASUK', bg: '#15803d', fg: '#ffffff', w: 2.3, h: 0.4, x: eInX, y: eInY, z: eInZ, rotY: yaw });

        // Entry Gate Bank (3 pedestals, 2 green tap-in lanes)
        for (const u of M.inGatePedU) {
          const px = s * u;
          add(boxGeo(0.22, 0.96, 1.0), L(px, 0.6, gateZ), 0xcbd5e1);
          add(boxGeo(0.24, 0.12, 1.04), L(px, 0.18, gateZ), steel);
          add(boxGeo(0.24, 0.06, 1.02), L(px, 1.09, gateZ), 0x1e293b);
          add(boxGeo(0.14, 0.03, 0.22), L(px, 1.13, gateZ + 0.32), 0x22c55e, 1.25);
          add(boxGeo(0.13, 0.18, 0.05), L(px, 0.96, gateZ + 0.515), 0x22c55e, 1.5);
          add(boxGeo(0.14, 0.03, 0.22), L(px, 1.13, gateZ - 0.32), 0xef4444, 1.25);
          add(boxGeo(0.13, 0.18, 0.05), L(px, 0.96, gateZ - 0.515), 0xef4444, 1.5);
        }
        addMetroBarrier(M.inU0 + 0.06, M.inGatePedU[0] - 0.11);
        addMetroBarrier(M.inGatePedU[2] + 0.11, M.inU1 - 0.06);
        add(boxGeo(0.09, 1.62, 0.1), L(s * M.inU0, 1.88, gateZ), steel);
        add(boxGeo(0.09, 1.62, 0.1), L(s * M.inU1, 1.88, gateZ), steel);
        add(boxGeo(inW, 0.14, 0.16), L(s * M.inCenterU, 2.68, gateZ), 0x15803d);
        const [giX, giY, giZ] = W(s * M.inCenterU, 2.94, gateZ + 0.05);
        parts.signs.push({ text: '↑ MASUK · TAP-IN', bg: '#15803d', fg: '#ffffff', w: 2.35, h: 0.44, x: giX, y: giY, z: giZ, rotY: yaw });
        const [pInX, pInY, pInZ] = W(s * M.inCenterU, 2.94, gateZ - 0.1);
        parts.signs.push({ text: '✕ KHUSUS MASUK', bg: '#991b1b', fg: '#ffffff', w: 2.15, h: 0.42, x: pInX, y: pInY, z: pInZ, rotY: yaw + Math.PI });
        // Green floor lanes + chevrons inside Entrance Pavilion
        add(boxGeo(2.35, 0.025, 4.4), L(s * M.inCenterU, 0.132, 10.2), 0x16a34a);
        for (const az of [9.2, 10.8, 12.1]) {
          for (const lu of [-5.05, -3.65]) {
            add(boxGeo(0.36, 0.03, 0.13), L(s * lu - 0.14, 0.136, az, 0.55), 0xf8fafc);
            add(boxGeo(0.36, 0.03, 0.13), L(s * lu + 0.14, 0.136, az, -0.55), 0xf8fafc);
          }
        }
        // Mesin Tiket KMT inside Entrance Pavilion against outer wall
        const tkX = s * M.ticketU;
        const tkZ = M.ticketZ;
        const tkBase = new Mat4().copy(base).multiply(trs(tkX, 0, tkZ, s * Math.PI * 0.5));
        const TL = (x: number, y: number, z: number) => new Mat4().copy(tkBase).multiply(trs(x, y, z));
        add(boxGeo(0.76, 1.82, 0.56), TL(0, 1.03, 0), 0x1e293b);
        add(boxGeo(0.78, 0.22, 0.58), TL(0, 1.86, 0), lc);
        add(boxGeo(0.46, 0.48, 0.04), TL(0, 1.38, 0.28), 0x38bdf8, 1.15);
        add(boxGeo(0.18, 0.16, 0.05), TL(0.2, 0.95, 0.28), 0xfbbf24, 0.9);
        add(boxGeo(0.28, 0.08, 0.04), TL(-0.14, 0.92, 0.28), 0x0f172a);
        const [tx, ty, tz] = W(tkX, 2.26, tkZ);
        parts.signs.push({ text: 'TIKET', bg: '#0284c7', w: 1.05, h: 0.36, x: tx, y: ty, z: tz, rotY: yaw + s * Math.PI * 0.5 });

        // 3. CENTRAL OPEN-AIR COURTYARD BREEZEWAY GAP separating Masuk & Keluar Pavilions (u = -2.5 .. -0.7)
        const mGapU = (M.inU1 + M.outU0) * 0.5; // -1.6
        const mGapW = M.outU0 - M.inU1; // 1.8m
        add(boxGeo(mGapW, 0.1, 4.2), L(s * mGapU, 0.05, 10.2), 0xcbd5e1);
        addMetroBarrier(M.inU1, M.outU0);
        // Landscaped courtyard planter in the open gap between the two pavilions
        add(boxGeo(1.05, 0.44, 2.2), L(s * mGapU, 0.28, 10.4), 0x94a3b8);
        add(boxGeo(0.84, 0.06, 1.98), L(s * mGapU, 0.48, 10.4), 0x4b3b2c);
        for (const pz of [9.8, 11.0]) {
          add(boxGeo(0.72, 0.38, 0.78), L(s * mGapU, 0.68, pz), pz > 10.4 ? 0x5aad52 : 0x3f8f47);
        }

        // 4. PAVILION B — PINTU KELUAR (Physically Separate Exit Pavilion: u = -0.7 .. +2.3)
        const outW = M.outU1 - M.outU0;
        const outMidZ = (gateZ + M.outFrontZ) * 0.5;
        const outLen = M.outFrontZ - gateZ + 0.35;
        add(boxGeo(outW + 0.2, 0.06, outLen + 0.55), L(s * M.outCenterU, 0.03, outMidZ + 0.18), 0x9aa3ad);
        add(boxGeo(outW, 0.12, outLen + 0.45), L(s * M.outCenterU, 0.06, outMidZ + 0.18), 0xe2e8f0);
        // Separate Exit Roof Canopy (staggered height & accent band so Masuk vs Keluar read unmistakably!)
        add(boxGeo(outW + 0.32, 0.2, outLen + 0.5), L(s * M.outCenterU, 2.98, outMidZ + 0.15), 0xf8fafc);
        add(boxGeo(outW + 0.36, 0.09, outLen + 0.54), L(s * M.outCenterU, 3.11, outMidZ + 0.15), 0x1d4ed8);
        add(boxGeo(0.28, 0.04, outLen - 0.4), L(s * M.outCenterU, 2.86, outMidZ), 0xe0f2fe, 0.85);
        for (const sideU of [M.outU0, M.outU1]) {
          add(boxGeo(0.11, 2.88, 0.11), L(s * sideU, 1.54, M.outFrontZ), steel);
          parts.glass.add(boxGeo(0.06, 1.9, outLen - 0.3), L(s * sideU, 1.72, outMidZ));
          add(boxGeo(0.12, 0.52, outLen - 0.2), L(s * sideU, 0.4, outMidZ), 0x475569);
        }
        const [ox, oy, oz] = W(s * M.outCenterU, 2.88, M.outFrontZ + 0.32);
        parts.signs.push({ text: 'PINTU KELUAR', bg: '#b91c1c', fg: '#ffffff', w: 2.35, h: 0.44, x: ox, y: oy, z: oz, rotY: yaw });

        // Exit Gate Bank (3 pedestals, 2 blue tap-out lanes)
        for (const u of M.outGatePedU) {
          const px = s * u;
          add(boxGeo(0.22, 0.96, 1.0), L(px, 0.6, gateZ), 0xcbd5e1);
          add(boxGeo(0.24, 0.12, 1.04), L(px, 0.18, gateZ), steel);
          add(boxGeo(0.24, 0.06, 1.02), L(px, 1.09, gateZ), 0x1e293b);
          add(boxGeo(0.14, 0.03, 0.22), L(px, 1.13, gateZ - 0.32), 0x38bdf8, 1.25);
          add(boxGeo(0.13, 0.18, 0.05), L(px, 0.96, gateZ - 0.515), 0x38bdf8, 1.5);
          add(boxGeo(0.14, 0.03, 0.22), L(px, 1.13, gateZ + 0.32), 0xef4444, 1.25);
          add(boxGeo(0.13, 0.18, 0.05), L(px, 0.96, gateZ + 0.515), 0xef4444, 1.5);
        }
        addMetroBarrier(M.outU0 + 0.06, M.outGatePedU[0] - 0.11);
        addMetroBarrier(M.outGatePedU[2] + 0.11, M.outU1 - 0.06);
        add(boxGeo(0.09, 1.62, 0.1), L(s * M.outU0, 1.88, gateZ), steel);
        add(boxGeo(0.09, 1.62, 0.1), L(s * M.outU1, 1.88, gateZ), steel);
        add(boxGeo(outW, 0.14, 0.16), L(s * M.outCenterU, 2.68, gateZ), 0x1d4ed8);
        const [pOutX, pOutY, pOutZ] = W(s * M.outCenterU, 2.92, gateZ - 0.1);
        parts.signs.push({ text: '↑ KELUAR · TAP-OUT', bg: '#1d4ed8', fg: '#ffffff', w: 2.25, h: 0.44, x: pOutX, y: pOutY, z: pOutZ, rotY: yaw + Math.PI });
        const [goX, goY, goZ] = W(s * M.outCenterU, 2.92, gateZ + 0.05);
        parts.signs.push({ text: '✕ KHUSUS KELUAR', bg: '#b91c1c', fg: '#ffffff', w: 2.05, h: 0.42, x: goX, y: goY, z: goZ, rotY: yaw });
        // Blue floor lanes & exit chevrons
        add(boxGeo(2.05, 0.025, 3.8), L(s * M.outCenterU, 0.132, 10.0), 0x2563eb);
        for (const az of [9.0, 10.5, 11.7]) {
          for (const lu of [0.175, 1.425]) {
            add(boxGeo(0.32, 0.03, 0.12), L(s * lu - 0.12, 0.136, az, -0.55), 0xf8fafc);
            add(boxGeo(0.32, 0.03, 0.12), L(s * lu + 0.12, 0.136, az, 0.55), 0xf8fafc);
          }
        }
        bench(s * M.benchU, M.benchZ, 1.8, s);
      }
    }

    add(cylGeo(0.24, 0.21, 0.62, 10), L(-s * 1.02, 0.43, -5.95), steel);
    add(cylGeo(0.26, 0.26, 0.06, 10), L(-s * 1.02, 0.77, -5.95), steelMid);
  } else if (stop.mode === 'angkot') {
    // ---- rural / village angkot stop: warm shaded timber shelter, footpath, route board & shade tree ----
    const rw = 2.6;
    const rd = 5.2;
    const rx = -s * 0.25;
    const edgeX = rx + s * (rw / 2);
    const timber = 0x6b4a2f;
    const timberDark = 0x4b3524;
    const roofCol = 0xa8442e;

    // Paved approach footpath behind the shelter so commuters don't wait on bare grass
    add(boxGeo(4.8, 0.08, 2.2), L(-s * 2.6, 0.04, 0), 0xcbc3b4);
    add(boxGeo(2.8, 0.09, 5.8), L(-s * 0.45, 0.045, 0), 0xd4ccc0);

    // Timber shelter frame & crossbeams
    for (const pz of [-2.2, 2.2]) {
      for (const px of [-s * 1.15, s * 0.6]) {
        add(boxGeo(0.14, 2.48, 0.14), L(px, 1.32, pz), timber);
        add(boxGeo(0.24, 0.14, 0.24), L(px, 0.16, pz), 0x78716c);
      }
      add(boxGeo(1.9, 0.14, 0.14), L(-s * 0.28, 2.52, pz), timberDark);
    }
    for (const px of [-s * 1.15, s * 0.6]) {
      add(boxGeo(0.14, 0.16, 4.55), L(px, 2.52, 0), timberDark);
    }

    // Back windscreen panel framed in wood
    parts.glass.add(boxGeo(0.05, 1.45, 4.0), L(-s * 1.12, 1.56, 0));
    add(boxGeo(0.08, 0.08, 4.15), L(-s * 1.12, 0.82, 0), timber);
    add(boxGeo(0.08, 0.08, 4.15), L(-s * 1.12, 2.3, 0), timber);

    // Pitched terracotta-and-line-accented shade roof + warm lantern strip
    add(boxGeo(rw + 0.35, 0.14, rd + 0.35), L(rx, 2.72, 0, 0, 0, s * -0.14), roofCol);
    add(boxGeo(rw * 0.55, 0.12, rd + 0.42), L(rx - s * 0.18, 2.94, 0), timberDark);
    add(boxGeo(0.16, 0.08, rd + 0.2), L(edgeX + s * 0.12, 2.56, 0), lc);
    add(boxGeo(0.26, 0.05, 3.6), L(rx, 2.48, 0), 0xffe8a3, 0.9);
    header(edgeX + s * 0.18, 2.66, -0.2, 3.4, 0.597);

    // Wooden bench, route board, line badge pole & trash bin
    bench(-s * 0.66, -0.25, 2.6);
    add(boxGeo(0.06, 1.32, 1.08), L(-s * 1.05, 1.58, 1.55), dark);
    poster('posterRoute', -s * 1.01, 1.58, 1.55, 0.95, 1.232);

    add(boxGeo(0.1, 2.35, 0.1), L(-s * 1.12, 1.28, 3.0), timberDark);
    add(boxGeo(0.22, 0.12, 0.22), L(-s * 1.12, 0.16, 3.0), 0x78716c);
    badge(-s * 1.12, 2.7, 3.0, 0.58);

    add(cylGeo(0.22, 0.19, 0.58, 10), L(-s * 1.0, 0.41, -2.75), steel);
    add(cylGeo(0.24, 0.24, 0.05, 10), L(-s * 1.0, 0.725, -2.75), steelMid);

    // Companion shade tree beside the shelter so rural angkot stops always feel welcoming & shaded
    const tx = -s * 2.55;
    const tz = -3.45;
    add(cylGeo(0.18, 0.28, 2.9, 7), L(tx, 1.45, tz), 0x6b4a2f);
    add(boxGeo(2.8, 1.55, 2.8), L(tx, 3.45, tz), 0x3f8f47);
    add(boxGeo(2.1, 1.15, 2.1), L(tx, 4.35, tz), 0x4ea353);
    add(boxGeo(1.2, 0.65, 1.2), L(tx + s * 0.25, 4.95, tz - 0.15), 0x5fb85c);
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
    poster('posterRoute', -s * 0.885, 1.6, 1.42, 0.95, 1.232);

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
        const pylonU = isRailMode(stop.mode) ? s * METRO_CONCOURSE.pylonU : -s * 1.15;
        const pylonZ = isRailMode(stop.mode) ? METRO_CONCOURSE.pylonZ : 6.12;
        addCircle(pylonU, pylonZ, 0.15);
      }
      addCircle(-s * 1.02, -5.95, 0.25);

      if (isMrt) {
        const edgeX = s * (pw / 2 - 0.14);
        for (const [z0, z1] of [
          [-6.32, -3.9],
          [-2.2, 2.2],
          [4.0, 6.32],
        ]) {
          addBox(edgeX, (z0 + z1) / 2, 0.08, (z1 - z0) / 2);
        }
        if (stationHasFourTracks(stop) || stop.lineId === 'm2') {
          for (const [z0, z1] of [
            [-3.9, -2.2],
            [2.2, 4.0],
          ]) {
            addBox(edgeX, (z0 + z1) / 2, 0.08, (z1 - z0) / 2);
          }
        }
      }

      if (isTrain) {
        const H = TRAIN_HALL;
        const wallC = H.wallThick;
        const frontCz = H.frontZ - wallC / 2;
        const outFrontCz = H.exitFrontZ - wallC / 2;
        const inSideMid = (H.wallZ0 + frontCz) / 2;
        const inSideHalf = (frontCz - H.wallZ0) / 2;
        const outSideMid = (H.wallZ0 + outFrontCz) / 2;
        const outSideHalf = (outFrontCz - H.wallZ0) / 2;
        const inDoorL = H.doorCenterU - H.doorHalf;
        const inDoorR = H.doorCenterU + H.doorHalf;
        const outDoorL = H.exitCenterU - H.exitDoorHalf;
        const outDoorR = H.exitCenterU + H.exitDoorHalf;

        // Entrance Hall walls (u = -7.6 .. -2.1)
        addBox(s * H.backU, inSideMid, wallC / 2, inSideHalf);
        addBox(s * H.inInnerU, inSideMid, wallC / 2, inSideHalf);
        addBox(s * ((H.backU + inDoorL) / 2), frontCz, (inDoorL - H.backU) / 2, wallC / 2);
        addBox(s * ((inDoorR + H.inInnerU) / 2), frontCz, (H.inInnerU - inDoorR) / 2, wallC / 2);
        for (const cu of [H.backU + 0.5, H.inInnerU - 0.5]) addCircle(s * cu, H.frontZ + 1.0, 0.13);

        // Exit Pavilion walls (u = +0.1 .. +2.7)
        addBox(s * H.outInnerU, outSideMid, wallC / 2, outSideHalf);
        addBox(s * H.trackU, outSideMid, wallC / 2, outSideHalf);
        addBox(s * ((H.outInnerU + outDoorL) / 2), outFrontCz, (outDoorL - H.outInnerU) / 2, wallC / 2);
        addBox(s * ((outDoorR + H.trackU) / 2), outFrontCz, (H.trackU - outDoorR) / 2, wallC / 2);
        for (const cu of [H.outInnerU + 0.35, H.trackU - 0.35]) addCircle(s * cu, H.exitFrontZ + 0.9, 0.12);

        // Courtyard breezeway planter + walking concourse canopy posts
        addBox(s * ((H.inInnerU + H.outInnerU) * 0.5), 15.2, 0.62, 1.82);
        for (const cu of [H.backU, H.inInnerU, H.outInnerU, H.trackU]) {
          addCircle(s * cu, H.concourseZ0 + 0.4, 0.12);
          addCircle(s * cu, (H.concourseZ0 + H.wallZ0) * 0.5 + 0.4, 0.12);
        }

        // Entrance gate pedestals & partitions + Exit gate pedestals & partitions + courtyard barrier
        const inGateMinU = H.backU + wallC / 2;
        const inGateMaxU = H.inInnerU - wallC / 2;
        addBox(s * ((inGateMinU + (H.inGatePedU[0] - H.gatePedHalfW)) / 2), H.gateZ, (H.inGatePedU[0] - H.gatePedHalfW - inGateMinU) / 2, 0.09);
        addBox(s * ((H.inGatePedU[2] + H.gatePedHalfW + inGateMaxU) / 2), H.gateZ, (inGateMaxU - (H.inGatePedU[2] + H.gatePedHalfW)) / 2, 0.09);
        for (const pu of H.inGatePedU) addBox(s * pu, H.gateZ, 0.12, 0.62);

        addBox(s * ((H.inInnerU + H.outInnerU) * 0.5), H.gateZ, (H.outInnerU - H.inInnerU) * 0.5, 0.09);

        const outGateMinU = H.outInnerU + wallC / 2;
        const outGateMaxU = H.trackU - wallC / 2;
        addBox(s * ((outGateMinU + (H.outGatePedU[0] - H.gatePedHalfW)) / 2), H.gateZ, (H.outGatePedU[0] - H.gatePedHalfW - outGateMinU) / 2, 0.09);
        addBox(s * ((H.outGatePedU[2] + H.gatePedHalfW + outGateMaxU) / 2), H.gateZ, (outGateMaxU - (H.outGatePedU[2] + H.gatePedHalfW)) / 2, 0.09);
        for (const pu of H.outGatePedU) addBox(s * pu, H.gateZ, 0.12, 0.62);

        // Mesin Tiket KMT, Loket, & hall benches
        addBox(s * H.ticketU, H.ticketZ, 0.32, 0.42);
        addBox(s * H.loketU, H.loketZ, 0.6, 1.16);
        addBox(s * -2.65, 14.8, 0.26, 1.4);
        addBox(s * 2.25, 14.2, 0.26, 1.2);

        // K1 perimeter safety railings, track-side PSD, concourse side walls, & JPO Stair 1 court enclosure
        const backRailU = -(pw / 2 - 0.14);
        const frontPsdU = pw / 2 - 0.09;
        addBox(s * backRailU, -5.3, 0.09, 11.1);
        addBox(0, -16.35, (frontPsdU - backRailU) / 2, 0.09);
        addBox(s * frontPsdU, -4.475, 0.09, 11.875);
        addBox(s * H.backU, (2.4 + H.wallZ0) * 0.5, 0.09, (H.wallZ0 - 2.4) * 0.5);
        addBox(s * H.trackU, (H.concourseZ0 + H.wallZ0) * 0.5, 0.09, (H.wallZ0 - H.concourseZ0) * 0.5);
        addBox(s * ((frontPsdU + H.trackU) * 0.5), H.concourseZ0, (H.trackU - frontPsdU) * 0.5, 0.09);
        addBox(s * ((H.backU - 7.1) * 0.5), 2.4, (-7.1 - H.backU) * 0.5, 0.09);
        addBox(s * ((-5.2 + backRailU) * 0.5), 2.4, (backRailU + 5.2) * 0.5, 0.09);
        addBox(s * -7.12, 1.3, 0.09, 1.1);
        addBox(s * -5.18, 1.3, 0.09, 1.1);
      } else if (isRailMode(stop.mode)) {
        const M = METRO_CONCOURSE;
        const gz = M.gateZ;
        const concU1 = stop.lineId === 'm2' ? 4.0 : M.outU1;
        const is4 = stationHasFourTracks(stop);
        // Entry Pavilion gate pedestals + partitions + side walls
        for (const u of M.inGatePedU) addBox(s * u, gz, 0.11, 0.5);
        addBox(s * ((M.inU0 + M.inGatePedU[0] - 0.11) * 0.5), gz, Math.max(0.05, (M.inGatePedU[0] - 0.11 - M.inU0) * 0.5), 0.06);
        addBox(s * ((M.inGatePedU[2] + 0.11 + M.inU1) * 0.5), gz, Math.max(0.05, (M.inU1 - (M.inGatePedU[2] + 0.11)) * 0.5), 0.06);
        addBox(s * M.inU0, (gz + M.inFrontZ) * 0.5, 0.08, (M.inFrontZ - gz) * 0.5);
        addBox(s * M.inU1, (gz + M.inFrontZ) * 0.5, 0.08, (M.inFrontZ - gz) * 0.5);

        // Breezeway glass fence + courtyard planter
        addBox(s * ((M.inU1 + M.outU0) * 0.5), gz, (M.outU0 - M.inU1) * 0.5, 0.06);
        addBox(s * ((M.inU1 + M.outU0) * 0.5), 10.4, 0.54, 1.12);

        // Exit Pavilion gate pedestals + partitions + side walls
        for (const u of M.outGatePedU) addBox(s * u, gz, 0.11, 0.5);
        addBox(s * ((M.outU0 + M.outGatePedU[0] - 0.11) * 0.5), gz, Math.max(0.05, (M.outGatePedU[0] - 0.11 - M.outU0) * 0.5), 0.06);
        addBox(s * ((M.outGatePedU[2] + 0.11 + M.outU1) * 0.5), gz, Math.max(0.05, (M.outU1 - (M.outGatePedU[2] + 0.11)) * 0.5), 0.06);
        addBox(s * M.outU0, (gz + M.outFrontZ) * 0.5, 0.08, (M.outFrontZ - gz) * 0.5);
        addBox(s * M.outU1, (gz + M.outFrontZ) * 0.5, 0.08, (M.outFrontZ - gz) * 0.5);
        if (concU1 > M.outU1) addBox(s * ((M.outU1 + concU1) * 0.5), gz, (concU1 - M.outU1) * 0.5, 0.06);

        // Paid Concourse perimeter side walls & back fences + shelter pad ends
        addBox(s * M.inU0, (4.3 + gz) * 0.5, 0.08, (gz - 4.3) * 0.5);
        const eastWallZ0 = is4 && stop.lineId !== 'm2' ? 4.3 : 6.32;
        addBox(s * concU1, (eastWallZ0 + gz) * 0.5, 0.08, (gz - eastWallZ0) * 0.5);
        const backEndU = is4 && stop.lineId !== 'm2' ? concU1 : stop.lineId === 'm2' ? 3.2 : stop.lineId === 'mrt' ? 1.4 : 1.5;
        addBox(s * ((M.inU0 - 5.05) * 0.5), 4.3, (-5.05 - M.inU0) * 0.5, 0.08);
        addBox(s * ((-3.35 + backEndU) * 0.5), 4.3, (backEndU + 3.35) * 0.5, 0.08);
        addBox(0, -6.32, 1.42, 0.08);
        addBox(-s * 1.32, -6.035, 0.08, 0.285);
        if ((is4 && stop.lineId !== 'm2') || (!isMrt && stop.lineId === 'm2')) {
          const zEnd = stop.lineId === 'm2' ? 4.3 : 6.32;
          addBox(s * 1.36, (-6.32 + zEnd) * 0.5, 0.08, (zEnd + 6.32) * 0.5);
        }

        // Concourse posts
        for (const postU of [M.inU0, M.inU1, M.outU0, M.outU1]) addCircle(s * postU, 6.1, 0.08);
        // Mesin Tiket KMT & bench tucked cleanly along outer walls
        addBox(s * M.ticketU, M.ticketZ, 0.29, 0.39);
        addBox(s * M.benchU, M.benchZ, 0.22, 0.9);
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

export function placePropParts(place: PlaceDef, groundY: number, stopGroundY: number): PropParts {
  const parts = emptyParts();
  const base = trs(place.x, groundY, place.z, place.rotY);
  const L = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) =>
    new Mat4().copy(base).multiply(trs(x, y, z, ry, 1, rx, rz));
  const W = (x: number, y: number, z: number): [number, number, number] => {
    const m = new Mat4().copy(base).multiply(trs(x, y, z));
    return [m[12], m[13], m[14]];
  };

  const w = place.hw * 2;
  const d = place.hd * 2;
  const frontZ = place.hd;

  if (place.id === 'park') {
    // Open-air emerald park gazebo & resting benches (no solid blocking walls)
    parts.solid.add(boxGeo(w + 1.2, 0.12, d + 1.2), L(0, 0.06, 0), 0xd6d3d1);
    parts.solid.add(boxGeo(w + 0.6, 0.16, d + 0.6), L(0, 0.14, 0), 0xe7e5e4);
    for (const sx of [-place.hw + 0.25, place.hw - 0.25]) {
      for (const sz of [-place.hd + 0.25, place.hd - 0.25]) {
        parts.solid.add(boxGeo(0.22, 3.0, 0.22), L(sx, 1.65, sz), 0x57534e);
      }
    }
    // Two-tier pyramid roof
    parts.solid.add(boxGeo(w + 1.4, 0.26, d + 1.4), L(0, 3.25, 0), place.roofHex);
    parts.solid.add(boxGeo(w * 0.68, 0.42, d * 0.68), L(0, 3.58, 0), 0x15803d);
    parts.solid.add(boxGeo(0.45, 0.45, 0.45), L(0, 3.92, 0), 0xfde047);
    // Resting benches inside the shade
    parts.solid.add(boxGeo(2.2, 0.1, 0.55), L(0, 0.62, -1.25), 0xb45309);
    parts.solid.add(boxGeo(2.2, 0.42, 0.1), L(0, 0.88, -1.5), 0x92400e);
    parts.solid.add(boxGeo(0.55, 0.1, 2.0), L(-1.3, 0.62, 0), 0xb45309);
    parts.solid.add(boxGeo(0.55, 0.1, 2.0), L(1.3, 0.62, 0), 0xb45309);
    const [sx, sy, sz] = W(0, 2.75, frontZ + 0.72);
    parts.signs.push({
      text: place.signText,
      bg: place.signBg,
      fg: place.signFg,
      w: 3.0,
      h: 0.68,
      x: sx,
      y: sy,
      z: sz,
      rotY: place.rotY,
    });
  } else {
    // Foundation plinth + accessible entrance ramp
    parts.solid.add(boxGeo(w + 0.9, 0.18, d + 0.9), L(0, 0.09, 0), 0x94a3b8);
    parts.solid.add(boxGeo(w + 0.4, 0.2, d + 0.4), L(0, 0.12, 0), 0xcbd5e1);
    // Wide ramp apron facing front door
    parts.solid.add(boxGeo(2.4, 0.14, 1.5), L(0, 0.07, frontZ + 0.85, 0, -0.07), 0xdbeafe);
    // Main building body
    const wallH = place.id === 'school' ? 4.4 : 3.5;
    parts.solid.add(boxGeo(w, wallH, d), L(0, 0.2 + wallH / 2, 0), place.wallHex);
    // Accent base wainscot trim
    parts.solid.add(boxGeo(w + 0.08, 0.72, d + 0.08), L(0, 0.56, 0), place.accentHex);

    // Distinct roof silhouette per place
    if (place.id === 'home' || place.id === 'clinic') {
      parts.solid.add(boxGeo(w + 1.0, 0.26, d + 1.0), L(0, wallH + 0.3, 0), place.roofHex);
      parts.solid.add(boxGeo(w * 0.76, 0.55, d * 0.68), L(0, wallH + 0.7, 0), place.roofHex);
      parts.solid.add(boxGeo(w * 0.45, 0.42, d * 0.38), L(0, wallH + 1.15, 0), place.accentHex);
    } else if (place.id === 'school') {
      parts.solid.add(boxGeo(w + 1.1, 0.36, d + 1.0), L(0, wallH + 0.36, 0), place.roofHex);
      parts.solid.add(boxGeo(3.2, 1.1, 1.6), L(0, wallH + 1.05, frontZ * 0.45), 0xf8fafc);
      parts.solid.add(boxGeo(3.6, 0.28, 2.0), L(0, wallH + 1.68, frontZ * 0.45), place.accentHex);
      // School clock face accent
      parts.solid.add(cylGeo(0.36, 0.36, 0.14, 12), L(0, wallH + 1.05, frontZ * 0.45 + 0.82, 0, Math.PI / 2), 0xfef08a);
      // Colonnade pillars flanking entrance
      for (const px of [-2.4, -1.35, 1.35, 2.4]) {
        parts.solid.add(boxGeo(0.28, wallH - 0.1, 0.28), L(px, 0.2 + (wallH - 0.1) / 2, frontZ + 0.55), 0xf8fafc);
      }
    } else if (place.id === 'market') {
      parts.solid.add(boxGeo(w + 1.4, 0.34, d + 1.2), L(0, wallH + 0.32, 0), place.roofHex);
      // Striped market awning overhanging entrance
      for (let i = 0; i < 8; i++) {
        const ax = -w / 2 + (i + 0.5) * (w / 8);
        parts.solid.add(
          boxGeo(w / 8, 0.1, 1.8),
          L(ax, 2.7, frontZ + 0.82, 0, 0.14),
          i % 2 === 0 ? 0xd97706 : 0xfef3c7,
        );
      }
      // Colorful produce crates beside market entrance
      parts.solid.add(boxGeo(0.95, 0.55, 0.65), L(-2.4, 0.48, frontZ + 0.55), 0x22c55e);
      parts.solid.add(boxGeo(0.95, 0.55, 0.65), L(2.4, 0.48, frontZ + 0.55), 0xf97316);
      parts.solid.add(boxGeo(0.85, 0.42, 0.55), L(-2.4, 0.92, frontZ + 0.55), 0xeab308);
      parts.solid.add(boxGeo(0.85, 0.42, 0.55), L(2.4, 0.92, frontZ + 0.55), 0xef4444);
    }

    // Clinic medical cross emblem above canopy
    if (place.id === 'clinic') {
      parts.solid.add(boxGeo(1.15, 0.34, 0.12), L(0, 3.35, frontZ + 0.16), 0xef4444);
      parts.solid.add(boxGeo(0.34, 1.15, 0.12), L(0, 3.35, frontZ + 0.16), 0xef4444);
    }

    // Recognizable front door + warm glowing transom + porch awning
    parts.solid.add(boxGeo(1.55, 2.45, 0.16), L(0, 1.42, frontZ + 0.04), 0x334155);
    parts.solid.add(boxGeo(1.18, 2.15, 0.18), L(0, 1.28, frontZ + 0.06), place.id === 'clinic' ? 0x38bdf8 : 0x78350f);
    parts.solid.add(boxGeo(0.12, 0.12, 0.24), L(0.42, 1.25, frontZ + 0.12), 0xfacc15);
    parts.solid.add(boxGeo(1.26, 0.26, 0.16), L(0, 2.42, frontZ + 0.08), 0xfef08a, 1.4);
    // Entrance porch canopy
    parts.solid.add(boxGeo(2.8, 0.14, 1.5), L(0, 2.72, frontZ + 0.72), place.accentHex);
    for (const sx of [-1.25, 1.25]) {
      parts.solid.add(cylGeo(0.065, 0.065, 2.58, 6), L(sx, 1.4, frontZ + 1.32), 0x475569);
    }

    // Flanking windows with warm interior glow hint
    for (const wx of [-w * 0.34, w * 0.34]) {
      parts.solid.add(boxGeo(1.3, 1.1, 0.12), L(wx, 1.85, frontZ + 0.04), 0x1e293b);
      parts.solid.add(boxGeo(1.12, 0.92, 0.14), L(wx, 1.85, frontZ + 0.06), 0xbae6fd, 0.55);
    }

    // Crisp place name sign mounted above the front porch
    const [sx, sy, sz] = W(0, place.id === 'school' ? 3.85 : 3.25, frontZ + 1.38);
    parts.signs.push({
      text: place.signText,
      bg: place.signBg,
      fg: place.signFg,
      w: Math.min(4.2, Math.max(2.6, place.signText.length * 0.26)),
      h: 0.72,
      x: sx,
      y: sy,
      z: sz,
      rotY: place.rotY,
    });
  }

  // Paved stop-to-door walking path with subtle kerb + shade trees along the walk
  const dx = place.stopX - place.doorX;
  const dz = place.stopZ - place.doorZ;
  const pathLen = Math.hypot(dx, dz);
  if (pathLen > 1.5) {
    const midX = (place.doorX + place.stopX) * 0.5;
    const midZ = (place.doorZ + place.stopZ) * 0.5;
    const pathYaw = Math.atan2(dx, dz);
    const midY = (groundY + stopGroundY) * 0.5;
    const pMat = trs(midX, midY, midZ, pathYaw);
    parts.solid.add(boxGeo(2.35, 0.07, pathLen + 0.8), pMat, 0xe2e8f0);
    parts.solid.add(boxGeo(0.18, 0.085, pathLen + 0.6), new Mat4().copy(pMat).multiply(trs(-1.05, 0, 0)), place.accentHex);
    parts.solid.add(boxGeo(0.18, 0.085, pathLen + 0.6), new Mat4().copy(pMat).multiply(trs(1.05, 0, 0)), place.accentHex);
    if (place.shadedPath && pathLen > 8) {
      const steps = Math.max(1, Math.floor(pathLen / 9.5));
      for (let i = 1; i <= steps; i++) {
        const t = i / (steps + 1);
        const side = i % 2 === 0 ? 1 : -1;
        const treeMat = new Mat4().copy(pMat).multiply(trs(side * 1.95, 0, (t - 0.5) * pathLen));
        parts.solid.add(cylGeo(0.16, 0.22, 2.3, 6), new Mat4().copy(treeMat).multiply(trs(0, 1.15, 0)), 0x78350f);
        parts.solid.add(boxGeo(1.9, 1.45, 1.9), new Mat4().copy(treeMat).multiply(trs(0, 2.85, 0, 0.4)), 0x15803d);
        parts.solid.add(boxGeo(1.35, 1.0, 1.35), new Mat4().copy(treeMat).multiply(trs(0.25, 3.65, -0.15, 0.9)), 0x22c55e);
      }
    }
  }

  return parts;
}

export function xformRaw(g: RawGeo, m: Mat4): RawGeo {
  return xformGeo(g, m);
}
