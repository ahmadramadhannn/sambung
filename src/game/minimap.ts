import { WORLD, type WorldData, type BlockKind, type ZoneKind } from './layout';
import { LINES } from './transit';

export interface MapSource {
  x: number;
  z: number;
  yaw: number;
  vehicles: { x: number; z: number; color: number }[];
  route: { x: number; z: number; color: number }[];
}

const BLOCK_COLORS: Record<BlockKind, number> = {
  residential: 0x3a4a5c,
  commercial: 0x455468,
  downtown: 0x55657e,
  campus: 0x3c5a7e,
  market: 0x6e4d3c,
  warehouse: 0x565e6a,
  park: 0x2c6148,
  alun: 0x3a6b4f,
  tower: 0x4b6480,
};

const ZONE_COLORS: Record<ZoneKind, [number, number]> = {
  village: [0x5e4a34, 0.58],
  remote: [0x1c453c, 0.65],
  sawah: [0x2e613b, 0.58],
  plantation: [0x235238, 0.62],
  pasture: [0x476131, 0.55],
  forest: [0x1a4236, 0.68],
  lake: [0x1c3f56, 0.45],
};

const COLOR_CACHE = new Map<number, string>();
const MIN_FRAME_MS = 1000 / 30;
const TWO_PI = Math.PI * 2;
const ARROW_LOGICAL_SIZE = 20;

function css(hex: number, alpha = 1): string {
  if (alpha >= 1) {
    let cached = COLOR_CACHE.get(hex);
    if (!cached) {
      cached = `rgb(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255})`;
      COLOR_CACHE.set(hex, cached);
    }
    return cached;
  }
  return `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${alpha})`;
}

/**
 * Optimized Canvas2D minimap following MDN canvas best practices:
 * - Opaque `{ alpha: false }` contexts (rounded corners handled by CSS)
 * - Pre-rendered static base layer with cached `Path2D` line geometry
 * - Pre-rendered player arrow sprite positioned via `setTransform` (no `save`/`restore` in hot loop)
 * - Zero `clearRect` before full opaque base blit, cached color strings, batched strokes
 * - Dirty-state check + 30fps cap + visibility pause; backing stores released on `destroy()`
 */
export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly base: HTMLCanvasElement;
  private readonly arrow: HTMLCanvasElement;
  private readonly arrowHalfPx: number;
  private readonly size: number;
  private readonly dpr: number;
  private readonly detailed: boolean;
  private readonly scale: number;
  private readonly vehR: number;
  private readonly pad = 6;
  private readonly getSource: () => MapSource;
  private readonly stopHits: { id: string; x: number; y: number }[] = [];
  private readonly world: WorldData;
  private readonly onClick: (e: MouseEvent) => void;
  private readonly vehicleGroups = new Map<number, number[]>();
  private raf = 0;
  private destroyed = false;
  private lastDrawMs = -Infinity;
  private lastSig = '';

  private constructor(
    canvas: HTMLCanvasElement,
    base: HTMLCanvasElement,
    arrow: HTMLCanvasElement,
    size: number,
    dpr: number,
    detailed: boolean,
    world: WorldData,
    getSource: () => MapSource,
    onStopPick?: (stopId: string) => void,
  ) {
    this.canvas = canvas;
    this.base = base;
    this.arrow = arrow;
    this.size = size;
    this.dpr = dpr;
    this.arrowHalfPx = arrow.width * 0.5;
    this.detailed = detailed;
    this.getSource = getSource;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.world = world;
    this.scale = (size - this.pad * 2) / (WORLD.half * 2);
    this.vehR = detailed ? 4.5 : 3;

    if (detailed) {
      const seen = new Set<string>();
      for (const line of LINES) {
        for (const st of line.stops) {
          if (seen.has(st.name)) continue;
          seen.add(st.name);
          this.stopHits.push({ id: st.id, x: this.mapX(st.x), y: this.mapY(st.z) });
        }
      }
    }

    this.onClick = (e) => {
      if (!onStopPick) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * this.size;
      const y = ((e.clientY - rect.top) / rect.height) * this.size;
      let nearest: { id: string; x: number; y: number } | null = null;
      let distance = 16;
      for (const stop of this.stopHits) {
        const d = Math.hypot(x - stop.x, y - stop.y);
        if (d < distance) {
          distance = d;
          nearest = stop;
        }
      }
      if (nearest) onStopPick(nearest.id);
    };
    if (detailed && onStopPick) {
      this.canvas.addEventListener('click', this.onClick);
      this.canvas.style.cursor = 'crosshair';
    }

    const tick = (now: number) => {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(tick);
      if (document.hidden || now - this.lastDrawMs < MIN_FRAME_MS) return;
      this.drawDynamic(now);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private static createArrowSprite(dpr: number): HTMLCanvasElement {
    const px = Math.ceil(ARROW_LOGICAL_SIZE * dpr);
    const arrow = document.createElement('canvas');
    arrow.width = px;
    arrow.height = px;
    const actx = arrow.getContext('2d')!;
    actx.setTransform(dpr, 0, 0, dpr, px * 0.5, px * 0.5);
    actx.beginPath();
    actx.moveTo(0, -8);
    actx.lineTo(5.5, 6);
    actx.lineTo(0, 3);
    actx.lineTo(-5.5, 6);
    actx.closePath();
    actx.fillStyle = css(0x38bdf8);
    actx.fill();
    actx.strokeStyle = css(0xffffff);
    actx.lineWidth = 1.5;
    actx.lineJoin = 'round';
    actx.stroke();
    return arrow;
  }

  static async create(
    mount: HTMLElement,
    size: number,
    detailed: boolean,
    world: WorldData,
    getSource: () => MapSource,
    onStopPick?: (stopId: string) => void,
  ): Promise<Minimap> {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(size * dpr);
    const h = Math.round(size * dpr);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const base = document.createElement('canvas');
    base.width = w;
    base.height = h;
    const bctx = base.getContext('2d', { alpha: false })!;
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const arrow = Minimap.createArrowSprite(dpr);
    const mm = new Minimap(canvas, base, arrow, size, dpr, detailed, world, getSource, onStopPick);
    mm.paintBase(bctx, size);
    mm.drawDynamic(performance.now(), true);
    mount.appendChild(canvas);
    return mm;
  }

  private mapX(x: number): number {
    return this.pad + (x + WORLD.half) * this.scale;
  }

  private mapY(z: number): number {
    return this.pad + (z + WORLD.half) * this.scale;
  }

  private paintBase(ctx: CanvasRenderingContext2D, size: number) {
    const detailed = this.detailed;
    // Fully opaque fill so { alpha: false } skips outer alpha blending; CSS handles rounded corners.
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, size, size);

    // countryside & remote zones
    for (const z of this.world.zones) {
      const x0 = Math.round(this.mapX(z.x0)) + 1;
      const y0 = Math.round(this.mapY(z.z0)) + 1;
      const x1 = Math.round(this.mapX(z.x1)) - 1;
      const y1 = Math.round(this.mapY(z.z1)) - 1;
      const [col, alpha] = ZONE_COLORS[z.kind];
      ctx.fillStyle = css(col, alpha);
      ctx.beginPath();
      ctx.roundRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0), detailed ? 6 : 3);
      ctx.fill();
    }

    // river & lake
    if (this.world.river.length >= 2) {
      const riverPath = new Path2D();
      this.world.river.forEach(([rx, rz], i) => {
        const mx = this.mapX(rx);
        const my = this.mapY(rz);
        if (i === 0) riverPath.moveTo(mx, my);
        else riverPath.lineTo(mx, my);
      });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = css(0x1e6b8c, 0.9);
      ctx.lineWidth = Math.max(3, 34 * this.scale);
      ctx.stroke(riverPath);
    }
    {
      const lk = this.world.lake;
      ctx.beginPath();
      ctx.ellipse(this.mapX(lk.x), this.mapY(lk.z), lk.rx * this.scale, lk.rz * this.scale, 0, 0, TWO_PI);
      ctx.fillStyle = css(0x1e6b8c, 0.92);
      ctx.fill();
      if (lk.island) {
        ctx.beginPath();
        ctx.arc(this.mapX(lk.island.x), this.mapY(lk.island.z), Math.max(2, lk.island.r * this.scale), 0, TWO_PI);
        ctx.fillStyle = css(0x3a6b4f);
        ctx.fill();
      }
    }

    // rural roads & dirt trails (integer snapped for crisp thin lines)
    for (const rd of this.world.ruralRoads) {
      const x0 = Math.round(this.mapX(rd.x0));
      const y0 = Math.round(this.mapY(rd.z0));
      const x1 = Math.round(this.mapX(rd.x1));
      const y1 = Math.round(this.mapY(rd.z1));
      ctx.fillStyle = rd.kind === 'paved' ? css(0x475569, 0.8) : css(0x786246, 0.75);
      ctx.fillRect(x0, y0, Math.max(1.2, x1 - x0), Math.max(1.2, y1 - y0));
    }

    // urban blocks (integer snapped)
    for (const b of this.world.blocks) {
      const x0 = Math.round(this.mapX(b.x0));
      const y0 = Math.round(this.mapY(b.z0));
      const x1 = Math.round(this.mapX(b.x1));
      const y1 = Math.round(this.mapY(b.z1));
      ctx.fillStyle = css(BLOCK_COLORS[b.kind], 0.95);
      ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    }

    // Cache Path2D per transit line so rail casing, main line, and dashes reuse the path
    ctx.lineJoin = 'round';
    for (const line of LINES) {
      const isRail = line.mode === 'mrt' || line.mode === 'lrt' || line.mode === 'train';
      const path = new Path2D();
      for (let i = 0; i < line.pts.length; i++) {
        const [px, pz] = line.pts[i];
        const mx = this.mapX(px);
        const my = this.mapY(pz);
        if (i === 0) path.moveTo(mx, my);
        else path.lineTo(mx, my);
      }
      if (line.isLoop) path.closePath();

      if (isRail) {
        ctx.strokeStyle = css(0x0f172a, 0.85);
        ctx.lineWidth = detailed ? 5.0 : 3.4;
        ctx.stroke(path);
      }
      ctx.strokeStyle = css(line.colorHex, 0.95);
      ctx.lineWidth = detailed ? (isRail ? 3.2 : 2.6) : isRail ? 2.2 : 1.8;
      ctx.stroke(path);
      if (isRail && detailed) {
        ctx.setLineDash([2, 5]);
        ctx.strokeStyle = css(0xffffff, 0.55);
        ctx.lineWidth = 1.6;
        ctx.stroke(path);
        ctx.setLineDash([]);
      }
    }

    // Batch stop white outline strokes in a single pass
    const stopR = detailed ? 2.8 : 1.7;
    const stopRingPath = new Path2D();
    for (const line of LINES) {
      ctx.fillStyle = css(line.colorHex);
      ctx.beginPath();
      for (const st of line.stops) {
        const sx = this.mapX(st.x);
        const sy = this.mapY(st.z);
        ctx.moveTo(sx + stopR, sy);
        ctx.arc(sx, sy, stopR, 0, TWO_PI);
        stopRingPath.moveTo(sx + stopR, sy);
        stopRingPath.arc(sx, sy, stopR, 0, TWO_PI);
      }
      ctx.fill();
    }
    ctx.strokeStyle = css(0xffffff, 0.9);
    ctx.lineWidth = 1;
    ctx.stroke(stopRingPath);

    if (detailed) {
      const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
      const free = (b: { x0: number; y0: number; x1: number; y1: number }) =>
        b.x0 > 4 && b.x1 < size - 4 && b.y0 > 4 && b.y1 < size - 4 &&
        !boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
      const drawLabel = (text: string, sx: number, sy: number, font: string, fill: string) => {
        ctx.font = font;
        const w = ctx.measureText(text).width;
        const h = 11;
        const candidates = [
          { x: sx, y: sy - 7 - h, align: 'center' as const, baseline: 'alphabetic' as const, rect: { x0: sx - w / 2, y0: sy - 7 - h, x1: sx + w / 2, y1: sy - 7 } },
          { x: sx, y: sy + 7, align: 'center' as const, baseline: 'top' as const, rect: { x0: sx - w / 2, y0: sy + 7, x1: sx + w / 2, y1: sy + 7 + h } },
          { x: sx + 7, y: sy, align: 'left' as const, baseline: 'middle' as const, rect: { x0: sx + 7, y0: sy - h / 2, x1: sx + 7 + w, y1: sy + h / 2 } },
          { x: sx - 7, y: sy, align: 'right' as const, baseline: 'middle' as const, rect: { x0: sx - 7 - w, y0: sy - h / 2, x1: sx - 7, y1: sy + h / 2 } },
        ];
        const pick = candidates.find((c) => free({ x0: c.rect.x0 - 2, y0: c.rect.y0 - 1, x1: c.rect.x1 + 2, y1: c.rect.y1 + 1 }));
        if (!pick) return false;
        boxes.push({ x0: pick.rect.x0 - 2, y0: pick.rect.y0 - 1, x1: pick.rect.x1 + 2, y1: pick.rect.y1 + 1 });
        ctx.textAlign = pick.align;
        ctx.textBaseline = pick.baseline;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = css(0x0b1220, 0.92);
        ctx.lineWidth = 3.2;
        ctx.strokeText(text, Math.round(pick.x), Math.round(pick.y));
        ctx.fillStyle = fill;
        ctx.fillText(text, Math.round(pick.x), Math.round(pick.y));
        return true;
      };

      const seen = new Set<string>();
      for (const line of LINES) {
        for (const st of line.stops) {
          const key = st.name.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          drawLabel(st.name, this.mapX(st.x), this.mapY(st.z), '600 9.5px Inter, system-ui, sans-serif', css(0xf8fafc));
        }
      }
      for (const lm of this.world.landmarks) {
        if (seen.has(lm.name.toLowerCase())) continue;
        const col =
          lm.kind === 'tower'
            ? 0x7dd3fc
            : lm.kind === 'village'
              ? 0xfcd34d
              : lm.kind === 'remote' || lm.kind === 'forest' || lm.kind === 'lake' || lm.kind === 'plantation'
                ? 0x5eead4
                : 0xfde68a;
        drawLabel(lm.name, this.mapX(lm.x), this.mapY(lm.z), '800 10px Inter, system-ui, sans-serif', css(col));
      }
    }

    // Subtle crisp inset border inside the opaque backing
    ctx.strokeStyle = css(0x334155, 0.9);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0.75, 0.75, size - 1.5, size - 1.5);
  }

  private signature(src: MapSource): string {
    const px = Math.round(this.mapX(src.x) * 2);
    const py = Math.round(this.mapY(src.z) * 2);
    const yaw = Math.round(src.yaw * 50);
    let sig = `${px},${py},${yaw}|${src.route.length}`;
    if (src.route.length > 0) {
      sig += `,${src.route[0].color},${Math.round(src.route[0].x)},${Math.round(src.route[src.route.length - 1].z)}`;
    }
    for (let i = 0; i < src.vehicles.length; i++) {
      const v = src.vehicles[i];
      sig += `;${Math.round(this.mapX(v.x) * 2)},${Math.round(this.mapY(v.z) * 2)}`;
    }
    return sig;
  }

  private drawDynamic(now: number, force = false) {
    const src = this.getSource();
    const sig = this.signature(src);
    if (!force && sig === this.lastSig) {
      this.lastDrawMs = now;
      return;
    }
    this.lastSig = sig;
    this.lastDrawMs = now;

    const ctx = this.ctx;
    const dpr = this.dpr;
    // Direct opaque blit — no clearRect needed
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Batched route glow & colored strokes
    if (src.route.length >= 2) {
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i + 1 < src.route.length; i += 2) {
        const a = src.route[i];
        const b = src.route[i + 1];
        ctx.moveTo(this.mapX(a.x), this.mapY(a.z));
        ctx.lineTo(this.mapX(b.x), this.mapY(b.z));
      }
      ctx.strokeStyle = css(0xffffff, 0.22);
      ctx.lineWidth = 7;
      ctx.stroke();

      ctx.lineWidth = 3;
      for (let i = 0; i + 1 < src.route.length; i += 2) {
        const a = src.route[i];
        const b = src.route[i + 1];
        ctx.beginPath();
        ctx.moveTo(this.mapX(a.x), this.mapY(a.z));
        ctx.lineTo(this.mapX(b.x), this.mapY(b.z));
        ctx.strokeStyle = css(a.color);
        ctx.stroke();
      }
    }

    // Group vehicles by color to minimize fillStyle swaps and batch white outline stroke
    const vCount = src.vehicles.length;
    if (vCount > 0) {
      const r = this.vehR;
      for (const arr of this.vehicleGroups.values()) arr.length = 0;
      for (let i = 0; i < vCount; i++) {
        const v = src.vehicles[i];
        let bucket = this.vehicleGroups.get(v.color);
        if (!bucket) {
          bucket = [];
          this.vehicleGroups.set(v.color, bucket);
        }
        bucket.push(this.mapX(v.x), this.mapY(v.z));
      }
      for (const [color, coords] of this.vehicleGroups) {
        if (coords.length === 0) continue;
        ctx.fillStyle = css(color);
        ctx.beginPath();
        for (let i = 0; i < coords.length; i += 2) {
          const mx = coords[i];
          const my = coords[i + 1];
          ctx.moveTo(mx + r, my);
          ctx.arc(mx, my, r, 0, TWO_PI);
        }
        ctx.fill();
      }
      ctx.strokeStyle = css(0xffffff, 0.9);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const coords of this.vehicleGroups.values()) {
        for (let i = 0; i < coords.length; i += 2) {
          const mx = coords[i];
          const my = coords[i + 1];
          ctx.moveTo(mx + r, my);
          ctx.arc(mx, my, r, 0, TWO_PI);
        }
      }
      ctx.stroke();
    }

    // Pre-rendered player arrow placed with setTransform (no save/restore or path rebuild)
    const px = this.mapX(src.x);
    const py = this.mapY(src.z);
    const angle = Math.PI - src.yaw;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.setTransform(cos, sin, -sin, cos, px * dpr, py * dpr);
    ctx.drawImage(this.arrow, -this.arrowHalfPx, -this.arrowHalfPx);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('click', this.onClick);
    this.canvas.remove();
    // Immediately release backing store memory per MDN canvas optimization guidelines
    this.base.width = 0;
    this.base.height = 0;
    this.arrow.width = 0;
    this.arrow.height = 0;
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
