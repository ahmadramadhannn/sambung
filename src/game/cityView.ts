import { Mat4, Mesh, Vec3, type Camera, type Transform } from 'ogl';
import { WORLD, getGroundY, TOWER_CENTER, type BlockKind, type LabelTone, type WorldData } from './layout';
import type { LineDef } from './transit';
import { LABEL_ASPECT, SpriteAtlas, StopArtAtlas, dockPropParts, stopPropParts, warungPropParts, type ArtSpec, type SignSpec } from './models';
import {
  GeoBuilder,
  boxGeo,
  cylGeo,
  decalMesh,
  glassMesh,
  icosaGeo,
  instancedMesh,
  makeGeometry,
  makeInstanced,
  planeXZ,
  setDetail,
  setLitMaterial,
  solid,
  sphereGeo,
  trs,
  type Gfx,
  type RawGeo,
} from './render';

const ROADS = WORLD.roads as readonly number[];

export interface CityVisuals {
  update(camera: Camera, focusX: number, focusZ: number, yaw: number): void;
}

const Y_ROAD = 0.03;
const Y_CORRIDOR = 0.055;
const Y_BIKE = 0.08;
const Y_RAIL = 0.105;
const Y_MARK = 0.132;
const Y_PATH = WORLD.innerH + 0.016;

// world is split into square chunks; every chunk owns one mesh per layer so the frustum can drop whole
// neighbourhoods at once and far detail can be switched off wholesale
const CHUNK = 180;
const GRID = 5;
const HALF = 450;
const DETAIL_DIST = 400;
const DECAL_DIST = 580;

const INNER_COLORS: Record<BlockKind, number> = {
  residential: 0x9db07c,
  commercial: 0xbcb6aa,
  downtown: 0xc2bdb3,
  campus: 0x8fb069,
  market: 0xb9ad9d,
  warehouse: 0x8f8d86,
  park: 0x6fa352,
  alun: 0x86b565,
  tower: 0xb7b2a8,
};

// ground detail mode per block kind: 1 asphalt, 2 paving, 3 lawn, 4 plaza
const INNER_DETAIL: Record<BlockKind, number> = {
  residential: 3,
  commercial: 2,
  downtown: 4,
  campus: 3,
  market: 2,
  warehouse: 1,
  park: 3,
  alun: 3,
  tower: 4,
};

const TONES: Record<LabelTone, [string, string]> = {
  nature: ['rgba(21,94,52,0.92)', '#ecfdf5'],
  civic: ['rgba(30,64,175,0.92)', '#eff6ff'],
  market: ['rgba(154,52,18,0.92)', '#fff7ed'],
  tower: ['rgba(8,51,68,0.92)', '#ecfeff'],
  industrial: ['rgba(51,65,85,0.92)', '#f8fafc'],
};

const PAINT = 0xe4e6e8;
const PATH = 0xd6c6a4;
const BAY = [3.2, 3.6, 2.9, 3.4, 5.2, 4.2];

class Aabb {
  min = [Infinity, Infinity, Infinity];
  max = [-Infinity, -Infinity, -Infinity];

  add(x: number, y: number, z: number, rx: number, ry: number, rz: number): void {
    this.min[0] = Math.min(this.min[0], x - rx);
    this.min[1] = Math.min(this.min[1], y - ry);
    this.min[2] = Math.min(this.min[2], z - rz);
    this.max[0] = Math.max(this.max[0], x + rx);
    this.max[1] = Math.max(this.max[1], y + ry);
    this.max[2] = Math.max(this.max[2], z + rz);
  }

  sphere(): [number, number, number, number] {
    const dx = this.max[0] - this.min[0];
    const dy = this.max[1] - this.min[1];
    const dz = this.max[2] - this.min[2];
    return [(this.min[0] + this.max[0]) / 2, (this.min[1] + this.max[1]) / 2, (this.min[2] + this.max[2]) / 2, Math.hypot(dx, dy, dz) / 2];
  }
}

interface BoxInstance {
  m: Mat4;
  color: number;
  param: [number, number, number, number];
}

interface Chunk {
  detail: GeoBuilder;
  decals: GeoBuilder;
  boxes: BoxInstance[];
  boxBounds: Aabb;
  crowns: { m: Mat4; color: number }[];
  crownBounds: Aabb;
}

function hash(a: number, b: number, k: number): number {
  const v = Math.sin(a * 12.9898 + b * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

function addRect(b: GeoBuilder, x0: number, x1: number, z0: number, z1: number, y: number) {
  b.add(planeXZ(x1 - x0, z1 - z0), trs((x0 + x1) / 2, y, (z0 + z1) / 2));
}

/** Quad from four corners in order; wound so the face normal points up. */
function quadGeo(a: number[], b: number[], c: number[], d: number[]): RawGeo {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  n = [n[0] / l, n[1] / l, n[2] / l];
  const flip = n[1] < 0;
  if (flip) n = [-n[0], -n[1], -n[2]];
  return {
    pos: [...a, ...b, ...c, ...d],
    nor: [...n, ...n, ...n, ...n],
    uv: [0, 0, 1, 0, 1, 1, 0, 1],
    idx: flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3],
  };
}

/** Distant ridge that closes the horizon; fog turns it into a soft silhouette. */
function hillsGeo(): RawGeo {
  const b = new GeoBuilder();
  const SEG = 72;
  const r0 = 980;
  const r1 = 1180;
  const r2 = 1420;
  const hAt = (a: number) => 62 + 52 * Math.sin(a * 3 + 1.3) + 38 * Math.sin(a * 7 + 0.4) + 22 * Math.sin(a * 13 + 2.1);
  const p = (a: number, r: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r];
  for (let i = 0; i < SEG; i++) {
    const a0 = (i / SEG) * Math.PI * 2;
    const a1 = ((i + 1) / SEG) * Math.PI * 2;
    const h0 = Math.max(20, hAt(a0));
    const h1 = Math.max(20, hAt(a1));
    b.add(quadGeo(p(a0, r0, 0), p(a1, r0, 0), p(a1, r1, h1), p(a0, r1, h0)), undefined, 0x58724c);
    b.add(quadGeo(p(a0, r1, h0), p(a1, r1, h1), p(a1, r2, 0), p(a0, r2, 0)), undefined, 0x4c6646);
  }
  return b.build();
}

/** Three overlapping blobs with smooth normals and per-blob shade baked into the vertex tint. */
function crownGeo(): RawGeo {
  const blob = (detail: number) => {
    const g = icosaGeo(1, detail);
    for (let i = 0; i < g.pos.length; i += 3) {
      const l = Math.hypot(g.pos[i], g.pos[i + 1], g.pos[i + 2]) || 1;
      g.nor[i] = g.pos[i] / l;
      g.nor[i + 1] = g.pos[i + 1] / l;
      g.nor[i + 2] = g.pos[i + 2] / l;
    }
    return g;
  };
  const b = new GeoBuilder();
  b.add(blob(1), trs(0, 0, 0, 0, [1, 1.06, 1]), [1, 1, 1]);
  b.add(blob(0), trs(0.62, -0.2, 0.3, 0.7, 0.62), [0.8, 0.84, 0.78]);
  b.add(blob(0), trs(-0.5, 0.14, -0.5, 1.9, 0.58), [1.14, 1.12, 1.04]);
  return b.build();
}

export function buildCity(gfx: Gfx, scene: Transform, world: WorldData, lines: LineDef[]): CityVisuals {
  const gl = gfx.gl;

  const chunks: Chunk[] = [];
  for (let i = 0; i < GRID * GRID; i++) {
    chunks.push({
      detail: new GeoBuilder(),
      decals: new GeoBuilder(),
      boxes: [],
      boxBounds: new Aabb(),
      crowns: [],
      crownBounds: new Aabb(),
    });
  }
  const chunkAt = (x: number, z: number): Chunk => {
    const ix = Math.max(0, Math.min(GRID - 1, Math.floor((x + HALF) / CHUNK)));
    const iz = Math.max(0, Math.min(GRID - 1, Math.floor((z + HALF) / CHUNK)));
    return chunks[iz * GRID + ix];
  };
  const chunkCenter = (i: number): [number, number] => [
    -HALF + ((i % GRID) + 0.5) * CHUNK,
    -HALF + (Math.floor(i / GRID) + 0.5) * CHUNK,
  ];

  // ---------- sky & ground ----------

  const sky = new Mesh(gl, {
    geometry: makeGeometry(gl, sphereGeo(1500, 24, 14)),
    program: gfx.sky,
    frustumCulled: false,
    renderOrder: -10,
  });
  scene.addChild(sky);

  {
    const ground = solid(gfx, planeXZ(9000, 9000), 0x7c9a58);
    ground.renderOrder = -5;
    setDetail(ground, gfx.lit, 5);
    scene.addChild(ground);

    const hills = solid(gfx, hillsGeo());
    hills.frustumCulled = false;
    scene.addChild(hills);
  }

  // ---------- flat layers ----------
  // Layers sit a few centimetres apart; at long range 24-bit depth quantizes those gaps to ties, so
  // renderOrder decides. Ascending height order plus LEQUAL means the later layer always wins.

  {
    const roads = new GeoBuilder();
    for (const rx of ROADS) addRect(roads, rx - 6, rx + 6, -454, 454, Y_ROAD);
    for (const rz of ROADS) {
      addRect(roads, -454, ROADS[0] - 6, rz - 6, rz + 6, Y_ROAD);
      addRect(roads, ROADS[6] + 6, 454, rz - 6, rz + 6, Y_ROAD);
      for (let i = 0; i < ROADS.length - 1; i++) addRect(roads, ROADS[i] + 6, ROADS[i + 1] - 6, rz - 6, rz + 6, Y_ROAD);
    }
    const mesh = solid(gfx, roads.build(), 0x4d535d);
    mesh.renderOrder = 1;
    setDetail(mesh, gfx.lit, 1);
    scene.addChild(mesh);
  }

  {
    const corridors = new GeoBuilder();
    addRect(corridors, -2.5, 2.5, -366, 366, Y_CORRIDOR);
    addRect(corridors, -366, 366, -2.5, 2.5, Y_CORRIDOR);
    const mesh = solid(gfx, corridors.build(), 0x434952);
    mesh.renderOrder = 2;
    setDetail(mesh, gfx.lit, 1);
    scene.addChild(mesh);

    const bike = new GeoBuilder();
    for (const [z0, z1] of [
      [4.5, 5.86],
      [-5.86, -4.5],
    ]) {
      addRect(bike, -452, 452, z0, z1, Y_BIKE);
    }
    const bikeMesh = solid(gfx, bike.build(), 0x2f9e63);
    bikeMesh.renderOrder = 3;
    setDetail(bikeMesh, gfx.lit, 1);
    scene.addChild(bikeMesh);

    const rails = new GeoBuilder();
    for (const r of [-1.1, 1.1]) {
      addRect(rails, r - 0.09, r + 0.09, -366, 366, Y_RAIL);
      addRect(rails, -366, 366, r - 0.09, r + 0.09, Y_RAIL);
    }
    const railsMesh = solid(gfx, rails.build(), 0xc3ccd6);
    railsMesh.renderOrder = 4;
    scene.addChild(railsMesh);
  }

  {
    const data = makeInstanced(gl, boxGeo(1, 1, 1), world.blocks.length, false);
    world.blocks.forEach((b, i) => {
      data.setMatrix(
        i,
        trs((b.x0 + b.x1) / 2, WORLD.slabH / 2, (b.z0 + b.z1) / 2, 0, [b.x1 - b.x0, WORLD.slabH, b.z1 - b.z0]),
      );
    });
    data.flush();
    const mesh = instancedMesh(gfx, data, gfx.litInst, false);
    setLitMaterial(mesh, gfx.litInst, 0xb9b4a8);
    setDetail(mesh, gfx.litInst, 2);
    mesh.renderOrder = 6;
    scene.addChild(mesh);
  }

  {
    const byKind = new Map<BlockKind, GeoBuilder>();
    for (const b of world.blocks) {
      let gb = byKind.get(b.kind);
      if (!gb) {
        gb = new GeoBuilder();
        byKind.set(b.kind, gb);
      }
      gb.add(planeXZ(b.ix1 - b.ix0, b.iz1 - b.iz0), trs((b.ix0 + b.ix1) / 2, WORLD.innerH, (b.iz0 + b.iz1) / 2));
    }
    for (const [kind, gb] of byKind) {
      const mesh = solid(gfx, gb.build(), INNER_COLORS[kind]);
      mesh.renderOrder = 7;
      setDetail(mesh, gfx.lit, INNER_DETAIL[kind]);
      scene.addChild(mesh);
    }
  }

  // ---------- road markings (decals) ----------

  const mark = (x0: number, x1: number, z0: number, z1: number, y = Y_MARK, color = PAINT) => {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    chunkAt(cx, cz).decals.add(planeXZ(x1 - x0, z1 - z0), trs(cx, y, cz), color);
  };

  const spans: [number, number][] = [[-454, ROADS[0] - 6]];
  for (let i = 0; i < ROADS.length - 1; i++) spans.push([ROADS[i] + 6, ROADS[i + 1] - 6]);
  spans.push([ROADS[6] + 6, 454]);

  for (const rd of ROADS) {
    for (const [a, b] of spans) {
      if (rd !== 0) {
        for (let t = a + 2.5; t + 2.6 < b - 1; t += 9) {
          mark(t, t + 2.6, rd - 0.15, rd + 0.15);
          mark(rd - 0.15, rd + 0.15, t, t + 2.6);
        }
        for (const off of [-5.5, 5.5]) {
          mark(a, b, rd + off - 0.07, rd + off + 0.07);
          mark(rd + off - 0.07, rd + off + 0.07, a, b);
        }
      } else {
        // boulevard: solid line between the car lane and the bike lane
        for (const off of [-4.4, 4.4]) {
          mark(a, b, rd + off - 0.06, rd + off + 0.06);
          mark(rd + off - 0.06, rd + off + 0.06, a, b);
        }
      }
    }
  }

  // zebra crossings on every approach that does not cross the rail corridor
  for (const rx of ROADS) {
    for (const rz of ROADS) {
      if (rx !== 0) {
        for (const s of [-1, 1]) {
          const x0 = rx + s * 7.1;
          const x1 = rx + s * 9.5;
          for (let z = rz - 5.2; z < rz + 5.2 - 0.5; z += 1.25) mark(Math.min(x0, x1), Math.max(x0, x1), z, z + 0.6);
        }
      }
      if (rz !== 0) {
        for (const s of [-1, 1]) {
          const z0 = rz + s * 7.1;
          const z1 = rz + s * 9.5;
          for (let x = rx - 5.2; x < rx + 5.2 - 0.5; x += 1.25) mark(x, x + 0.6, Math.min(z0, z1), Math.max(z0, z1));
        }
      }
    }
  }

  // park footpaths
  for (const b of world.blocks) {
    if (b.kind !== 'park' && b.kind !== 'alun') continue;
    const cx = (b.ix0 + b.ix1) / 2;
    const cz = (b.iz0 + b.iz1) / 2;
    mark(b.ix0, b.ix1, cz - 1.7, cz + 1.7, Y_PATH, PATH);
    mark(cx - 1.7, cx + 1.7, b.iz0, b.iz1, Y_PATH, PATH);
  }

  // ---------- buildings ----------

  const pushBox = (
    c: Chunk,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    param: [number, number, number, number],
  ) => {
    c.boxes.push({ m: trs(x, y, z, 0, [w, h, d]), color, param });
    c.boxBounds.add(x, y, z, w / 2, h / 2, d / 2);
  };

  for (const b of world.buildings) {
    const c = chunkAt(b.x, b.z);
    const y0 = WORLD.innerH;
    pushBox(c, b.x, y0 + b.h / 2, b.z, b.hw * 2, b.h, b.hd * 2, b.color, [b.style, b.seed, BAY[b.style], 0]);

    // tall glass towers step back near the top instead of ending in one flat box
    let roofY = y0 + b.h;
    let rw = b.hw * 2;
    let rd = b.hd * 2;
    if (b.style === 2 && b.h > 44) {
      const t1 = b.h * 0.14;
      const w1 = rw * 0.72;
      const d1 = rd * 0.72;
      pushBox(c, b.x, roofY + t1 / 2, b.z, w1, t1, d1, b.color, [2, b.seed + 0.37, BAY[2], 0]);
      roofY += t1;
      rw = w1;
      rd = d1;
      if (b.h > 62) {
        const t2 = b.h * 0.09;
        const w2 = rw * 0.64;
        const d2 = rd * 0.64;
        pushBox(c, b.x, roofY + t2 / 2, b.z, w2, t2, d2, b.color, [2, b.seed + 0.71, BAY[2], 0]);
        roofY += t2;
        rw = w2;
        rd = d2;
      }
    }

    // rooftop plant: stair bulkhead and condensers break up the flat roofs from above
    if (b.style !== 5) {
      const n = 1 + Math.floor(hash(b.x, b.z, 1) * 2.99);
      for (let k = 0; k < n; k++) {
        const w = 2.2 + hash(b.x, b.z, 2 + k) * 2.8;
        const d = 2.0 + hash(b.x, b.z, 5 + k) * 2.6;
        const h = 1.2 + hash(b.x, b.z, 8 + k) * 2.4;
        const ox = (hash(b.x, b.z, 11 + k) - 0.5) * Math.max(0, rw - w - 1.4);
        const oz = (hash(b.x, b.z, 14 + k) - 0.5) * Math.max(0, rd - d - 1.4);
        pushBox(c, b.x + ox, roofY + h / 2, b.z + oz, w, h, d, k === 0 ? 0x8b929b : 0x6f767e, [6, 0, 1, 0]);
      }
    }
  }

  // Menara Lestari: stepped art-deco shaft with a spire
  {
    const { x: tx, z: tz } = TOWER_CENTER;
    const c = chunkAt(tx, tz);
    const y0 = WORLD.innerH;
    pushBox(c, tx, y0 + 4.5, tz, 28, 9, 28, 0x6f8ba3, [1, 0.21, 3.6, 0]);
    pushBox(c, tx, y0 + 9 + 26.5, tz, 20, 53, 20, 0x4f7d9c, [2, 0.37, 2.9, 0]);
    pushBox(c, tx, y0 + 62 + 18, tz, 15, 36, 15, 0x5a88a8, [2, 0.53, 2.9, 0]);
    pushBox(c, tx, y0 + 98 + 12, tz, 10, 24, 10, 0x6f9bb8, [2, 0.71, 2.9, 0]);
    pushBox(c, tx, y0 + 122 + 5, tz, 6, 10, 6, 0xd5dde6, [6, 0, 1, 0]);
    c.detail.add(cylGeo(23, 23, 0.12, 32), trs(tx, y0 + 0.06, tz), 0xc6ccd3);
    c.detail.add(boxGeo(29.2, 0.5, 29.2), trs(tx, y0 + 9.2, tz), 0xe2e8f0);
    c.detail.add(boxGeo(20.7, 0.7, 20.7), trs(tx, y0 + 62, tz), 0xe2e8f0);
    c.detail.add(boxGeo(15.7, 0.7, 15.7), trs(tx, y0 + 98, tz), 0xe2e8f0);
    c.detail.add(cylGeo(0.25, 0.62, 26, 8), trs(tx, y0 + 132 + 13, tz), 0xcfd8e0);
    c.detail.add(sphereGeo(0.9, 10, 8), trs(tx, y0 + 158.6, tz), 0xff8a8a, 2.2);
  }

  // ---------- trees ----------

  {
    const trunkD = makeInstanced(gl, cylGeo(0.17, 0.27, 2.7, 6), world.trees.length, false);
    world.trees.forEach((t, i) => {
      const base = getGroundY(world, t.x, t.z);
      trunkD.setMatrix(i, trs(t.x, base + 1.35 * t.s, t.z, 0, t.s));
      const c = chunkAt(t.x, t.z);
      const r = 2.25 * t.s;
      c.crowns.push({ m: trs(t.x, base + 3.55 * t.s, t.z, hash(t.x, t.z, 3) * 6.28, [r, r * 1.06, r]), color: t.tint });
      c.crownBounds.add(t.x, base + 3.55 * t.s, t.z, r * 1.4, r * 1.4, r * 1.4);
    });
    trunkD.flush();
    const trunkMesh = instancedMesh(gfx, trunkD, gfx.litInst, true);
    setLitMaterial(trunkMesh, gfx.litInst, 0x6b4a2f);
    scene.addChild(trunkMesh);
  }

  // ---------- static props (merged per chunk) ----------

  const signs: SignSpec[] = [];
  const artSpecs: ArtSpec[] = [];
  const staticGlass = new GeoBuilder();

  for (const l of world.lamps) {
    const base = getGroundY(world, l.x, l.z);
    const dir = l.z < 0 ? 1 : -1;
    const c = chunkAt(l.x, l.z);
    c.detail.add(cylGeo(0.07, 0.1, 5.2, 6), trs(l.x, base + 2.6, l.z), 0x3a4048);
    c.detail.add(boxGeo(0.14, 0.1, 0.9), trs(l.x, base + 5.2, l.z + dir * 0.4), 0x3a4048);
    c.detail.add(boxGeo(0.42, 0.14, 0.6), trs(l.x, base + 5.1, l.z + dir * 0.78), 0xfff3c9, 0.7);
  }

  for (const f of world.fountains) {
    const c = chunkAt(f.x, f.z);
    const y = WORLD.innerH;
    c.detail.add(cylGeo(f.r, f.r * 0.94, 0.72, 20), trs(f.x, y + 0.36, f.z), 0xb9b3a7);
    c.detail.add(cylGeo(f.r * 0.86, f.r * 0.86, 0.1, 20), trs(f.x, y + 0.7, f.z), 0x3f9ad0, 0.12);
    c.detail.add(cylGeo(0.45, 0.65, 2.0, 10), trs(f.x, y + 1.6, f.z), 0xcfc9bd);
    c.detail.add(cylGeo(1.35, 0.8, 0.32, 14), trs(f.x, y + 2.72, f.z), 0xcfc9bd);
    c.detail.add(cylGeo(0.1, 0.3, 1.5, 8), trs(f.x, y + 3.6, f.z), 0xdff3ff, 0.3);
  }

  for (const sz of [-450, 450]) chunkAt(0, sz).detail.add(boxGeo(900, 1.1, 1.3), trs(0, 0.55, sz), 0x4e7c39);
  for (const sx of [-450, 450]) chunkAt(sx, 0).detail.add(boxGeo(1.3, 1.1, 900), trs(sx, 0.55, 0), 0x4e7c39);

  const mergeProps = (
    x: number,
    z: number,
    parts: { solid: GeoBuilder; glass: GeoBuilder; signs: SignSpec[]; art: ArtSpec[] },
  ) => {
    const c = chunkAt(x, z);
    c.detail.add(parts.solid.build());
    if (!parts.glass.empty) staticGlass.add(parts.glass.build());
    for (const s of parts.signs) signs.push(s);
    for (const a of parts.art) artSpecs.push(a);
  };
  for (const line of lines) {
    const route: string[] = [];
    for (const stop of line.stops) if (!route.includes(stop.name)) route.push(stop.name);
    for (const stop of line.stops) {
      mergeProps(stop.x, stop.z, stopPropParts(stop, getGroundY(world, stop.x, stop.z), line.name, route));
    }
  }
  for (const dock of world.docks) mergeProps(dock.x, dock.z, dockPropParts(dock, getGroundY(world, dock.x, dock.z)));
  for (const w of world.warungs) mergeProps(w.x, w.z, warungPropParts(w, getGroundY(world, w.x, w.z)));

  // ---------- chunk meshes ----------

  const lodMeshes: { mesh: Mesh; x: number; z: number; r: number; far: number }[] = [];
  const crown = crownGeo();
  chunks.forEach((c, i) => {
    const [cx, cz] = chunkCenter(i);
    if (c.boxes.length) {
      const data = makeInstanced(gl, boxGeo(1, 1, 1), c.boxes.length, true, true);
      c.boxes.forEach((b, k) => {
        data.setMatrix(k, b.m);
        data.setColor(k, b.color);
        data.setParam(k, b.param[0], b.param[1], b.param[2], b.param[3]);
      });
      data.flush();
      scene.addChild(instancedMesh(gfx, data, gfx.building, true, c.boxBounds.sphere()));
    }
    if (c.crowns.length) {
      const data = makeInstanced(gl, crown, c.crowns.length, true);
      c.crowns.forEach((t, k) => {
        data.setMatrix(k, t.m);
        data.setColor(k, t.color);
      });
      data.flush();
      scene.addChild(instancedMesh(gfx, data, gfx.foliage, true, c.crownBounds.sphere()));
    }
    if (!c.detail.empty) {
      const mesh = solid(gfx, c.detail.build(), 0xffffff, { castShadow: true });
      scene.addChild(mesh);
      mesh.geometry.computeBoundingSphere();
      const s = mesh.geometry.bounds;
      lodMeshes.push({ mesh, x: s.center[0], z: s.center[2], r: s.radius, far: DETAIL_DIST });
    }
    if (!c.decals.empty) {
      const mesh = decalMesh(gfx, c.decals.build(), 330, DECAL_DIST - 20);
      scene.addChild(mesh);
      lodMeshes.push({ mesh, x: cx, z: cz, r: CHUNK * 0.75, far: DECAL_DIST });
    }
  });

  if (!staticGlass.empty) scene.addChild(glassMesh(gfx, staticGlass.build(), 0xbfe4ff, 0.22));

  // every sign and landmark label in the world shares one atlas texture
  const uniqueSigns = new Set(signs.map((s) => `${s.text}|${s.bg}|${s.fg ?? '#ffffff'}`)).size;
  const atlas = new SpriteAtlas(gl, uniqueSigns, world.labels.length);
  if (signs.length) {
    const gb = new GeoBuilder();
    for (const s of signs) gb.add(atlas.quad(s));
    const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build()), program: gfx.unlitTex, frustumCulled: false });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = atlas.texture();
    });
    scene.addChild(mesh);
  }

  if (artSpecs.length) {
    const artAtlas = new StopArtAtlas(gl, artSpecs);
    const gb = new GeoBuilder();
    for (const spec of artSpecs) gb.add(artAtlas.quad(spec));
    const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build()), program: gfx.unlitTex, frustumCulled: false });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = artAtlas.texture();
    });
    scene.addChild(mesh);
  }

  // ---------- landmark labels (one billboard mesh, camera-facing quads rewritten per frame) ----------

  let labelPos: Float32Array | null = null;
  let markLabelDirty: (() => void) | null = null;
  if (world.labels.length) {
    const raw: RawGeo = { pos: [], nor: [], uv: [], idx: [] };
    for (const lb of world.labels) {
      const [bg, fg] = TONES[lb.tone];
      const [u0, v0, u1, v1] = atlas.label(lb.text, bg, fg);
      const base = raw.pos.length / 3;
      for (let i = 0; i < 4; i++) {
        raw.pos.push(lb.x, lb.y, lb.z);
        raw.nor.push(0, 0, 1);
      }
      raw.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      raw.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geo = makeGeometry(gl, raw);
    const mesh = new Mesh(gl, { geometry: geo, program: gfx.unlitTex, frustumCulled: false });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = atlas.texture();
    });
    scene.addChild(mesh);
    labelPos = geo.attributes.position.data as Float32Array;
    markLabelDirty = () => {
      geo.attributes.position.needsUpdate = true;
    };
  }
  const labelRight = new Vec3();
  const labelUp = new Vec3();
  const cornerSign = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  // ---------- per-frame ----------

  const shadowCam = gfx.shadowCam;
  const sunOffset = gfx.sunOffset;
  shadowCam.position.copy(sunOffset);
  shadowCam.lookAt(new Vec3(0, 0, 0));
  shadowCam.updateMatrixWorld();
  const lm = shadowCam.worldMatrix;
  const lightRight = new Vec3(lm[0], lm[1], lm[2]);
  const lightUp = new Vec3(lm[4], lm[5], lm[6]);
  const lightBack = new Vec3(lm[8], lm[9], lm[10]);
  const texel = (gfx.shadowExtent * 2) / gfx.shadowSize;
  const focus = new Vec3();

  return {
    update(camera, fx, fz, yaw) {
      sky.position.copy(camera.position);
      if (labelPos) {
        const q = camera.quaternion;
        labelRight.set(1, 0, 0).applyQuaternion(q);
        labelUp.set(0, 1, 0).applyQuaternion(q);
        let o = 0;
        for (const lb of world.labels) {
          const hw = (LABEL_ASPECT * lb.scale) / 2;
          const hh = lb.scale / 2;
          for (const [sx, sy] of cornerSign) {
            const ox = labelRight.x * sx * hw + labelUp.x * sy * hh;
            const oy = labelRight.y * sx * hw + labelUp.y * sy * hh;
            const oz = labelRight.z * sx * hw + labelUp.z * sy * hh;
            labelPos[o++] = lb.x + ox;
            labelPos[o++] = lb.y + oy;
            labelPos[o++] = lb.z + oz;
          }
        }
        markLabelDirty!();
      }

      // centre the shadow volume a little ahead of the player, snapped to whole shadow texels so
      // shadow edges do not crawl while walking
      const ax = fx + Math.sin(yaw) * 28;
      const az = fz + Math.cos(yaw) * 28;
      const sx = Math.round((ax * lightRight[0] + az * lightRight[2]) / texel) * texel;
      const sy = Math.round((ax * lightUp[0] + az * lightUp[2]) / texel) * texel;
      const sz = ax * lightBack[0] + az * lightBack[2];
      focus.set(
        lightRight[0] * sx + lightUp[0] * sy + lightBack[0] * sz,
        lightRight[1] * sx + lightUp[1] * sy + lightBack[1] * sz,
        lightRight[2] * sx + lightUp[2] * sy + lightBack[2] * sz,
      );
      shadowCam.position.set(focus[0] + sunOffset[0], focus[1] + sunOffset[1], focus[2] + sunOffset[2]);
      shadowCam.lookAt(focus);
      shadowCam.updateMatrixWorld();
      shadowCam.updateFrustum();

      for (const l of lodMeshes) {
        const d = Math.hypot(camera.position.x - l.x, camera.position.z - l.z) - l.r;
        l.mesh.visible = d < l.far;
      }
    },
  };
}
