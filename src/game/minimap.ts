import { WORLD, type WorldData, type BlockKind } from './layout';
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

function css(hex: number, alpha = 1): string {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Canvas2D minimap. The static layer (background, blocks, lines, stops, labels) is
 * pre-rendered once to an offscreen canvas; each frame only the route, vehicles and
 * player arrow are redrawn on top. Replaces the previous PixiJS/WebGL version, which
 * cost a whole extra GL context (two when the big map was open) plus the pixi bundle.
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
  private readonly blocks: WorldData['blocks'];
  private readonly landmarks: WorldData['landmarks'];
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
    this.blocks = world.blocks;
    this.landmarks = world.landmarks;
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
    ctx.fillStyle = css(0x0b1220, 0.88);
    ctx.fill();
    ctx.strokeStyle = css(0x334155, 0.9);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    for (const b of this.blocks) {
      const [x0, y0] = this.toMap(b.x0, b.z0);
      const [x1, y1] = this.toMap(b.x1, b.z1);
      ctx.fillStyle = css(BLOCK_COLORS[b.kind], 0.95);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }

    ctx.lineJoin = 'round';
    for (const line of LINES) {
      ctx.beginPath();
      line.pts.forEach(([px, pz], i) => {
        const [mx, my] = this.toMap(px, pz);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.closePath();
      ctx.strokeStyle = css(line.colorHex, 0.95);
      ctx.lineWidth = detailed ? 3 : 2.2;
      ctx.stroke();
    }

    for (const line of LINES) {
      for (const st of line.stops) {
        const [sx, sy] = this.toMap(st.x, st.z);
        ctx.beginPath();
        ctx.arc(sx, sy, detailed ? 3 : 1.9, 0, Math.PI * 2);
        ctx.fillStyle = css(line.colorHex);
        ctx.fill();
        ctx.strokeStyle = css(0xffffff, 0.9);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    if (detailed) {
      // Labels claim a padded box; later labels try other sides and are dropped if nothing fits,
      // so dense areas (Boulevard rows, central interchange) stay readable instead of overprinting.
      const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
      const free = (b: { x0: number; y0: number; x1: number; y1: number }) =>
        b.x0 > 4 && b.x1 < size - 4 && b.y0 > 4 && b.y1 < size - 4 &&
        !boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
      const drawLabel = (text: string, sx: number, sy: number, font: string, fill: string) => {
        ctx.font = font;
        const w = ctx.measureText(text).width;
        const h = 12;
        const candidates = [
          { x: sx, y: sy - 8 - h, align: 'center' as const, baseline: 'alphabetic' as const, rect: { x0: sx - w / 2, y0: sy - 8 - h, x1: sx + w / 2, y1: sy - 8 } },
          { x: sx, y: sy + 8, align: 'center' as const, baseline: 'top' as const, rect: { x0: sx - w / 2, y0: sy + 8, x1: sx + w / 2, y1: sy + 8 + h } },
          { x: sx + 8, y: sy, align: 'left' as const, baseline: 'middle' as const, rect: { x0: sx + 8, y0: sy - h / 2, x1: sx + 8 + w, y1: sy + h / 2 } },
          { x: sx - 8, y: sy, align: 'right' as const, baseline: 'middle' as const, rect: { x0: sx - 8 - w, y0: sy - h / 2, x1: sx - 8, y1: sy + h / 2 } },
        ];
        const pick = candidates.find((c) => free({ x0: c.rect.x0 - 2, y0: c.rect.y0 - 1, x1: c.rect.x1 + 2, y1: c.rect.y1 + 1 }));
        if (!pick) return false;
        boxes.push({ x0: pick.rect.x0 - 2, y0: pick.rect.y0 - 1, x1: pick.rect.x1 + 2, y1: pick.rect.y1 + 1 });
        ctx.textAlign = pick.align;
        ctx.textBaseline = pick.baseline;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = css(0x0b1220, 0.92);
        ctx.lineWidth = 3.5;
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
          drawLabel(st.name, sx, sy, '600 10px Inter, system-ui, sans-serif', css(0xf8fafc));
        }
      }
      for (const lm of this.landmarks) {
        // a landmark sharing its name with a station is already labelled by the stop
        if (seen.has(lm.name.toLowerCase())) continue;
        const [lx, ly] = this.toMap(lm.x, lm.z);
        drawLabel(lm.name, lx, ly, '800 11px Inter, system-ui, sans-serif', css(lm.kind === 'tower' ? 0x7dd3fc : 0xfde68a));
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

