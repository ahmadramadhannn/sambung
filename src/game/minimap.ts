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

function css(hex: number, alpha = 1): string {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Canvas2D minimap. The static layer (background, zones, water, roads, blocks, lines,
 * stops, labels) is pre-rendered once to an offscreen canvas; each frame only the route,
 * vehicles and player arrow are redrawn on top.
 */
export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly base: HTMLCanvasElement;
  private readonly size: number;
  private readonly detailed: boolean;
  private readonly scale: number;
  private readonly vehR: number;
  private readonly pad = 6;
  private readonly getSource: () => MapSource;
  private readonly stopHits: { id: string; x: number; y: number }[] = [];
  private readonly world: WorldData;
  private readonly onClick: (e: MouseEvent) => void;
  private raf = 0;
  private destroyed = false;

  private constructor(
    canvas: HTMLCanvasElement,
    base: HTMLCanvasElement,
    size: number,
    detailed: boolean,
    world: WorldData,
    getSource: () => MapSource,
    onStopPick?: (stopId: string) => void,
  ) {
    this.canvas = canvas;
    this.base = base;
    this.size = size;
    this.detailed = detailed;
    this.getSource = getSource;
    this.ctx = canvas.getContext('2d')!;
    this.world = world;
    this.scale = (size - this.pad * 2) / (WORLD.half * 2);
    this.vehR = detailed ? 4.5 : 3;

    if (detailed) {
      const seen = new Set<string>();
      for (const line of LINES) {
        for (const st of line.stops) {
          if (seen.has(st.name)) continue;
          seen.add(st.name);
          const [sx, sy] = this.toMap(st.x, st.z);
          this.stopHits.push({ id: st.id, x: sx, y: sy });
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

    const tick = () => {
      if (this.destroyed) return;
      this.drawDynamic();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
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
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const base = document.createElement('canvas');
    base.width = canvas.width;
    base.height = canvas.height;
    const bctx = base.getContext('2d')!;
    bctx.scale(dpr, dpr);
    const mm = new Minimap(canvas, base, size, detailed, world, getSource, onStopPick);
    mm.paintBase(bctx, size);
    mount.appendChild(canvas);
    return mm;
  }

  private toMap(x: number, z: number): [number, number] {
    return [this.pad + (x + WORLD.half) * this.scale, this.pad + (z + WORLD.half) * this.scale];
  }

  private paintBase(ctx: CanvasRenderingContext2D, size: number) {
    const detailed = this.detailed;
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, 14);
    ctx.fillStyle = css(0x0b1220, 0.9);
    ctx.fill();
    ctx.strokeStyle = css(0x334155, 0.9);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // countryside & remote zones
    for (const z of this.world.zones) {
      const [x0, y0] = this.toMap(z.x0, z.z0);
      const [x1, y1] = this.toMap(z.x1, z.z1);
      const [col, alpha] = ZONE_COLORS[z.kind];
      ctx.fillStyle = css(col, alpha);
      ctx.beginPath();
      ctx.roundRect(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2, detailed ? 6 : 3);
      ctx.fill();
    }

    // river & lake
    if (this.world.river.length >= 2) {
      ctx.beginPath();
      this.world.river.forEach(([rx, rz], i) => {
        const [mx, my] = this.toMap(rx, rz);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = css(0x1e6b8c, 0.9);
      ctx.lineWidth = Math.max(3, 34 * this.scale);
      ctx.stroke();
    }
    {
      const lk = this.world.lake;
      const [lx, ly] = this.toMap(lk.x, lk.z);
      ctx.beginPath();
      ctx.ellipse(lx, ly, lk.rx * this.scale, lk.rz * this.scale, 0, 0, Math.PI * 2);
      ctx.fillStyle = css(0x1e6b8c, 0.92);
      ctx.fill();
      if (lk.island) {
        const [ix, iy] = this.toMap(lk.island.x, lk.island.z);
        ctx.beginPath();
        ctx.arc(ix, iy, Math.max(2, lk.island.r * this.scale), 0, Math.PI * 2);
        ctx.fillStyle = css(0x3a6b4f);
        ctx.fill();
      }
    }

    // rural roads & dirt trails
    for (const rd of this.world.ruralRoads) {
      const [x0, y0] = this.toMap(rd.x0, rd.z0);
      const [x1, y1] = this.toMap(rd.x1, rd.z1);
      ctx.fillStyle = rd.kind === 'paved' ? css(0x475569, 0.8) : css(0x786246, 0.75);
      ctx.fillRect(x0, y0, Math.max(1.2, x1 - x0), Math.max(1.2, y1 - y0));
    }

    // urban blocks
    for (const b of this.world.blocks) {
      const [x0, y0] = this.toMap(b.x0, b.z0);
      const [x1, y1] = this.toMap(b.x1, b.z1);
      ctx.fillStyle = css(BLOCK_COLORS[b.kind], 0.95);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }

    ctx.lineJoin = 'round';
    for (const line of LINES) {
      const isRail = line.mode === 'mrt' || line.mode === 'lrt' || line.mode === 'train';
      const drawPath = () => {
        ctx.beginPath();
        line.pts.forEach(([px, pz], i) => {
          const [mx, my] = this.toMap(px, pz);
          if (i === 0) ctx.moveTo(mx, my);
          else ctx.lineTo(mx, my);
        });
        if (line.isLoop) ctx.closePath();
      };
      if (isRail) {
        drawPath();
        ctx.strokeStyle = css(0x0f172a, 0.85);
        ctx.lineWidth = detailed ? 5.0 : 3.4;
        ctx.stroke();
      }
      drawPath();
      ctx.strokeStyle = css(line.colorHex, 0.95);
      ctx.lineWidth = detailed ? (isRail ? 3.2 : 2.6) : isRail ? 2.2 : 1.8;
      ctx.stroke();
      if (isRail && detailed) {
        drawPath();
        ctx.save();
        ctx.setLineDash([2, 5]);
        ctx.strokeStyle = css(0xffffff, 0.55);
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
    }

    for (const line of LINES) {
      for (const st of line.stops) {
        const [sx, sy] = this.toMap(st.x, st.z);
        ctx.beginPath();
        ctx.arc(sx, sy, detailed ? 2.8 : 1.7, 0, Math.PI * 2);
        ctx.fillStyle = css(line.colorHex);
        ctx.fill();
        ctx.strokeStyle = css(0xffffff, 0.9);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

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
        ctx.strokeText(text, pick.x, pick.y);
        ctx.fillStyle = fill;
        ctx.fillText(text, pick.x, pick.y);
        return true;
      };

      const seen = new Set<string>();
      for (const line of LINES) {
        for (const st of line.stops) {
          const key = st.name.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          const [sx, sy] = this.toMap(st.x, st.z);
          drawLabel(st.name, sx, sy, '600 9.5px Inter, system-ui, sans-serif', css(0xf8fafc));
        }
      }
      for (const lm of this.world.landmarks) {
        if (seen.has(lm.name.toLowerCase())) continue;
        const [lx, ly] = this.toMap(lm.x, lm.z);
        const col =
          lm.kind === 'tower'
            ? 0x7dd3fc
            : lm.kind === 'village'
              ? 0xfcd34d
              : lm.kind === 'remote' || lm.kind === 'forest' || lm.kind === 'lake' || lm.kind === 'plantation'
                ? 0x5eead4
                : 0xfde68a;
        drawLabel(lm.name, lx, ly, '800 10px Inter, system-ui, sans-serif', css(col));
      }
    }
  }

  private drawDynamic() {
    const ctx = this.ctx;
    const src = this.getSource();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.base, 0, 0);
    const dpr = this.canvas.width / this.size;
    ctx.scale(dpr, dpr);

    ctx.lineCap = 'round';
    for (let i = 0; i + 1 < src.route.length; i += 2) {
      const a = src.route[i];
      const b = src.route[i + 1];
      const [ax, ay] = this.toMap(a.x, a.z);
      const [bx, by] = this.toMap(b.x, b.z);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.strokeStyle = css(0xffffff, 0.22);
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.strokeStyle = css(a.color);
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    for (const v of src.vehicles) {
      const [mx, my] = this.toMap(v.x, v.z);
      ctx.beginPath();
      ctx.arc(mx, my, this.vehR, 0, Math.PI * 2);
      ctx.fillStyle = css(v.color);
      ctx.fill();
      ctx.strokeStyle = css(0xffffff, 0.9);
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const [px, py] = this.toMap(src.x, src.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI - src.yaw);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fillStyle = css(0x38bdf8);
    ctx.fill();
    ctx.strokeStyle = css(0xffffff);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('click', this.onClick);
    this.canvas.remove();
  }
}
