import { Application, Container, Graphics, Rectangle, Text } from 'pixi.js';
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

export class Minimap {
  private readonly app: Application;
  private readonly vehiclesG: Graphics;
  private readonly routeG: Graphics;
  private readonly playerG: Graphics;
  private readonly getSource: () => MapSource;
  private readonly stopHits: { id: string; name: string; x: number; y: number }[] = [];
  private readonly pad = 6;
  private readonly scale: number;
  private readonly vehR: number;
  private raf = 0;
  private destroyed = false;

  private constructor(
    app: Application,
    size: number,
    detailed: boolean,
    world: WorldData,
    getSource: () => MapSource,
    onStopPick?: (stopId: string) => void,
  ) {
    this.app = app;
    this.getSource = getSource;
    this.scale = (size - this.pad * 2) / (WORLD.half * 2);
    this.vehR = detailed ? 4.5 : 3;

    const base = new Container();
    app.stage.addChild(base);

    const bg = new Graphics();
    bg.roundRect(0, 0, size, size, 14).fill({ color: 0x0b1220, alpha: 0.88 });
    bg.roundRect(1, 1, size - 2, size - 2, 13).stroke({ width: 1.5, color: 0x334155, alpha: 0.9 });
    base.addChild(bg);

    const blocks = new Graphics();
    for (const b of world.blocks) {
      const [x0, y0] = this.toMap(b.x0, b.z0);
      const [x1, y1] = this.toMap(b.x1, b.z1);
      blocks.rect(x0, y0, x1 - x0, y1 - y0).fill({ color: BLOCK_COLORS[b.kind], alpha: 0.95 });
    }
    base.addChild(blocks);

    const lines = new Graphics();
    for (const line of LINES) {
      const pts = line.pts.flatMap(([px, pz]) => this.toMap(px, pz));
      lines.poly(pts, true).stroke({ width: detailed ? 3 : 2.2, color: line.colorHex, alpha: 0.95, join: 'round' });
    }
    base.addChild(lines);

    const stops = new Graphics();
    for (const line of LINES) {
      for (const st of line.stops) {
        const [sx, sy] = this.toMap(st.x, st.z);
        stops.circle(sx, sy, detailed ? 3 : 1.9).fill({ color: line.colorHex }).stroke({ width: 1, color: 0xffffff, alpha: 0.9 });
      }
    }
    base.addChild(stops);

    if (detailed) {
      const seen = new Set<string>();
      for (const line of LINES) {
        for (const st of line.stops) {
          if (seen.has(st.name)) continue;
          seen.add(st.name);
          const [sx, sy] = this.toMap(st.x, st.z);
          this.stopHits.push({ id: st.id, name: st.name, x: sx, y: sy });
          const t = new Text({
            text: st.name,
            style: {
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 10,
              fontWeight: '600',
              fill: 0xf8fafc,
              stroke: { color: 0x0b1220, width: 3 },
            },
          });
          t.anchor.set(0.5, 1);
          t.position.set(sx, sy - 6);
          base.addChild(t);
        }
      }
      for (const lm of world.landmarks) {
        const [lx, ly] = this.toMap(lm.x, lm.z);
        const t = new Text({
          text: lm.name,
          style: {
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 12,
            fontWeight: '800',
            fill: lm.kind === 'tower' ? 0x7dd3fc : 0xfde68a,
            stroke: { color: 0x0b1220, width: 3.5 },
          },
        });
        t.anchor.set(0.5);
        t.position.set(lx, ly);
        base.addChild(t);
      }
    }

    this.routeG = new Graphics();
    app.stage.addChild(this.routeG);

    this.vehiclesG = new Graphics();
    app.stage.addChild(this.vehiclesG);

    this.playerG = new Graphics();
    this.playerG.poly([0, -8, 5.5, 6, 0, 3, -5.5, 6]);
    this.playerG.fill({ color: 0x38bdf8 }).stroke({ width: 1.5, color: 0xffffff });
    app.stage.addChild(this.playerG);

    if (detailed && onStopPick) {
      app.stage.eventMode = 'static';
      app.stage.hitArea = new Rectangle(0, 0, size, size);
      app.stage.cursor = 'crosshair';
      app.stage.on('pointertap', (event) => {
        let nearest: { id: string; name: string; x: number; y: number } | null = null;
        let distance = 16;
        for (const stop of this.stopHits) {
          const d = Math.hypot(event.global.x - stop.x, event.global.y - stop.y);
          if (d < distance) {
            distance = d;
            nearest = stop;
          }
        }
        if (nearest) onStopPick(nearest.id);
      });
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
    const app = new Application();
    await app.init({
      width: size,
      height: size,
      antialias: true,
      backgroundAlpha: 0,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
    mount.appendChild(app.canvas as HTMLCanvasElement);
    return new Minimap(app, size, detailed, world, getSource, onStopPick);
  }

  private toMap(x: number, z: number): [number, number] {
    return [this.pad + (x + WORLD.half) * this.scale, this.pad + (z + WORLD.half) * this.scale];
  }

  private drawDynamic() {
    const src = this.getSource();
    const rg = this.routeG;
    rg.clear();
    for (let i = 0; i + 1 < src.route.length; i += 2) {
      const a = src.route[i];
      const b = src.route[i + 1];
      const [ax, ay] = this.toMap(a.x, a.z);
      const [bx, by] = this.toMap(b.x, b.z);
      rg.moveTo(ax, ay).lineTo(bx, by).stroke({ width: 7, color: 0xffffff, alpha: 0.22, cap: 'round' });
      rg.moveTo(ax, ay).lineTo(bx, by).stroke({ width: 3, color: a.color, alpha: 1, cap: 'round' });
    }
    const vg = this.vehiclesG;
    vg.clear();
    for (const v of src.vehicles) {
      const [mx, my] = this.toMap(v.x, v.z);
      vg.circle(mx, my, this.vehR).fill({ color: v.color, alpha: 1 }).stroke({ width: 1, color: 0xffffff, alpha: 0.9 });
    }
    const [px, py] = this.toMap(src.x, src.z);
    this.playerG.position.set(px, py);
    this.playerG.rotation = Math.PI - src.yaw;
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.app.destroy(true, { children: true });
  }
}
