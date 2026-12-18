import { Mat4, Mesh, Transform, Vec3, type Camera } from 'ogl';
import {
  WORLD,
  getGroundY,
  riverClearance,
  resolveCircleObb,
  TOWER_CENTER,
  RAIL_BRIDGE_DEFS,
  RAIL_CROSSINGS,
  type BlockKind,
  type LabelTone,
  type VillageStructureDef,
  type WorldData,
} from './layout';
import { ELEVATED_DECK_Y, ELEVATED_RAIL_Y, type LineDef, type StopInfo, type VehicleSim } from './transit';
import { createSlicer } from './schedule';
import {
  LABEL_ASPECT,
  RIDE_FLOOR_Y,
  SpriteAtlas,
  StopArtAtlas,
  dockPropParts,
  isRailCanopyStop,
  railStationLayout,
  stationHouseAnchor,
  stopFrame,
  stopLocal,
  stopPropParts,
  warungPropParts,
  type ArtSpec,
  type SignSpec,
} from './models';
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

export interface CrossingStatus {
  nearestActiveDist: number;
  anyActiveNearPlayer: boolean;
}

export interface EnvVisualState {
  urbanPriority: boolean;
  rain: boolean;
  carRatio: number;
  gridlock: boolean;
  infra?: Record<string, string>;
}

export interface CityVisuals {
  update(
    camera: Camera,
    focusX: number,
    focusZ: number,
    yaw: number,
    dt?: number,
    sims?: readonly VehicleSim[],
    playerTappedIn?: boolean,
    envState?: EnvVisualState,
  ): CrossingStatus;
  resolveCarCollisions(x: number, z: number, r: number): [number, number];
  resolveInfraCollisions(x: number, z: number, r: number, infra?: Record<string, string>): [number, number];
  resolveInfraGround(x: number, z: number, groundY: number, infra?: Record<string, string>): number;
}

const MRT_GALLERY_SEGMENTS: [number, number][] = [
  [-332, -256],
  [-224, -152],
  [-88, -28],
  [28, 88],
  [152, 224],
  [256, 324],
];
const LRT_GALLERY_SEGMENTS: [number, number][] = [
  [-282, -256],
  [-224, -198],
  [-162, -136],
  [-104, -28],
  [28, 104],
  [136, 162],
  [198, 224],
  [256, 282],
];

// Elevated station footprint in stop-local coordinates (origin at stop slot, +x toward track).
// Shared by the viaduct builder and the walkable height resolver so stairs and platforms line up.
const ELEV_STATION = {
  centerLz: -4.2,
  platformW: 3.0,
  platformL: 12.8,
  stairOffset: 2.7,
  stairW: 1.3,
  steps: 44,
  zBottom: 7.6,
  zTop: -5.2,
  landingOffset: 2.425,
  landingW: 1.85,
  landingL: 1.5,
  landingLz: -5.55,
} as const;

interface ElevatedStationAccess {
  lineId: 'mrt' | 'lrt' | 'm2';
  cx: number;
  cz: number;
  cos: number;
  sin: number;
  sideSign: number;
  gy: number;
  top: number;
}

const Y_WATER = 0.015;
const Y_BANK = 0.008;
const Y_ROAD = 0.03;
const Y_DIRT = 0.036;
const Y_CORRIDOR = 0.055;
const Y_BIKE = 0.08;
const Y_RAIL = 0.145;
const Y_MARK = 0.132;
const Y_PATH = WORLD.innerH + 0.016;

// world is split into square chunks; every chunk owns one mesh per layer so the frustum can drop whole
// neighbourhoods at once and far detail can be switched off wholesale
const CHUNK = 180;
const GRID = 10;
const HALF = 900;
const DETAIL_DIST = 440;
const DECAL_DIST = 620;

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
  village: ['rgba(120,53,15,0.92)', '#fef3c7'],
  remote: ['rgba(15,118,110,0.92)', '#ccfbf1'],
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
  pines: { m: Mat4; color: number }[];
  pineBounds: Aabb;
}

function hash(a: number, b: number, k: number): number {
  const v = Math.sin(a * 12.9898 + b * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

function addRect(b: GeoBuilder, x0: number, x1: number, z0: number, z1: number, y: number, color?: number) {
  b.add(planeXZ(x1 - x0, z1 - z0), trs((x0 + x1) / 2, y, (z0 + z1) / 2), color);
}

/** Quad from four corners in order; wound so the face normal points up/outward. */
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

function triGeo(a: number[], b: number[], c: number[]): RawGeo {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  n = [n[0] / l, n[1] / l, n[2] / l];
  return {
    pos: [...a, ...b, ...c],
    nor: [...n, ...n, ...n],
    uv: [0, 0, 1, 0, 0.5, 1],
    idx: [0, 1, 2],
  };
}

/** Gable roof sitting on y=0 with ridge along z (or x when w < d). */
function gableRoofGeo(w: number, d: number, peakH: number, eave = 0.55): RawGeo {
  const gb = new GeoBuilder();
  const hw = w / 2 + eave;
  const hd = d / 2 + eave;
  if (w >= d) {
    // ridge along X
    const r0 = [-hw + 0.15, peakH, 0];
    const r1 = [hw - 0.15, peakH, 0];
    gb.add(quadGeo([-hw, 0, hd], [hw, 0, hd], r1, r0));
    gb.add(quadGeo([hw, 0, -hd], [-hw, 0, -hd], r0, r1));
    gb.add(triGeo([-hw, 0, -hd], [-hw, 0, hd], r0));
    gb.add(triGeo([hw, 0, hd], [hw, 0, -hd], r1));
    gb.add(quadGeo([-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]));
  } else {
    // ridge along Z
    const r0 = [0, peakH, -hd + 0.15];
    const r1 = [0, peakH, hd - 0.15];
    gb.add(quadGeo([-hw, 0, -hd], [-hw, 0, hd], r1, r0));
    gb.add(quadGeo([hw, 0, hd], [hw, 0, -hd], r0, r1));
    gb.add(triGeo([-hw, 0, hd], [hw, 0, hd], r1));
    gb.add(triGeo([hw, 0, -hd], [-hw, 0, -hd], r0));
    gb.add(quadGeo([-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]));
  }
  return gb.build();
}

/** Pyramid / Joglo hip roof. */
function pyramidRoofGeo(w: number, d: number, peakH: number, eave = 0.65): RawGeo {
  const gb = new GeoBuilder();
  const hw = w / 2 + eave;
  const hd = d / 2 + eave;
  const top = [0, peakH, 0];
  gb.add(triGeo([-hw, 0, hd], [hw, 0, hd], top));
  gb.add(triGeo([hw, 0, hd], [hw, 0, -hd], top));
  gb.add(triGeo([hw, 0, -hd], [-hw, 0, -hd], top));
  gb.add(triGeo([-hw, 0, -hd], [-hw, 0, hd], top));
  return gb.build();
}

/** Distant ridge that closes the horizon; fog turns it into a soft silhouette. */
function hillsGeo(): RawGeo {
  const b = new GeoBuilder();
  const SEG = 72;
  const r0 = 1180;
  const r1 = 1400;
  const r2 = 1660;
  const hAt = (a: number) => 68 + 56 * Math.sin(a * 3 + 1.3) + 42 * Math.sin(a * 7 + 0.4) + 24 * Math.sin(a * 13 + 2.1);
  const p = (a: number, r: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r];
  for (let i = 0; i < SEG; i++) {
    const a0 = (i / SEG) * Math.PI * 2;
    const a1 = ((i + 1) / SEG) * Math.PI * 2;
    const h0 = Math.max(22, hAt(a0));
    const h1 = Math.max(22, hAt(a1));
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

/** Stacked pine cones for highland & forest trees. */
function pineCrownGeo(): RawGeo {
  const b = new GeoBuilder();
  b.add(cylGeo(0.05, 1.1, 1.8, 7), trs(0, -0.35, 0), [0.9, 0.94, 0.9]);
  b.add(cylGeo(0.04, 0.86, 1.65, 7), trs(0, 0.55, 0), [1.0, 1.0, 1.0]);
  b.add(cylGeo(0.02, 0.62, 1.45, 7), trs(0, 1.35, 0), [1.12, 1.12, 1.08]);
  return b.build();
}

function buildVillageStructure(gb: GeoBuilder, s: VillageStructureDef, baseY: number) {
  const base = trs(s.x, baseY, s.z, s.rot);
  const L = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) =>
    new Mat4().copy(base).multiply(trs(x, y, z, ry, 1, rx, rz));
  const add = (g: RawGeo, m: Mat4, color: number, emissive = 0) => gb.add(g, m, color, emissive);

  const wood = 0x6b4a2f;
  const woodLight = 0x9c7248;
  const plinth = 0x9ca3af;
  const win = 0x2c4763;
  const door = 0x4b3524;

  if (s.kind === 'house') {
    add(boxGeo(s.w + 0.5, 0.24, s.d + 0.5), L(0, 0.12, 0), plinth);
    add(boxGeo(s.w, s.h, s.d), L(0, 0.24 + s.h / 2, 0), s.wallColor);
    add(gableRoofGeo(s.w, s.d, Math.max(1.6, Math.min(s.w, s.d) * 0.28), 0.65), L(0, 0.24 + s.h, 0), s.roofColor);
    // front door & windows
    add(boxGeo(1.05, 2.0, 0.08), L(0, 1.24, s.d / 2 + 0.02), door);
    for (const sx of [-s.w * 0.28, s.w * 0.28]) {
      add(boxGeo(1.0, 0.95, 0.08), L(sx, 1.75, s.d / 2 + 0.02), win);
      add(boxGeo(1.0, 0.95, 0.08), L(sx, 1.75, -s.d / 2 - 0.02), win);
    }
    // porch posts
    for (const sx of [-s.w * 0.35, s.w * 0.35]) {
      add(cylGeo(0.08, 0.09, s.h, 6), L(sx, 0.24 + s.h / 2, s.d / 2 + 0.48), wood);
    }
  } else if (s.kind === 'stilt') {
    const deckY = 1.25;
    for (const sx of [-s.w / 2 + 0.4, 0, s.w / 2 - 0.4]) {
      for (const sz of [-s.d / 2 + 0.4, s.d / 2 - 0.4]) {
        add(cylGeo(0.11, 0.13, deckY, 6), L(sx, deckY / 2, sz), wood);
      }
    }
    add(boxGeo(s.w + 0.8, 0.18, s.d + 1.4), L(0, deckY + 0.09, 0.3), woodLight);
    const bodyH = s.h - deckY;
    add(boxGeo(s.w, bodyH, s.d), L(0, deckY + 0.18 + bodyH / 2, -0.2), s.wallColor);
    add(gableRoofGeo(s.w, s.d, 2.0, 0.6), L(0, deckY + 0.18 + bodyH, -0.2), s.roofColor);
    add(boxGeo(0.95, 1.85, 0.08), L(0, deckY + 1.1, s.d / 2 - 0.18), door);
    // front steps
    add(boxGeo(1.1, 0.12, 1.4), L(0, deckY * 0.5, s.d / 2 + 0.9, 0, 0.65), woodLight);
  } else if (s.kind === 'balai') {
    add(boxGeo(s.w + 1.4, 0.45, s.d + 1.4), L(0, 0.225, 0), plinth);
    add(boxGeo(s.w * 0.72, s.h, s.d * 0.68), L(0, 0.45 + s.h / 2, -s.d * 0.08), s.wallColor);
    // outer joglo pillars
    for (const sx of [-s.w * 0.44, 0, s.w * 0.44]) {
      for (const sz of [-s.d * 0.44, s.d * 0.44]) {
        add(cylGeo(0.14, 0.16, s.h, 8), L(sx, 0.45 + s.h / 2, sz), wood);
      }
    }
    add(pyramidRoofGeo(s.w, s.d, 2.3, 0.9), L(0, 0.45 + s.h, 0), s.roofColor);
    add(pyramidRoofGeo(s.w * 0.48, s.d * 0.48, 2.6, 0.35), L(0, 0.45 + s.h + 1.35, 0), s.roofColor);
  } else if (s.kind === 'masjid') {
    add(boxGeo(s.w + 1.2, 0.4, s.d + 1.2), L(0, 0.2, 0), 0xe2e8f0);
    add(boxGeo(s.w, s.h, s.d), L(0, 0.4 + s.h / 2, 0), s.wallColor);
    for (const sx of [-s.w * 0.3, 0, s.w * 0.3]) {
      add(boxGeo(1.1, 2.2, 0.08), L(sx, 1.9, s.d / 2 + 0.02), win);
    }
    // traditional tiered tumpang roof + small dome finial
    add(pyramidRoofGeo(s.w, s.d, 2.1, 0.8), L(0, 0.4 + s.h, 0), s.roofColor);
    add(pyramidRoofGeo(s.w * 0.56, s.d * 0.56, 2.0, 0.4), L(0, 0.4 + s.h + 1.25, 0), s.roofColor);
    add(sphereGeo(1.4, 12, 8), L(0, 0.4 + s.h + 3.1, 0), 0xd4a84f);
  } else if (s.kind === 'lumbung') {
    for (const sx of [-s.w * 0.36, s.w * 0.36]) {
      for (const sz of [-s.d * 0.36, s.d * 0.36]) {
        add(cylGeo(0.13, 0.16, 1.6, 6), L(sx, 0.8, sz), wood);
      }
    }
    add(boxGeo(s.w, 0.18, s.d), L(0, 1.68, 0), woodLight);
    add(boxGeo(s.w * 0.82, 2.0, s.d * 0.82), L(0, 2.75, 0), s.wallColor);
    add(gableRoofGeo(s.w * 0.9, s.d * 0.9, 2.7, 0.5), L(0, 3.75, 0), s.roofColor);
  } else if (s.kind === 'saung') {
    add(boxGeo(s.w, 0.35, s.d), L(0, 0.175, 0), woodLight);
    for (const sx of [-s.w * 0.42, s.w * 0.42]) {
      for (const sz of [-s.d * 0.42, s.d * 0.42]) {
        add(cylGeo(0.09, 0.1, 2.4, 6), L(sx, 1.4, sz), wood);
      }
    }
    add(pyramidRoofGeo(s.w, s.d, 1.7, 0.65), L(0, 2.6, 0), s.roofColor);
  } else if (s.kind === 'gardu') {
    const deckH = s.h - 3.2;
    const hw = s.w * 0.38;
    const hd = s.d * 0.38;
    for (const sx of [-hw, hw]) {
      for (const sz of [-hd, hd]) {
        add(cylGeo(0.18, 0.24, deckH, 8), L(sx, deckH / 2, sz), wood);
      }
    }
    // mid bracing
    for (const py of [deckH * 0.35, deckH * 0.7]) {
      add(boxGeo(s.w * 0.82, 0.18, 0.18), L(0, py, hd), woodLight);
      add(boxGeo(s.w * 0.82, 0.18, 0.18), L(0, py, -hd), woodLight);
      add(boxGeo(0.18, 0.18, s.d * 0.82), L(hw, py, 0), woodLight);
      add(boxGeo(0.18, 0.18, s.d * 0.82), L(-hw, py, 0), woodLight);
    }
    // observation platform + railings
    add(boxGeo(s.w, 0.24, s.d), L(0, deckH, 0), woodLight);
    for (const sz of [-s.d / 2 + 0.12, s.d / 2 - 0.12]) {
      add(boxGeo(s.w, 0.12, 0.12), L(0, deckH + 1.0, sz), wood);
    }
    for (const sx of [-s.w / 2 + 0.12, s.w / 2 - 0.12]) {
      add(boxGeo(0.12, 0.12, s.d), L(sx, deckH + 1.0, 0), wood);
    }
    for (const sx of [-hw, hw]) {
      for (const sz of [-hd, hd]) {
        add(cylGeo(0.1, 0.12, 2.7, 6), L(sx, deckH + 1.35, sz), wood);
      }
    }
    add(pyramidRoofGeo(s.w, s.d, 2.1, 0.6), L(0, deckH + 2.7, 0), s.roofColor);
  } else if (s.kind === 'barn') {
    add(boxGeo(s.w + 0.6, 0.25, s.d + 0.6), L(0, 0.125, 0), plinth);
    add(boxGeo(s.w, s.h, s.d), L(0, 0.25 + s.h / 2, 0), s.wallColor);
    add(gableRoofGeo(s.w, s.d, 3.2, 0.65), L(0, 0.25 + s.h, 0), s.roofColor);
    add(boxGeo(3.6, 3.4, 0.14), L(0, 1.95, s.d / 2 + 0.04), 0xf8fafc);
    add(boxGeo(3.2, 3.0, 0.18), L(0, 1.95, s.d / 2 + 0.05), 0x8f332a);
  } else if (s.kind === 'school') {
    add(boxGeo(s.w + 1.0, 0.3, s.d + 1.0), L(0, 0.15, 0), plinth);
    add(boxGeo(s.w, s.h, s.d), L(0, 0.3 + s.h / 2, 0), s.wallColor);
    add(gableRoofGeo(s.w, s.d, 2.4, 0.75), L(0, 0.3 + s.h, 0), s.roofColor);
    for (let i = -3; i <= 3; i++) {
      add(boxGeo(1.1, 1.1, 0.08), L(i * 2.5, 2.0, s.d / 2 + 0.02), win);
    }
    // flagpole
    add(cylGeo(0.06, 0.08, 7.5, 6), L(0, 3.75, s.d / 2 + 3.8), 0xe2e8f0);
    add(boxGeo(1.6, 0.55, 0.04), L(0.8, 7.1, s.d / 2 + 3.8), 0xdc2626);
    add(boxGeo(1.6, 0.55, 0.04), L(0.8, 6.55, s.d / 2 + 3.8), 0xf8fafc);
  } else {
    // pos ronda / ranger post
    add(boxGeo(s.w + 0.4, 0.24, s.d + 0.4), L(0, 0.12, 0), plinth);
    add(boxGeo(s.w, s.h, s.d), L(0, 0.24 + s.h / 2, 0), s.wallColor);
    add(pyramidRoofGeo(s.w, s.d, 1.6, 0.55), L(0, 0.24 + s.h, 0), s.roofColor);
  }
}

export async function buildCity(gfx: Gfx, scene: Transform, world: WorldData, lines: LineDef[]): Promise<CityVisuals> {
  const gl = gfx.gl;
  const co = createSlicer();

  const chunks: Chunk[] = [];
  for (let i = 0; i < GRID * GRID; i++) {
    chunks.push({
      detail: new GeoBuilder(),
      decals: new GeoBuilder(),
      boxes: [],
      boxBounds: new Aabb(),
      crowns: [],
      crownBounds: new Aabb(),
      pines: [],
      pineBounds: new Aabb(),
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
    geometry: makeGeometry(gl, sphereGeo(1850, 24, 14)),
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

  // ---------- hill mounds (rural highlands) ----------
  {
    const hillGeo = new GeoBuilder();
    const RINGS = 10;
    const SEGS = 24;
    for (const m of world.hills) {
      for (let r = 0; r < RINGS; r++) {
        const f0 = r / RINGS;
        const f1 = (r + 1) / RINGS;
        const h0 = m.h * (1 - f0 * f0) * (1 - f0 * f0);
        const h1 = m.h * (1 - f1 * f1) * (1 - f1 * f1);
        for (let s = 0; s < SEGS; s++) {
          const a0 = (s / SEGS) * Math.PI * 2;
          const a1 = ((s + 1) / SEGS) * Math.PI * 2;
          const p00 = [m.x + Math.cos(a0) * m.rx * f0, h0, m.z + Math.sin(a0) * m.rz * f0];
          const p10 = [m.x + Math.cos(a1) * m.rx * f0, h0, m.z + Math.sin(a1) * m.rz * f0];
          const p11 = [m.x + Math.cos(a1) * m.rx * f1, h1, m.z + Math.sin(a1) * m.rz * f1];
          const p01 = [m.x + Math.cos(a0) * m.rx * f1, h1, m.z + Math.sin(a0) * m.rz * f1];
          hillGeo.add(quadGeo(p00, p01, p11, p10), undefined, m.color);
        }
      }
    }
    const mesh = solid(gfx, hillGeo.build());
    setDetail(mesh, gfx.lit, 5);
    mesh.renderOrder = -4;
    scene.addChild(mesh);
  }

  // ---------- river & lake ----------
  {
    const banks = new GeoBuilder();
    const water = new GeoBuilder();
    for (let i = 0; i < world.river.length - 1; i++) {
      const [ax, az, aw] = world.river[i];
      const [bx, bz, bw] = world.river[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l;
      const nz = dx / l;
      const b0 = aw + 4;
      const b1 = bw + 4;
      banks.add(
        quadGeo([ax - nx * b0, Y_BANK, az - nz * b0], [ax + nx * b0, Y_BANK, az + nz * b0], [bx + nx * b1, Y_BANK, bz + nz * b1], [bx - nx * b1, Y_BANK, bz - nz * b1]),
      );
      water.add(
        quadGeo([ax - nx * aw, Y_WATER, az - nz * aw], [ax + nx * aw, Y_WATER, az + nz * aw], [bx + nx * bw, Y_WATER, bz + nz * bw], [bx - nx * bw, Y_WATER, bz - nz * bw]),
      );
    }

    // Situ Rawa Biru lake
    const lk = world.lake;
    const LSEG = 36;
    for (let i = 0; i < LSEG; i++) {
      const a0 = (i / LSEG) * Math.PI * 2;
      const a1 = ((i + 1) / LSEG) * Math.PI * 2;
      const cx = lk.x;
      const cz = lk.z;
      banks.add(
        triGeo(
          [cx, Y_BANK, cz],
          [cx + Math.cos(a1) * (lk.rx + 5), Y_BANK, cz + Math.sin(a1) * (lk.rz + 5)],
          [cx + Math.cos(a0) * (lk.rx + 5), Y_BANK, cz + Math.sin(a0) * (lk.rz + 5)],
        ),
      );
      water.add(
        triGeo(
          [cx, Y_WATER, cz],
          [cx + Math.cos(a1) * lk.rx, Y_WATER, cz + Math.sin(a1) * lk.rz],
          [cx + Math.cos(a0) * lk.rx, Y_WATER, cz + Math.sin(a0) * lk.rz],
        ),
      );
    }

    const bankMesh = solid(gfx, banks.build(), 0x8a7958);
    bankMesh.renderOrder = -2;
    scene.addChild(bankMesh);

    const waterMesh = solid(gfx, water.build(), 0x2b7d9b);
    waterMesh.renderOrder = -1;
    scene.addChild(waterMesh);

    if (lk.island) {
      const isl = solid(gfx, cylGeo(lk.island.r * 0.85, lk.island.r, 0.9, 20), 0x6ea052);
      isl.position.set(lk.island.x, 0.4, lk.island.z);
      isl.renderOrder = 1;
      scene.addChild(isl);
    }
  }

  // ---------- flat layers ----------
  if (co.due()) await co.wait();
  {
    const roads = new GeoBuilder();
    for (const rx of ROADS) addRect(roads, rx - 6, rx + 6, -366, 366, Y_ROAD);
    for (const rz of ROADS) {
      for (let i = 0; i < ROADS.length - 1; i++) addRect(roads, ROADS[i] + 6, ROADS[i + 1] - 6, rz - 6, rz + 6, Y_ROAD);
    }
    const dirt = new GeoBuilder();
    for (const rd of world.ruralRoads) {
      if (rd.kind === 'paved') addRect(roads, rd.x0, rd.x1, rd.z0, rd.z1, Y_ROAD);
      else addRect(dirt, rd.x0, rd.x1, rd.z0, rd.z1, Y_DIRT);
    }
    const mesh = solid(gfx, roads.build(), 0x4d535d);
    mesh.renderOrder = 1;
    setDetail(mesh, gfx.lit, 1);
    scene.addChild(mesh);

    if (!dirt.empty) {
      const dirtMesh = solid(gfx, dirt.build(), 0x9b805c);
      dirtMesh.renderOrder = 1;
      setDetail(dirtMesh, gfx.lit, 5);
      scene.addChild(dirtMesh);
    }
  }

  // Dedicated crimson bus & tram priority lanes (independently visible per BRT/priority line)
  const buildBusLane = (segs: [number, number, number, number, number, number][]) => {
    const gb = new GeoBuilder();
    const Y_BL = Y_ROAD + 0.022;
    const Y_BL_LINE = Y_ROAD + 0.026;
    for (const [x0, z0, x1, z1, width, stripeOff] of segs) {
      const dx = x1 - x0;
      const dz = z1 - z0;
      if (Math.abs(dx) >= Math.abs(dz)) {
        const minX = Math.min(x0, x1);
        const maxX = Math.max(x0, x1);
        const cz = (z0 + z1) / 2;
        gb.add(planeXZ(maxX - minX, width), trs((minX + maxX) / 2, Y_BL, cz), 0x991b1b);
        gb.add(planeXZ(maxX - minX, 0.14), trs((minX + maxX) / 2, Y_BL_LINE, cz + stripeOff), 0xfacc15);
      } else {
        const minZ = Math.min(z0, z1);
        const maxZ = Math.max(z0, z1);
        const cx = (x0 + x1) / 2;
        gb.add(planeXZ(width, maxZ - minZ), trs(cx, Y_BL, (minZ + maxZ) / 2), 0x991b1b);
        gb.add(planeXZ(0.14, maxZ - minZ), trs(cx + stripeOff, Y_BL_LINE, (minZ + maxZ) / 2), 0xfacc15);
      }
    }
    const mesh = decalMesh(gfx, gb.build(), 460, 760);
    mesh.renderOrder = 3;
    mesh.visible = false;
    scene.addChild(mesh);
    return mesh;
  };

  const busLaneTram = buildBusLane([
    [-120, 120, 120, 120, 3.1, -1.55],
    [-120, 240, 120, 240, 3.1, 1.55],
    [-120, 120, -120, 240, 3.1, -1.55],
    [120, 120, 120, 240, 3.1, 1.55],
  ]);
  const busLaneB1 = buildBusLane([
    [-240, -360, 240, -360, 3.2, -1.6],
    [-240, -120, 240, -120, 3.2, 1.6],
    [-240, -360, -240, -120, 3.2, -1.6],
    [240, -360, 240, -120, 3.2, 1.6],
  ]);
  const busLaneB2 = buildBusLane([
    [-242.6, 122.6, 357.4, 122.6, 3.2, 1.6],
    [-242.6, 357.4, 357.4, 357.4, 3.2, -1.6],
    [-242.6, 122.6, -242.6, 357.4, 3.2, 1.6],
    [357.4, 122.6, 357.4, 357.4, 3.2, -1.6],
  ]);

  let thirdMesh: Mesh;
  let mrtRailsMesh: Mesh;
  let lrtRailsMesh: Mesh;
  let m2RailsMesh: Mesh;
  let mrtTiesMesh: Mesh;
  let lrtTiesMesh: Mesh;
  let m2TiesMesh: Mesh;
  let lrtCatenaryMesh: Mesh;
  let mrtElevatedMesh: Mesh;
  let lrtElevatedMesh: Mesh;
  let m2ElevatedMesh: Mesh;
  let mrtUndergroundMesh: Mesh;
  let lrtUndergroundMesh: Mesh;
  let m2UndergroundMesh: Mesh;
  let mrtAtGradeMesh: Mesh;
  let lrtAtGradeMesh: Mesh;
  let m2AtGradeMesh: Mesh;
  const elevatedStations: ElevatedStationAccess[] = [];
  const ringWallColliders: { cx: number; cz: number; hw: number; hd: number; cos: number; sin: number }[] = [];
  {
    const corridors = new GeoBuilder();
    addRect(corridors, -2.5, 2.5, -366, 366, Y_CORRIDOR);
    addRect(corridors, -366, 366, -2.5, 2.5, Y_CORRIDOR);
    const mesh = solid(gfx, corridors.build(), 0x434952);
    mesh.renderOrder = 2;
    setDetail(mesh, gfx.lit, 1);
    scene.addChild(mesh);

    // K1 commuter rail gravel ballast corridor
    const ballast = new GeoBuilder();
    addRect(ballast, -417.6, 617.6, -417.4, -412.6, Y_CORRIDOR);
    addRect(ballast, -417.6, 617.6, 412.6, 417.4, Y_CORRIDOR);
    addRect(ballast, -417.4, -412.6, -412.6, 412.6, Y_CORRIDOR);
    addRect(ballast, 612.6, 617.4, -412.6, 412.6, Y_CORRIDOR);
    const ballastMesh = solid(gfx, ballast.build(), 0x655c54);
    ballastMesh.renderOrder = 2;
    setDetail(ballastMesh, gfx.lit, 5);
    scene.addChild(ballastMesh);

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

    if (co.due()) await co.wait();
    // raised twin steel rails for M1 (MRT), M2 (ring metro), L1 (LRT), and K1 (Commuter Train)
    const ringLine = lines.find((l) => l.id === 'm2');
    const addPolylineBar = (
      gb: GeoBuilder,
      pts: readonly (readonly [number, number])[],
      offset: number,
      w: number,
      h: number,
      y: number,
      color: number,
      extend = 0.2,
    ) => {
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[(i + 1) % n];
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const tx = dx / len;
        const tz = dz / len;
        const yaw = Math.atan2(tx, tz);
        const cx = (ax + bx) / 2 + tz * offset;
        const cz = (az + bz) / 2 - tx * offset;
        gb.add(boxGeo(w, h, len + extend), trs(cx, y, cz, yaw), color);
      }
    };
    const mrtRails = new GeoBuilder();
    const lrtRails = new GeoBuilder();
    const k1Rails = new GeoBuilder();
    const m2Rails = new GeoBuilder();
    for (const r of [-1.1, 1.1]) {
      mrtRails.add(boxGeo(0.14, 0.08, 732), trs(r, Y_RAIL, 0));
      lrtRails.add(boxGeo(732, 0.08, 0.14), trs(0, Y_RAIL, r));
      // K1 outer commuter rail loop
      k1Rails.add(boxGeo(1032.4, 0.08, 0.14), trs(100, Y_RAIL, -415 + r));
      k1Rails.add(boxGeo(1032.4, 0.08, 0.14), trs(100, Y_RAIL, 415 + r));
      k1Rails.add(boxGeo(0.14, 0.08, 830), trs(-415 + r, Y_RAIL, 0));
      k1Rails.add(boxGeo(0.14, 0.08, 830), trs(615 + r, Y_RAIL, 0));
    }
    if (ringLine) {
      for (const r of [-1.1, 1.1]) addPolylineBar(m2Rails, ringLine.pts, r, 0.14, 0.08, Y_RAIL, 0xcbd5e1, 0.28);
      for (const r of [-1.62, 1.62]) addPolylineBar(m2Rails, ringLine.pts, r, 0.12, 0.09, 0.16, 0xeab308, 0.28);
    }
    mrtRailsMesh = solid(gfx, mrtRails.build(), 0xcbd5e1);
    mrtRailsMesh.renderOrder = 4;
    scene.addChild(mrtRailsMesh);
    lrtRailsMesh = solid(gfx, lrtRails.build(), 0xcbd5e1);
    lrtRailsMesh.renderOrder = 4;
    scene.addChild(lrtRailsMesh);
    m2RailsMesh = solid(gfx, m2Rails.build(), 0xffffff);
    m2RailsMesh.renderOrder = 4;
    scene.addChild(m2RailsMesh);
    const railsMesh = solid(gfx, k1Rails.build(), 0xcbd5e1);
    railsMesh.renderOrder = 4;
    scene.addChild(railsMesh);

    // M1 Metro electrified third rail (yellow safety cover, visible when at-grade)
    const thirdRail = new GeoBuilder();
    thirdRail.add(boxGeo(0.12, 0.09, 720), trs(1.62, 0.16, 0), 0xeab308);
    thirdRail.add(boxGeo(0.12, 0.09, 720), trs(-1.62, 0.16, 0), 0xeab308);
    thirdMesh = solid(gfx, thirdRail.build());
    thirdMesh.renderOrder = 4;
    scene.addChild(thirdMesh);

    // 3D Grade-Separated Viaducts & Underground Subway Galleries (#4)
    if (co.due()) await co.wait();
    const addElevatedStation = (gb: GeoBuilder, stop: StopInfo, accentHex: number, platformTop: number) => {
      const { yaw, sideSign: s } = stopFrame(stop);
      const c = stopLocal(stop, 0, ELEV_STATION.centerLz);
      const base = trs(c.x, 0, c.z, yaw);
      const L = (lx: number, y: number, lz: number, rx = 0) => new Mat4().copy(base).multiply(trs(lx, y, lz, 0, 1, rx));
      const gy = getGroundY(world, stop.x, stop.z);
      const pw = ELEV_STATION.platformW;
      const pl = ELEV_STATION.platformL;
      gb.add(boxGeo(pw, 0.32, pl), L(0, platformTop - 0.16, 0), 0xc7cdd5);
      gb.add(boxGeo(0.34, 0.05, pl - 0.2), L(s * (pw / 2 - 0.26), platformTop + 0.025, 0), accentHex);
      gb.add(boxGeo(0.12, 0.03, pl - 0.9), L(s * (pw / 2 - 0.68), platformTop + 0.015, 0), 0xf8fafc);
      for (const pz of [-4.6, 4.6]) {
        gb.add(boxGeo(0.55, platformTop - gy - 0.32, 0.55), L(-s * 0.9, gy + (platformTop - gy - 0.32) / 2, pz), 0x94a3b8);
      }
      const roofY = platformTop + 3.1;
      for (const pz of [-5.75, -1.95, 1.95, 5.75]) {
        gb.add(boxGeo(0.18, 3.0, 0.18), L(-s * 1.32, platformTop + 1.5, pz), 0x334155);
      }
      gb.add(boxGeo(3.9, 0.24, 13.2), L(0, roofY, 0), 0xf1f5f9);
      gb.add(boxGeo(3.4, 0.07, 12.8), L(0, roofY + 0.155, 0), accentHex);
      // Stair flight along the outer edge from the ground concourse up to the platform
      const stairLx = -s * ELEV_STATION.stairOffset;
      const steps = ELEV_STATION.steps;
      const zBottom = ELEV_STATION.zBottom;
      const zTop = ELEV_STATION.zTop;
      const rise = platformTop - gy;
      if (rise > 0.5) {
        const stepThick = Math.max(0.26, (rise / steps) * 1.35);
        for (let i = 0; i < steps; i++) {
          const t0 = i / steps;
          const t1 = (i + 1) / steps;
          const y = gy + rise * t1;
          const z = zBottom + (zTop - zBottom) * (t0 + t1) * 0.5;
          gb.add(
            boxGeo(ELEV_STATION.stairW, stepThick, (zBottom - zTop) / steps + 0.04),
            L(stairLx, y - stepThick / 2, z),
            0x94a3b8,
          );
        }
        gb.add(boxGeo(ELEV_STATION.landingW, 0.26, ELEV_STATION.landingL), L(-s * ELEV_STATION.landingOffset, platformTop - 0.13, ELEV_STATION.landingLz), 0xc7cdd5);
        // Canopy over the landing, plus pitched rain canopies on both sides of the stair flight
        gb.add(boxGeo(1.5, 0.24, 2.2), L(-s * ELEV_STATION.stairOffset, roofY, ELEV_STATION.landingLz + 0.05), 0xf1f5f9);
        gb.add(boxGeo(1.24, 0.07, 1.9), L(-s * ELEV_STATION.stairOffset, roofY + 0.155, ELEV_STATION.landingLz + 0.05), accentHex);
        for (const pz of [ELEV_STATION.landingLz - 0.55, ELEV_STATION.landingLz + 0.55]) {
          gb.add(boxGeo(0.14, 2.98, 0.14), L(-s * (ELEV_STATION.stairOffset + 0.55), platformTop + 1.49, pz), 0x334155);
        }
        const flightLen = zBottom - zTop;
        const yBottomC = gy + 2.8;
        const yTopC = platformTop + 2.95;
        const dy = yTopC - yBottomC;
        const rx = Math.atan2(dy, flightLen);
        const canopyLen = Math.hypot(flightLen, dy) + 0.2;
        const canopyZ = (zBottom + zTop) / 2;
        const canopyY = (yBottomC + yTopC) / 2;
        for (const side of [-0.32, 0.32]) {
          gb.add(boxGeo(0.64, 0.14, canopyLen), L(stairLx + side, canopyY, canopyZ, rx), 0xf1f5f9);
        }
        gb.add(boxGeo(0.18, 0.07, canopyLen), L(stairLx, canopyY + 0.095, canopyZ, rx), accentHex);
        for (const pz of [6.4, 3.5, 0.6, -2.3, -4.6]) {
          const t = (zBottom - pz) / flightLen;
          const yBase = gy + rise * t;
          const yTop = yBottomC + dy * t - 0.07;
          const h = yTop - yBase;
          for (const side of [-0.58, 0.58]) {
            gb.add(boxGeo(0.07, h, 0.07), L(stairLx + side, yBase + h / 2, pz), 0x334155);
          }
        }
      }
    };
    const buildViaduct = (axis: 'z' | 'x', deckY: number, accentHex: number, stops: readonly StopInfo[], railY: number) => {
      const gb = new GeoBuilder();
      const conc = 0xcbd5e1;
      const pierCol = 0x94a3b8;
      if (axis === 'z') {
        // M1 North-South viaduct deck (z = -370..370)
        gb.add(boxGeo(4.8, 0.72, 740), trs(0, deckY - 0.36, 0), conc);
        gb.add(boxGeo(0.24, 0.78, 740), trs(-2.35, deckY + 0.36, 0), accentHex);
        gb.add(boxGeo(0.24, 0.78, 740), trs(2.35, deckY + 0.36, 0), accentHex);
        for (const r of [-1.1, 1.1]) gb.add(boxGeo(0.14, 0.08, 738), trs(r, deckY + 0.05, 0), 0xe2e8f0);
        for (const r of [-1.62, 1.62]) gb.add(boxGeo(0.12, 0.09, 720), trs(r, deckY + 0.11, 0), 0xeab308);
        for (let z = -345; z <= 345; z += 30) {
          if (ROADS.some((r) => Math.abs(z - r) < 11)) continue;
          gb.add(boxGeo(1.15, deckY - 0.5, 1.15), trs(0, (deckY - 0.5) / 2, z), pierCol);
          gb.add(boxGeo(4.6, 0.55, 1.3), trs(0, deckY - 0.78, z), pierCol);
        }
      } else {
        // L1 East-West viaduct deck (x = -370..370) at higher deckY so Persatuan clears cleanly
        gb.add(boxGeo(740, 0.72, 4.4), trs(0, deckY - 0.36, 0), conc);
        gb.add(boxGeo(740, 0.78, 0.24), trs(0, deckY + 0.36, -2.15), accentHex);
        gb.add(boxGeo(740, 0.78, 0.24), trs(0, deckY + 0.36, 2.15), accentHex);
        for (const r of [-1.1, 1.1]) gb.add(boxGeo(738, 0.08, 0.14), trs(0, deckY + 0.05, r), 0xe2e8f0);
        for (let x = -345; x <= 345; x += 30) {
          if (ROADS.some((r) => Math.abs(x - r) < 11)) continue;
          gb.add(boxGeo(1.15, deckY - 0.5, 1.15), trs(x, (deckY - 0.5) / 2, 0), pierCol);
          gb.add(boxGeo(1.3, 0.55, 4.2), trs(x, deckY - 0.78, 0), pierCol);
        }
        // Elevated L1 overhead catenary: masts on the deck plus a contact wire at pantograph height
        const wireY = deckY + 4.22;
        gb.add(boxGeo(720, 0.04, 0.04), trs(0, wireY, 0), 0x334155);
        for (let x = -333; x <= 333; x += 44) {
          if (ROADS.some((r) => Math.abs(x - r) < 12)) continue;
          if (Math.abs(Math.abs(x) - 180) < 12 || Math.abs(Math.abs(x) - 300) < 12 || Math.abs(x) < 30) continue;
          for (const sz of [-1.95, 1.95]) gb.add(boxGeo(0.16, 5.2, 0.16), trs(x, deckY + 2.6, sz), 0x475569);
          gb.add(boxGeo(0.16, 0.14, 4.1), trs(x, deckY + 5.13, 0), 0x64748b);
          gb.add(cylGeo(0.04, 0.04, 0.88, 6), trs(x, wireY + 0.46, 0), 0x94a3b8);
        }
      }
      // Elevated station platforms, canopies and stairs (usable floating platforms at train floor height)
      for (const stop of stops) addElevatedStation(gb, stop, accentHex, railY + RIDE_FLOOR_Y);
      const m = solid(gfx, gb.build(), 0xffffff, { castShadow: false });
      m.visible = false;
      scene.addChild(m);
      return m;
    };

    const buildSubwayGalleries = (axis: 'z' | 'x', accentHex: number) => {
      const gb = new GeoBuilder();
      // Cut-and-cover concrete tunnel portals + grassy boulevard promenade between major crossings
      const segs = axis === 'z' ? MRT_GALLERY_SEGMENTS : LRT_GALLERY_SEGMENTS;
      for (const [a, b] of segs) {
        const mid = (a + b) * 0.5;
        const len = b - a;
        if (axis === 'z') {
          gb.add(boxGeo(0.45, 4.55, len), trs(-2.65, 2.275, mid), 0x334155);
          gb.add(boxGeo(0.45, 4.55, len), trs(2.65, 2.275, mid), 0x334155);
          gb.add(boxGeo(5.75, 0.45, len), trs(0, 4.7, mid), 0x475569);
          gb.add(boxGeo(3.6, 0.14, Math.max(4, len - 2)), trs(0, 4.97, mid), 0x4d7c43);
          // Portal arches at both ends
          gb.add(boxGeo(5.9, 0.55, 1.1), trs(0, 4.75, a), accentHex);
          gb.add(boxGeo(5.9, 0.55, 1.1), trs(0, 4.75, b), accentHex);
        } else {
          gb.add(boxGeo(len, 4.55, 0.45), trs(mid, 2.275, -2.55), 0x334155);
          gb.add(boxGeo(len, 4.55, 0.45), trs(mid, 2.275, 2.55), 0x334155);
          gb.add(boxGeo(len, 0.45, 5.55), trs(mid, 4.7, 0), 0x475569);
          gb.add(boxGeo(Math.max(4, len - 2), 0.14, 3.4), trs(mid, 4.97, 0), 0x4d7c43);
          gb.add(boxGeo(1.1, 0.55, 5.7), trs(a, 4.75, 0), accentHex);
          gb.add(boxGeo(1.1, 0.55, 5.7), trs(b, 4.75, 0), accentHex);
          // Low overhead contact wire inside the L1 tunnel at pantograph height
          gb.add(boxGeo(len, 0.04, 0.04), trs(mid, 4.25, 0), 0x334155);
        }
      }
      const m = solid(gfx, gb.build(), 0xffffff, { castShadow: false });
      m.visible = false;
      scene.addChild(m);
      return m;
    };

    const buildRingElevated = (line: LineDef, accentHex: number, deckY: number, railY: number) => {
      const gb = new GeoBuilder();
      const conc = 0xcbd5e1;
      const pierCol = 0x94a3b8;
      addPolylineBar(gb, line.pts, 0, 4.8, 0.72, deckY - 0.36, conc, 0.55);
      addPolylineBar(gb, line.pts, -2.35, 0.24, 0.78, deckY + 0.36, accentHex, 0.45);
      addPolylineBar(gb, line.pts, 2.35, 0.24, 0.78, deckY + 0.36, accentHex, 0.45);
      for (const r of [-1.1, 1.1]) addPolylineBar(gb, line.pts, r, 0.14, 0.08, deckY + 0.05, 0xe2e8f0, 0.3);
      for (const r of [-1.62, 1.62]) addPolylineBar(gb, line.pts, r, 0.12, 0.09, deckY + 0.11, 0xeab308, 0.3);
      const L = line.length;
      for (let s = 0; s < L; s += 25) {
        const p = line.poly.pointAt(s);
        if (ROADS.some((r) => Math.abs(p.x - r) < 10) && ROADS.some((r) => Math.abs(p.z - r) < 10)) continue;
        const nearStop = line.stops.some((st) => {
          const d = Math.abs(st.s - s) % L;
          return Math.min(d, L - d) < 13;
        });
        if (nearStop) continue;
        const yaw = Math.atan2(p.tx, p.tz);
        gb.add(boxGeo(1.15, deckY - 0.5, 1.15), trs(p.x, (deckY - 0.5) / 2, p.z, yaw), pierCol);
        gb.add(boxGeo(4.6, 0.55, 1.3), trs(p.x, deckY - 0.78, p.z, yaw), pierCol);
      }
      for (const stop of line.stops) addElevatedStation(gb, stop, accentHex, railY + RIDE_FLOOR_Y);
      const m = solid(gfx, gb.build(), 0xffffff, { castShadow: false });
      m.visible = false;
      scene.addChild(m);
      return m;
    };

    const buildRingUnderground = (line: LineDef, accentHex: number) => {
      const gb = new GeoBuilder();
      const L = line.length;
      const gaps: { s: number; half: number }[] = [];
      for (const st of line.stops) gaps.push({ s: st.s, half: 16 });
      const junctions: [number, number][] = [
        [0, -120],
        [120, 0],
        [0, 120],
        [-120, 0],
        [-120, -120],
        [120, -120],
        [120, 120],
        [-120, 120],
      ];
      for (const [gx, gz] of junctions) gaps.push({ s: line.poly.project(gx, gz).s, half: 9 });
      const circDist = (a: number, b: number) => {
        const d = Math.abs(a - b) % L;
        return Math.min(d, L - d);
      };
      const blocked = (s: number) => gaps.some((g) => circDist(s, g.s) < g.half);
      const step = 4;
      for (let s0 = 0; s0 < L; s0 += step) {
        const s1 = Math.min(L, s0 + step);
        if (blocked((s0 + s1) / 2)) continue;
        const p0 = line.poly.pointAt(s0);
        const p1 = line.poly.pointAt(s1);
        const dx = p1.x - p0.x;
        const dz = p1.z - p0.z;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const tx = dx / len;
        const tz = dz / len;
        const yaw = Math.atan2(tx, tz);
        const cx = (p0.x + p1.x) / 2;
        const cz = (p0.z + p1.z) / 2;
        const base = trs(cx, 0, cz, yaw);
        const M = (lx: number, y: number, lz: number) => new Mat4().copy(base).multiply(trs(lx, y, lz));
        const wallLen = len + 0.3;
        gb.add(boxGeo(0.45, 4.55, wallLen), M(-2.65, 2.275, 0), 0x334155);
        gb.add(boxGeo(0.45, 4.55, wallLen), M(2.65, 2.275, 0), 0x334155);
        gb.add(boxGeo(0.5, 0.26, wallLen), M(-2.65, 4.47, 0), accentHex);
        gb.add(boxGeo(0.5, 0.26, wallLen), M(2.65, 4.47, 0), accentHex);
        gb.add(boxGeo(5.75, 0.45, wallLen), M(0, 4.7, 0), 0x475569);
        gb.add(boxGeo(3.6, 0.14, len + 0.1), M(0, 4.97, 0), 0x4d7c43);
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        for (const side of [-2.65, 2.65]) {
          const wc = new Mat4().copy(base).multiply(trs(side, 0, 0));
          ringWallColliders.push({ cx: wc[12], cz: wc[14], hw: 0.225, hd: wallLen / 2, cos, sin });
        }
      }
      const m = solid(gfx, gb.build(), 0xffffff, { castShadow: false });
      m.visible = false;
      scene.addChild(m);
      return m;
    };

    // At-grade rail stops keep their street pavilion on the sidewalk, so the boarding platform sits
    // track-side at the stop slot (same base frame as stopPropParts used before the pavilion moved).
    const buildAtGradeStations = (stops: readonly StopInfo[], accentHex: number) => {
      const gb = new GeoBuilder();
      for (const stop of stops) {
        const { yaw, sideSign: s } = stopFrame(stop);
        const c = stopLocal(stop, 0, ELEV_STATION.centerLz);
        const gy = getGroundY(world, stop.x, stop.z);
        const base = trs(c.x, gy, c.z, yaw);
        const L = (lx: number, y: number, lz: number) => new Mat4().copy(base).multiply(trs(lx, y, lz));
        const padLx = -s * 0.65;
        gb.add(boxGeo(4.42, 0.06, 12.92), L(padLx, 0.03, 0), 0x9aa3ad);
        gb.add(boxGeo(4.3, 0.12, 12.8), L(padLx, 0.06, 0), 0xc7cdd5);
        gb.add(boxGeo(0.34, 0.05, 12.6), L(padLx + s * 1.89, 0.135, 0), accentHex);
        gb.add(boxGeo(0.12, 0.03, 11.9), L(padLx + s * 1.47, 0.135, 0), 0xf8fafc);
      }
      const m = solid(gfx, gb.build(), 0xffffff, { castShadow: false });
      m.visible = false;
      scene.addChild(m);
      return m;
    };

    mrtElevatedMesh = buildViaduct(
      'z',
      ELEVATED_DECK_Y.mrt,
      0x2563eb,
      lines.find((l) => l.id === 'mrt')?.stops ?? [],
      ELEVATED_RAIL_Y.mrt,
    );
    lrtElevatedMesh = buildViaduct(
      'x',
      ELEVATED_DECK_Y.lrt,
      0x0d9488,
      lines.find((l) => l.id === 'lrt')?.stops ?? [],
      ELEVATED_RAIL_Y.lrt,
    );
    if (co.due()) await co.wait();
    mrtUndergroundMesh = buildSubwayGalleries('z', 0x2563eb);
    if (co.due()) await co.wait();
    lrtUndergroundMesh = buildSubwayGalleries('x', 0x0d9488);
    const emptyRingMesh = () => {
      const m = solid(gfx, new GeoBuilder().build(), 0xffffff);
      m.visible = false;
      scene.addChild(m);
      return m;
    };
    if (ringLine) {
      if (co.due()) await co.wait();
      m2ElevatedMesh = buildRingElevated(ringLine, 0x7c3aed, ELEVATED_DECK_Y.m2, ELEVATED_RAIL_Y.m2);
      if (co.due()) await co.wait();
      m2UndergroundMesh = buildRingUnderground(ringLine, 0x7c3aed);
    } else {
      m2ElevatedMesh = emptyRingMesh();
      m2UndergroundMesh = emptyRingMesh();
    }
    const railCanopyStops = (id: string) => (lines.find((l) => l.id === id)?.stops ?? []).filter(isRailCanopyStop);
    if (co.due()) await co.wait();
    mrtAtGradeMesh = buildAtGradeStations(railCanopyStops('mrt'), 0x2563eb);
    if (co.due()) await co.wait();
    lrtAtGradeMesh = buildAtGradeStations(railCanopyStops('lrt'), 0x0d9488);
    if (co.due()) await co.wait();
    m2AtGradeMesh = ringLine ? buildAtGradeStations(railCanopyStops('m2'), 0x7c3aed) : emptyRingMesh();

    const railYByLine = { mrt: ELEVATED_RAIL_Y.mrt, lrt: ELEVATED_RAIL_Y.lrt, m2: ELEVATED_RAIL_Y.m2 } as const;
    for (const lineId of ['mrt', 'lrt', 'm2'] as const) {
      const line = lines.find((l) => l.id === lineId);
      if (!line) continue;
      const top = railYByLine[lineId] + RIDE_FLOOR_Y;
      for (const stop of line.stops) {
        const { yaw, sideSign } = stopFrame(stop);
        const c = stopLocal(stop, 0, ELEV_STATION.centerLz);
        elevatedStations.push({
          lineId,
          cx: c.x,
          cz: c.z,
          cos: Math.cos(yaw),
          sin: Math.sin(yaw),
          sideSign,
          gy: getGroundY(world, stop.x, stop.z),
          top,
        });
      }
    }

    // Instanced railroad sleepers (ties), split per line so elevated decks hide ground track furniture
    if (co.due()) await co.wait();
    const buildTies = (items: { m: Mat4; color: number }[]) => {
      if (!items.length) return null;
      const tieData = makeInstanced(gl, boxGeo(2.9, 0.07, 0.3), items.length, true);
      items.forEach((t, i) => {
        tieData.setMatrix(i, t.m);
        tieData.setColor(i, t.color);
      });
      tieData.flush();
      const tieMesh = instancedMesh(gfx, tieData, gfx.litInst, false);
      setLitMaterial(tieMesh, gfx.litInst, [1, 1, 1]);
      tieMesh.renderOrder = 3;
      scene.addChild(tieMesh);
      return tieMesh;
    };
    const nearX = (x: number, z: number) =>
      RAIL_CROSSINGS.some((c) => Math.abs(x - c.x) < c.roadHalf + 0.8 && Math.abs(z - c.z) < c.roadHalf + 0.8);
    const mrtTies: { m: Mat4; color: number }[] = [];
    const lrtTies: { m: Mat4; color: number }[] = [];
    for (let t = -362; t <= 362; t += 2.2) {
      if (Math.abs(t) > 10) {
        mrtTies.push({ m: trs(0, 0.085, t, 0), color: 0x94a3b8 });
        lrtTies.push({ m: trs(t, 0.085, 0, Math.PI / 2), color: 0x94a3b8 });
      }
    }
    mrtTiesMesh = buildTies(mrtTies)!;
    lrtTiesMesh = buildTies(lrtTies)!;
    const m2Ties: { m: Mat4; color: number }[] = [];
    if (ringLine) {
      for (let s = 0; s < ringLine.length; s += 2.2) {
        const p = ringLine.poly.pointAt(s);
        m2Ties.push({ m: trs(p.x, 0.085, p.z, Math.atan2(p.tx, p.tz)), color: 0x94a3b8 });
      }
    }
    m2TiesMesh = buildTies(m2Ties)!;
    const k1Ties: { m: Mat4; color: number }[] = [];
    for (let x = -414; x <= 614; x += 2.0) {
      if (!nearX(x, -415)) k1Ties.push({ m: trs(x, 0.085, -415, Math.PI / 2), color: 0x5c402c });
      if (!nearX(x, 415)) k1Ties.push({ m: trs(x, 0.085, 415, Math.PI / 2), color: 0x5c402c });
    }
    for (let z = -412; z <= 412; z += 2.0) {
      if (!nearX(-415, z)) k1Ties.push({ m: trs(-415, 0.085, z, 0), color: 0x5c402c });
      if (!nearX(615, z)) k1Ties.push({ m: trs(615, 0.085, z, 0), color: 0x5c402c });
    }
    buildTies(k1Ties);
    if (co.due()) await co.wait();

    // Overhead catenary masts & contact wire: K1 commuter loop stays at ground, L1 toggles with its grade
    const k1Cat = new GeoBuilder();
    const k1WireY = 4.95;
    const mastH = 5.4;
    const addPortal = (
      gb: GeoBuilder,
      px: number,
      pz: number,
      rotY: number,
      wireY: number,
      mastH: number,
    ) => {
      const base = trs(px, 0, pz, rotY);
      const L = (x: number, y: number, z: number) => new Mat4().copy(base).multiply(trs(x, y, z));
      gb.add(boxGeo(0.22, mastH, 0.22), L(-2.45, mastH / 2, 0), 0x475569);
      gb.add(boxGeo(0.22, mastH, 0.22), L(2.45, mastH / 2, 0), 0x475569);
      gb.add(boxGeo(5.1, 0.16, 0.16), L(0, mastH - 0.15, 0), 0x64748b);
      const dropLen = Math.max(0.1, mastH - 0.2 - wireY);
      gb.add(cylGeo(0.05, 0.05, dropLen, 6), L(0, wireY + dropLen / 2, 0), 0x94a3b8);
    };
    for (let x = -390; x <= 590; x += 46) {
      if (!nearX(x, -415) && Math.abs(x - 523) > 32) addPortal(k1Cat, x, -415, Math.PI / 2, k1WireY, mastH);
      if (!nearX(x, 415) && Math.abs(x - 525) > 32) addPortal(k1Cat, x, 415, Math.PI / 2, k1WireY, mastH);
    }
    for (let z = -390; z <= 390; z += 46) {
      if (!nearX(-415, z)) addPortal(k1Cat, -415, z, 0, k1WireY, mastH);
      if (!nearX(615, z)) addPortal(k1Cat, 615, z, 0, k1WireY, mastH);
    }
    k1Cat.add(boxGeo(1030, 0.04, 0.04), trs(100, k1WireY, -415), 0x334155);
    k1Cat.add(boxGeo(1030, 0.04, 0.04), trs(100, k1WireY, 415), 0x334155);
    k1Cat.add(boxGeo(0.04, 0.04, 830), trs(-415, k1WireY, 0), 0x334155);
    k1Cat.add(boxGeo(0.04, 0.04, 830), trs(615, k1WireY, 0), 0x334155);
    const catMesh = solid(gfx, k1Cat.build(), 0xffffff, { castShadow: false });
    scene.addChild(catMesh);

    const l1Cat = new GeoBuilder();
    const l1WireY = 4.25;
    for (let x = -345; x <= 345; x += 44) {
      if (
        Math.abs(x) < 28 ||
        ROADS.some((r) => Math.abs(x - r) < 14) ||
        Math.abs(Math.abs(x) - 180) < 14 ||
        Math.abs(Math.abs(x) - 300) < 14
      ) {
        continue;
      }
      addPortal(l1Cat, x, 0, Math.PI / 2, l1WireY, mastH);
    }
    l1Cat.add(boxGeo(720, 0.04, 0.04), trs(0, l1WireY, 0), 0x334155);
    lrtCatenaryMesh = solid(gfx, l1Cat.build(), 0xffffff, { castShadow: false });
    scene.addChild(lrtCatenaryMesh);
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
  if (co.due()) await co.wait();

  const mark = (x0: number, x1: number, z0: number, z1: number, y = Y_MARK, color = PAINT) => {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    chunkAt(cx, cz).decals.add(planeXZ(x1 - x0, z1 - z0), trs(cx, y, cz), color);
  };

  const spans: [number, number][] = [];
  for (let i = 0; i < ROADS.length - 1; i++) spans.push([ROADS[i] + 6, ROADS[i + 1] - 6]);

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
        for (const off of [-4.4, 4.4]) {
          mark(a, b, rd + off - 0.06, rd + off + 0.06);
          mark(rd + off - 0.06, rd + off + 0.06, a, b);
        }
      }
    }
  }

  // rural paved road center dashes
  for (const rd of world.ruralRoads) {
    if (rd.kind !== 'paved') continue;
    const w = rd.x1 - rd.x0;
    const d = rd.z1 - rd.z0;
    if (w > d) {
      const cz = (rd.z0 + rd.z1) / 2;
      for (let x = rd.x0 + 6; x + 2.5 < rd.x1 - 6; x += 11) {
        if (riverClearance(x, cz) < 4) continue;
        mark(x, x + 2.5, cz - 0.12, cz + 0.12, Y_ROAD + 0.025, 0xfbbf24);
      }
    } else {
      const cx = (rd.x0 + rd.x1) / 2;
      for (let z = rd.z0 + 6; z + 2.5 < rd.z1 - 6; z += 11) {
        if (riverClearance(cx, z) < 4) continue;
        mark(cx - 0.12, cx + 0.12, z, z + 2.5, Y_ROAD + 0.025, 0xfbbf24);
      }
    }
  }

  // zebra crossings in urban core
  if (co.due()) await co.wait();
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

  // ---------- urban buildings ----------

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
    if (co.due()) await co.wait();
    const c = chunkAt(b.x, b.z);
    const y0 = WORLD.innerH;
    pushBox(c, b.x, y0 + b.h / 2, b.z, b.hw * 2, b.h, b.hd * 2, b.color, [b.style, b.seed, BAY[b.style], 0]);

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

  // Menara Lestari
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

  // ---------- trees (round & pine) ----------

  {
    const trunkD = makeInstanced(gl, cylGeo(0.17, 0.27, 2.7, 6), world.trees.length, false);
    for (let i = 0; i < world.trees.length; i++) {
      if (co.due()) await co.wait();
      const t = world.trees[i];
      const base = getGroundY(world, t.x, t.z);
      trunkD.setMatrix(i, trs(t.x, base + 1.35 * t.s, t.z, 0, t.s));
      const c = chunkAt(t.x, t.z);
      if (t.pine) {
        const r = 1.9 * t.s;
        c.pines.push({ m: trs(t.x, base + 3.6 * t.s, t.z, hash(t.x, t.z, 3) * 6.28, [r, 1.45 * t.s, r]), color: t.tint });
        c.pineBounds.add(t.x, base + 3.6 * t.s, t.z, r * 1.4, 2.5 * t.s, r * 1.4);
      } else {
        const r = 2.25 * t.s;
        c.crowns.push({ m: trs(t.x, base + 3.55 * t.s, t.z, hash(t.x, t.z, 3) * 6.28, [r, r * 1.06, r]), color: t.tint });
        c.crownBounds.add(t.x, base + 3.55 * t.s, t.z, r * 1.4, r * 1.4, r * 1.4);
      }
    }
    trunkD.flush();
    const trunkMesh = instancedMesh(gfx, trunkD, gfx.litInst, true);
    setLitMaterial(trunkMesh, gfx.litInst, 0x6b4a2f);
    scene.addChild(trunkMesh);
  }

  // ---------- rural & village features (merged per chunk) ----------

  for (const vs of world.villageStructures) {
    if (co.due()) await co.wait();
    const c = chunkAt(vs.x, vs.z);
    buildVillageStructure(c.detail, vs, getGroundY(world, vs.x, vs.z));
  }

  for (const p of world.paddies) {
    if (co.due()) await co.wait();
    const c = chunkAt(p.x, p.z);
    // earthen dike border
    c.detail.add(boxGeo(p.w + 1.6, 0.22, p.d + 1.6), trs(p.x, 0.11, p.z), 0x7b6748);
    // paddy bed
    c.detail.add(planeXZ(p.w, p.d), trs(p.x, 0.23, p.z), p.flooded ? 0x45796e : 0x65943c);
    // rice tufts
    const stepX = 6.5;
    const stepZ = 6.5;
    for (let ox = -p.w / 2 + 3.5; ox <= p.w / 2 - 3.5; ox += stepX) {
      for (let oz = -p.d / 2 + 3.5; oz <= p.d / 2 - 3.5; oz += stepZ) {
        c.detail.add(boxGeo(1.6, 0.42, 1.6), trs(p.x + ox, 0.44, p.z + oz), p.flooded ? 0x5ea344 : 0x79b445);
      }
    }
  }

  for (const row of world.teaRows) {
    if (co.due()) await co.wait();
    const c = chunkAt(row.x, row.z);
    const base = getGroundY(world, row.x, row.z);
    c.detail.add(boxGeo(row.len, 1.15, 2.2), trs(row.x, base + 0.57, row.z, row.rot), 0x3b7a35);
    c.detail.add(boxGeo(row.len - 0.6, 0.35, 1.7), trs(row.x, base + 1.25, row.z, row.rot), 0x549c45);
  }

  for (const f of world.fences) {
    if (co.due()) await co.wait();
    const cx = (f.x0 + f.x1) / 2;
    const cz = (f.z0 + f.z1) / 2;
    const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
    const rot = Math.atan2(f.x1 - f.x0, f.z1 - f.z0);
    const c = chunkAt(cx, cz);
    c.detail.add(boxGeo(0.14, 0.12, len), trs(cx, 0.55, cz, rot), 0x8b5e3c);
    c.detail.add(boxGeo(0.14, 0.12, len), trs(cx, 1.0, cz, rot), 0x8b5e3c);
    const posts = Math.max(2, Math.round(len / 8));
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      const px = f.x0 + (f.x1 - f.x0) * t;
      const pz = f.z0 + (f.z1 - f.z0) * t;
      chunkAt(px, pz).detail.add(boxGeo(0.22, 1.25, 0.22), trs(px, 0.625, pz), 0x6b4a2f);
    }
  }
  // hay bales in pasture
  for (const [hx, hz] of [
    [220, 680],
    [232, 686],
    [305, 725],
    [292, 740],
  ]) {
    chunkAt(hx, hz).detail.add(cylGeo(0.95, 0.95, 1.4, 10), trs(hx, 0.95, hz, 0.3, 1, Math.PI / 2), 0xd4a84f);
  }

  // village sports field in Desa Sukamaju
  {
    const fx = -85;
    const fz = -565;
    const c = chunkAt(fx, fz);
    c.detail.add(planeXZ(38, 26), trs(fx, 0.05, fz), 0x4b8f42);
    for (const gx of [fx - 18, fx + 18]) {
      c.detail.add(boxGeo(0.16, 2.2, 0.16), trs(gx, 1.1, fz - 3.2), 0xf8fafc);
      c.detail.add(boxGeo(0.16, 2.2, 0.16), trs(gx, 1.1, fz + 3.2), 0xf8fafc);
      c.detail.add(boxGeo(0.16, 0.16, 6.56), trs(gx, 2.2, fz), 0xf8fafc);
    }
  }

  // Bukit Kabut hillside stepping trail up to Gardu Pandang
  for (let z = -648; z >= -726; z -= 3.2) {
    const y = getGroundY(world, -760, z);
    chunkAt(-760, z).detail.add(boxGeo(3.2, 0.14, 1.4), trs(-760, y + 0.06, z), 0x8d6e4c);
  }

  // bridges over Sungai Cisambung
  for (const br of world.bridges) {
    const c = chunkAt(br.x, br.z);
    const w = br.span;
    const d = br.halfW * 2;
    // deck
    c.detail.add(boxGeo(w, 0.28, d), trs(br.x, 0.58, br.z), 0x64748b);
    // approach ramps
    c.detail.add(
      quadGeo([br.x - w / 2 - 8, Y_ROAD, br.z - d / 2], [br.x - w / 2 - 8, Y_ROAD, br.z + d / 2], [br.x - w / 2, 0.72, br.z + d / 2], [br.x - w / 2, 0.72, br.z - d / 2]),
      undefined,
      0x58616e,
    );
    c.detail.add(
      quadGeo([br.x + w / 2, 0.72, br.z - d / 2], [br.x + w / 2, 0.72, br.z + d / 2], [br.x + w / 2 + 8, Y_ROAD, br.z + d / 2], [br.x + w / 2 + 8, Y_ROAD, br.z - d / 2]),
      undefined,
      0x58616e,
    );
    // guardrails & piers
    for (const sz of [-br.halfW + 0.2, br.halfW - 0.2]) {
      c.detail.add(boxGeo(w + 2, 0.9, 0.28), trs(br.x, 1.15, br.z + sz), 0xcbd5e1);
    }
    for (const sx of [-w * 0.28, 0, w * 0.28]) {
      for (const sz of [-br.halfW + 1.2, br.halfW - 1.2]) {
        c.detail.add(cylGeo(0.5, 0.6, 1.4, 8), trs(br.x + sx, -0.1, br.z + sz), 0x475569);
      }
    }
  }

  // Steel truss railway bridges over Sungai Cisambung
  for (const br of RAIL_BRIDGE_DEFS) {
    const c = chunkAt(br.x, br.z);
    const w = br.span;
    const d = br.halfW * 2;
    const trussH = 5.0;
    c.detail.add(boxGeo(w, 0.24, d), trs(br.x, 0.04, br.z), 0x334155);
    for (const sx of [-w * 0.34, 0, w * 0.34]) {
      for (const sz of [-br.halfW + 0.6, br.halfW - 0.6]) {
        c.detail.add(cylGeo(0.55, 0.68, 1.2, 8), trs(br.x + sx, -0.35, br.z + sz), 0x64748b);
      }
    }
    const bays = 6;
    const bw = w / bays;
    for (const sz of [-br.halfW + 0.25, br.halfW - 0.25]) {
      c.detail.add(boxGeo(w, 0.28, 0.28), trs(br.x, trussH, br.z + sz), 0x334155);
      c.detail.add(boxGeo(w, 0.28, 0.28), trs(br.x, 0.3, br.z + sz), 0x334155);
      for (let i = 0; i <= bays; i++) {
        const vx = br.x - w / 2 + i * bw;
        c.detail.add(boxGeo(0.24, trussH, 0.24), trs(vx, trussH / 2 + 0.15, br.z + sz), 0x475569);
        if (i < bays) {
          const midX = vx + bw / 2;
          const diagLen = Math.hypot(bw, trussH - 0.3);
          const ang = Math.atan2(bw, trussH - 0.3) * (i % 2 === 0 ? 1 : -1);
          c.detail.add(boxGeo(0.16, diagLen, 0.16), trs(midX, trussH / 2 + 0.15, br.z + sz, 0, 1, 0, ang), 0x64748b);
        }
      }
    }
    for (let i = 0; i <= bays; i++) {
      const vx = br.x - w / 2 + i * bw;
      c.detail.add(boxGeo(0.22, 0.22, d), trs(vx, trussH, br.z), 0x475569);
    }
  }

  // Railway level crossing gates & warning beacons (Palang Pintu Kereta — animated per train)
  const k1Line = lines.find((l) => l.id === 'k1');
  const k1Length = k1Line?.length ?? 3720;
  const k1TrainLen = k1Line ? k1Line.cars * k1Line.carLen + (k1Line.cars - 1) * k1Line.carGap : 62.4;
  interface DynamicCrossing {
    x: number;
    z: number;
    s: number;
    closed: number;
    arms: { pivot: Transform; dir: number }[];
    lampsA: Mesh[];
    lampsB: Mesh[];
  }
  const dynamicCrossings: DynamicCrossing[] = [];
  for (const rc of RAIL_CROSSINGS) {
    const c = chunkAt(rc.x, rc.z);
    const rot = rc.roadAxis === 'ns' ? 0 : Math.PI / 2;
    const base = trs(rc.x, 0, rc.z, rot);
    const L = (x: number, y: number, z: number, ry = 0, rz = 0) =>
      new Mat4().copy(base).multiply(trs(x, y, z, ry, 1, 0, rz));
    // concrete crossing deck pad & stationary gate posts + lamp housings
    c.detail.add(boxGeo(rc.roadHalf * 2 + 0.8, 0.08, 4.4), L(0, 0.07, 0), 0x64748b);

    const crossGroup = new Transform();
    crossGroup.position.set(rc.x, 0, rc.z);
    crossGroup.rotation.y = rot;
    scene.addChild(crossGroup);

    const arms: { pivot: Transform; dir: number }[] = [];
    const lampsA: Mesh[] = [];
    const lampsB: Mesh[] = [];

    for (const sz of [-3.4, 3.4]) {
      const px = sz < 0 ? -(rc.roadHalf + 1.0) : rc.roadHalf + 1.0;
      c.detail.add(boxGeo(0.32, 2.9, 0.32), L(px, 1.45, sz), 0x334155);
      c.detail.add(boxGeo(0.58, 0.34, 0.28), L(px, 2.65, sz), 0x111827);
      // dark unlit lens backing inside lamp housing
      c.detail.add(sphereGeo(0.1, 8, 6), L(px - Math.sign(px) * 0.14, 2.65, sz + Math.sign(sz) * 0.14), 0x450a0a);
      c.detail.add(sphereGeo(0.1, 8, 6), L(px + Math.sign(px) * 0.14, 2.65, sz + Math.sign(sz) * 0.14), 0x450a0a);

      // alternating bright red warning beacons
      const lA = solid(gfx, sphereGeo(0.125, 8, 6), 0xff2a2a, { emissive: 2.4 });
      lA.position.set(px - Math.sign(px) * 0.14, 2.65, sz + Math.sign(sz) * 0.15);
      lA.visible = false;
      crossGroup.addChild(lA);
      lampsA.push(lA);

      const lB = solid(gfx, sphereGeo(0.125, 8, 6), 0xff2a2a, { emissive: 2.4 });
      lB.position.set(px + Math.sign(px) * 0.14, 2.65, sz + Math.sign(sz) * 0.15);
      lB.visible = false;
      crossGroup.addChild(lB);
      lampsB.push(lB);

      // movable barrier arm (rotates around local Z from +63 deg open to 0 deg closed across road)
      const dir = -Math.sign(px);
      const pivot = new Transform();
      pivot.position.set(px, 1.15, sz);
      pivot.rotation.z = dir * 1.1;
      const armGeo = new GeoBuilder();
      // counterweight behind hinge
      armGeo.add(boxGeo(0.6, 0.24, 0.2), trs(-dir * 0.35, 0, 0), 0xfbbf24);
      // red-and-white striped boom spanning across the road lane
      for (let s = 0; s < 4; s++) {
        armGeo.add(boxGeo(1.08, 0.12, 0.12), trs(dir * (0.65 + s * 1.12), 0, 0), s % 2 === 0 ? 0xdc2626 : 0xf8fafc);
      }
      const armMesh = solid(gfx, armGeo.build(), 0xffffff, { castShadow: true });
      pivot.addChild(armMesh);
      crossGroup.addChild(pivot);
      arms.push({ pivot, dir });
    }

    dynamicCrossings.push({
      x: rc.x,
      z: rc.z,
      s: k1Line ? k1Line.poly.project(rc.x, rc.z).s : 0,
      closed: 0,
      arms,
      lampsA,
      lampsB,
    });
  }

  // wooden piers & moored boats
  for (const p of world.piers) {
    const c = chunkAt(p.x, p.z);
    const base = trs(p.x, 0, p.z, p.rot);
    const L = (x: number, y: number, z: number, ry = 0) => new Mat4().copy(base).multiply(trs(x, y, z, ry));
    c.detail.add(boxGeo(p.w, 0.16, p.len), L(0, 0.37, p.len / 2), 0x9c7248);
    for (let pz = 1; pz <= p.len - 1; pz += 5) {
      for (const sx of [-p.w * 0.42, p.w * 0.42]) {
        c.detail.add(cylGeo(0.14, 0.16, 1.1, 6), L(sx, 0.1, pz), 0x5c4028);
      }
    }
    if (p.withBoat) {
      const bMat = L(p.w / 2 + 2.4, 0.14, p.len - 4, 0.25);
      c.detail.add(boxGeo(1.7, 0.45, 5.2), bMat, 0x7c4a2d);
      c.detail.add(boxGeo(1.4, 0.12, 0.45), new Mat4().copy(bMat).multiply(trs(0, 0.25, -0.8)), 0xdcb98a);
      c.detail.add(boxGeo(1.4, 0.12, 0.45), new Mat4().copy(bMat).multiply(trs(0, 0.25, 0.8)), 0xdcb98a);
    }
  }

  // ---------- static props (merged per chunk) ----------

  const signs: SignSpec[] = [];
  const artSpecs: ArtSpec[] = [];
  const staticGlass = new GeoBuilder();

  for (const l of world.lamps) {
    if (co.due()) await co.wait();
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

  // outer province timber/hedge boundary at ±894
  for (const sz of [-894, 894]) chunkAt(0, sz).detail.add(boxGeo(1788, 1.1, 1.3), trs(0, 0.55, sz), 0x4e7c39);
  for (const sx of [-894, 894]) chunkAt(sx, 0).detail.add(boxGeo(1.3, 1.1, 1788), trs(sx, 0.55, 0), 0x4e7c39);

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
  interface FlapGroup {
    lineId: string;
    stopId: string;
    stopS: number;
    gateX: number;
    gateZ: number;
    open: number;
    flaps: { idx: number; x: number; y: number; z: number; yaw: number; side: number; w: number }[];
  }
  const flapGroups: FlapGroup[] = [];
  let totalFlaps = 0;

  interface BlockSignal {
    stopS: number;
    red: Mesh;
    green: Mesh;
    isRed: boolean;
  }
  const blockSignals: BlockSignal[] = [];

  for (const line of lines) {
    const route: string[] = [];
    for (const stop of line.stops) if (!route.includes(stop.name)) route.push(stop.name);
    for (const stop of line.stops) {
      if (co.due()) await co.wait();
      const house = stationHouseAnchor(stop);
      const gy = getGroundY(world, house.x, house.z);
      mergeProps(house.x, house.z, stopPropParts(stop, gy, line.name, route));
      const layout = railStationLayout(stop, gy);
      if (layout) {
        flapGroups.push({
          lineId: line.id,
          stopId: stop.id,
          stopS: stop.s,
          gateX: layout.gateX,
          gateZ: layout.gateZ,
          open: 0,
          flaps: layout.flaps.map((f) => ({ idx: totalFlaps++, ...f })),
        });
        if (stop.mode === 'train') {
          // trackside block signal (Sinyal Blok) at the departure end of every K1 station
          const sx = layout.signalX;
          const sz = layout.signalZ;
          const signalGy = getGroundY(world, stop.x, stop.z);
          const rot = Math.atan2(stop.tangentX, stop.tangentZ);
          const c = chunkAt(sx, sz);
          c.detail.add(cylGeo(0.08, 0.1, 4.3, 8), trs(sx, signalGy + 2.15, sz), 0x475569);
          c.detail.add(boxGeo(0.36, 0.78, 0.24), trs(sx, signalGy + 4.15, sz, rot), 0x0f172a);

          const red = solid(gfx, sphereGeo(0.11, 8, 6), 0xff2626, { emissive: 2.3 });
          red.position.set(sx, signalGy + 4.32, sz);
          red.visible = false;
          scene.addChild(red);

          const green = solid(gfx, sphereGeo(0.11, 8, 6), 0x22c55e, { emissive: 2.2 });
          green.position.set(sx, signalGy + 3.98, sz);
          green.visible = true;
          scene.addChild(green);

          blockSignals.push({ stopS: stop.s, red, green, isRed: false });
        }
      }
    }
  }

  // instanced acrylic turnstile barrier flaps across all rail stations
  const flapData = totalFlaps > 0 ? makeInstanced(gl, boxGeo(1, 0.54, 0.05), totalFlaps, true) : null;
  if (flapData) {
    for (const fg of flapGroups) {
      for (const f of fg.flaps) {
        const cx = f.x + Math.cos(f.yaw) * f.side * (f.w / 2);
        const cz = f.z - Math.sin(f.yaw) * f.side * (f.w / 2);
        flapData.setMatrix(f.idx, trs(cx, f.y, cz, f.yaw, [f.w, 1, 1]));
        flapData.setColor(f.idx, 0x38bdf8);
      }
    }
    flapData.flush();
    const flapMesh = instancedMesh(gfx, flapData, gfx.litInst, false);
    setLitMaterial(flapMesh, gfx.litInst, [1, 1, 1]);
    flapMesh.frustumCulled = false;
    scene.addChild(flapMesh);
  }

  for (const dock of world.docks) mergeProps(dock.x, dock.z, dockPropParts(dock, getGroundY(world, dock.x, dock.z)));
  for (const w of world.warungs) mergeProps(w.x, w.z, warungPropParts(w, getGroundY(world, w.x, w.z)));

  // ---------- chunk meshes ----------

  const lodMeshes: { mesh: Mesh; x: number; z: number; r: number; far: number }[] = [];
  const crown = crownGeo();
  const pineCrown = pineCrownGeo();
  for (let i = 0; i < chunks.length; i++) {
    if (co.due()) await co.wait();
    const c = chunks[i];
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
    if (c.pines.length) {
      const data = makeInstanced(gl, pineCrown, c.pines.length, true);
      c.pines.forEach((t, k) => {
        data.setMatrix(k, t.m);
        data.setColor(k, t.color);
      });
      data.flush();
      scene.addChild(instancedMesh(gfx, data, gfx.foliage, true, c.pineBounds.sphere()));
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
  }

  if (!staticGlass.empty) scene.addChild(glassMesh(gfx, staticGlass.build(), 0xbfe4ff, 0.22));

  // every sign and landmark label in the world shares one atlas texture
  const uniqueSigns = new Set(signs.map((s) => `${s.text}|${s.bg}|${s.fg ?? '#ffffff'}`)).size;
  const atlas = new SpriteAtlas(gl, uniqueSigns, world.labels.length);
  if (signs.length) {
    const gb = new GeoBuilder();
    for (let i = 0; i < signs.length; i++) {
      if ((i & 63) === 63 && co.due()) await co.wait();
      gb.add(atlas.quad(signs[i]));
    }
    const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build()), program: gfx.unlitTex, frustumCulled: false });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = atlas.texture();
    });
    scene.addChild(mesh);
  }

  if (artSpecs.length) {
    const artAtlas = new StopArtAtlas(gl, artSpecs);
    const gb = new GeoBuilder();
    for (let i = 0; i < artSpecs.length; i++) {
      if (co.due()) await co.wait();
      gb.add(artAtlas.quad(artSpecs[i]));
    }
    const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build()), program: gfx.unlitTex, frustumCulled: false });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = artAtlas.texture();
    });
    scene.addChild(mesh);
  }

  // ---------- landmark labels ----------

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

  // ---------- dynamic private road traffic ----------

  interface TrafficLoop {
    pts: [number, number][];
    segs: { x0: number; z0: number; x1: number; z1: number; len: number; yaw: number }[];
    totalLen: number;
  }
  const makeTrafficLoop = (pts: [number, number][]): TrafficLoop => {
    const segs: TrafficLoop['segs'] = [];
    let totalLen = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[(i + 1) % pts.length];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      segs.push({ x0, z0, x1, z1, len, yaw });
      totalLen += len;
    }
    return { pts, segs, totalLen };
  };
  const sampleTrafficLoop = (loop: TrafficLoop, s: number): { x: number; z: number; yaw: number } => {
    let rem = ((s % loop.totalLen) + loop.totalLen) % loop.totalLen;
    for (const seg of loop.segs) {
      if (rem <= seg.len) {
        const t = rem / (seg.len || 1);
        return { x: seg.x0 + (seg.x1 - seg.x0) * t, z: seg.z0 + (seg.z1 - seg.z0) * t, yaw: seg.yaw };
      }
      rem -= seg.len;
    }
    const last = loop.segs[0];
    return { x: last.x0, z: last.z0, yaw: last.yaw };
  };

  const trafficLoops: TrafficLoop[] = [
    makeTrafficLoop([
      [-357, -357],
      [357, -357],
      [357, -123],
      [-357, -123],
    ]),
    makeTrafficLoop([
      [-117, -237],
      [117, -237],
      [117, -123],
      [-117, -123],
    ]),
    makeTrafficLoop([
      [-357, 123],
      [357, 123],
      [357, 357],
      [-357, 357],
    ]),
    makeTrafficLoop([
      [-237, -357],
      [237, -357],
      [237, 357],
      [-237, 357],
    ]),
  ];

  const buildCarGeo = (): RawGeo => {
    const gb = new GeoBuilder();
    // Tintable chassis & cabin (emissive=0 => aTint.a = 0 picks up instanceColor)
    gb.add(boxGeo(1.84, 0.62, 4.05), trs(0, 0.56, 0), 0xffffff, 0);
    gb.add(boxGeo(1.56, 0.54, 2.0), trs(0, 1.12, -0.15), 0xffffff, 0);
    // Baked cabin glass, wheels & lights (emissive=1 => aTint.a = 1 keeps baked color in litInstColor)
    gb.add(boxGeo(1.6, 0.42, 1.82), trs(0, 1.11, -0.15), 0x1e293b, 1);
    gb.add(boxGeo(1.42, 0.14, 0.06), trs(0, 0.66, 2.03), 0xfef9c3, 1);
    gb.add(boxGeo(1.42, 0.14, 0.06), trs(0, 0.66, -2.03), 0xdc2626, 1);
    for (const wx of [-0.88, 0.88]) {
      for (const wz of [-1.22, 1.22]) {
        gb.add(cylGeo(0.32, 0.32, 0.24, 10), trs(wx, 0.32, wz, 0, 1, 0, Math.PI / 2), 0x18181b, 1);
      }
    }
    return gb.build();
  };

  const CAR_COLORS = [0xe2e8f0, 0x94a3b8, 0x334155, 0x1e3a8a, 0x991b1b, 0x0f766e, 0xd97706, 0x475569];
  const MAX_CARS = 20;
  const carInstData = makeInstanced(gl, buildCarGeo(), MAX_CARS, true);
  const carZeroMat = new Mat4();
  carZeroMat[0] = 0;
  carZeroMat[5] = 0;
  carZeroMat[10] = 0;
  interface RoadCar {
    loopIdx: number;
    s: number;
    speed: number;
    x: number;
    z: number;
    yaw: number;
    active: boolean;
  }
  const roadCars: RoadCar[] = [];
  for (let i = 0; i < MAX_CARS; i++) {
    const loopIdx = i % trafficLoops.length;
    const loop = trafficLoops[loopIdx];
    const slotInLoop = Math.floor(i / trafficLoops.length);
    const carsPerLoop = Math.ceil(MAX_CARS / trafficLoops.length);
    const s = ((slotInLoop + 0.35 * hash(i, loopIdx, 4)) / carsPerLoop) * loop.totalLen;
    const p = sampleTrafficLoop(loop, s);
    carInstData.setColor(i, CAR_COLORS[i % CAR_COLORS.length]);
    carInstData.setMatrix(i, trs(p.x, Y_ROAD, p.z, p.yaw));
    roadCars.push({
      loopIdx,
      s,
      speed: 11.5 + (i % 5) * 1.4,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      active: true,
    });
  }
  carInstData.flush();
  const trafficCarMesh = instancedMesh(gfx, carInstData, gfx.litInstColor, true);
  setLitMaterial(trafficCarMesh, gfx.litInstColor, [1, 1, 1]);
  trafficCarMesh.frustumCulled = false;
  scene.addChild(trafficCarMesh);

  // ---------- 3D rain particles ----------

  const RAIN_COUNT = 260;
  const rainData = makeInstanced(gl, boxGeo(0.032, 0.95, 0.032), RAIN_COUNT, false);
  interface RainDrop {
    ox: number;
    oy: number;
    oz: number;
    speed: number;
  }
  const rainDrops: RainDrop[] = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    const ox = (hash(i, 1, 9) - 0.5) * 44;
    const oz = (hash(i, 2, 9) - 0.5) * 44;
    const oy = hash(i, 3, 9) * 20;
    rainDrops.push({ ox, oy, oz, speed: 22 + hash(i, 4, 9) * 8 });
    rainData.setMatrix(i, trs(0, oy, 0));
  }
  rainData.flush();
  const rainMesh = instancedMesh(gfx, rainData, gfx.litInst, false);
  setLitMaterial(rainMesh, gfx.litInst, 0xcbd5e1);
  rainMesh.frustumCulled = false;
  rainMesh.visible = false;
  scene.addChild(rainMesh);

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

  let animTime = 0;

  return {
    resolveCarCollisions(x, z, r) {
      let nx = x;
      let nz = z;
      for (const car of roadCars) {
        if (!car.active) continue;
        if (Math.abs(nx - car.x) > 3.2 + r || Math.abs(nz - car.z) > 3.2 + r) continue;
        [nx, nz] = resolveCircleObb(nx, nz, r, car.x, car.z, 0.96, 2.08, Math.cos(car.yaw), Math.sin(car.yaw));
      }
      return [nx, nz];
    },
    resolveInfraCollisions(x, z, r, infra) {
      let nx = x;
      let nz = z;
      const mrtGrade = infra?.mrt ?? 'elevated';
      const lrtGrade = infra?.lrt ?? 'at-grade';
      const m2Grade = infra?.m2 ?? 'elevated';
      if (mrtGrade === 'underground') {
        for (const [a, b] of MRT_GALLERY_SEGMENTS) {
          const mid = (a + b) * 0.5;
          const hd = (b - a) * 0.5;
          for (const sx of [-2.65, 2.65]) [nx, nz] = resolveCircleObb(nx, nz, r, sx, mid, 0.225, hd, 1, 0);
        }
      }
      if (lrtGrade === 'underground') {
        for (const [a, b] of LRT_GALLERY_SEGMENTS) {
          const mid = (a + b) * 0.5;
          const hw = (b - a) * 0.5;
          for (const sz of [-2.55, 2.55]) [nx, nz] = resolveCircleObb(nx, nz, r, mid, sz, hw, 0.225, 1, 0);
        }
      }
      if (m2Grade === 'underground') {
        for (const c of ringWallColliders) [nx, nz] = resolveCircleObb(nx, nz, r, c.cx, c.cz, c.hw, c.hd, c.cos, c.sin);
      }
      return [nx, nz];
    },
    resolveInfraGround(x, z, groundY, infra) {
      const mrtElevated = (infra?.mrt ?? 'elevated') === 'elevated';
      const lrtElevated = (infra?.lrt ?? 'at-grade') === 'elevated';
      const m2Elevated = (infra?.m2 ?? 'elevated') === 'elevated';
      if (!mrtElevated && !lrtElevated && !m2Elevated) return groundY;
      let best = groundY;
      const pad = 0.12;
      for (const st of elevatedStations) {
        if (st.lineId === 'mrt' && !mrtElevated) continue;
        if (st.lineId === 'lrt' && !lrtElevated) continue;
        if (st.lineId === 'm2' && !m2Elevated) continue;
        const dx = x - st.cx;
        const dz = z - st.cz;
        const lx = dx * st.cos - dz * st.sin;
        const lz = dx * st.sin + dz * st.cos;
        const s = st.sideSign;
        const onPlatform =
          Math.abs(lx) <= ELEV_STATION.platformW / 2 + pad && Math.abs(lz) <= ELEV_STATION.platformL / 2 + pad;
        const onLanding =
          Math.abs(lx + s * ELEV_STATION.landingOffset) <= ELEV_STATION.landingW / 2 + pad &&
          Math.abs(lz - ELEV_STATION.landingLz) <= ELEV_STATION.landingL / 2 + pad;
        if (onPlatform || onLanding) {
          best = Math.max(best, st.top);
          continue;
        }
        const stairLx = -s * ELEV_STATION.stairOffset;
        if (
          Math.abs(lx - stairLx) <= ELEV_STATION.stairW / 2 + pad &&
          lz >= ELEV_STATION.zTop - pad &&
          lz <= ELEV_STATION.zBottom + pad
        ) {
          const t = Math.max(0, Math.min(1, (ELEV_STATION.zBottom - lz) / (ELEV_STATION.zBottom - ELEV_STATION.zTop)));
          const stepIdx = Math.min(ELEV_STATION.steps - 1, Math.floor(t * ELEV_STATION.steps));
          best = Math.max(best, st.gy + (st.top - st.gy) * ((stepIdx + 1) / ELEV_STATION.steps));
        }
      }
      return best;
    },

    update(camera, fx, fz, yaw, dt = 0.016, sims = [], playerTappedIn = false, envState) {
      animTime += dt;
      sky.position.copy(camera.position);

      const urbanPriority = envState?.urbanPriority ?? false;
      const infra = envState?.infra;
      const tramBrt = infra?.tram ? infra.tram === 'brt' : urbanPriority;
      const b1Brt = infra?.b1 ? infra.b1 === 'brt' : urbanPriority;
      const b2Brt = infra?.b2 ? infra.b2 === 'brt' : urbanPriority;
      if (busLaneTram.visible !== tramBrt) busLaneTram.visible = tramBrt;
      if (busLaneB1.visible !== b1Brt) busLaneB1.visible = b1Brt;
      if (busLaneB2.visible !== b2Brt) busLaneB2.visible = b2Brt;

      const mrtGrade = infra?.mrt ?? 'elevated';
      const lrtGrade = infra?.lrt ?? 'at-grade';
      const m2Grade = infra?.m2 ?? 'elevated';
      mrtElevatedMesh.visible = mrtGrade === 'elevated';
      lrtElevatedMesh.visible = lrtGrade === 'elevated';
      m2ElevatedMesh.visible = m2Grade === 'elevated';
      mrtUndergroundMesh.visible = mrtGrade === 'underground';
      lrtUndergroundMesh.visible = lrtGrade === 'underground';
      m2UndergroundMesh.visible = m2Grade === 'underground';
      mrtAtGradeMesh.visible = mrtGrade === 'at-grade';
      lrtAtGradeMesh.visible = lrtGrade === 'at-grade';
      m2AtGradeMesh.visible = m2Grade === 'at-grade';
      mrtRailsMesh.visible = mrtGrade !== 'elevated';
      lrtRailsMesh.visible = lrtGrade !== 'elevated';
      m2RailsMesh.visible = m2Grade !== 'elevated';
      mrtTiesMesh.visible = mrtGrade !== 'elevated';
      lrtTiesMesh.visible = lrtGrade !== 'elevated';
      m2TiesMesh.visible = m2Grade !== 'elevated';
      lrtCatenaryMesh.visible = lrtGrade === 'at-grade';
      thirdMesh.visible = mrtGrade !== 'elevated';

      // Update dynamic private cars scaled by pro-transit policies
      const carRatio = envState?.carRatio ?? 0.78;
      const activeCars = Math.max(0, Math.min(MAX_CARS, Math.round(MAX_CARS * carRatio)));
      const trafficSpeedFactor = envState?.gridlock ? 0.3 : 1;
      for (let i = 0; i < MAX_CARS; i++) {
        const car = roadCars[i];
        const shouldActive = i < activeCars;
        if (!shouldActive) {
          if (car.active) {
            car.active = false;
            carInstData.setMatrix(i, carZeroMat);
          }
          continue;
        }
        car.active = true;
        const loop = trafficLoops[car.loopIdx];
        car.s = (car.s + car.speed * trafficSpeedFactor * dt) % loop.totalLen;
        const p = sampleTrafficLoop(loop, car.s);
        car.x = p.x;
        car.z = p.z;
        car.yaw = p.yaw;
        carInstData.setMatrix(i, trs(p.x, Y_ROAD, p.z, p.yaw));
      }
      carInstData.flush();

      // Update 3D falling rain streaks around camera
      const isRain = envState?.rain ?? false;
      rainMesh.visible = isRain;
      if (isRain) {
        const cx = camera.position.x + Math.sin(yaw) * 10;
        const cz = camera.position.z + Math.cos(yaw) * 10;
        for (let i = 0; i < RAIN_COUNT; i++) {
          const drop = rainDrops[i];
          drop.oy -= drop.speed * dt;
          if (drop.oy < 0.2) drop.oy += 20;
          rainData.setMatrix(i, trs(cx + drop.ox, drop.oy, cz + drop.oz, 0, 1, 0, 0.08));
        }
        rainData.flush();
      }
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

      // animate railway crossing gates & warning beacons when K1 trains approach
      let nearestActiveDist = Number.POSITIVE_INFINITY;
      let anyActiveNearPlayer = false;
      const flashA = Math.floor(animTime * 3.6) % 2 === 0;
      for (const cr of dynamicCrossings) {
        let active = false;
        for (const sim of sims) {
          if (sim.line.id !== 'k1') continue;
          const ahead = (cr.s - sim.s + k1Length) % k1Length;
          const passed = (sim.s - cr.s + k1Length) % k1Length;
          if (ahead < 95 || passed < k1TrainLen + 14) {
            active = true;
            break;
          }
        }
        const target = active ? 1 : 0;
        if (Math.abs(target - cr.closed) > 0.002) {
          cr.closed += (target - cr.closed) * Math.min(1, dt * 3.4);
          if (Math.abs(target - cr.closed) < 0.003) cr.closed = target;
          for (const arm of cr.arms) {
            arm.pivot.rotation.z = arm.dir * 1.1 * (1 - cr.closed);
          }
        }
        const lampsOn = active || cr.closed > 0.08;
        for (let i = 0; i < cr.lampsA.length; i++) {
          cr.lampsA[i].visible = lampsOn && flashA;
          cr.lampsB[i].visible = lampsOn && !flashA;
        }
        if (active) {
          const d = Math.hypot(fx - cr.x, fz - cr.z);
          if (d < nearestActiveDist) nearestActiveDist = d;
          if (d < 56) anyActiveNearPlayer = true;
        }
      }

      // update K1 trackside block signals (Red while train occupies block ahead, else Green)
      for (const sig of blockSignals) {
        let occupied = false;
        for (const sim of sims) {
          if (sim.line.id !== 'k1') continue;
          const passed = (sim.s - sig.stopS + k1Length) % k1Length;
          if (passed < 95) {
            occupied = true;
            break;
          }
        }
        if (occupied !== sig.isRed) {
          sig.isRed = occupied;
          sig.red.visible = occupied;
          sig.green.visible = !occupied;
        }
      }

      // animate station fare gate flaps when tapped-in player or arriving rail commuters pass
      if (flapData) {
        let dirty = false;
        for (const fg of flapGroups) {
          const playerDist = Math.hypot(fx - fg.gateX, fz - fg.gateZ);
          const playerAtGate = playerDist < 3.4;
          const playerAllowed = playerAtGate && playerTappedIn;
          let commuterFlow = false;
          if (!playerAtGate) {
            for (const sim of sims) {
              if (sim.line.id !== fg.lineId) continue;
              if (sim.atStop?.id === fg.stopId) {
                commuterFlow = true;
                break;
              }
              const passed = (sim.s - fg.stopS + sim.line.length) % sim.line.length;
              if (passed < 42) {
                commuterFlow = true;
                break;
              }
            }
          }
          // An untapped player at the gate keeps the flaps shut, so the barrier reads as truly locked.
          const target = playerAllowed || (!playerAtGate && commuterFlow) ? 1 : 0;
          if (Math.abs(target - fg.open) > 0.005) {
            fg.open += (target - fg.open) * Math.min(1, dt * 8.5);
            if (Math.abs(target - fg.open) < 0.008) fg.open = target;
            const col = fg.open > 0.45 ? 0x4ade80 : 0x38bdf8;
            for (const f of fg.flaps) {
              const ang = f.yaw + f.side * fg.open * 1.44;
              const cx = f.x + Math.cos(ang) * f.side * (f.w / 2);
              const cz = f.z - Math.sin(ang) * f.side * (f.w / 2);
              flapData.setMatrix(f.idx, trs(cx, f.y, cz, ang, [f.w, 1, 1]));
              flapData.setColor(f.idx, col);
            }
            dirty = true;
          }
        }
        if (dirty) flapData.flush();
      }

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

      return { nearestActiveDist, anyActiveNearPlayer };
    },
  };
}
