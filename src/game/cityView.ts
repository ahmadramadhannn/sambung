import { Mat4, Mesh, Transform, Vec3, type Camera } from 'ogl';
import {
  WORLD,
  getGroundY,
  hillHeightAt,
  riverClearance,
  resolveCircleObb,
  TOWER_CENTER,
  RAIL_BRIDGE_DEFS,
  RAIL_CROSSINGS,
  canopyBayOffsets,
  railCrossingSpan,
  type BlockKind,
  type LabelTone,
  type VillageStructureDef,
  type WorldData,
} from './layout';
import {
  LINES,
  ELEVATED_DECK_Y,
  ELEVATED_RAIL_Y,
  EXPRESS_OUTER_OFFSET,
  FOUR_TRACK_TURNOUT_LEN,
  FOUR_TRACK_ZONE_HALF,
  RAIL_TRACK_SPACING,
  TRACK_HALF_GAUGE,
  atGradeRailTopY,
  buildK1AltTrack,
  buildM2AltTrack,
  catenaryWireY,
  stationHasFourTracks,
  type LineDef,
  type PolyPath,
  type StopInfo,
  type VehicleSim,
} from './transit';
import { createSlicer } from './schedule';
import {
  LABEL_ASPECT,
  METRO_CONCOURSE,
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
  streetHouseLx,
  warungPropParts,
  placePropParts,
  worldToStopLocal,
  type ArtSpec,
  type SignSpec,
} from './models';
import { PLACES } from './places';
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
  setFade,
  setLitMaterial,
  setMatrixBounds,
  solid,
  sphereGeo,
  trs,
  xformGeo,
  type Gfx,
  type RawGeo,
} from './render';
import { BIKE_LANE, VIEW } from './worldMeta';
import { SIGNAL_INTERSECTIONS, RURAL_CROSSWALK_DEFS, getSignalPhase } from './signals';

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
  playerX?: number;
  playerZ?: number;
  onElevated?: boolean;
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
  getAnimTime(): number;
  resolveCarCollisions(x: number, z: number, r: number): [number, number];
  resolveInfraCollisions(x: number, z: number, r: number, infra?: Record<string, string>, playerY?: number): [number, number];
  resolveInfraGround(x: number, z: number, groundY: number, infra?: Record<string, string>, curY?: number): number;
  resolveInfraFareBarriers(
    prevX: number,
    prevZ: number,
    nx: number,
    nz: number,
    r: number,
    tappedIn: boolean,
    infra?: Record<string, string>,
    playerY?: number,
  ): { x: number; z: number; blocked: boolean; exited: boolean };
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
  platformW: 4.4,
  platformW2Track: 4.4,
  platformL: 12.8,
  stairOffset: 3.3,
  stairW: 2.6,
  stairWMajor: 3.2,
  steps: 36,
  zBottom: 7.8,
  zTop: -5.0,
  landingOffset: 2.95,
  landingW: 3.3,
  landingL: 3.3,
  landingLz: -6.6,
  endStairW: 3.4,
  endStairLen: 14.0,
} as const;

const ELEV_MAJOR_STATIONS = new Set(['Persatuan', 'Stasiun Selatan', 'Stasiun Utara']);

function getEndStairDir(stop: StopInfo): number {
  if (stop.lineId === 'mrt') {
    if (stop.z < -300) return 1;
    if (stop.z > 300) return -1;
  }
  return -1;
}

interface ElevStairFlight {
  lx: number;
  w: number;
  zBottom: number;
  zTop: number;
  yBottom: number;
  yTop: number;
  steps: number;
  escalator?: boolean;
}

export interface ElevatedLiftLayout {
  towerLx: number;
  towerLz: number;
  padLx: number;
  padLz: number;
  padW: number;
  padL: number;
  gy: number;
  topY: number;
}

interface ElevStairLanding {
  lx: number;
  lz: number;
  w: number;
  l: number;
  y: number;
}

interface ElevatedStationAccess {
  lineId: 'mrt' | 'lrt' | 'm2';
  cx: number;
  cz: number;
  cos: number;
  sin: number;
  sideSign: number;
  gy: number;
  top: number;
  pCenterLx: number;
  pCenterLz: number;
  pw: number;
  pl: number;
  stairMode: 'side' | 'end';
  /** For 'end' stairs: +1 extends toward +lz, -1 extends toward -lz from the platform end. */
  endDir: number;
  flights: ElevStairFlight[];
  landings: ElevStairLanding[];
  lift: ElevatedLiftLayout;
}

/** Shared elevated-station plan: full train-length platforms, wide stairs, 3.3 m landings and <=30° flights. */
export function computeElevStationLayout(
  stop: StopInfo,
  gy: number,
  platformTop: number,
  useEndStair: boolean,
): {
  pw: number;
  pl: number;
  pCenterLx: number;
  pCenterLz: number;
  pZ0: number;
  pZ1: number;
  endDir: number;
  flights: ElevStairFlight[];
  landings: ElevStairLanding[];
  lift: ElevatedLiftLayout;
} {
  const { sideSign: s } = stopFrame(stop);
  const isTerminalMrt = stop.lineId === 'mrt' && Math.abs(stop.z) > 300;
  const pw = ELEV_STATION.platformW;
  const pl = stop.lineId === 'mrt' ? 49.6 : stop.lineId === 'm2' ? 28.7 : 24.6;
  // Keep the stopped-track edge fixed at 1.5 m from the track centre; widen the platform away from it.
  const pCenterLx = -s * ((pw - 3.0) * 0.5);
  // M1 non-terminals align the train nose (+2.2) with the platform front and fit all 3 cars behind.
  const pCenterLz =
    stop.lineId === 'mrt' && !isTerminalMrt ? 2.2 - pl * 0.5 - ELEV_STATION.centerLz : 0;
  const pZ0 = pCenterLz - pl * 0.5;
  const pZ1 = pCenterLz + pl * 0.5;
  const rise = Math.max(0.5, platformTop - gy);
  const endDir = getEndStairDir(stop);
  const flights: ElevStairFlight[] = [];
  const landings: ElevStairLanding[] = [];
  const numFlights = rise > 13.5 ? 3 : rise > 8.2 ? 2 : 1;
  const segRise = rise / numFlights;
  const stepsPerFlight = Math.max(18, Math.ceil(segRise / 0.185));
  const landL = ELEV_STATION.landingL;
  const escW = 1.5;
  const hasEsc = rise > 8.2;

  if (useEndStair) {
    // Switchback end stairs: compact footprint beyond the platform end, wide 3.4 m flights.
    const stairW = ELEV_STATION.endStairW;
    const run = numFlights === 1 ? ELEV_STATION.endStairLen : numFlights === 2 ? 10.6 : 9.8;
    const outLx = -s;
    const offset = stairW + 0.4;
    const endZ = endDir > 0 ? pZ1 : pZ0;
    let curY = platformTop;
    let dir = endDir;
    let curTopZ = endZ;
    for (let fi = 0; fi < numFlights; fi++) {
      const flx = fi % 2 === 0 ? pCenterLx : pCenterLx + outLx * offset;
      const nextY = fi === numFlights - 1 ? gy : curY - segRise;
      const zBot = curTopZ + dir * run;
      flights.push({
        lx: flx,
        w: stairW,
        zBottom: zBot,
        zTop: curTopZ,
        yBottom: nextY,
        yTop: curY,
        steps: stepsPerFlight,
      });
      if (fi < numFlights - 1) {
        const turnLz = zBot + dir * (landL * 0.5);
        landings.push({
          lx: pCenterLx + outLx * (offset * 0.5),
          lz: turnLz,
          w: 2 * stairW + 0.6,
          l: landL,
          y: nextY,
        });
        dir *= -1;
        curTopZ = turnLz + dir * (landL * 0.5);
      }
      curY = nextY;
    }
  } else {
    const outerEdgeLx = pCenterLx - s * (pw * 0.5);
    const stairW = ELEV_MAJOR_STATIONS.has(stop.name) ? ELEV_STATION.stairWMajor : ELEV_STATION.stairW;
    const landW = stairW + 0.7;
    const flight1Lx = outerEdgeLx - s * (stairW * 0.5 + 0.15);
    const flight2Lx = flight1Lx - s * (stairW + 0.4);
    const stairOuter = 2 * stairW + 0.6;
    const escLaneCenter = stairOuter + 0.2 + escW * 0.5;
    const accessW = hasEsc ? stairOuter + 0.4 + escW : landW;
    const topLandingLz = Math.max(pZ0 + landL * 0.5 + 0.2, Math.min(pZ1 - landL * 0.5 - 0.2, ELEV_STATION.landingLz));
    landings.push({
      lx: outerEdgeLx - s * (accessW * 0.5 - 0.05),
      lz: topLandingLz,
      w: accessW,
      l: landL,
      y: platformTop,
    });
    const run = numFlights === 1 ? 12.8 : numFlights === 2 ? 10.6 : 9.8;
    let curY = platformTop;
    let curDir = 1;
    let curTopZ = topLandingLz + curDir * (landL * 0.5);
    for (let fi = 0; fi < numFlights; fi++) {
      const flx = fi % 2 === 0 ? flight1Lx : flight2Lx;
      const nextY = fi === numFlights - 1 ? gy : curY - segRise;
      const zBot = curTopZ + curDir * run;
      flights.push({
        lx: flx,
        w: stairW,
        zBottom: zBot,
        zTop: curTopZ,
        yBottom: nextY,
        yTop: curY,
        steps: stepsPerFlight,
      });
      if (fi < numFlights - 1) {
        const turnLz = zBot + curDir * (landL * 0.5);
        landings.push({
          lx: outerEdgeLx - s * (Math.max(stairOuter, accessW) * 0.5 - 0.05),
          lz: turnLz,
          w: Math.max(stairOuter, accessW),
          l: landL,
          y: nextY,
        });
        curDir *= -1;
        curTopZ = turnLz + curDir * (landL * 0.5);
      }
      curY = nextY;
    }
    if (hasEsc) {
      const escLx = outerEdgeLx - s * escLaneCenter;
      let eY = platformTop;
      let eDir = 1;
      let eTopZ = topLandingLz + eDir * (landL * 0.5);
      for (let fi = 0; fi < numFlights; fi++) {
        const nextY = fi === numFlights - 1 ? gy : eY - segRise;
        const zBot = eTopZ + eDir * run;
        flights.push({
          lx: escLx,
          w: escW,
          zBottom: zBot,
          zTop: eTopZ,
          yBottom: nextY,
          yTop: eY,
          steps: stepsPerFlight,
          escalator: true,
        });
        if (fi < numFlights - 1) {
          const turnLz = zBot + eDir * (landL * 0.5);
          eDir *= -1;
          eTopZ = turnLz + eDir * (landL * 0.5);
        }
        eY = nextY;
      }
    }
  }
  let lift: ElevatedLiftLayout;
  if (!useEndStair) {
    const outerEdgeLx = pCenterLx - s * (pw * 0.5);
    const stairW = ELEV_MAJOR_STATIONS.has(stop.name) ? ELEV_STATION.stairWMajor : ELEV_STATION.stairW;
    const landW = stairW + 0.7;
    const stairOuter = 2 * stairW + 0.6;
    const accessW = hasEsc ? stairOuter + 0.4 + escW : landW;
    const topL = landings[0];
    const topNorth = topL.lz - topL.l * 0.5;
    const towerD = hasEsc ? accessW - 1.25 : landW * 0.5;
    const towerLx = outerEdgeLx - s * towerD;
    lift = {
      towerLx,
      towerLz: topNorth - 1.05,
      padLx: towerLx,
      padLz: topNorth + 0.55,
      padW: 1.9,
      padL: 1.9,
      gy,
      topY: platformTop,
    };
  } else {
    const outerEdgeLx = pCenterLx - s * (pw * 0.5);
    const towerLz = pZ1 - 3.4;
    lift = {
      towerLx: outerEdgeLx - s * 1.3,
      towerLz,
      padLx: outerEdgeLx - s * 0.25,
      padLz: towerLz,
      padW: 1.6,
      padL: 1.9,
      gy,
      topY: platformTop,
    };
  }
  return { pw, pl, pCenterLx, pCenterLz, pZ0, pZ1, endDir, flights, landings, lift };
}

/** World position of the ground-level turnstile/entry at the foot of an elevated station's stairs. */
export function elevatedGroundExitPoint(stop: StopInfo, gy: number, platformTop: number, useEndStair: boolean): { x: number; z: number } {
  const lay = computeElevStationLayout(stop, gy, platformTop, useEndStair);
  const gf = lay.flights[lay.flights.length - 1];
  const p = stopLocal(stop, gf.lx, ELEV_STATION.centerLz + gf.zBottom);
  return { x: p.x, z: p.z };
}

export function elevatedLiftWorld(stop: StopInfo, gy: number, platformTop: number, useEndStair: boolean) {
  const lay = computeElevStationLayout(stop, gy, platformTop, useEndStair);
  const lf = lay.lift;
  const tw = stopLocal(stop, lf.towerLx, ELEV_STATION.centerLz + lf.towerLz);
  const pd = stopLocal(stop, lf.padLx, ELEV_STATION.centerLz + lf.padLz);
  return { towerX: tw.x, towerZ: tw.z, padX: pd.x, padZ: pd.z, gy: lf.gy, topY: lf.topY };
}

interface SkybridgeAccess {
  lineId: 'k1' | 'mrt' | 'lrt' | 'm2';
  cx: number;
  cz: number;
  cos: number;
  sin: number;
  sideSign: number;
  gy: number;
  deckY: number;
  deckLz: number;
  deckHalfW: number;
  /** Signed u-axis (physical lx = sideSign * u) span of the overhead bridge deck */
  uMin: number;
  uMax: number;
  /** Two or three stair flights descending from the bridge deck down to ground/platform level */
  stairU1: number;
  stairU2: number;
  stairU3?: number;
  stairW: number;
  zTop: number;
  zBottom: number;
  steps: number;
}

const Y_WATER = 0.015;
const Y_BANK = 0.008;
const Y_ROAD = 0.03;
const Y_DIRT = 0.036;
const Y_CORRIDOR = 0.055;
const Y_BIKE = 0.08;

const Y_MARK = 0.132;
const Y_PATH = WORLD.innerH + 0.016;

// world is split into square chunks; every chunk owns one mesh per layer so the frustum can drop whole
// neighbourhoods at once and far detail can be switched off wholesale
const CHUNK = 180;
const GRID = 10;
const HALF = 900;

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

const DETAIL_TILES = 3;
const DETAIL_TILE = CHUNK / DETAIL_TILES;

// Merged city geometry (chunk props, line-wide stations, catenary) spans far more area than the
// view range. Routing primitives into world-aligned cells lets each cell cull by its own bounds
// (frustum + distance) instead of the whole merged mesh staying visible.
class SpatialBuilder extends GeoBuilder {
  private readonly buckets = new Map<string, GeoBuilder>();

  constructor(private readonly cellSize: number) {
    super();
  }

  override get empty(): boolean {
    return this.buckets.size === 0;
  }

  override add(g: RawGeo, m?: Mat4, color?: number | number[], emissive = 0): this {
    const gg = m ? xformGeo(g, m) : g;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < gg.pos.length; i += 3) {
      const x = gg.pos[i];
      const z = gg.pos[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    // floor of the primitive centre keeps a cell's props together even when their bounds overlap a neighbour
    const key = `${Math.floor(((minX + maxX) * 0.5) / this.cellSize)},${Math.floor(((minZ + maxZ) * 0.5) / this.cellSize)}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = new GeoBuilder();
      this.buckets.set(key, bucket);
    }
    bucket.add(gg, undefined, color, emissive);
    return this;
  }

  parts(): GeoBuilder[] {
    return [...this.buckets.values()];
  }
}

interface Chunk {
  detail: SpatialBuilder;
  decals: GeoBuilder;
  boxes: BoxInstance[];
  boxBounds: Aabb;
  trunks: Mat4[];
  trunkBounds: Aabb;
  crowns: { m: Mat4; color: number }[];
  crownBounds: Aabb;
  pines: { m: Mat4; color: number }[];
  pineBounds: Aabb;
}

interface LodMesh {
  mesh: Mesh;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  far: number;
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
      detail: new SpatialBuilder(DETAIL_TILE),
      decals: new GeoBuilder(),
      boxes: [],
      boxBounds: new Aabb(),
      trunks: [],
      trunkBounds: new Aabb(),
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

  const lodMeshes: LodMesh[] = [];
  /** Builds one culled mesh per spatial cell of a merged builder (see SpatialBuilder). */
  const spatialSolid = (
    gb: SpatialBuilder,
    color = 0xffffff,
    opts: { castShadow?: boolean; far?: number; fade?: [number, number]; visible?: boolean } = {},
  ): Transform => {
    const group = new Transform();
    const far = opts.far ?? VIEW.fadeEnd;
    for (const part of gb.parts()) {
      if (part.empty) continue;
      const mesh = solid(gfx, part.build(), color, { castShadow: opts.castShadow });
      if (opts.fade) setFade(mesh, gfx.lit, opts.fade[0], opts.fade[1]);
      group.addChild(mesh);
      mesh.geometry.computeBoundingSphere();
      const b = mesh.geometry.bounds;
      lodMeshes.push({ mesh, minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, far });
    }
    if (opts.visible === false) group.visible = false;
    scene.addChild(group);
    return group;
  };

  // ---------- sky & ground ----------

  // drawn after the opaque scene so depth testing rejects sky fragments the city already covers
  const sky = new Mesh(gl, {
    geometry: makeGeometry(gl, sphereGeo(VIEW.skyRadius, 24, 14), { tint: false }),
    program: gfx.sky,
    frustumCulled: false,
    renderOrder: 50,
  });
  scene.addChild(sky);

  {
    const ground = solid(gfx, planeXZ(9000, 9000), 0x7c9a58);
    ground.renderOrder = -5;
    setDetail(ground, gfx.lit, 5);
    scene.addChild(ground);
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

  // ---------- village sidewalks & rustic hillside trails (chunked for clean LOD) ----------
  for (const sw of world.ruralSidewalks) {
    if (co.due()) await co.wait();
    const isTrail = sw.kind === 'trail-plank';
    const len = sw.axis === 'x' ? sw.x1 - sw.x0 : sw.z1 - sw.z0;
    const thickW = sw.axis === 'x' ? sw.z1 - sw.z0 : sw.x1 - sw.x0;
    const wMid = sw.axis === 'x' ? (sw.z0 + sw.z1) * 0.5 : (sw.x0 + sw.x1) * 0.5;
    const stepLen = isTrail ? 2.5 : 22;
    const nSegs = Math.max(1, Math.ceil(len / stepLen));
    const segLen = len / nSegs;

    for (let si = 0; si < nSegs; si++) {
      const uA = (sw.axis === 'x' ? sw.x0 : sw.z0) + si * segLen;
      const uMid = uA + segLen * 0.5;
      const cx = sw.axis === 'x' ? uMid : wMid;
      const cz = sw.axis === 'x' ? wMid : uMid;
      const c = chunkAt(cx, cz);

      if (isTrail) {
        const hy = sw.followsHills ? hillHeightAt(world.hills, cx, cz) : 0;
        const deckW = sw.axis === 'x' ? segLen + 0.04 : thickW;
        const deckD = sw.axis === 'x' ? thickW : segLen + 0.04;
        const kerbW = sw.axis === 'x' ? segLen + 0.06 : 0.13;
        const kerbD = sw.axis === 'x' ? 0.13 : segLen + 0.06;
        // Compacted stone-gravel footpath + rustic timber sleepers lining both sides
        c.detail.add(boxGeo(deckW, WORLD.trailLift, deckD), trs(cx, hy + WORLD.trailLift * 0.5, cz), 0xcab898);
        for (const ks of [-1, 1]) {
          const kx = sw.axis === 'x' ? cx : cx + ks * (thickW * 0.5 - 0.05);
          const kz = sw.axis === 'x' ? cz + ks * (thickW * 0.5 - 0.05) : cz;
          c.detail.add(
            boxGeo(kerbW, WORLD.trailLift + 0.025, kerbD),
            trs(kx, hy + (WORLD.trailLift + 0.025) * 0.5, kz),
            0x785434,
          );
        }
      } else {
        const slabW = sw.axis === 'x' ? segLen : thickW;
        const slabD = sw.axis === 'x' ? thickW : segLen;
        const curbOffset = -sw.side * (thickW * 0.5 - 0.14);
        const kx = sw.axis === 'x' ? cx : cx + curbOffset;
        const kz = sw.axis === 'x' ? cz + curbOffset : cz;
        // Warm rustic sandstone/conblock sidewalk with low stone verge & curb
        c.detail.add(
          boxGeo(slabW + (sw.axis === 'z' ? 0.16 : 0), 0.05, slabD + (sw.axis === 'x' ? 0.16 : 0)),
          trs(cx, 0.025, cz),
          0xa69882,
        );
        c.detail.add(boxGeo(slabW, WORLD.ruralSlabH, slabD), trs(cx, WORLD.ruralSlabH * 0.5, cz), 0xd8ccb8);
        c.detail.add(
          boxGeo(sw.axis === 'x' ? segLen : 0.24, 0.015, sw.axis === 'x' ? 0.24 : segLen),
          trs(kx, WORLD.ruralSlabH + 0.005, kz),
          0xbcae97,
        );
      }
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
    const mesh = decalMesh(gfx, gb.build(), VIEW.decalFadeStart, VIEW.decalFar);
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
  let lrtCatenaryMesh: Transform;
  let mrtElevatedMesh: Transform;
  let lrtElevatedMesh: Transform;
  let m2ElevatedMesh: Transform;
  let mrtUndergroundMesh: Transform;
  let lrtUndergroundMesh: Transform;
  let m2UndergroundMesh: Transform;
  let mrtAtGradeMesh: Transform;
  let lrtAtGradeMesh: Transform;
  let m2AtGradeMesh: Transform;
  const elevatedStations: ElevatedStationAccess[] = [];
  const skybridges: SkybridgeAccess[] = [];
  const extraSigns: { lineId: 'k1' | 'mrt' | 'lrt' | 'm2'; kind: 'sb' | 'up'; spec: SignSpec }[] = [];
  const skybridgeGuardrails: {
    lineId: 'k1' | 'mrt' | 'lrt' | 'm2';
    cx: number;
    cz: number;
    hw: number;
    hd: number;
    cos: number;
    sin: number;
    minY: number;
  }[] = [];
  type FenceLineId = 'k1' | 'mrt' | 'lrt' | 'm2';
  type FenceActiveWhen = 'all' | 'at-grade' | 'non-at-grade' | 'elevated';
  const stationFences: {
    lineId: FenceLineId;
    activeWhen: FenceActiveWhen;
    cx: number;
    cz: number;
    hw: number;
    hd: number;
    cos: number;
    sin: number;
    maxY?: number;
  }[] = [];
  const infraFareBarriers: {
    lineId: 'mrt' | 'lrt' | 'm2';
    activeWhen: 'at-grade' | 'elevated';
    stop: StopInfo;
    lz: number;
    minLx: number;
    maxLx: number;
    outDir: number;
    cos: number;
    sin: number;
    maxY?: number;
  }[] = [];
  let k1SkybridgeMesh: Transform;
  let mrtSkybridgeMesh: Transform;
  let lrtSkybridgeMesh: Transform;
  let m2SkybridgeMesh: Transform;
  let mrtTransferMesh: Transform;
  let lrtTransferMesh: Transform;
  let m2TransferMesh: Transform;
  let mrtUnderpassMesh: Transform;
  let lrtUnderpassMesh: Transform;
  let m2UnderpassMesh: Transform;
  const ringWallColliders: { cx: number; cz: number; hw: number; hd: number; cos: number; sin: number }[] = [];
  {
    const gMrt = TRACK_HALF_GAUGE;
    const spMrt = RAIL_TRACK_SPACING.mrt * 0.5; // 1.8
    const spLrt = RAIL_TRACK_SPACING.lrt * 0.5; // 1.7
    const spM2 = RAIL_TRACK_SPACING.m2; // 3.6
    const spK1 = RAIL_TRACK_SPACING.k1; // 3.8
    const outMrt = EXPRESS_OUTER_OFFSET.mrt; // 9.6
    const outLrt = EXPRESS_OUTER_OFFSET.lrt; // 9.4
    const T4 = FOUR_TRACK_TURNOUT_LEN;
    const Z4 = FOUR_TRACK_ZONE_HALF;

    // Single I-profile rail from exact rail-center A to B; `topY` is the rail head top (wheel contact plane).
    const addRailBar = (gb: GeoBuilder, ax: number, az: number, bx: number, bz: number, topY: number, color: number) => {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) return;
      const yaw = Math.atan2(dx / len, dz / len);
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      gb.add(boxGeo(0.075, 0.03, len + 0.14), trs(mx, topY - 0.015, mz, yaw), color);
      gb.add(boxGeo(0.14, 0.018, len + 0.14), trs(mx, topY - 0.036, mz, yaw), color);
    };

    const addSegTrack = (
      gb: GeoBuilder,
      ax: number,
      az: number,
      bx: number,
      bz: number,
      topY: number,
      color = 0xcbd5e1,
      halfGauge = gMrt,
    ) => {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) return;
      const tx = dx / len;
      const tz = dz / len;
      for (const r of [-halfGauge, halfGauge]) {
        addRailBar(gb, ax + tz * r, az - tx * r, bx + tz * r, bz - tx * r, topY, color);
      }
    };

    // Continuous track generated along a PolyPath (curves, fillets and turnouts match vehicle motion exactly)
    const addPathTrack = (
      gb: GeoBuilder,
      path: PolyPath,
      topY: number,
      color = 0xcbd5e1,
      offset = 0,
      step = 2.2,
      halfGauge = gMrt,
    ) => {
      const n = Math.max(8, Math.ceil(path.length / step));
      for (let i = 0; i < n; i++) {
        const a = path.pointAt((i / n) * path.length);
        const b = path.pointAt(((i + 1) / n) * path.length);
        for (const r of [-halfGauge, halfGauge]) {
          const ro = offset + r;
          addRailBar(gb, a.x + a.tz * ro, a.z - a.tx * ro, b.x + b.tz * ro, b.z - b.tx * ro, topY, color);
        }
      }
    };

    // Continuous bar (contact wire, third rail, deck slab, curb) sampled along a PolyPath
    const addPathBar = (
      gb: GeoBuilder,
      path: PolyPath,
      y: number,
      color: number,
      offset: number,
      w: number,
      h: number,
      step = 4,
      extend = 0.24,
    ) => {
      const n = Math.max(8, Math.ceil(path.length / step));
      for (let i = 0; i < n; i++) {
        const a = path.pointAt((i / n) * path.length);
        const b = path.pointAt(((i + 1) / n) * path.length);
        addSegBar(gb, a.x, a.z, b.x, b.z, offset, w, h, y, color, extend);
      }
    };

    const addSegBar = (
      gb: GeoBuilder,
      ax: number,
      az: number,
      bx: number,
      bz: number,
      offset: number,
      w: number,
      h: number,
      y: number,
      color: number,
      extend = 0.14,
    ) => {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) return;
      const tx = dx / len;
      const tz = dz / len;
      const yaw = Math.atan2(tx, tz);
      const mx = (ax + bx) * 0.5 + tz * offset;
      const mz = (az + bz) * 0.5 - tx * offset;
      gb.add(boxGeo(w, h, len + extend), trs(mx, y, mz, yaw), color);
    };

    // Deduplicated 4-track station zones for M1 (along Z), L1 (along X)
    const mrt4Centers = [-342, -120, 0, 120, 342];
    const lrt4Centers = [-180, 0, 180];
    const lrt2Centers = [-300, 300];
    const clampZone = (c: number, half: number, lim: number): [number, number] => [
      Math.max(-lim, c - half),
      Math.min(lim, c + half),
    ];

    // Ground double-track asphalt corridors for M1 (N-S) and L1 (E-W), flared at 4-track hubs
    const corridors = new GeoBuilder();
    addRect(corridors, -3.45, 3.45, -366, 366, Y_CORRIDOR);
    addRect(corridors, -366, 366, -3.35, 3.35, Y_CORRIDOR);
    for (const zc of mrt4Centers) {
      const [z0, z1] = clampZone(zc, Z4 + 2, 364);
      addRect(corridors, -11.3, 11.3, z0, z1, Y_CORRIDOR);
    }
    for (const xc of lrt4Centers) {
      addRect(corridors, xc - Z4 - 2, xc + Z4 + 2, -11.0, 11.0, Y_CORRIDOR);
    }
    const mesh = solid(gfx, corridors.build(), 0x434952);
    mesh.renderOrder = 2;
    setDetail(mesh, gfx.lit, 1);
    scene.addChild(mesh);

    // K1 commuter rail double-track gravel ballast corridor (+ 4-track aprons at hub stations)
    const ballast = new GeoBuilder();
    // North leg: track 1 at -415, track 2 at -418.8
    addRect(ballast, -420.2, 617.6, -421.4, -412.6, Y_CORRIDOR);
    // South leg: track 1 at 415, track 2 at 411.2
    addRect(ballast, -417.6, 617.6, 408.6, 417.4, Y_CORRIDOR);
    // West leg: track 1 at -415, track 2 at -411.2
    addRect(ballast, -417.4, -408.6, -412.6, 408.6, Y_CORRIDOR);
    // East leg: track 1 at 615, track 2 at 611.2
    addRect(ballast, 608.6, 617.4, -412.6, 408.6, Y_CORRIDOR);
    // 4-track K1 station ballast aprons (expanding strictly away from each station house)
    addRect(ballast, 5, 51, -429.2, -412.6, Y_CORRIDOR); // Stasiun Utara (north)
    addRect(ballast, -52, 0, 400.8, 417.4, Y_CORRIDOR); // Selatan Permai (north)
    addRect(ballast, -417.4, -400.8, -58, -6, Y_CORRIDOR); // Harapan Barat (east)
    const ballastMesh = solid(gfx, ballast.build(), 0x655c54);
    ballastMesh.renderOrder = 2;
    setDetail(ballastMesh, gfx.lit, 5);
    scene.addChild(ballastMesh);

    const bike = new GeoBuilder();
    const bikeMark = new GeoBuilder();
    for (const [x0, x1] of BIKE_LANE.segments) {
      for (const sgn of [1, -1]) {
        const za = sgn > 0 ? BIKE_LANE.zMin : -BIKE_LANE.zMax;
        const zb = sgn > 0 ? BIKE_LANE.zMax : -BIKE_LANE.zMin;
        addRect(bike, x0, x1, za, zb, Y_BIKE);
        // crisp inner edge separator line so bike lane boundary reads clearly
        const lineZ = sgn > 0 ? BIKE_LANE.zMin + 0.06 : -BIKE_LANE.zMin - 0.06;
        addRect(bikeMark, x0, x1, lineZ - 0.045, lineZ + 0.045, Y_BIKE + 0.008);
      }
    }
    const bikeMesh = solid(gfx, bike.build(), 0x2f9e63);
    bikeMesh.renderOrder = 3;
    setDetail(bikeMesh, gfx.lit, 1);
    scene.addChild(bikeMesh);
    const bikeMarkMesh = solid(gfx, bikeMark.build(), 0xf1f5f9);
    bikeMarkMesh.renderOrder = 3;
    setDetail(bikeMarkMesh, gfx.lit, 1);
    scene.addChild(bikeMarkMesh);

    if (co.due()) await co.wait();
    const ringLine = lines.find((l) => l.id === 'm2');

    // Helper: add M1 (along Z) or L1 (along X) 2-track mainline + 4-track station rails + turnouts
    const addAxisMultiTrack = (
      gb: GeoBuilder,
      axis: 'z' | 'x',
      railY: number,
      railColor: number,
      includeThird: boolean,
    ) => {
      const sp = axis === 'z' ? spMrt : spLrt;
      const out = axis === 'z' ? outMrt : outLrt;
      const centers = axis === 'z' ? mrt4Centers : lrt4Centers;
      const lim = 360;
      const seg = (u0: number, u1: number, o0: number, o1: number, c = railColor) => {
        if (axis === 'z') addSegTrack(gb, o0, u0, o1, u1, railY, c, gMrt);
        else addSegTrack(gb, u0, o0, u1, o1, railY, c, gMrt);
      };
      const bar = (u0: number, u1: number, o: number, y: number, c: number) => {
        if (axis === 'z') gb.add(boxGeo(0.12, 0.09, u1 - u0), trs(o, y, (u0 + u1) * 0.5), c);
        else gb.add(boxGeo(u1 - u0, 0.09, 0.12), trs((u0 + u1) * 0.5, y, o), c);
      };
      // continuous double-track mainline
      for (const sgn of [-1, 1]) {
        seg(-364, 364, sgn * sp, sgn * sp);
        if (includeThird) bar(-360, 360, sgn * (sp + gMrt + 0.3), railY - 0.01, 0xeab308);
      }
      // 4-track station outer express tracks + angled turnouts (wesel)
      for (const c of centers) {
        const [u0, u1] = clampZone(c, Z4, lim - 2);
        const t0 = Math.max(-lim, u0 - T4);
        const t1 = Math.min(lim, u1 + T4);
        for (const sgn of [-1, 1]) {
          seg(u0, u1, sgn * out, sgn * out);
          if (u0 - t0 > 3) seg(t0, u0, sgn * sp, sgn * out);
          if (t1 - u1 > 3) seg(u1, t1, sgn * out, sgn * sp);
          if (includeThird) bar(u0, u1, sgn * (out + gMrt + 0.3), railY - 0.01, 0xeab308);
        }
      }
      // subtle single scissor crossover outside 2-track L1 stations
      if (axis === 'x') {
        for (const c of lrt2Centers) {
          const xDir = c < 0 ? 1 : -1;
          seg(c + xDir * 14, c + xDir * 28, -sp, sp);
          seg(c + xDir * 14, c + xDir * 28, sp, -sp);
        }
      }
    };

    // Helper: add M2 Track 1 loop + CCW Track 2/4 path directly under the trains' motion paths
    const addRingMultiTrack = (gb: GeoBuilder, line: LineDef, railY: number, railColor: number, includeThird: boolean) => {
      const altPath = buildM2AltTrack(line).path;
      addPathTrack(gb, line.poly, railY, railColor, 0, 2.0);
      addPathTrack(gb, altPath, railY, railColor, 0, 2.0);
      if (includeThird) {
        addPathBar(gb, line.poly, railY - 0.01, 0xeab308, gMrt + 0.32, 0.12, 0.09, 3, 0.3);
        addPathBar(gb, altPath, railY - 0.01, 0xeab308, -gMrt - 0.32, 0.12, 0.09, 3, 0.3);
      }
    };

    const pushFenceBox = (
      lineId: FenceLineId,
      activeWhen: FenceActiveWhen,
      stop: StopInfo,
      uMid: number,
      zMid: number,
      hw: number,
      hd: number,
      maxY?: number,
      baseLz = ELEV_STATION.centerLz,
    ) => {
      if (hw < 0.02 || hd < 0.02) return;
      const { yaw, sideSign: s } = stopFrame(stop);
      const p = stopLocal(stop, s * uMid, baseLz + zMid);
      const gy = getGroundY(world, stop.x, stop.z);
      stationFences.push({
        lineId,
        activeWhen,
        cx: p.x,
        cz: p.z,
        hw,
        hd,
        cos: Math.cos(yaw),
        sin: Math.sin(yaw),
        maxY: maxY ?? gy + 1.45,
      });
    };
    const pushFenceSeg = (
      lineId: FenceLineId,
      activeWhen: FenceActiveWhen,
      stop: StopInfo,
      u0: number,
      z0: number,
      u1: number,
      z1: number,
      maxY?: number,
    ) => {
      const du = Math.abs(u1 - u0);
      const dzSpan = Math.abs(z1 - z0);
      const alongU = du >= dzSpan;
      const lenF = alongU ? du : dzSpan;
      if (lenF < 0.06) return;
      pushFenceBox(
        lineId,
        activeWhen,
        stop,
        (u0 + u1) * 0.5,
        (z0 + z1) * 0.5,
        alongU ? lenF * 0.5 : 0.08,
        alongU ? 0.08 : lenF * 0.5,
        maxY,
      );
    };
    const addSolidSafetyFence = (
      gb: GeoBuilder,
      Lu: (lx: number, y: number, lz: number) => Mat4,
      s: number,
      u0: number,
      z0: number,
      u1: number,
      z1: number,
      accentHex: number,
      topY = 1.24,
    ) => {
      const du = u1 - u0;
      const dzSpan = z1 - z0;
      const alongU = Math.abs(du) >= Math.abs(dzSpan);
      const lenF = alongU ? Math.abs(du) : Math.abs(dzSpan);
      if (lenF < 0.06) return;
      const mu = (u0 + u1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      const sx = alongU ? lenF : 0.1;
      const sz = alongU ? 0.1 : lenF;
      gb.add(boxGeo(sx, 0.36, sz), Lu(s * mu, 0.3, mz), 0x334155);
      gb.add(
        boxGeo(alongU ? Math.max(0.05, sx - 0.08) : 0.05, topY - 0.58, alongU ? 0.05 : Math.max(0.05, sz - 0.08)),
        Lu(s * mu, 0.48 + (topY - 0.58) * 0.5, mz),
        0x94a3b8,
      );
      gb.add(boxGeo(sx + 0.02, 0.07, sz + 0.02), Lu(s * mu, topY - 0.035, mz), accentHex);
      const posts = Math.max(2, Math.round(lenF / 2.5) + 1);
      for (let i = 0; i < posts; i++) {
        const t = posts === 1 ? 0.5 : i / (posts - 1);
        gb.add(boxGeo(0.09, topY - 0.12, 0.09), Lu(s * (u0 + du * t), 0.12 + (topY - 0.12) * 0.5, z0 + dzSpan * t), 0x334155);
      }
    };

    // Helper: Full K1 Peron 2 (opposite side platform) for ALL K1 stations (both 2-track and 4-track hubs)
    const addK1SecondaryPlatform = (gb: GeoBuilder, stop: StopInfo) => {
      const { yaw, sideSign: s } = stopFrame(stop);
      const gy = getGroundY(world, stop.x, stop.z);
      const is4 = stationHasFourTracks(stop);
      const pOff = 4.5 + (is4 ? spK1 * 3 : spK1) + 3.1; // right beside Track 2 (2-track) or Track 4 (4-track)
      const sc = stopLocal(stop, 0, ELEV_STATION.centerLz);
      const sBase = trs(sc.x, gy, sc.z, yaw);
      const Lu = (lx: number, y: number, lz: number) => new Mat4().copy(sBase).multiply(trs(lx, y, lz));
      const c = stopLocal(stop, s * pOff, ELEV_STATION.centerLz);
      const base = trs(c.x, gy, c.z, yaw);
      const L = (lx: number, y: number, lz: number) => new Mat4().copy(base).multiply(trs(lx, y, lz));
      const pw = 3.1;
      const pl = 24.0;
      const steel = 0x334155;
      // raised concrete slab & kerb
      gb.add(boxGeo(pw + 0.14, 0.06, pl + 0.14), L(0, 0.03, 0), 0x9aa3ad);
      gb.add(boxGeo(pw, 0.12, pl), L(0, 0.06, 0), 0xc7cdd5);
      // paved JPO Stair 2 landing courtyard connecting Peron 2 (pOff + 1.45) to outer Stair 2 wall (pOff + 4.10)
      gb.add(boxGeo(2.75, 0.06, 2.85), Lu(s * (pOff + 2.75), 0.03, 7.55), 0x9aa3ad);
      gb.add(boxGeo(2.65, 0.12, 2.7), Lu(s * (pOff + 2.75), 0.06, 7.55), 0xd4dae2);
      // tactile pink stripe & white safety edge facing back toward the track (-s)
      gb.add(boxGeo(0.34, 0.05, pl - 0.2), L(-s * (pw / 2 - 0.26), 0.135, 0), 0xdb2777);
      gb.add(boxGeo(0.12, 0.03, pl - 0.9), L(-s * (pw / 2 - 0.68), 0.135, 0), 0xf8fafc);
      // canopy columns + pitched roof ridge + strip light
      for (const pz of [-8.8, -4.4, 0, 4.4, 8.8]) {
        gb.add(boxGeo(0.18, 3.45, 0.18), L(s * 1.12, 1.84, pz), steel);
        gb.add(boxGeo(0.28, 0.14, 0.28), L(s * 1.12, 0.19, pz), 0x64748b);
        gb.add(boxGeo(3.6, 0.14, 0.14), L(0, 3.55, pz), steel);
      }
      gb.add(boxGeo(4.0, 0.26, 20.4), L(0, 3.74, 0), 0xf1f5f9);
      gb.add(boxGeo(2.2, 0.34, 20.2), L(0, 4.02, 0), 0x1e293b);
      gb.add(boxGeo(3.5, 0.07, 19.8), L(0, 4.21, 0), 0xdb2777);
      gb.add(boxGeo(0.32, 0.045, 18.0), L(0, 3.59, 0), 0xfff4cf, 0.85);
      // FULL Peron 2 + JPO Stair 2 perimeter safety enclosure (visual + collision) so outside access is strictly blocked
      const peron2Edges: [number, number, number, number, number, number, number | undefined][] = [
        [pOff - 1.45, -11.9, pOff - 1.45, 11.9, 0xdb2777, 1.22, undefined], // track-facing PSD
        [pOff - 1.45, -11.9, pOff + 1.45, -11.9, 0xdb2777, 1.26, undefined], // north end
        [pOff - 1.45, 11.9, pOff + 1.45, 11.9, 0xdb2777, 1.26, undefined], // south end
        [pOff + 1.45, -11.9, pOff + 1.45, 6.4, 0xdb2777, 1.26, undefined], // back north
        [pOff + 1.45, 8.8, pOff + 1.45, 11.9, 0xdb2777, 1.26, undefined], // back south
        [pOff + 1.45, 8.8, pOff + 4.05, 8.8, 0xdb2777, 1.32, undefined], // court south
        [pOff + 4.05, 2.4, pOff + 4.05, 8.8, 0xdb2777, 1.32, undefined], // court outer
        [pOff + 1.45, 2.4, pOff + 2.02, 2.4, 0xdb2777, 1.32, undefined], // court north L
        [pOff + 3.98, 2.4, pOff + 4.05, 2.4, 0xdb2777, 1.32, undefined], // court north R
        [pOff + 2.02, 0.2, pOff + 2.02, 2.4, 0x64748b, 1.15, undefined], // stair 2 side L
        [pOff + 3.98, 0.2, pOff + 3.98, 2.4, 0x64748b, 1.15, undefined], // stair 2 side R
        [pOff + 2.02, 0.2, pOff + 3.98, 0.2, 0x64748b, 0.96, gy + 1.1], // under-stair 2 blocker
      ];
      for (const [u0, z0, u1, z1, col, topY, maxY] of peron2Edges) {
        addSolidSafetyFence(gb, Lu, s, u0, z0, u1, z1, col, topY);
        pushFenceSeg('k1', 'all', stop, u0, z0, u1, z1, maxY);
      }
      // under-stair 1 ground blocker (visual already added in models.ts)
      pushFenceSeg('k1', 'all', stop, -7.05, 0.2, -5.25, 0.2, gy + 1.1);
      // overhead departure bar on Peron 2
      gb.add(boxGeo(1.65, 0.44, 0.12), L(0, 3.24, 3.8), 0x0f172a);
      gb.add(boxGeo(1.36, 0.05, 0.14), L(0, 3.31, 3.8), 0xfbbf24, 1.2);
      gb.add(boxGeo(1.36, 0.05, 0.14), L(0, 3.16, 3.8), 0x38bdf8, 1.2);
      // benches
      for (const bz of [-4.5, 4.5]) {
        gb.add(boxGeo(0.5, 0.08, 2.8), L(s * 0.62, 0.585, bz), 0xb5885a);
        for (const oz of [-1.05, 1.05]) gb.add(boxGeo(0.45, 0.45, 0.08), L(s * 0.62, 0.34, bz + oz), 0x475569);
      }
      // clear PERON 2 overhead sign
      const p2Sign = stopLocal(stop, s * pOff, ELEV_STATION.centerLz + 7.2);
      extraSigns.push({
        lineId: 'k1',
        kind: 'sb',
        spec: {
          text: is4 ? 'PERON 2 · JALUR 4' : 'PERON 2 · JALUR 2',
          bg: '#db2777',
          w: 2.35,
          h: 0.46,
          x: p2Sign.x,
          y: gy + 3.22,
          z: p2Sign.z,
          rotY: yaw + Math.PI,
        },
      });
    };

    // Helper: Build covered walkable glass pedestrian skybridge (JPO) spanning across ALL tracks
    const addSkybridge = (
      gb: GeoBuilder,
      lineId: 'k1' | 'mrt' | 'lrt' | 'm2',
      stop: StopInfo,
      accentHex: number,
      deckY: number,
      uMin: number,
      uMax: number,
      stairU1: number,
      stairU2: number,
      deckLz: number,
      zTop: number,
      zBottom: number,
      stairW: number,
      steps: number,
      label: string,
      stairU3?: number,
    ) => {
      const { yaw, sideSign: s } = stopFrame(stop);
      const gy = getGroundY(world, stop.x, stop.z);
      const c = stopLocal(stop, 0, ELEV_STATION.centerLz);
      const base = trs(c.x, 0, c.z, yaw);
      const Lu = (u: number, y: number, lz: number, rx = 0) => new Mat4().copy(base).multiply(trs(s * u, y, lz, 0, 1, rx));
      const span = Math.abs(uMax - uMin);
      const uMid = (uMin + uMax) * 0.5;
      const deckW = 2.65;
      const steel = 0x334155;
      const stringerCol = 0x475569;
      const roof = 0xf1f5f9;
      const minU = Math.min(uMin, uMax);
      const maxU = Math.max(uMin, uMax);
      // concrete bridge deck + side parapets + end caps + overhead roof & light strip
      gb.add(boxGeo(span + 0.4, 0.34, deckW), Lu(uMid, deckY - 0.17, deckLz), 0xdbe2ea);
      for (const sd of [-1, 1]) {
        const pz = deckLz + sd * (deckW * 0.5 - 0.08);
        // keep stair-side parapet open cleanly only above stair mouths so rails never cut across doorways
        if (sd === -1) {
          gb.add(boxGeo(span + 0.4, 0.92, 0.14), Lu(uMid, deckY + 0.46, pz), stringerCol);
          gb.add(boxGeo(span + 0.3, 0.1, 0.18), Lu(uMid, deckY + 0.94, pz), accentHex);
        } else {
          const allStairs = stairU3 !== undefined ? [stairU1, stairU2, stairU3] : [stairU1, stairU2];
          const openHalf = stairW * 0.5 + 0.06;
          const sorted = [...allStairs].sort((a, b) => a - b);
          let cur = minU - 0.15;
          for (const su of sorted) {
            const segEnd = su - openHalf;
            if (segEnd - cur > 0.12) {
              const sm = (cur + segEnd) * 0.5;
              const sl = segEnd - cur;
              gb.add(boxGeo(sl, 0.92, 0.14), Lu(sm, deckY + 0.46, pz), stringerCol);
              gb.add(boxGeo(sl, 0.1, 0.18), Lu(sm, deckY + 0.94, pz), accentHex);
            }
            cur = su + openHalf;
          }
          const tailEnd = maxU + 0.15;
          if (tailEnd - cur > 0.12) {
            const sm = (cur + tailEnd) * 0.5;
            const sl = tailEnd - cur;
            gb.add(boxGeo(sl, 0.92, 0.14), Lu(sm, deckY + 0.46, pz), stringerCol);
            gb.add(boxGeo(sl, 0.1, 0.18), Lu(sm, deckY + 0.94, pz), accentHex);
          }
        }
        // slim vertical roof columns framing the glass skybridge
        const cols = Math.max(2, Math.round(span / 4.2));
        for (let i = 0; i <= cols; i++) {
          const cu = minU + (span * i) / cols;
          gb.add(boxGeo(0.14, 2.0, 0.14), Lu(cu, deckY + 1.9, pz), steel);
        }
      }
      // end-cap parapets closing both short ends of the elevated skybridge deck
      for (const eu of [minU - 0.13, maxU + 0.13]) {
        gb.add(boxGeo(0.14, 0.92, deckW), Lu(eu, deckY + 0.46, deckLz), stringerCol);
        gb.add(boxGeo(0.18, 0.1, deckW + 0.04), Lu(eu, deckY + 0.94, deckLz), accentHex);
      }
      gb.add(boxGeo(span + 0.65, 0.24, deckW + 0.3), Lu(uMid, deckY + 2.94, deckLz), roof);
      gb.add(boxGeo(span + 0.55, 0.08, deckW + 0.1), Lu(uMid, deckY + 3.09, deckLz), accentHex);
      gb.add(boxGeo(span - 0.8, 0.045, 0.36), Lu(uMid, deckY + 2.8, deckLz), 0xfff4cf, 0.95);

      // structural support columns placed cleanly along the BACK edge & flanking stair openings
      // so the stair-to-deck walkway is ALWAYS 100% open and unobstructed
      const pierH = deckY - gy - 0.24;
      const pierLz = deckLz - deckW * 0.42;
      for (const su of [stairU1, stairU2]) {
        const flank = stairW * 0.5 + 0.28;
        for (const fs of [-1, 1]) {
          const pu = Math.max(minU + 0.12, Math.min(maxU - 0.12, su + fs * flank));
          gb.add(boxGeo(0.3, pierH, 0.3), Lu(pu, gy + pierH * 0.5, pierLz), 0x64748b);
        }
        // crosshead beam under the deck supporting both sides of the stair landing
        gb.add(boxGeo(stairW + 0.9, 0.32, 0.38), Lu(su, deckY - 0.34, pierLz), 0x64748b);
      }

      // stair flights descending toward zBottom with solid stringers, handrails, canopy columns, and grounded sign portals
      const stairs = stairU3 !== undefined ? [stairU1, stairU2, stairU3] : [stairU1, stairU2];
      const rise = deckY - gy;
      const stepThick = Math.max(0.24, (rise / steps) * 1.25);
      const sgnZ = zBottom >= zTop ? 1 : -1;
      const flightLen = Math.abs(zBottom - zTop);
      const stairRx = sgnZ * Math.atan2(rise, flightLen);
      const stairDiag = Math.hypot(flightLen, rise);
      const yBottomC = gy + 2.85;
      const yTopC = deckY + 2.82;
      const dy = yTopC - yBottomC;
      const canopyRx = sgnZ * Math.atan2(dy, flightLen);
      const canopyLen = Math.hypot(flightLen, dy) + 0.45;
      const canopyZ = (zBottom + zTop) * 0.5;
      const canopyY = (yBottomC + yTopC) * 0.5;
      const stairMidY = gy + rise * 0.5;
      const halfW = stairW * 0.5;
      for (const su of stairs) {
        const isIsland = su === stairU3;
        // concrete treads
        for (let i = 0; i < steps; i++) {
          const t0 = i / steps;
          const t1 = (i + 1) / steps;
          const y = gy + rise * t1;
          const z = zBottom + (zTop - zBottom) * (t0 + t1) * 0.5;
          gb.add(boxGeo(stairW, stepThick, flightLen / steps + 0.05), Lu(su, y - stepThick * 0.5, z), 0x94a3b8);
        }
        // sloped concrete carriage / soffit closing the underside of each flight cleanly
        gb.add(boxGeo(stairW - 0.04, 0.24, stairDiag + 0.1), Lu(su, stairMidY - 0.24, canopyZ, stairRx), 0xcbd5e1);
        // solid sloped side stringer beams & tread-aligned handrails (exact +0.92 m above step line)
        for (const hs of [-1, 1]) {
          const hx = su + hs * (halfW + 0.045);
          gb.add(boxGeo(0.11, 0.34, stairDiag + 0.18), Lu(hx, stairMidY - 0.06, canopyZ, stairRx), stringerCol);
          gb.add(boxGeo(0.08, 0.08, stairDiag + 0.12), Lu(hx, stairMidY + 0.92, canopyZ, stairRx), steel);
          gb.add(boxGeo(0.1, 0.04, stairDiag + 0.12), Lu(hx, stairMidY + 0.97, canopyZ, stairRx), accentHex);
          // vertical guardrail & canopy support posts anchored directly onto the stringer beam
          const postCount = 5;
          for (let p = 0; p < postCount; p++) {
            const t = p / (postCount - 1);
            const pz = zBottom + (zTop - zBottom) * t;
            const pyBase = gy + rise * t;
            const pyRoof = yBottomC + dy * t - 0.06;
            const postH = Math.max(1.4, pyRoof - pyBase);
            gb.add(boxGeo(0.08, postH, 0.08), Lu(hx, pyBase + postH * 0.5, pz), steel);
          }
        }
        // pitched stair canopy + ridge stripe + underside strip light
        gb.add(boxGeo(stairW + 0.44, 0.14, canopyLen), Lu(su, canopyY, canopyZ, canopyRx), roof);
        gb.add(boxGeo(0.24, 0.06, canopyLen), Lu(su, canopyY + 0.095, canopyZ, canopyRx), accentHex);
        // compact landing apron sized so island stairU3 never pokes past the end of Peron 1
        const apronD = isIsland ? 1.05 : 1.4;
        const apronW = isIsland ? stairW + 0.42 : stairW + 0.6;
        gb.add(boxGeo(apronW, 0.12, apronD), Lu(su, gy + 0.06, zBottom + sgnZ * (apronD * 0.42)), 0xdbe2ea);
        // grounded bottom portal arch framing the stair mouth and carrying the JPO sign
        const portalZ = zBottom + sgnZ * 0.12;
        const portalH = 2.68;
        for (const hs of [-1, 1]) {
          gb.add(boxGeo(0.11, portalH, 0.11), Lu(su + hs * (halfW + 0.08), gy + portalH * 0.5, portalZ), steel);
        }
        gb.add(boxGeo(stairW + 0.34, 0.16, 0.18), Lu(su, gy + portalH - 0.02, portalZ), accentHex);
        const sg = stopLocal(stop, s * su, ELEV_STATION.centerLz + portalZ + sgnZ * 0.1);
        extraSigns.push({
          lineId,
          kind: 'sb',
          spec: {
            text: isIsland ? '↑ JPO · PERON 1' : label,
            bg: lineId === 'k1' ? '#db2777' : lineId === 'lrt' ? '#0d9488' : lineId === 'm2' ? '#7c3aed' : '#2563eb',
            w: isIsland ? 1.78 : 2.0,
            h: 0.38,
            x: sg.x,
            y: gy + portalH + 0.2,
            z: sg.z,
            rotY: yaw,
          },
        });
      }
      // register walkable bridge deck & stairs
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      skybridges.push({
        lineId,
        cx: c.x,
        cz: c.z,
        cos,
        sin,
        sideSign: s,
        gy,
        deckY,
        deckLz,
        deckHalfW: deckW * 0.5,
        uMin,
        uMax,
        stairU1,
        stairU2,
        stairU3,
        stairW,
        zTop,
        zBottom,
        steps,
      });
      // lightweight side guardrails while walking across the elevated bridge deck;
      // leave open entry gaps on the stair side (sd = +1) where stair flights land,
      // and close both short ends (minU, maxU) of the deck.
      const pushRail = (a: number, b: number, sd: number) => {
        if (b - a < 0.08) return;
        const gLocal = stopLocal(stop, s * ((a + b) * 0.5), ELEV_STATION.centerLz + deckLz + sd * (deckW * 0.5));
        skybridgeGuardrails.push({
          lineId,
          cx: gLocal.x,
          cz: gLocal.z,
          hw: (b - a) * 0.5,
          hd: 0.12,
          cos,
          sin,
          minY: deckY - 0.5,
        });
      };
      pushRail(minU, maxU, -1);
      const openHalf = stairW * 0.5 + 0.12;
      const sortedStairs = [...stairs].sort((a, b) => a - b);
      let cursor = minU;
      for (const su of sortedStairs) {
        pushRail(cursor, su - openHalf, 1);
        cursor = su + openHalf;
      }
      pushRail(cursor, maxU, 1);
      for (const eu of [minU - 0.08, maxU + 0.08]) {
        const eLocal = stopLocal(stop, s * eu, ELEV_STATION.centerLz + deckLz);
        skybridgeGuardrails.push({
          lineId,
          cx: eLocal.x,
          cz: eLocal.z,
          hw: 0.12,
          hd: deckW * 0.5,
          cos,
          sin,
          minY: deckY - 0.5,
        });
      }
    };

    const mrtRails = new GeoBuilder();
    const lrtRails = new GeoBuilder();
    const k1Rails = new GeoBuilder();
    const m2Rails = new GeoBuilder();

    addAxisMultiTrack(mrtRails, 'z', atGradeRailTopY('mrt'), 0xcbd5e1, false);
    addAxisMultiTrack(lrtRails, 'x', atGradeRailTopY('lrt'), 0xcbd5e1, false);
    if (ringLine) addRingMultiTrack(m2Rails, ringLine, atGradeRailTopY('mrt'), 0xcbd5e1, true);

    // K1 commuter rails traced directly along Track 1 and Track 2/4 motion paths
    const k1LineForHubs = lines.find((l) => l.id === 'k1');
    const k1Alt = k1LineForHubs ? buildK1AltTrack(k1LineForHubs) : null;
    const k1TopY = atGradeRailTopY('train');
    if (k1LineForHubs && k1Alt) {
      addPathTrack(k1Rails, k1LineForHubs.poly, k1TopY, 0xcbd5e1, 0, 2.4);
      addPathTrack(k1Rails, k1Alt.path, k1TopY, 0xcbd5e1, 0, 2.4);
    }

    // K1 4-track hub station zone metadata (used by catenary gantries) + Platform 2
    const k1ExtraPlatform = new SpatialBuilder(90);
    const k1HubZones: { axis: 'x' | 'z'; fixed: number; u0: number; u1: number; dir: number; t0: number; t1: number }[] = [
      // Stasiun Utara (x=30, z=-415, expands north -z). West throat stops before crossing at x=0!
      { axis: 'x', fixed: -415, u0: 15, u1: 39, dir: -1, t0: 6, t1: 50 },
      // Selatan Permai (x=-26, z=415, expands north -z)
      { axis: 'x', fixed: 415, u0: -39, u1: -13, dir: -1, t0: -51, t1: -2 },
      // Harapan Barat (x=-415, z=-32, expands east +x)
      { axis: 'z', fixed: -415, u0: -45, u1: -19, dir: 1, t0: -57, t1: -7 },
    ];
    // Build FULL Peron 2 + walkable JPO Skybridge across ALL 9 K1 commuter stations (both 2-track and 4-track!)
    const k1SkybridgeGb = new SpatialBuilder(90);
    if (k1LineForHubs) {
      for (const st of k1LineForHubs.stops) {
        addK1SecondaryPlatform(k1ExtraPlatform, st);
        const is4 = stationHasFourTracks(st);
        const p2U = 4.5 + (is4 ? spK1 * 3 : spK1) + 3.1;
        addSkybridge(
          k1SkybridgeGb,
          'k1',
          st,
          0xdb2777,
          5.95,
          -7.5,
          p2U + 4.35,
          -6.15,
          p2U + 3.0,
          -4.2,
          -2.85,
          6.8,
          1.7,
          28,
          is4 ? 'JPO · PERON 1 ↔ 2' : 'JPO · LINTAS PERON',
        );
      }
    }
    spatialSolid(k1ExtraPlatform, 0xffffff, { castShadow: true });
    k1SkybridgeMesh = spatialSolid(k1SkybridgeGb, 0xffffff, { castShadow: true });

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

    // M1 Metro electrified third rails (outer edges of double & 4-track sections, visible when not elevated)
    const thirdRail = new GeoBuilder();
    for (const sgn of [-1, 1]) {
      thirdRail.add(boxGeo(0.12, 0.09, 720), trs(sgn * (spMrt + gMrt + 0.3), 0.16, 0), 0xeab308);
    }
    for (const zc of mrt4Centers) {
      const [z0, z1] = clampZone(zc, Z4, 358);
      for (const sgn of [-1, 1]) {
        thirdRail.add(boxGeo(0.12, 0.09, z1 - z0), trs(sgn * (outMrt + gMrt + 0.3), 0.16, (z0 + z1) * 0.5), 0xeab308);
      }
    }
    thirdMesh = solid(gfx, thirdRail.build());
    thirdMesh.renderOrder = 4;
    scene.addChild(thirdMesh);

    // 3D Grade-Separated Viaducts & Underground Subway Galleries
    if (co.due()) await co.wait();

    const addElevatedStation = (
      gb: GeoBuilder,
      stop: StopInfo,
      accentHex: number,
      platformTop: number,
      useEndStair: boolean,
    ) => {
      const { yaw, sideSign: s } = stopFrame(stop);
      const c = stopLocal(stop, 0, ELEV_STATION.centerLz);
      const base = trs(c.x, 0, c.z, yaw);
      const L = (lx: number, y: number, lz: number, rx = 0) => new Mat4().copy(base).multiply(trs(lx, y, lz, 0, 1, rx));
      const gy = getGroundY(world, stop.x, stop.z);
      const lay = computeElevStationLayout(stop, gy, platformTop, useEndStair);
      const { pw, pl, pCenterLx, pCenterLz, pZ0, pZ1, endDir, flights, landings, lift } = lay;

      // Platform slab + safety strips
      gb.add(boxGeo(pw, 0.32, pl), L(pCenterLx, platformTop - 0.16, pCenterLz), 0xc7cdd5);
      gb.add(boxGeo(0.34, 0.05, pl - 0.2), L(pCenterLx + s * (pw / 2 - 0.26), platformTop + 0.025, pCenterLz), accentHex);
      gb.add(boxGeo(0.12, 0.03, pl - 0.9), L(pCenterLx + s * (pw / 2 - 0.68), platformTop + 0.015, pCenterLz), 0xf8fafc);
      if (useEndStair) {
        gb.add(boxGeo(0.34, 0.05, pl - 0.2), L(pCenterLx - s * (pw / 2 - 0.26), platformTop + 0.025, pCenterLz), accentHex);
        gb.add(boxGeo(0.12, 0.03, pl - 0.9), L(pCenterLx - s * (pw / 2 - 0.68), platformTop + 0.015, pCenterLz), 0xf8fafc);
      }

      // Support piers spaced along full platform length (skipping cross streets)
      const pierStep = Math.max(9.0, pl / Math.max(2, Math.round(pl / 14)));
      const pierH = Math.max(0.5, platformTop - gy - 0.32);
      for (let pz = pZ0 + 3.2; pz <= pZ1 - 2.2; pz += pierStep) {
        const wp = stopLocal(stop, pCenterLx, ELEV_STATION.centerLz + pz);
        if (ROADS.some((r) => Math.abs(wp.z - r) < 9.5) && ROADS.some((r) => Math.abs(wp.x - r) < 9.5)) continue;
        gb.add(boxGeo(0.58, pierH, 0.58), L(pCenterLx, gy + pierH / 2, pz), 0x94a3b8);
      }

      // Full-length canopy with back-edge columns (never obstructing walking corridor!), light strip & K1-grade amenities
      const roofY = platformTop + 3.15;
      const canopyW = pw + 0.8;
      const canopyL = pl + 0.4;
      gb.add(boxGeo(canopyW, 0.24, canopyL), L(pCenterLx, roofY, pCenterLz), 0xf1f5f9);
      gb.add(boxGeo(canopyW - 0.45, 0.07, canopyL - 0.35), L(pCenterLx, roofY + 0.155, pCenterLz), accentHex);
      // Warm continuous underside LED strip light
      gb.add(boxGeo(0.32, 0.05, Math.max(4, pl - 2.4)), L(pCenterLx, roofY - 0.145, pCenterLz), 0xfff4cf, 0.95);

      const colStep = 6.2;
      const backLx = pCenterLx - s * (pw * 0.5 - 0.14);
      for (let pz = pZ0 + 1.0; pz <= pZ1 - 0.8; pz += colStep) {
        if (useEndStair) {
          // Slender outer edge posts on island platforms so central path stays 100% open
          gb.add(boxGeo(0.14, 3.05, 0.14), L(pCenterLx - s * (pw * 0.5 - 0.16), platformTop + 1.525, pz), 0x334155);
          gb.add(boxGeo(0.14, 3.05, 0.14), L(pCenterLx + s * (pw * 0.5 - 0.16), platformTop + 1.525, pz), 0x334155);
        } else {
          gb.add(boxGeo(0.18, 3.05, 0.18), L(backLx, platformTop + 1.525, pz), 0x334155);
          // Cross arm bracing canopy from back column
          gb.add(boxGeo(pw - 0.3, 0.12, 0.12), L(pCenterLx, roofY - 0.18, pz), 0x334155);
        }
      }

      // K1-grade platform polish: rear windscreen railing, benches, trash bins, end safety rails
      if (!useEndStair) {
        // Leave opening at top landing so passengers step cleanly from stair onto platform
        const openZ0 = landings[0] ? landings[0].lz - landings[0].l * 0.5 : 9999;
        const openZ1 = landings[0] ? landings[0].lz + landings[0].l * 0.5 : -9999;
        const railSegs: [number, number][] = [];
        if (openZ0 > pZ0 + 0.3) railSegs.push([pZ0 + 0.1, openZ0]);
        if (openZ1 < pZ1 - 0.3) railSegs.push([openZ1, pZ1 - 0.1]);
        if (!railSegs.length) railSegs.push([pZ0 + 0.1, pZ1 - 0.1]);
        for (const [z0, z1] of railSegs) {
          const sl = z1 - z0;
          const zm = (z0 + z1) * 0.5;
          gb.add(boxGeo(0.08, 1.12, sl), L(backLx, platformTop + 0.56, zm), 0x94a3b8);
          gb.add(boxGeo(0.12, 0.08, sl + 0.04), L(backLx, platformTop + 1.14, zm), accentHex);
        }
      }
      // Wooden benches tucked along the outer edge so the centre walkway stays clear
      const benchLx = pCenterLx - s * (pw * 0.5 - 0.62);
      const benchSpan = pl - 6;
      const benchCount = Math.max(1, Math.min(5, Math.floor(benchSpan / 9) + 1));
      for (let bi = 0; bi < benchCount; bi++) {
        const bz = pCenterLz - (benchCount - 1) * 4.5 + bi * 9.0;
        if (bz < pZ0 + 2.5 || bz > pZ1 - 2.5) continue;
        if (!useEndStair && landings[0] && Math.abs(bz - landings[0].lz) < landings[0].l * 0.65) continue;
        gb.add(boxGeo(0.46, 0.09, 2.2), L(benchLx, platformTop + 0.44, bz), 0xb5885a);
        gb.add(boxGeo(0.07, 0.46, 2.2), L(benchLx - s * 0.2, platformTop + 0.68, bz), 0x64748b);
        for (const lzOff of [-0.82, 0.82]) {
          gb.add(boxGeo(0.32, 0.4, 0.1), L(benchLx, platformTop + 0.2, bz + lzOff), 0x334155);
        }
      }
      // Cylindrical trash bins at platform ends
      for (const tz of [pZ0 + 1.1, pZ1 - 1.1]) {
        const bx = benchLx;
        gb.add(cylGeo(0.24, 0.21, 0.64, 8), L(bx, platformTop + 0.32, tz), 0x334155);
        gb.add(cylGeo(0.26, 0.26, 0.06, 8), L(bx, platformTop + 0.66, tz), 0x64748b);
      }

      const rise = platformTop - gy;
      if (rise <= 0.5) return;

      // Walkable escalator ramp: dark tread band, low balustrades, handrails and lit edges
      const renderEscalatorFlight = (f: ElevStairFlight) => {
        const fRise = f.yTop - f.yBottom;
        const fLen = Math.abs(f.zBottom - f.zTop);
        const sgnZ = f.zBottom >= f.zTop ? 1 : -1;
        const midY = (f.yBottom + f.yTop) * 0.5;
        const midZ = (f.zBottom + f.zTop) * 0.5;
        const rx = sgnZ * Math.atan2(fRise, fLen);
        const diag = Math.hypot(fLen, fRise);
        const halfW = f.w * 0.5;
        gb.add(boxGeo(f.w, 0.26, diag + 0.16), L(f.lx, midY - 0.2, midZ, rx), 0x1e293b);
        gb.add(boxGeo(f.w - 0.26, 0.05, diag), L(f.lx, midY + 0.015, midZ, rx), 0x334155);
        const treads = Math.max(12, Math.round(diag / 0.62));
        for (let i = 1; i < treads; i++) {
          const t = i / treads;
          const y = f.yBottom + fRise * t + 0.045;
          const z = f.zBottom + (f.zTop - f.zBottom) * t;
          gb.add(boxGeo(f.w - 0.5, 0.025, 0.16), L(f.lx, y, z), i % 2 ? 0x94a3b8 : 0x64748b);
        }
        for (const hs of [-1, 1]) {
          const hx = f.lx + hs * (halfW + 0.02);
          gb.add(boxGeo(0.07, 0.78, diag + 0.06), L(hx, midY + 0.42, midZ, rx), 0x94a3b8);
          gb.add(boxGeo(0.1, 0.08, diag + 0.14), L(hx, midY + 0.86, midZ, rx), accentHex);
          gb.add(boxGeo(0.05, 0.05, diag - 0.3), L(f.lx + hs * (halfW - 0.16), midY + 0.12, midZ, rx), 0x38bdf8, 0.9);
        }
        for (const [tt, col] of [
          [0.02, 0xf59e0b],
          [0.98, 0xf59e0b],
        ] as const) {
          const y = f.yBottom + fRise * tt + 0.05;
          const z = f.zBottom + (f.zTop - f.zBottom) * tt;
          gb.add(boxGeo(f.w - 0.34, 0.04, 0.12), L(f.lx, y, z), col, 0.85);
        }
        if (Math.abs(f.yBottom - gy) < 0.25) {
          gb.add(boxGeo(f.w + 0.5, 0.12, 2.1), L(f.lx, gy + 0.06, f.zBottom + sgnZ * 0.95), 0xdbe2ea);
          gb.add(boxGeo(f.w + 0.2, 0.05, 0.3), L(f.lx, gy + 0.135, f.zBottom + sgnZ * 0.35), 0xf59e0b);
        }
      };

      // Helper to render one stair flight with solid carriage soffit, stringers, handrails, canopy & support posts
      const renderFlight = (f: ElevStairFlight, withTurnstile: boolean) => {
        const fRise = f.yTop - f.yBottom;
        const fLen = Math.abs(f.zBottom - f.zTop);
        const sgnZ = f.zBottom >= f.zTop ? 1 : -1;
        const stepThick = Math.max(0.24, (fRise / f.steps) * 1.35);
        const stepDz = fLen / f.steps + 0.04;
        for (let i = 0; i < f.steps; i++) {
          const t0 = i / f.steps;
          const t1 = (i + 1) / f.steps;
          const y = f.yBottom + fRise * t1;
          const z = f.zBottom + (f.zTop - f.zBottom) * (t0 + t1) * 0.5;
          gb.add(boxGeo(f.w, stepThick, stepDz), L(f.lx, y - stepThick / 2, z), 0x94a3b8);
        }
        const stairRx = sgnZ * Math.atan2(fRise, fLen);
        const stairDiag = Math.hypot(fLen, fRise);
        const midZ = (f.zBottom + f.zTop) * 0.5;
        const midY = (f.yBottom + f.yTop) * 0.5;
        const halfW = f.w * 0.5;
        const yBottomC = f.yBottom + 2.8;
        const yTopC = f.yTop + 2.9;
        const dy = yTopC - yBottomC;
        const canopyRx = sgnZ * Math.atan2(dy, fLen);
        const canopyLen = Math.hypot(fLen, dy) + 0.35;
        const canopyY = (yBottomC + yTopC) * 0.5;

        // solid sloped carriage soffit + side stringer beams + handrails
        gb.add(boxGeo(f.w - 0.06, 0.24, stairDiag + 0.12), L(f.lx, midY - 0.24, midZ, stairRx), 0xcbd5e1);
        for (const hs of [-1, 1]) {
          const hx = f.lx + hs * (halfW + 0.05);
          gb.add(boxGeo(0.11, 0.34, stairDiag + 0.16), L(hx, midY - 0.06, midZ, stairRx), 0x475569);
          gb.add(boxGeo(0.08, 0.08, stairDiag + 0.12), L(hx, midY + 0.92, midZ, stairRx), 0x334155);
          gb.add(boxGeo(0.1, 0.04, stairDiag + 0.12), L(hx, midY + 0.97, midZ, stairRx), accentHex);
          const postCount = 5;
          for (let p = 0; p < postCount; p++) {
            const t = p / (postCount - 1);
            const pz = f.zBottom + (f.zTop - f.zBottom) * t;
            const pyBase = f.yBottom + fRise * t;
            const pyRoof = yBottomC + dy * t - 0.07;
            const postH = Math.max(1.4, pyRoof - pyBase);
            gb.add(boxGeo(0.08, postH, 0.08), L(hx, pyBase + postH * 0.5, pz), 0x334155);
          }
        }
        // Canopy + accent ridge + underside light
        gb.add(boxGeo(f.w + 0.44, 0.15, canopyLen), L(f.lx, canopyY, midZ, canopyRx), 0xf1f5f9);
        gb.add(boxGeo(0.24, 0.06, canopyLen), L(f.lx, canopyY + 0.095, midZ, canopyRx), accentHex);
        gb.add(boxGeo(0.22, 0.04, Math.max(2, canopyLen - 1.2)), L(f.lx, canopyY - 0.095, midZ, canopyRx), 0xfff4cf, 0.85);

        // Ground landing apron & turnstile/portal header when touching ground
        if (Math.abs(f.yBottom - gy) < 0.25) {
          gb.add(boxGeo(f.w + 0.7, 0.12, 2.2), L(f.lx, gy + 0.06, f.zBottom + sgnZ * 0.95), 0xdbe2ea);
          gb.add(boxGeo(f.w + 0.32, 0.16, 0.18), L(f.lx, gy + 2.75, f.zBottom + sgnZ * 0.08), accentHex);
        }
        if (withTurnstile) {
          const zB = f.zBottom;
          for (const lane of [-0.3, 0, 0.3]) {
            const gx = f.lx + lane * f.w;
            gb.add(boxGeo(0.2, 0.94, 0.72), L(gx, gy + 0.47, zB), 0xcbd5e1);
            gb.add(boxGeo(0.14, 0.04, 0.2), L(gx, gy + 0.97, zB + endDir * 0.18), 0x22c55e, 1.25);
            gb.add(boxGeo(0.14, 0.04, 0.2), L(gx, gy + 0.97, zB - endDir * 0.18), 0x38bdf8, 1.25);
          }
          for (const gx of [f.lx - halfW, f.lx + halfW]) {
            gb.add(boxGeo(0.08, 2.35, 0.08), L(gx, gy + 1.18, zB), 0x334155);
          }
          gb.add(boxGeo(f.w + 0.1, 0.16, 0.18), L(f.lx, gy + 2.42, zB), 0x15803d);
          const railMidZ = zB - endDir * 1.1;
          for (const gx of [f.lx - halfW - 0.06, f.lx + halfW + 0.06]) {
            gb.add(boxGeo(0.08, 1.1, 2.2), L(gx, gy + 0.55, railMidZ), 0x475569);
            gb.add(boxGeo(0.1, 0.07, 2.22), L(gx, gy + 1.12, railMidZ), accentHex);
            pushFenceBox(stop.lineId as FenceLineId, 'elevated', stop, s * gx, railMidZ, 0.08, 1.1, gy + 1.35);
          }
          infraFareBarriers.push({
            lineId: stop.lineId as 'mrt' | 'lrt' | 'm2',
            activeWhen: 'elevated',
            stop,
            lz: ELEV_STATION.centerLz + zB,
            minLx: f.lx - halfW,
            maxLx: f.lx + halfW,
            outDir: endDir,
            cos: Math.cos(yaw),
            sin: Math.sin(yaw),
            maxY: gy + 1.35,
          });
        }
      };

      // Render every flat landing with canopy, columns, and safety guardrails
      for (const ld of landings) {
        gb.add(boxGeo(ld.w, 0.26, ld.l), L(ld.lx, ld.y - 0.13, ld.lz), 0xc7cdd5);
        gb.add(boxGeo(ld.w + 0.4, 0.18, ld.l + 0.4), L(ld.lx, ld.y + 3.05, ld.lz), 0xf1f5f9);
        gb.add(boxGeo(ld.w + 0.2, 0.07, ld.l + 0.2), L(ld.lx, ld.y + 3.17, ld.lz), accentHex);
        // Edge columns frame the landing without piercing stair flights
        const lpH = Math.max(0.5, ld.y - gy - 0.26);
        for (const cx of [-ld.w * 0.5 + 0.06, ld.w * 0.5 - 0.06]) {
          gb.add(boxGeo(0.28, lpH, 0.28), L(ld.lx + cx, gy + lpH * 0.5, ld.lz), 0x94a3b8);
          gb.add(boxGeo(0.12, 3.05, 0.12), L(ld.lx + cx, ld.y + 1.525, ld.lz), 0x334155);
        }
        for (const side of useEndStair ? [-1, 1] : [-1]) {
          const rx = ld.lx + side * s * (ld.w * 0.5 - 0.04);
          gb.add(boxGeo(0.08, 1.05, ld.l), L(rx, ld.y + 0.525, ld.lz), 0x475569);
          gb.add(boxGeo(0.1, 0.07, ld.l + 0.04), L(rx, ld.y + 1.07, ld.lz), accentHex);
        }
      }

      // Render all flights; the ground-touching stair flight carries elevated fare gates
      for (let i = 0; i < flights.length; i++) {
        const f = flights[i];
        if (f.escalator) {
          renderEscalatorFlight(f);
          continue;
        }
        const isGroundFlight = i === flights.length - 1 && Math.abs(f.yBottom - gy) < 0.25;
        renderFlight(f, useEndStair && isGroundFlight);
      }

      // Open-frame glass lift tower with landing pad at ground and platform levels
      if (rise > 4.0) {
        const { towerLx, towerLz, padLx, padLz, padW, padL } = lift;
        const liftH = platformTop + 3.1 - gy;
        gb.add(boxGeo(2.55, 0.16, 2.55), L(towerLx, gy + 0.02, towerLz), 0x94a3b8);
        gb.add(boxGeo(padW, 0.16, padL), L(padLx, platformTop - 0.08, padLz), 0xdbe2ea);
        gb.add(boxGeo(padW - 0.28, 0.04, padL - 0.28), L(padLx, platformTop + 0.025, padLz), accentHex);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            gb.add(boxGeo(0.16, liftH, 0.16), L(towerLx + sx * 0.98, gy + liftH * 0.5, towerLz + sz * 0.98), 0x334155);
          }
        }
        // back panel + glass-like side panels framing the open cab
        gb.add(boxGeo(1.84, liftH - 0.5, 0.1), L(towerLx, gy + liftH * 0.5, towerLz - 0.95), 0x93c5fd, 0.25);
        gb.add(boxGeo(0.1, liftH - 0.5, 1.84), L(towerLx - 0.95, gy + liftH * 0.5, towerLz), 0x93c5fd, 0.25);
        // glowing guides on two open faces
        gb.add(boxGeo(0.06, liftH - 1.1, 0.12), L(towerLx + 0.98, gy + liftH * 0.5, towerLz), 0x38bdf8, 0.95);
        gb.add(boxGeo(0.12, liftH - 1.1, 0.06), L(towerLx, gy + liftH * 0.5, towerLz + 0.98), 0x38bdf8, 0.95);
        // roof cap + beacon + interior cab light
        gb.add(boxGeo(2.35, 0.24, 2.35), L(towerLx, platformTop + 2.92, towerLz), 0xf1f5f9);
        gb.add(boxGeo(2.44, 0.12, 2.44), L(towerLx, platformTop + 3.1, towerLz), accentHex);
        gb.add(boxGeo(0.12, 0.42, 0.12), L(towerLx, platformTop + 3.38, towerLz), 0x334155);
        gb.add(boxGeo(0.22, 0.22, 0.22), L(towerLx, platformTop + 3.68, towerLz), 0xef4444, 1.1);
        gb.add(boxGeo(1.1, 0.05, 1.1), L(towerLx, platformTop + 2.76, towerLz), 0xfff4cf, 0.95);
        // call-button pedestal at the ground pad and top pad
        gb.add(boxGeo(0.12, 1.05, 0.12), L(padLx + s * 0.72, gy + 0.525, padLz), 0x334155);
        gb.add(boxGeo(0.18, 0.2, 0.1), L(padLx + s * 0.72, gy + 1.12, padLz), 0x38bdf8, 1.15);
      }
    };

    const buildViaduct = (axis: 'z' | 'x', deckY: number, accentHex: number, stops: readonly StopInfo[], railY: number) => {
      const gb = new SpatialBuilder(90);
      const conc = 0xcbd5e1;
      const pierCol = 0x94a3b8;
      if (axis === 'z') {
        // M1 double-track viaduct deck (7.2 m wide)
        gb.add(boxGeo(7.2, 0.72, 740), trs(0, deckY - 0.36, 0), conc);
        gb.add(boxGeo(0.24, 0.78, 740), trs(-3.55, deckY + 0.36, 0), accentHex);
        gb.add(boxGeo(0.24, 0.78, 740), trs(3.55, deckY + 0.36, 0), accentHex);
        for (let z = -345; z <= 345; z += 30) {
          if (ROADS.some((r) => Math.abs(z - r) < 11)) continue;
          gb.add(boxGeo(1.25, deckY - 0.5, 1.25), trs(0, (deckY - 0.5) / 2, z), pierCol);
          gb.add(boxGeo(7.0, 0.55, 1.35), trs(0, deckY - 0.78, z), pierCol);
        }
        // Widened 4-track station decks (22.8 m wide) + wide twin-column portal bents
        for (const zc of mrt4Centers) {
          const [z0, z1] = clampZone(zc, Z4 + 2, 362);
          const mid = (z0 + z1) * 0.5;
          const len = z1 - z0;
          gb.add(boxGeo(22.8, 0.72, len), trs(0, deckY - 0.36, mid), conc);
          for (const sgn of [-1, 1]) {
            gb.add(boxGeo(0.24, 0.78, len), trs(sgn * 11.35, deckY + 0.36, mid), accentHex);
            gb.add(boxGeo(1.0, deckY - 0.5, 1.15), trs(sgn * 8.2, (deckY - 0.5) / 2, mid), pierCol);
          }
          gb.add(boxGeo(22.2, 0.6, 1.35), trs(0, deckY - 0.8, mid), pierCol);
        }
        addAxisMultiTrack(gb, 'z', railY, 0xe2e8f0, true);
      } else {
        // L1 double-track viaduct deck (6.8 m wide) at top grade
        gb.add(boxGeo(740, 0.72, 6.8), trs(0, deckY - 0.36, 0), conc);
        gb.add(boxGeo(740, 0.78, 0.24), trs(0, deckY + 0.36, -3.35), accentHex);
        gb.add(boxGeo(740, 0.78, 0.24), trs(0, deckY + 0.36, 3.35), accentHex);
        for (let x = -345; x <= 345; x += 30) {
          if (ROADS.some((r) => Math.abs(x - r) < 11)) continue;
          gb.add(boxGeo(1.25, deckY - 0.5, 1.25), trs(x, (deckY - 0.5) / 2, 0), pierCol);
          gb.add(boxGeo(1.35, 0.55, 6.6), trs(x, deckY - 0.78, 0), pierCol);
        }
        // Widened 4-track L1 station decks (22.2 m wide)
        const l1CarH = lines.find((l) => l.id === 'lrt')?.carH ?? 3.3;
        const wireY = catenaryWireY(l1CarH, railY);
        for (const xc of lrt4Centers) {
          const len = (Z4 + 2) * 2;
          gb.add(boxGeo(len, 0.72, 22.2), trs(xc, deckY - 0.36, 0), conc);
          for (const sgn of [-1, 1]) {
            gb.add(boxGeo(len, 0.78, 0.24), trs(xc, deckY + 0.36, sgn * 11.05), accentHex);
            gb.add(boxGeo(1.15, deckY - 0.5, 1.0), trs(xc, (deckY - 0.5) / 2, sgn * 8.0), pierCol);
            // outer express contact wire + wide gantry mast
            gb.add(boxGeo(Z4 * 2 + 18, 0.04, 0.04), trs(xc, wireY, sgn * outLrt), 0x334155);
          }
          gb.add(boxGeo(1.35, 0.6, 21.8), trs(xc, deckY - 0.8, 0), pierCol);
          for (const mx of [xc - Z4 + 2, xc + Z4 - 2]) {
            for (const sz of [-10.85, 10.85]) gb.add(boxGeo(0.2, 5.2, 0.2), trs(mx, deckY + 2.6, sz), 0x475569);
            gb.add(boxGeo(0.18, 0.16, 22.0), trs(mx, deckY + 5.13, 0), 0x64748b);
          }
        }
        addAxisMultiTrack(gb, 'x', railY, 0xe2e8f0, false);
        // Elevated L1 double-track overhead catenary: twin contact wires
        for (const sz of [-spLrt, spLrt]) gb.add(boxGeo(720, 0.04, 0.04), trs(0, wireY, sz), 0x334155);
        for (let x = -333; x <= 333; x += 44) {
          if (ROADS.some((r) => Math.abs(x - r) < 12)) continue;
          if (Math.abs(Math.abs(x) - 180) < 16 || Math.abs(Math.abs(x) - 300) < 12 || Math.abs(x) < 30) continue;
          for (const sz of [-3.25, 3.25]) gb.add(boxGeo(0.16, 5.2, 0.16), trs(x, deckY + 2.6, sz), 0x475569);
          gb.add(boxGeo(0.16, 0.14, 6.7), trs(x, deckY + 5.13, 0), 0x64748b);
          const dropLen = deckY + 5.13 - wireY;
          for (const wz of [-spLrt, spLrt]) gb.add(cylGeo(0.04, 0.04, dropLen, 6), trs(x, wireY + dropLen / 2, wz), 0x94a3b8);
        }
      }
      for (const stop of stops) {
        addElevatedStation(gb, stop, accentHex, railY + RIDE_FLOOR_Y, stationHasFourTracks(stop));
      }
      return spatialSolid(gb, 0xffffff, { castShadow: false, visible: false });
    };

    const buildSubwayGalleries = (axis: 'z' | 'x', accentHex: number) => {
      const gb = new SpatialBuilder(90);
      const l1GalleryWireY = catenaryWireY(lines.find((l) => l.id === 'lrt')?.carH ?? 3.3, atGradeRailTopY('lrt'));
      const segs = axis === 'z' ? MRT_GALLERY_SEGMENTS : LRT_GALLERY_SEGMENTS;
      const wallOff = axis === 'z' ? 3.95 : 3.75;
      const roofW = wallOff * 2 + 0.45;
      for (const [a, b] of segs) {
        const mid = (a + b) * 0.5;
        const len = b - a;
        if (axis === 'z') {
          gb.add(boxGeo(0.45, 4.55, len), trs(-wallOff, 2.275, mid), 0x334155);
          gb.add(boxGeo(0.45, 4.55, len), trs(wallOff, 2.275, mid), 0x334155);
          gb.add(boxGeo(roofW, 0.45, len), trs(0, 4.7, mid), 0x475569);
          gb.add(boxGeo(roofW - 2.2, 0.14, Math.max(4, len - 2)), trs(0, 4.97, mid), 0x4d7c43);
          gb.add(boxGeo(roofW + 0.15, 0.55, 1.1), trs(0, 4.75, a), accentHex);
          gb.add(boxGeo(roofW + 0.15, 0.55, 1.1), trs(0, 4.75, b), accentHex);
        } else {
          gb.add(boxGeo(len, 4.55, 0.45), trs(mid, 2.275, -wallOff), 0x334155);
          gb.add(boxGeo(len, 4.55, 0.45), trs(mid, 2.275, wallOff), 0x334155);
          gb.add(boxGeo(len, 0.45, roofW), trs(mid, 4.7, 0), 0x475569);
          gb.add(boxGeo(Math.max(4, len - 2), 0.14, roofW - 2.2), trs(mid, 4.97, 0), 0x4d7c43);
          gb.add(boxGeo(1.1, 0.55, roofW + 0.15), trs(a, 4.75, 0), accentHex);
          gb.add(boxGeo(1.1, 0.55, roofW + 0.15), trs(b, 4.75, 0), accentHex);
          for (const wz of [-spLrt, spLrt]) gb.add(boxGeo(len, 0.04, 0.04), trs(mid, l1GalleryWireY, wz), 0x334155);
        }
      }
      const m = solid(gfx, gb.build(), 0xffffff, { castShadow: false });
      m.visible = false;
      scene.addChild(m);
      return m;
    };

    const buildRingElevated = (line: LineDef, accentHex: number, deckY: number, railY: number) => {
      const gb = new SpatialBuilder(90);
      const conc = 0xcbd5e1;
      const pierCol = 0x94a3b8;
      // Double-track loop deck (8.2 m wide, centered at offset -1.8) following filleted loop curves
      addPathBar(gb, line.poly, deckY - 0.36, conc, -spM2 * 0.5, 8.2, 0.72, 3, 0.6);
      addPathBar(gb, line.poly, deckY + 0.36, accentHex, 2.25, 0.24, 0.78, 3, 0.5);
      addPathBar(gb, line.poly, deckY + 0.36, accentHex, -spM2 - 2.25, 0.24, 0.78, 3, 0.5);
      // 4-track widened viaduct slabs & secondary inner canopy platforms at M2 hubs
      for (const st of line.stops) {
        if (!stationHasFourTracks(st)) continue;
        const { tx, tz } = { tx: st.tangentX, tz: st.tangentZ };
        const nx = tz;
        const nz = -tx;
        const cx = st.px - tx * 4.2;
        const cz = st.pz - tz * 4.2;
        const yaw = Math.atan2(tx, tz);
        const len = 24;
        gb.add(boxGeo(15.6, 0.72, len), trs(cx - nx * 5.4, deckY - 0.36, cz - nz * 5.4, yaw), conc);
        gb.add(boxGeo(0.24, 0.78, len), trs(cx - nx * 13.1, deckY + 0.36, cz - nz * 13.1, yaw), accentHex);
        // secondary inner platform at offset -14.1m
        const pTop = railY + RIDE_FLOOR_Y;
        const px = cx - nx * 14.1;
        const pz = cz - nz * 14.1;
        gb.add(boxGeo(2.6, 0.32, 12.8), trs(px, pTop - 0.16, pz, yaw), 0xc7cdd5);
        gb.add(boxGeo(0.32, 0.05, 12.6), trs(px + nx * 1.05, pTop + 0.025, pz + nz * 1.05, yaw), accentHex);
        gb.add(boxGeo(3.1, 0.22, 13.0), trs(px, pTop + 3.05, pz, yaw), 0xf1f5f9);
        gb.add(boxGeo(2.7, 0.07, 12.6), trs(px, pTop + 3.2, pz, yaw), accentHex);
        for (const along of [-5.2, 0, 5.2]) {
          gb.add(boxGeo(0.16, 2.95, 0.16), trs(px + tx * along - nx * 0.9, pTop + 1.5, pz + tz * along - nz * 0.9, yaw), 0x334155);
        }
        gb.add(boxGeo(1.0, deckY - 0.5, 1.0), trs(cx - nx * 9.5, (deckY - 0.5) / 2, cz - nz * 9.5, yaw), pierCol);
      }
      addRingMultiTrack(gb, line, railY, 0xe2e8f0, true);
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
        const mx = p.x - p.tz * (spM2 * 0.5);
        const mz = p.z + p.tx * (spM2 * 0.5);
        gb.add(boxGeo(1.25, deckY - 0.5, 1.25), trs(mx, (deckY - 0.5) / 2, mz, yaw), pierCol);
        gb.add(boxGeo(8.0, 0.55, 1.35), trs(mx, deckY - 0.78, mz, yaw), pierCol);
      }
      for (const stop of line.stops) addElevatedStation(gb, stop, accentHex, railY + RIDE_FLOOR_Y, false);
      return spatialSolid(gb, 0xffffff, { castShadow: false, visible: false });
    };

    const buildRingUnderground = (line: LineDef, accentHex: number) => {
      const gb = new SpatialBuilder(90);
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
        // Double-track tunnel spanning offset -6.25 .. +2.65
        gb.add(boxGeo(0.45, 4.55, wallLen), M(-6.25, 2.275, 0), 0x334155);
        gb.add(boxGeo(0.45, 4.55, wallLen), M(2.65, 2.275, 0), 0x334155);
        gb.add(boxGeo(0.5, 0.26, wallLen), M(-6.25, 4.47, 0), accentHex);
        gb.add(boxGeo(0.5, 0.26, wallLen), M(2.65, 4.47, 0), accentHex);
        gb.add(boxGeo(9.35, 0.45, wallLen), M(-1.8, 4.7, 0), 0x475569);
        gb.add(boxGeo(7.0, 0.14, len + 0.1), M(-1.8, 4.97, 0), 0x4d7c43);
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        for (const side of [-6.25, 2.65]) {
          const wc = new Mat4().copy(base).multiply(trs(side, 0, 0));
          ringWallColliders.push({ cx: wc[12], cz: wc[14], hw: 0.225, hd: wallLen / 2, cos, sin });
        }
      }
      return spatialSolid(gb, 0xffffff, { castShadow: false, visible: false });
    };

    const buildAtGradeStations = (stops: readonly StopInfo[], accentHex: number) => {
      const gb = new SpatialBuilder(90);
      const M = METRO_CONCOURSE;
      for (const stop of stops) {
        const { yaw, sideSign: s } = stopFrame(stop);
        const c = stopLocal(stop, 0, ELEV_STATION.centerLz);
        const gy = getGroundY(world, stop.x, stop.z);
        const base = trs(c.x, gy, c.z, yaw);
        const L = (lx: number, y: number, lz: number) => new Mat4().copy(base).multiply(trs(lx, y, lz));
        const padLx = -s * 0.65;
        const is4 = stationHasFourTracks(stop);
        gb.add(boxGeo(3.2, 0.06, 12.92), L(padLx, 0.03, 0), 0x9aa3ad);
        gb.add(boxGeo(3.05, 0.12, 12.8), L(padLx, 0.06, 0), 0xc7cdd5);
        gb.add(boxGeo(0.34, 0.05, 12.6), L(padLx + s * 1.25, 0.135, 0), accentHex);
        gb.add(boxGeo(0.12, 0.03, 11.9), L(padLx + s * 0.85, 0.135, 0), 0xf8fafc);
        if (is4) {
          gb.add(boxGeo(0.34, 0.05, 12.6), L(padLx - s * 1.25, 0.135, 0), accentHex);
          gb.add(boxGeo(0.12, 0.03, 11.9), L(padLx - s * 0.85, 0.135, 0), 0xf8fafc);
        }
        // Full trackside PSD & perimeter enclosure on Peron 1 so neither trackside nor ends can be entered without Tap-In
        const lineId = stop.lineId as FenceLineId;
        const uLeft = -2.1;
        const uRight = 0.8;
        const edges: [number, number, number, number, number][] = [
          [uRight, -6.32, uRight, 6.32, 1.22], // Track 1 PSD
          [uLeft, -6.32, uRight, -6.32, 1.26], // north end
        ];
        if (is4 && lineId !== 'm2') {
          edges.push([uLeft, -6.32, uLeft, 6.32, 1.22], [uLeft, 6.32, uRight, 6.32, 1.26]);
        } else {
          const outHouse = Math.abs(streetHouseLx(stop));
          const concEastWorldU = -outHouse + (lineId === 'm2' ? 4.0 : M.outU1);
          edges.push([uLeft, -6.32, uLeft, 4.3, 1.26], [concEastWorldU, 6.32, uRight, 6.32, 1.26]);
        }
        for (const [u0, z0, u1, z1, topY] of edges) {
          addSolidSafetyFence(gb, L, s, u0, z0, u1, z1, accentHex, topY);
          pushFenceSeg(lineId, 'at-grade', stop, u0, z0, u1, z1);
        }
      }
      return spatialSolid(gb, 0xffffff, { castShadow: false, visible: false });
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

    // Opposite Peron 2 + walkable JPO skybridges for at-grade M1/L1/M2 stations,
    // covered under-viaduct transfer walkways for elevated mode,
    // and illuminated underground underpass stair portals for underground mode.
    const buildRailTransfers = (
      lineId: 'mrt' | 'lrt' | 'm2',
      stops: readonly StopInfo[],
      accentHex: number,
      bridgeY: number,
    ) => {
      const sbGb = new SpatialBuilder(90);
      const trGb = new SpatialBuilder(90);
      const upGb = new SpatialBuilder(90);
      const M = METRO_CONCOURSE;
      const seen = new Set<string>();
      for (const stop of stops) {
        const key = `${stop.name}|${lineId === 'm2' ? 'loop' : stop.dir >= 0 ? 'p' : 'm'}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const { yaw, sideSign: s } = stopFrame(stop);
        const gy = getGroundY(world, stop.x, stop.z);
        const is4 = stationHasFourTracks(stop);
        const outHouse = Math.abs(streetHouseLx(stop));
        const p2U =
          lineId === 'm2'
            ? 3.2 + (is4 ? spM2 * 3 : spM2) + 3.2
            : is4
              ? 3.2 + (lineId === 'mrt' ? outMrt : outLrt) + 5.8
              : 3.2 + (lineId === 'mrt' ? spMrt * 2 : spLrt * 2) + 3.2;

        const trBase = trs(stopLocal(stop, 0, ELEV_STATION.centerLz).x, gy, stopLocal(stop, 0, ELEV_STATION.centerLz).z, yaw);
        const TL = (u: number, y: number, lz: number) => new Mat4().copy(trBase).multiply(trs(s * u, y, lz));
        const SL = (lx: number, y: number, lz: number) => new Mat4().copy(trBase).multiply(trs(lx, y, lz));

        const stairU1 = -outHouse - 4.2;
        const stairU2 = lineId === 'm2' ? p2U + 2.85 : p2U + 1.8;
        const stairU3 = (lineId === 'mrt' || lineId === 'lrt') && is4 ? -0.65 : undefined;
        const jpoDeckLz = -5.2;
        const jpoZTop = -3.85;
        const jpoZBot = 4.1;

        // 1) At-grade opposite Peron 2 pad (M2) + full walkable JPO Skybridge over all tracks + stair enclosures
        if (lineId === 'm2') {
          const p2Pos = stopLocal(stop, s * p2U, ELEV_STATION.centerLz);
          const pBase = trs(p2Pos.x, gy, p2Pos.z, yaw);
          const PL = (lx: number, y: number, lz: number) => new Mat4().copy(pBase).multiply(trs(lx, y, lz));
          sbGb.add(boxGeo(2.8, 0.12, 12.8), PL(0, 0.06, 0), 0xc7cdd5);
          sbGb.add(boxGeo(0.32, 0.05, 12.6), PL(-s * 1.15, 0.135, 0), accentHex);
          sbGb.add(boxGeo(3.2, 0.22, 13.0), PL(0, 3.22, 0), 0xf1f5f9);
          sbGb.add(boxGeo(2.8, 0.07, 12.6), PL(0, 3.36, 0), accentHex);
          for (const pz of [-5.2, 0, 5.2]) sbGb.add(boxGeo(0.16, 3.1, 0.16), PL(s * 1.0, 1.66, pz), 0x334155);
          // Paved connecting courtyard & full perimeter fences sealing M2 Peron 2 + JPO Stair 2
          sbGb.add(boxGeo(2.5, 0.12, 2.3), TL(p2U + 2.48, 0.06, 5.2), 0xd4dae2);
          const m2Peron2Edges: [number, number, number, number, number, number, number | undefined][] = [
            [p2U - 1.32, -6.32, p2U - 1.32, 6.32, accentHex, 1.22, undefined],
            [p2U - 1.32, -6.32, p2U + 1.32, -6.32, accentHex, 1.26, undefined],
            [p2U - 1.32, 6.32, p2U + 3.75, 6.32, accentHex, 1.26, undefined],
            [p2U + 3.75, 2.0, p2U + 3.75, 6.32, accentHex, 1.3, undefined],
            [p2U + 1.32, 2.0, p2U + 3.75, 2.0, 0x64748b, 0.96, gy + 1.1],
            [p2U + 1.32, -6.32, p2U + 1.32, 2.0, accentHex, 1.26, undefined],
          ];
          for (const [u0, z0, u1, z1, col, topY, maxY] of m2Peron2Edges) {
            addSolidSafetyFence(sbGb, SL, s, u0, z0, u1, z1, col, topY);
            pushFenceSeg('m2', 'at-grade', stop, u0, z0, u1, z1, maxY);
          }
          // Peron 2 sign for M2
          extraSigns.push({
            lineId: 'm2',
            kind: 'sb',
            spec: {
              text: is4 ? 'PERON 2 · JALUR 4' : 'PERON 2 · JALUR 2',
              bg: '#7c3aed',
              w: 2.1,
              h: 0.42,
              x: p2Pos.x,
              y: gy + 2.9,
              z: p2Pos.z,
              rotY: yaw + Math.PI,
            },
          });
        } else {
          // M1 / L1 opposite street stairU2: Exit-Only one-way gate + side/under-stair enclosure preventing opposite-street entry
          addSolidSafetyFence(sbGb, SL, s, stairU2 - 0.86, 2.0, stairU2 - 0.86, jpoZBot, 0x64748b, 1.15);
          addSolidSafetyFence(sbGb, SL, s, stairU2 + 0.86, 2.0, stairU2 + 0.86, jpoZBot, 0x64748b, 1.15);
          addSolidSafetyFence(sbGb, SL, s, stairU2 - 0.86, 2.0, stairU2 + 0.86, 2.0, 0x64748b, 0.96);
          pushFenceSeg(lineId, 'at-grade', stop, stairU2 - 0.86, 2.0, stairU2 - 0.86, jpoZBot, gy + 1.1);
          pushFenceSeg(lineId, 'at-grade', stop, stairU2 + 0.86, 2.0, stairU2 + 0.86, jpoZBot, gy + 1.1);
          pushFenceSeg(lineId, 'at-grade', stop, stairU2 - 0.86, 2.0, stairU2 + 0.86, 2.0, gy + 1.1);
          for (const sd of [-0.62, 0.62]) {
            sbGb.add(boxGeo(0.2, 0.92, 0.7), TL(stairU2 + sd, gy + 0.46, jpoZBot), 0xcbd5e1);
            sbGb.add(boxGeo(0.14, 0.04, 0.2), TL(stairU2 + sd, gy + 0.95, jpoZBot - 0.18), 0x38bdf8, 1.25);
            sbGb.add(boxGeo(0.14, 0.04, 0.2), TL(stairU2 + sd, gy + 0.95, jpoZBot + 0.18), 0xef4444, 1.25);
            sbGb.add(boxGeo(0.08, 2.35, 0.08), TL(stairU2 + sd * 1.2, gy + 1.18, jpoZBot), 0x334155);
          }
          sbGb.add(boxGeo(1.72, 0.16, 0.16), TL(stairU2, gy + 2.42, jpoZBot), 0x1d4ed8);
          infraFareBarriers.push({
            lineId,
            activeWhen: 'at-grade',
            stop,
            lz: ELEV_STATION.centerLz + jpoZBot,
            minLx: Math.min(s * (stairU2 - 0.85), s * (stairU2 + 0.85)),
            maxLx: Math.max(s * (stairU2 - 0.85), s * (stairU2 + 0.85)),
            outDir: 1,
            cos: Math.cos(yaw),
            sin: Math.sin(yaw),
            maxY: gy + 1.35,
          });
        }

        // Concourse side Stair 1 under-stair & side enclosure (at-grade)
        addSolidSafetyFence(sbGb, SL, s, stairU1 - 0.84, 2.0, stairU1 - 0.84, 4.3, 0x64748b, 1.15);
        addSolidSafetyFence(sbGb, SL, s, stairU1 + 0.84, 2.0, stairU1 + 0.84, 4.3, 0x64748b, 1.15);
        addSolidSafetyFence(sbGb, SL, s, stairU1 - 0.84, 2.0, stairU1 + 0.84, 2.0, 0x64748b, 0.96);
        pushFenceSeg(lineId, 'at-grade', stop, stairU1 - 0.84, 2.0, stairU1 - 0.84, 4.3, gy + 1.1);
        pushFenceSeg(lineId, 'at-grade', stop, stairU1 + 0.84, 2.0, stairU1 + 0.84, 4.3, gy + 1.1);
        pushFenceSeg(lineId, 'at-grade', stop, stairU1 - 0.84, 2.0, stairU1 + 0.84, 2.0, gy + 1.1);
        if (stairU3 !== undefined) {
          addSolidSafetyFence(sbGb, SL, s, stairU3 - 0.78, 1.4, stairU3 + 0.78, 1.4, 0x64748b, 0.96);
          pushFenceSeg(lineId, 'at-grade', stop, stairU3 - 0.78, 1.4, stairU3 + 0.78, 1.4, gy + 1.1);
        }

        addSkybridge(
          sbGb,
          lineId,
          stop,
          accentHex,
          bridgeY,
          stairU1 - 1.1,
          stairU2 + 1.1,
          stairU1,
          stairU2,
          jpoDeckLz,
          jpoZTop,
          jpoZBot,
          1.45,
          24,
          'JPO · PERON 1 ↔ 2',
          stairU3,
        );

        // Seal concourse JPO opening & dynamic ground-shelter edges when NOT at-grade (elevated / underground)
        const concU1 = lineId === 'm2' ? 4.0 : M.outU1;
        const backEndHouseU = is4 && lineId !== 'm2' ? concU1 : lineId === 'm2' ? 3.2 : lineId === 'mrt' ? 1.4 : 1.5;
        const nonAtGradeEdges: [number, number, number, number, number | undefined][] = [
          [-outHouse - 5.05, 4.3, -outHouse - 3.35, 4.3, undefined], // close unused JPO stairU1 mouth
        ];
        if (!is4 || lineId === 'm2') {
          nonAtGradeEdges.push(
            [-outHouse + concU1, 4.3, -outHouse + concU1, M.gateZ, undefined],
            [-outHouse + backEndHouseU, 4.3, -outHouse + concU1, 4.3, gy + 1.1],
          );
        }
        if (!is4 && lineId !== 'm2') {
          nonAtGradeEdges.push([-outHouse + 1.36, -6.32, -outHouse + 1.36, 4.3, gy + 1.1]);
        }
        for (const [u0, z0, u1, z1, maxY] of nonAtGradeEdges) {
          addSolidSafetyFence(trGb, SL, s, u0, z0, u1, z1, accentHex, 1.28);
          addSolidSafetyFence(upGb, SL, s, u0, z0, u1, z1, accentHex, 1.28);
          pushFenceSeg(lineId, 'non-at-grade', stop, u0, z0, u1, z1, maxY);
        }

        // 2) Elevated transfer walkway connecting both sides underneath the viaduct
        const tSpan = Math.abs(p2U + 1.5 - (-outHouse - 1.5));
        const tMid = (p2U - outHouse) * 0.5;
        trGb.add(boxGeo(tSpan, 0.1, 2.8), TL(tMid, 0.05, 6.4), 0xdbe2ea);
        trGb.add(boxGeo(tSpan - 0.4, 0.025, 0.35), TL(tMid, 0.11, 6.4), 0xfbbf24);
        trGb.add(boxGeo(tSpan, 0.08, 0.12), TL(tMid, 2.65, 5.05), accentHex);
        trGb.add(boxGeo(tSpan, 0.08, 0.12), TL(tMid, 2.65, 7.75), accentHex);
        for (const eu of [-outHouse - 1.2, p2U + 1.2]) {
          for (const ez of [5.05, 7.75]) trGb.add(boxGeo(0.14, 2.65, 0.14), TL(eu, 1.32, ez), 0x334155);
          trGb.add(boxGeo(0.18, 0.42, 2.85), TL(eu, 2.86, 6.4), accentHex);
        }

        // 3) Underground cross-platform underpass portal hood (Terowongan Peron) beside the paid concourse
        for (const pu of [-outHouse - 4.2, lineId === 'm2' ? p2U + 2.85 : p2U + 1.9]) {
          upGb.add(boxGeo(2.3, 0.16, 4.8), TL(pu, 0.08, 4.6), 0x94a3b8);
          // parapet walls framing descending stair well
          for (const sd of [-1, 1]) {
            upGb.add(boxGeo(0.16, 1.15, 4.6), TL(pu + sd * 1.08, 0.65, 4.6), 0x475569);
          }
          upGb.add(boxGeo(2.32, 1.15, 0.16), TL(pu, 0.65, 2.3), 0x475569);
          // glowing interior tunnel steps descending below ground illusion
          for (let st = 0; st < 5; st++) {
            upGb.add(boxGeo(1.9, 0.12, 0.72), TL(pu, 0.09 - st * 0.12, 6.1 - st * 0.72), st % 2 ? 0x334155 : 0x1e293b);
          }
          // glass-topped arched entrance hood + warm interior ceiling light
          upGb.add(boxGeo(2.45, 0.22, 4.9), TL(pu, 2.72, 4.6), 0xf1f5f9);
          upGb.add(boxGeo(2.49, 0.09, 4.94), TL(pu, 2.86, 4.6), accentHex);
          upGb.add(boxGeo(0.5, 0.05, 3.6), TL(pu, 2.59, 4.6), 0xfde68a, 1.15);
          for (const sd of [-1, 1]) {
            upGb.add(boxGeo(0.12, 1.55, 0.12), TL(pu + sd * 1.08, 1.9, 6.9), 0x334155);
            upGb.add(boxGeo(0.12, 1.55, 0.12), TL(pu + sd * 1.08, 1.9, 2.3), 0x334155);
          }
          const hp = stopLocal(stop, s * pu, ELEV_STATION.centerLz + 7.1);
          extraSigns.push({
            lineId,
            kind: 'up',
            spec: {
              text: 'TEROWONGAN PERON',
              bg: '#0f172a',
              fg: '#fde68a',
              w: 2.15,
              h: 0.4,
              x: hp.x,
              y: gy + 2.75,
              z: hp.z,
              rotY: yaw,
            },
          });
        }
      }
      const mk = (gb: SpatialBuilder, shadow: boolean) =>
        spatialSolid(gb, 0xffffff, { castShadow: shadow, visible: false });
      return { sb: mk(sbGb, true), tr: mk(trGb, false), up: mk(upGb, true) };
    };

    if (co.due()) await co.wait();
    mrtAtGradeMesh = buildAtGradeStations(railCanopyStops('mrt'), 0x2563eb);
    if (co.due()) await co.wait();
    lrtAtGradeMesh = buildAtGradeStations(railCanopyStops('lrt'), 0x0d9488);
    if (co.due()) await co.wait();
    m2AtGradeMesh = ringLine ? buildAtGradeStations(railCanopyStops('m2'), 0x7c3aed) : emptyRingMesh();

    const mrtTx = buildRailTransfers('mrt', railCanopyStops('mrt'), 0x2563eb, 4.95);
    mrtSkybridgeMesh = mrtTx.sb;
    mrtTransferMesh = mrtTx.tr;
    mrtUnderpassMesh = mrtTx.up;
    const lrtTx = buildRailTransfers('lrt', railCanopyStops('lrt'), 0x0d9488, 5.55);
    lrtSkybridgeMesh = lrtTx.sb;
    lrtTransferMesh = lrtTx.tr;
    lrtUnderpassMesh = lrtTx.up;
    const m2Tx = buildRailTransfers('m2', ringLine ? railCanopyStops('m2') : [], 0x7c3aed, 4.95);
    m2SkybridgeMesh = m2Tx.sb;
    m2TransferMesh = m2Tx.tr;
    m2UnderpassMesh = m2Tx.up;

    const railYByLine = { mrt: ELEVATED_RAIL_Y.mrt, lrt: ELEVATED_RAIL_Y.lrt, m2: ELEVATED_RAIL_Y.m2 } as const;
    for (const lineId of ['mrt', 'lrt', 'm2'] as const) {
      const line = lines.find((l) => l.id === lineId);
      if (!line) continue;
      const top = railYByLine[lineId] + RIDE_FLOOR_Y;
      for (const stop of line.stops) {
        const { yaw, sideSign } = stopFrame(stop);
        const c = stopLocal(stop, 0, ELEV_STATION.centerLz);
        const useEnd = (lineId === 'mrt' || lineId === 'lrt') && stationHasFourTracks(stop);
        const gy = getGroundY(world, stop.x, stop.z);
        const lay = computeElevStationLayout(stop, gy, top, useEnd);
        elevatedStations.push({
          lineId,
          cx: c.x,
          cz: c.z,
          cos: Math.cos(yaw),
          sin: Math.sin(yaw),
          sideSign,
          gy,
          top,
          pCenterLx: lay.pCenterLx,
          pCenterLz: lay.pCenterLz,
          pw: lay.pw,
          pl: lay.pl,
          stairMode: useEnd ? 'end' : 'side',
          endDir: lay.endDir,
          flights: lay.flights,
          landings: lay.landings,
          lift: lay.lift,
        });
      }
    }

    // Instanced railroad sleepers (ties), placed under EVERY parallel track across 2-track & 4-track zones
    if (co.due()) await co.wait();
    const buildTies = (items: { m: Mat4; color: number }[]) => {
      if (!items.length) return null;
      // sleepers sit flush on the ballast, so only their upward face is ever visible
      const tieGeo = planeXZ(2.75, 0.3);
      const tieData = makeInstanced(gl, tieGeo, items.length, true);
      items.forEach((t, i) => {
        tieData.setMatrix(i, t.m);
        tieData.setColor(i, t.color);
      });
      tieData.flush();
      const tieMesh = instancedMesh(gfx, tieData, gfx.litInst, false);
      setMatrixBounds(tieData.geometry, tieData.matrices, tieData.count, 1.5);
      tieMesh.frustumCulled = true;
      setLitMaterial(tieMesh, gfx.litInst, [1, 1, 1]);
      tieMesh.renderOrder = 3;
      scene.addChild(tieMesh);
      return tieMesh;
    };
    const nearX = (x: number, z: number) =>
      RAIL_CROSSINGS.some((c) => {
        const [szMin, szMax] = railCrossingSpan(c);
        if (c.roadAxis === 'ns') return Math.abs(x - c.x) < c.roadHalf + 0.8 && z >= c.z + szMin + 1.0 && z <= c.z + szMax - 1.0;
        return Math.abs(z - c.z) < c.roadHalf + 0.8 && x >= c.x + szMin + 1.0 && x <= c.x + szMax - 1.0;
      });
    const mrtTies: { m: Mat4; color: number }[] = [];
    const lrtTies: { m: Mat4; color: number }[] = [];
    const atTieY = atGradeRailTopY('mrt') - 0.04;
    for (let t = -362; t <= 362; t += 2.6) {
      if (Math.abs(t) > 10) {
        for (const sgn of [-1, 1]) {
          mrtTies.push({ m: trs(sgn * spMrt, atTieY, t, 0), color: 0x94a3b8 });
          lrtTies.push({ m: trs(t, atTieY, sgn * spLrt, Math.PI / 2), color: 0x94a3b8 });
        }
      }
    }
    for (const zc of mrt4Centers) {
      const [z0, z1] = clampZone(zc, Z4, 358);
      for (let t = z0; t <= z1; t += 2.8) {
        for (const sgn of [-1, 1]) mrtTies.push({ m: trs(sgn * outMrt, atTieY, t, 0), color: 0x94a3b8 });
      }
    }
    for (const xc of lrt4Centers) {
      for (let t = xc - Z4; t <= xc + Z4; t += 2.8) {
        for (const sgn of [-1, 1]) lrtTies.push({ m: trs(t, atTieY, sgn * outLrt, Math.PI / 2), color: 0x94a3b8 });
      }
    }
    mrtTiesMesh = buildTies(mrtTies)!;
    lrtTiesMesh = buildTies(lrtTies)!;
    const m2Ties: { m: Mat4; color: number }[] = [];
    if (ringLine) {
      const paths = [ringLine.poly, buildM2AltTrack(ringLine).path];
      for (const pth of paths) {
        for (let s = 0; s < pth.length; s += 2.8) {
          const p = pth.pointAt(s);
          m2Ties.push({ m: trs(p.x, atTieY, p.z, Math.atan2(p.tx, p.tz)), color: 0x94a3b8 });
        }
      }
    }
    m2TiesMesh = buildTies(m2Ties)!;
    const k1Ties: { m: Mat4; color: number }[] = [];
    if (k1LineForHubs && k1Alt) {
      for (const pth of [k1LineForHubs.poly, k1Alt.path]) {
        for (let s = 0; s < pth.length; s += 2.4) {
          const p = pth.pointAt(s);
          if (nearX(p.x, p.z)) continue;
          k1Ties.push({ m: trs(p.x, k1TopY - 0.04, p.z, Math.atan2(p.tx, p.tz)), color: 0x5c402c });
        }
      }
    }
    buildTies(k1Ties);
    if (co.due()) await co.wait();

    // Overhead catenary masts & contact wires: widened portals for 2-track mainlines & 4-track hubs
    const k1Cat = new SpatialBuilder(90);
    const k1WireY = catenaryWireY(k1LineForHubs?.carH ?? 3.85, k1TopY);
    const mastH = 5.4;
    const addWidePortal = (
      gb: GeoBuilder,
      px: number,
      pz: number,
      rotY: number,
      wireY: number,
      mastH: number,
      spanMin: number,
      spanMax: number,
      wireOffsets: readonly number[],
    ) => {
      const base = trs(px, 0, pz, rotY);
      const L = (x: number, y: number, z: number) => new Mat4().copy(base).multiply(trs(x, y, z));
      const mid = (spanMin + spanMax) * 0.5;
      const span = spanMax - spanMin;
      gb.add(boxGeo(0.22, mastH, 0.22), L(spanMin, mastH / 2, 0), 0x475569);
      gb.add(boxGeo(0.22, mastH, 0.22), L(spanMax, mastH / 2, 0), 0x475569);
      gb.add(boxGeo(span + 0.35, 0.16, 0.16), L(mid, mastH - 0.15, 0), 0x64748b);
      const dropLen = Math.max(0.1, mastH - 0.2 - wireY);
      for (const wo of wireOffsets) {
        gb.add(cylGeo(0.045, 0.045, dropLen, 6), L(wo, wireY + dropLen / 2, 0), 0x94a3b8);
      }
    };
    const inK1Hub = (axis: 'x' | 'z', fixed: number, u: number) =>
      k1HubZones.some((hz) => hz.axis === axis && hz.fixed === fixed && u >= hz.t0 - 4 && u <= hz.t1 + 4);
    for (let x = -390; x <= 590; x += 46) {
      if (!nearX(x, -415) && Math.abs(x - 523) > 32 && !inK1Hub('x', -415, x)) {
        addWidePortal(k1Cat, x, -415, Math.PI / 2, k1WireY, mastH, -2.35, spK1 + 2.35, [0, spK1]);
      }
      if (!nearX(x, 415) && Math.abs(x - 525) > 32 && !inK1Hub('x', 415, x)) {
        addWidePortal(k1Cat, x, 415, Math.PI / 2, k1WireY, mastH, -2.35, spK1 + 2.35, [0, spK1]);
      }
    }
    for (let z = -390; z <= 390; z += 46) {
      if (!nearX(-415, z) && !inK1Hub('z', -415, z)) {
        addWidePortal(k1Cat, -415, z, 0, k1WireY, mastH, -2.35, spK1 + 2.35, [0, spK1]);
      }
      if (!nearX(615, z) && !inK1Hub('z', 615, z)) {
        addWidePortal(k1Cat, 615, z, 0, k1WireY, mastH, -spK1 - 2.35, 2.35, [-spK1, 0]);
      }
    }
    // 4-track wide catenary gantries at K1 hub stations (Track 1, Track 2 & Track 4 contact drops)
    for (const hz of k1HubZones) {
      const spanMin = hz.dir > 0 ? -2.35 : -spK1 * 3 - 2.35;
      const spanMax = hz.dir > 0 ? spK1 * 3 + 2.35 : 2.35;
      const wires = [0, hz.dir * spK1, hz.dir * spK1 * 3];
      for (const u of [hz.u0 + 2, hz.u1 - 2]) {
        if (hz.axis === 'x') addWidePortal(k1Cat, u, hz.fixed, Math.PI / 2, k1WireY, mastH, spanMin, spanMax, wires.map((w) => -w));
        else addWidePortal(k1Cat, hz.fixed, u, 0, k1WireY, mastH, spanMin, spanMax, wires);
      }
    }
    // K1 contact wires traced along both running paths so pantographs stay under wire on curves & turnouts
    if (k1LineForHubs && k1Alt) {
      addPathBar(k1Cat, k1LineForHubs.poly, k1WireY, 0x334155, 0, 0.04, 0.04, 6, 0.4);
      addPathBar(k1Cat, k1Alt.path, k1WireY, 0x334155, 0, 0.04, 0.04, 6, 0.4);
    }
    spatialSolid(k1Cat, 0xffffff, { castShadow: false });

    const l1Cat = new SpatialBuilder(90);
    const l1WireY = catenaryWireY(lines.find((l) => l.id === 'lrt')?.carH ?? 3.3, atGradeRailTopY('lrt'));
    for (let x = -345; x <= 345; x += 44) {
      if (
        Math.abs(x) < 28 ||
        ROADS.some((r) => Math.abs(x - r) < 14) ||
        Math.abs(Math.abs(x) - 180) < 18 ||
        Math.abs(Math.abs(x) - 300) < 14
      ) {
        continue;
      }
      addWidePortal(l1Cat, x, 0, Math.PI / 2, l1WireY, mastH, -3.25, 3.25, [-spLrt, spLrt]);
    }
    for (const xc of lrt4Centers) {
      for (const mx of [xc - Z4 + 2, xc + Z4 - 2]) {
        addWidePortal(l1Cat, mx, 0, Math.PI / 2, l1WireY, mastH, -10.9, 10.9, [-outLrt, -spLrt, spLrt, outLrt]);
      }
      for (const sgn of [-1, 1]) l1Cat.add(boxGeo(Z4 * 2 + 14, 0.04, 0.04), trs(xc, l1WireY, sgn * outLrt), 0x334155);
    }
    for (const sgn of [-1, 1]) l1Cat.add(boxGeo(720, 0.04, 0.04), trs(0, l1WireY, sgn * spLrt), 0x334155);
    lrtCatenaryMesh = spatialSolid(l1Cat, 0xffffff, { castShadow: false });

    // T1 tramway: permanent paved track band + embedded rails + overhead contact wire & cantilever poles
    const tramLine = lines.find((l) => l.id === 'tram');
    if (tramLine) {
      const tramTopY = atGradeRailTopY('tram');
      const trackGb = new GeoBuilder();
      addPathBar(trackGb, tramLine.poly, (tramTopY - 0.045) * 0.5, 0x9aa1ab, 0, 3.5, tramTopY - 0.045, 2.2, 0.4);
      addPathTrack(trackGb, tramLine.poly, tramTopY, 0xe2e8f0, 0, 2.0);
      const tramTrackMesh = solid(gfx, trackGb.build(), 0xffffff, { castShadow: false });
      tramTrackMesh.renderOrder = 4;
      scene.addChild(tramTrackMesh);

      const tramCat = new SpatialBuilder(90);
      const tWireY = catenaryWireY(tramLine.carH, tramTopY);
      addPathBar(tramCat, tramLine.poly, tWireY, 0x334155, 0, 0.04, 0.04, 5, 0.35);
      const poleStep = 32;
      let pIdx = 0;
      for (let s = 8; s < tramLine.poly.length; s += poleStep, pIdx++) {
        const p = tramLine.poly.pointAt(s);
        if (tramLine.stops.some((st) => Math.hypot(st.px - p.x, st.pz - p.z) < 13)) continue;
        const side = pIdx % 2 === 0 ? 1 : -1;
        const off = side * 6.2;
        const bx = p.x + p.tz * off;
        const bz = p.z - p.tx * off;
        const yaw = Math.atan2(p.tx, p.tz);
        tramCat.add(boxGeo(0.2, 5.5, 0.2), trs(bx, 2.75, bz, yaw), 0x475569);
        tramCat.add(boxGeo(Math.abs(off) + 0.15, 0.12, 0.12), trs(p.x + p.tz * off * 0.5, 5.3, p.z - p.tx * off * 0.5, yaw), 0x64748b);
        const drop = 5.24 - tWireY;
        tramCat.add(cylGeo(0.04, 0.04, drop, 6), trs(p.x, tWireY + drop / 2, p.z), 0x94a3b8);
      }
      spatialSolid(tramCat, 0xffffff, { castShadow: false });
    }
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

  // zebra crossings & stop lines in urban core
  if (co.due()) await co.wait();
  for (const rx of ROADS) {
    for (const rz of ROADS) {
      if (rx !== 0) {
        for (const s of [-1, 1]) {
          const x0 = rx + s * 7.1;
          const x1 = rx + s * 9.5;
          for (let z = rz - 5.2; z < rz + 5.2 - 0.5; z += 1.25) mark(Math.min(x0, x1), Math.max(x0, x1), z, z + 0.6);
        }
        // crisp stop-lines for Eastbound (+X, z>rz) and Westbound (-X, z<rz) lanes when rz has motor road
        if (rz !== 0) {
          mark(rx - 10.65, rx - 10.25, rz + 0.35, rz + 5.35);
          mark(rx + 10.25, rx + 10.65, rz - 5.35, rz - 0.35);
        }
      }
      if (rz !== 0) {
        for (const s of [-1, 1]) {
          const z0 = rz + s * 7.1;
          const z1 = rz + s * 9.5;
          for (let x = rx - 5.2; x < rx + 5.2 - 0.5; x += 1.25) mark(x, x + 0.6, Math.min(z0, z1), Math.max(z0, z1));
        }
        // crisp stop-lines for Southbound (+Z, x<rx) and Northbound (-Z, x>rx) lanes when rx has motor road
        if (rx !== 0) {
          mark(rx - 5.35, rx - 0.35, rz - 10.65, rz - 10.25);
          mark(rx + 0.35, rx + 5.35, rz + 10.25, rz + 10.65);
        }
      }
    }
  }

  // zebra crossings & stop lines at paved rural & village intersections
  for (const r of RURAL_CROSSWALK_DEFS) {
    const ry = Y_ROAD + 0.028;
    if (r.crossEw) {
      for (const s of [-1, 1]) {
        const x0 = r.x + s * 6.0;
        const x1 = r.x + s * 8.1;
        for (let z = r.z - 4.1; z < r.z + 4.1 - 0.45; z += 1.15) {
          mark(Math.min(x0, x1), Math.max(x0, x1), z, z + 0.55, ry);
        }
      }
      mark(r.x - 9.15, r.x - 8.8, r.z + 0.3, r.z + 4.3, ry);
      mark(r.x + 8.8, r.x + 9.15, r.z - 4.3, r.z - 0.3, ry);
    }
    if (r.crossNs) {
      for (const s of [-1, 1]) {
        const z0 = r.z + s * 6.0;
        const z1 = r.z + s * 8.1;
        for (let x = r.x - 4.1; x < r.x + 4.1 - 0.45; x += 1.15) {
          mark(x, x + 0.55, Math.min(z0, z1), Math.max(z0, z1), ry);
        }
      }
      mark(r.x - 4.3, r.x - 0.3, r.z - 9.15, r.z - 8.8, ry);
      mark(r.x + 0.3, r.x + 4.3, r.z + 8.8, r.z + 9.15, ry);
    }
  }

  // zebra crossings & pedestrian crossing signs at transit stop curbsides
  {
    const crossKeys = new Set<string>();
    const addStopZebra = (
      cx: number,
      cz: number,
      roadRun: 'ns' | 'ew',
      halfRoad: number,
      y: number,
      rural: boolean,
    ) => {
      const key = `${roadRun}:${Math.round(cx)}:${Math.round(cz)}`;
      if (crossKeys.has(key)) return;
      crossKeys.add(key);
      const barY = y + 0.004;
      if (roadRun === 'ns') {
        for (let x = cx - halfRoad + 0.5; x < cx + halfRoad - 0.6; x += 1.25) {
          mark(x, x + 0.6, cz - 1.25, cz + 1.25, barY);
        }
      } else {
        for (let z = cz - halfRoad + 0.5; z < cz + halfRoad - 0.6; z += 1.25) {
          mark(cx - 1.25, cx + 1.25, z, z + 0.6, barY);
        }
      }
      const baseY = rural ? Math.max(0.05, getGroundY(world, cx, cz)) : WORLD.slabH;
      const signOff = halfRoad + 1.7;
      const signSpots: [number, number][] =
        roadRun === 'ns'
          ? [
              [cx - signOff, cz + 2.6],
              [cx + signOff, cz - 2.6],
            ]
          : [
              [cx - 2.6, cz - signOff],
              [cx + 2.6, cz + signOff],
            ];
      for (const [sx, sz] of signSpots) {
        const c = chunkAt(sx, sz);
        c.detail.add(cylGeo(0.06, 0.07, 2.35, 6), trs(sx, baseY + 1.18, sz), 0x334155);
        c.detail.add(boxGeo(0.58, 0.58, 0.08), trs(sx, baseY + 2.35, sz, roadRun === 'ns' ? Math.PI / 2 : 0), 0xfbbf24);
        c.detail.add(boxGeo(0.34, 0.34, 0.1), trs(sx, baseY + 2.35, sz, roadRun === 'ns' ? Math.PI / 2 : 0), 0x1f2937);
      }
    };

    const seenCrossStops = new Set<string>();
    for (const line of LINES) {
      for (const stop of line.stops) {
        const nameKey = stop.name.toLowerCase();
        if (seenCrossStops.has(nameKey)) continue;
        seenCrossStops.add(nameKey);
        if (Math.abs(stop.x) <= 366 && Math.abs(stop.z) <= 366) {
          for (const rd of ROADS) {
            if (Math.abs(stop.x - rd) <= 12 && !ROADS.some((rz) => Math.abs(stop.z - rz) < 12)) {
              addStopZebra(rd, stop.z, 'ns', 5.2, Y_MARK, false);
            }
            if (Math.abs(stop.z - rd) <= 12 && !ROADS.some((rx) => Math.abs(stop.x - rx) < 12)) {
              addStopZebra(stop.x, rd, 'ew', 5.2, Y_MARK, false);
            }
          }
        } else {
          for (const rd of world.ruralRoads) {
            if (rd.kind !== 'paved') continue;
            const w = rd.x1 - rd.x0;
            const d = rd.z1 - rd.z0;
            if (w > d) {
              const cz = (rd.z0 + rd.z1) / 2;
              if (stop.x >= rd.x0 && stop.x <= rd.x1 && Math.abs(stop.z - cz) <= 12 && riverClearance(stop.x, cz) > 4) {
                addStopZebra(stop.x, cz, 'ew', 5.0, Y_ROAD, true);
              }
            } else {
              const cx = (rd.x0 + rd.x1) / 2;
              if (stop.z >= rd.z0 && stop.z <= rd.z1 && Math.abs(stop.x - cx) <= 12 && riverClearance(cx, stop.z) > 4) {
                addStopZebra(cx, stop.z, 'ns', 5.0, Y_ROAD, true);
              }
            }
          }
        }
      }
    }
  }

  // 3D traffic signal gantries, posts & pedestrian signal heads (static hardware into chunk detail; glowing bulbs instanced below)
  interface SignalLampSlot {
    ix: number;
    iz: number;
    axis: 'ew' | 'ns';
    x: number;
    y: number;
    z: number;
    ped: boolean;
  }
  const signalLampSlots: SignalLampSlot[] = [];
  for (const sig of SIGNAL_INTERSECTIONS) {
    const corner = sig.roadHalf + 0.95;
    const baseY = sig.kind === 'urban' ? WORLD.slabH : Math.max(0.05, getGroundY(world, sig.x, sig.z));
    // Two diagonal poles per intersection keep corners uncluttered while providing clear near/far signal heads
    const poles: { px: number; pz: number; ewDir: -1 | 1; nsDir: -1 | 1 }[] = [
      { px: sig.x + corner, pz: sig.z + corner, ewDir: -1, nsDir: -1 },
      { px: sig.x - corner, pz: sig.z - corner, ewDir: 1, nsDir: 1 },
    ];
    for (const pl of poles) {
      const c = chunkAt(pl.px, pl.pz);
      // base plinth & steel upright mast
      c.detail.add(cylGeo(0.22, 0.28, 0.32, 8), trs(pl.px, baseY + 0.16, pl.pz), 0x475569);
      c.detail.add(cylGeo(0.11, 0.13, 5.2, 8), trs(pl.px, baseY + 2.75, pl.pz), 0x334155);
      // pedestrian crossing signal housing at eye-friendly height (y + 2.45)
      const pedH = baseY + 2.48;
      c.detail.add(boxGeo(0.24, 0.56, 0.24), trs(pl.px - pl.ewDir * 0.18, pedH, pl.pz - pl.nsDir * 0.18), 0x18181b);
      if (sig.crossEw) {
        signalLampSlots.push({
          ix: sig.x,
          iz: sig.z,
          axis: 'ew',
          x: pl.px - pl.ewDir * 0.18,
          y: pedH,
          z: pl.pz - pl.nsDir * 0.18,
          ped: true,
        });
      }
      if (sig.crossNs) {
        signalLampSlots.push({
          ix: sig.x,
          iz: sig.z,
          axis: 'ns',
          x: pl.px - pl.ewDir * 0.18,
          y: pedH + 0.01,
          z: pl.pz - pl.nsDir * 0.18,
          ped: true,
        });
      }

      // Cantilever arms over approaching roadways with 3-aspect vehicle signal heads
      if (sig.hasEw) {
        const armZ = pl.pz + pl.nsDir * 1.95;
        const headX = pl.px + pl.ewDir * 0.14;
        const armLen = 3.8;
        c.detail.add(boxGeo(0.12, 0.12, armLen), trs(pl.px, baseY + 5.18, pl.pz + pl.nsDir * (armLen * 0.5)), 0x334155);
        c.detail.add(boxGeo(0.32, 0.96, 0.34), trs(headX, baseY + 4.92, armZ), 0x111827);
        c.detail.add(boxGeo(0.36, 0.08, 0.38), trs(headX, baseY + 5.42, armZ), 0x1f2937);
        signalLampSlots.push({ ix: sig.x, iz: sig.z, axis: 'ew', x: headX, y: baseY + 4.92, z: armZ, ped: false });
      }
      if (sig.hasNs) {
        const armX = pl.px + pl.ewDir * 1.95;
        const headZ = pl.pz + pl.nsDir * 0.14;
        const armLen = 3.8;
        c.detail.add(boxGeo(armLen, 0.12, 0.12), trs(pl.px + pl.ewDir * (armLen * 0.5), baseY + 5.18, pl.pz), 0x334155);
        c.detail.add(boxGeo(0.34, 0.96, 0.32), trs(armX, baseY + 4.92, headZ), 0x111827);
        c.detail.add(boxGeo(0.38, 0.08, 0.36), trs(armX, baseY + 5.42, headZ), 0x1f2937);
        signalLampSlots.push({ ix: sig.x, iz: sig.z, axis: 'ns', x: armX, y: baseY + 4.92, z: headZ, ped: false });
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
    const towerTrim = new GeoBuilder();
    towerTrim.add(cylGeo(23, 23, 0.12, 32), trs(tx, y0 + 0.06, tz), 0xc6ccd3);
    towerTrim.add(boxGeo(29.2, 0.5, 29.2), trs(tx, y0 + 9.2, tz), 0xe2e8f0);
    towerTrim.add(boxGeo(20.7, 0.7, 20.7), trs(tx, y0 + 62, tz), 0xe2e8f0);
    towerTrim.add(boxGeo(15.7, 0.7, 15.7), trs(tx, y0 + 98, tz), 0xe2e8f0);
    towerTrim.add(cylGeo(0.25, 0.62, 26, 8), trs(tx, y0 + 132 + 13, tz), 0xcfd8e0);
    towerTrim.add(sphereGeo(0.9, 10, 8), trs(tx, y0 + 158.6, tz), 0xff8a8a, 2.2);
    scene.addChild(solid(gfx, towerTrim.build(), 0xffffff, { castShadow: true }));
  }

  // ---------- trees (round & pine) ----------

  for (let i = 0; i < world.trees.length; i++) {
    if (co.due()) await co.wait();
    const t = world.trees[i];
    const base = getGroundY(world, t.x, t.z);
    const c = chunkAt(t.x, t.z);
    c.trunks.push(trs(t.x, base + 1.35 * t.s, t.z, 0, t.s));
    c.trunkBounds.add(t.x, base + 1.35 * t.s, t.z, 0.3 * t.s, 1.4 * t.s, 0.3 * t.s);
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
    // raised bridge pedestrian shoulders inside guardrails (1.16 m wide)
    for (const sz of [-5.06, 5.06]) {
      c.detail.add(boxGeo(w, 0.08, 1.16), trs(br.x, 0.74, br.z + sz), 0xd2cfc7);
      c.detail.add(
        quadGeo(
          [br.x - w / 2 - 8, 0.09, br.z + sz - 0.56],
          [br.x - w / 2 - 8, 0.09, br.z + sz + 0.56],
          [br.x - w / 2, 0.76, br.z + sz + 0.56],
          [br.x - w / 2, 0.76, br.z + sz - 0.56],
        ),
        undefined,
        0xd2cfc7,
      );
      c.detail.add(
        quadGeo(
          [br.x + w / 2, 0.76, br.z + sz - 0.56],
          [br.x + w / 2, 0.76, br.z + sz + 0.56],
          [br.x + w / 2 + 8, 0.09, br.z + sz + 0.56],
          [br.x + w / 2 + 8, 0.09, br.z + sz - 0.56],
        ),
        undefined,
        0xd2cfc7,
      );
    }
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
    const [szMin, szMax] = railCrossingSpan(rc);
    const szMid = (szMin + szMax) * 0.5;
    const szDepth = szMax - szMin - 2.0;
    // concrete crossing deck pad spanning both K1 tracks & stationary gate posts + lamp housings
    c.detail.add(boxGeo(rc.roadHalf * 2 + 0.8, 0.08, Math.max(4.4, szDepth)), L(0, 0.07, szMid), 0x64748b);

    const crossGroup = new Transform();
    crossGroup.position.set(rc.x, 0, rc.z);
    crossGroup.rotation.y = rot;
    scene.addChild(crossGroup);

    const arms: { pivot: Transform; dir: number }[] = [];
    const lampsA: Mesh[] = [];
    const lampsB: Mesh[] = [];

    for (const sz of [szMin, szMax]) {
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

  // ---------- hub interchange architecture (station redesign concepts) ----------
  const hubGeo = new SpatialBuilder(90);
  const hubGlass = new GeoBuilder();
  const hubSigns: SignSpec[] = [];
  {
    const addBox = (
      gb: GeoBuilder,
      x: number,
      y0: number,
      z: number,
      w: number,
      h: number,
      d: number,
      yaw: number,
      color: number,
      emissive = 0,
    ) => gb.add(boxGeo(w, h, d), trs(x, y0 + h / 2, z, yaw), color, emissive);

    const addBeam = (
      gb: GeoBuilder,
      x1: number,
      y1: number,
      z1: number,
      x2: number,
      y2: number,
      z2: number,
      w: number,
      t: number,
      color: number,
      emissive = 0,
    ) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dz = z2 - z1;
      const run = Math.hypot(dx, dz);
      if (run < 0.01) return;
      const len = Math.hypot(run, dy);
      const yaw = Math.atan2(dx, dz);
      const rx = -Math.atan2(dy, run);
      const base = trs((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, yaw);
      gb.add(boxGeo(w, t, len), new Mat4().copy(base).multiply(trs(0, 0, 0, 0, 1, rx, 0)), color, emissive);
    };

    const addSign = (
      text: string,
      bg: string,
      w: number,
      h: number,
      x: number,
      y: number,
      z: number,
      rotY: number,
      fg = '#ffffff',
    ) => hubSigns.push({ text, bg, fg, w, h, x, y, z, rotY });

    const paintWalk = (x0: number, z0: number, x1: number, z1: number, w = 2.4, color = 0xfacc15) => {
      const total = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(total / 4));
      for (let i = 0; i < n; i++) {
        const t0 = i / n;
        const t1 = (i + 1) / n;
        const ax = x0 + (x1 - x0) * t0;
        const az = z0 + (z1 - z0) * t0;
        const bx = x0 + (x1 - x0) * t1;
        const bz = z0 + (z1 - z0) * t1;
        const mx = (ax + bx) / 2;
        const mz = (az + bz) / 2;
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        const yaw = Math.atan2(dx, dz);
        const gy = getGroundY(world, mx, mz);
        hubGeo.add(boxGeo(w, 0.05, segLen + 0.06), trs(mx, gy + 0.035, mz, yaw), color);
      }
    };

    const addEscalator = (
      x1: number,
      y1: number,
      z1: number,
      x2: number,
      y2: number,
      z2: number,
      accent: number,
      width = 1.25,
    ) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dz = z2 - z1;
      const run = Math.hypot(dx, dz);
      if (run < 0.5) return;
      const yaw = Math.atan2(dx, dz);
      const nx = dz / run;
      const nz = -dx / run;
      // sloped landing pads, tread slab, tread highlight
      addBox(hubGeo, x1, y1 - 0.16, z1, width + 0.9, 0.2, 1.35, yaw, 0xdbe2ea);
      addBox(hubGeo, x2, y2 - 0.16, z2, width + 0.9, 0.2, 1.35, yaw, 0xdbe2ea);
      addBeam(hubGeo, x1, y1 - 0.1, z1, x2, y2 - 0.1, z2, width, 0.2, 0x334155);
      addBeam(hubGeo, x1, y1 + 0.015, z1, x2, y2 + 0.015, z2, width - 0.28, 0.03, 0x64748b);
      const treads = Math.max(3, Math.round(Math.hypot(run, dy) / 0.72));
      for (let i = 1; i < treads; i++) {
        const t = i / treads;
        const tx = x1 + dx * t;
        const tz = z1 + dz * t;
        const ty = y1 + dy * t + 0.032;
        const half = width / 2 - 0.17;
        addBeam(
          hubGeo,
          tx - nx * half,
          ty,
          tz - nz * half,
          tx + nx * half,
          ty,
          tz + nz * half,
          0.05,
          0.05,
          0x94a3b8,
        );
      }
      for (const side of [-1, 1]) {
        const ox = nx * side * (width / 2 + 0.05);
        const oz = nz * side * (width / 2 + 0.05);
        addBeam(hubGeo, x1 + ox, y1 + 0.5, z1 + oz, x2 + ox, y2 + 0.5, z2 + oz, 0.06, 0.72, 0x94a3b8);
        addBeam(hubGeo, x1 + ox, y1 + 0.9, z1 + oz, x2 + ox, y2 + 0.9, z2 + oz, 0.09, 0.09, accent, 0.95);
      }
      // sloped glazed canopy + accent spine + support posts
      addBeam(hubGeo, x1, y1 + 2.66, z1, x2, y2 + 2.66, z2, width + 0.5, 0.1, 0xf1f5f9);
      addBeam(hubGeo, x1, y1 + 2.74, z1, x2, y2 + 2.74, z2, 0.26, 0.06, accent, 0.7);
      addBeam(hubGeo, x1, y1 + 2.56, z1, x2, y2 + 2.56, z2, 0.28, 0.04, 0xfff4cf, 0.95);
      const posts = Math.max(2, Math.round(run / 3.4) + 1);
      for (let i = 0; i <= posts; i++) {
        const t = i / posts;
        const px = x1 + dx * t;
        const pz = z1 + dz * t;
        const py = y1 + dy * t;
        for (const side of [-1, 1]) {
          const ox = nx * side * (width / 2 + 0.14);
          const oz = nz * side * (width / 2 + 0.14);
          addBox(hubGeo, px + ox, py, pz + oz, 0.07, 2.55, 0.07, 0, 0x334155);
        }
      }
    };

    const addLiftTower = (tx: number, tz: number, topY: number, accent: number, label: string) => {
      const gy = getGroundY(world, tx, tz);
      addBox(hubGeo, tx, gy - 0.2, tz, 3.0, 0.4, 3.0, 0, 0x64748b);
      addBox(hubGeo, tx, gy + 0.2, tz, 2.5, 0.14, 2.5, 0, 0x1e293b);
      const glassH = Math.max(2, topY - gy - 0.75);
      hubGlass.add(boxGeo(1.95, glassH, 1.95), trs(tx, gy + 0.5 + glassH / 2, tz));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(hubGeo, tx + sx * 1.06, gy + 0.34, tz + sz * 1.06, 0.16, topY - gy - 0.28, 0.16, 0, 0x334155);
        }
      }
      addBox(hubGeo, tx, gy + 0.34, tz, 0.92, topY - gy - 0.55, 0.92, 0, 0x1e3a8a);
      // glowing shaft guides on all four faces
      for (const side of [-1, 1]) {
        addBox(hubGeo, tx + side * 1.0, gy + 0.75, tz, 0.06, topY - gy - 1.5, 0.24, 0, 0x38bdf8, 1.0);
        addBox(hubGeo, tx, gy + 0.75, tz + side * 1.0, 0.24, topY - gy - 1.5, 0.06, 0, 0x38bdf8, 1.0);
      }
      for (const fy of [
        ELEVATED_RAIL_Y.mrt + RIDE_FLOOR_Y,
        ELEVATED_RAIL_Y.m2 + RIDE_FLOOR_Y,
        ELEVATED_RAIL_Y.lrt + RIDE_FLOOR_Y,
      ]) {
        if (fy > gy + 1.0 && fy < topY - 0.6) addBox(hubGeo, tx, fy - 0.07, tz, 2.55, 0.14, 2.55, 0, 0xe2e8f0);
      }
      addBox(hubGeo, tx, topY - 0.32, tz, 2.85, 0.26, 2.85, 0, 0xf1f5f9);
      addBox(hubGeo, tx, topY - 0.06, tz, 2.98, 0.14, 2.98, 0, accent, 0.4);
      addBox(hubGeo, tx, topY + 0.08, tz, 0.1, 1.5, 0.1, 0, 0x334155);
      addBox(hubGeo, tx, topY + 1.58, tz, 0.2, 0.2, 0.2, 0, 0xef4444, 1.2);
      addSign(label, '#1d4ed8', 2.9, 0.42, tx + 1.3, topY - 1.15, tz, Math.PI / 2);
      addSign(label, '#1d4ed8', 2.9, 0.42, tx, topY - 1.15, tz + 1.3, 0);
    };

    // ===== Transit 3 — Persatuan: three-level interchange (gates, shops, escalators, lift) =====
    {
      const gy = getGroundY(world, 11.5, -27.5);
      const cx = 11.5;
      const cz = -27.5;
      addBox(hubGeo, cx, gy - 0.22, cz, 6.9, 0.42, 6.9, 0, 0x94a3b8);
      addBox(hubGeo, cx, gy + 0.2, cz, 6.3, 0.08, 6.3, 0, 0x1e293b);
      addBox(hubGeo, cx, gy + 0.26, cz, 5.6, 0.06, 5.6, 0, 0xfacc15);
      addBox(hubGeo, cx + 1.75, gy + 0.31, cz, 1.5, 0.04, 4.9, 0, 0x16a34a);
      addBox(hubGeo, cx - 1.6, gy + 0.31, cz + 2.1, 2.0, 0.04, 0.45, 0, 0x22c55e);
      // structural columns + layered roof + skylight + light trough
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(hubGeo, cx + sx * 2.85, gy + 0.28, cz + sz * 2.85, 0.24, 4.1, 0.24, 0, 0x334155);
        }
      }
      addBox(hubGeo, cx, gy + 4.28, cz, 7.05, 0.28, 7.05, 0, 0xf1f5f9);
      addBox(hubGeo, cx, gy + 4.2, cz, 7.18, 0.12, 7.18, 0, 0x2563eb);
      hubGlass.add(boxGeo(2.5, 0.12, 2.5), trs(cx, gy + 4.64, cz));
      addBox(hubGeo, cx - 1.1, gy + 4.1, cz, 1.5, 0.06, 5.2, 0, 0xfff4cf, 1.0);
      addBox(hubGeo, cx + 0.9, gy + 4.1, cz, 1.5, 0.06, 5.2, 0, 0xfff4cf, 1.0);
      // shops along west side
      const shop = (sx: number, sz: number, col: number) => {
        addBox(hubGeo, sx, gy + 0.32, sz, 1.5, 1.0, 2.15, 0, 0xb5885a);
        addBox(hubGeo, sx, gy + 1.32, sz, 1.56, 0.08, 2.21, 0, 0xf8fafc);
        addBox(hubGeo, sx - 0.55, gy + 0.32, sz, 0.14, 2.4, 2.15, 0, 0x334155);
        addBox(hubGeo, sx + 0.05, gy + 2.48, sz, 1.95, 0.12, 2.45, 0, col);
        addBox(hubGeo, sx + 0.8, gy + 2.34, sz, 0.08, 0.08, 1.95, 0, 0xfde68a, 1.15);
        addBox(hubGeo, sx + 0.44, gy + 1.42, sz, 0.5, 0.05, 1.35, 0, col, 0.75);
      };
      shop(9.25, -29.3, 0xef4444);
      shop(9.25, -26.5, 0x0ea5e9);
      addBox(hubGeo, 12.2, gy + 0.32, -30.0, 2.2, 1.0, 1.1, 0, 0xb5885a);
      addBox(hubGeo, 12.2, gy + 1.32, -30.0, 2.26, 0.08, 1.16, 0, 0xf8fafc);
      addBox(hubGeo, 12.2, gy + 2.48, -30.0, 2.45, 0.12, 1.45, 0, 0x16a34a);
      addBox(hubGeo, 12.2, gy + 2.34, -29.56, 1.9, 0.08, 0.08, 0, 0xfde68a, 1.15);
      // fare gates along east face
      for (const gz of [-29.35, -27.5, -25.65]) {
        addBox(hubGeo, 13.66, gy + 0.32, gz, 0.24, 0.94, 0.74, 0, 0xcbd5e1);
        addBox(hubGeo, 13.66, gy + 1.26, gz, 0.27, 0.06, 0.8, 0, 0x1e293b);
        addBox(hubGeo, 13.8, gy + 1.07, gz, 0.05, 0.17, 0.22, 0, 0x22c55e, 1.5);
        addBox(hubGeo, 13.8, gy + 1.07, gz + 0.37, 0.05, 0.05, 0.25, 0, 0xef4444, 1.2);
      }
      for (const gz of [-30.4, -24.6]) addBox(hubGeo, 13.66, gy + 0.32, gz, 0.15, 2.85, 0.15, 0, 0x334155);
      addBox(hubGeo, 13.66, gy + 3.08, cz, 0.18, 0.24, 5.9, 0, 0x15803d);
      addSign('PERSATUAN · INTERCHANGE M1 & L1', '#1d4ed8', 4.7, 0.44, 13.8, gy + 3.72, cz, Math.PI / 2);
      addSign('GERBANG → PERON M1 / L1', '#15803d', 3.2, 0.36, 13.83, gy + 2.78, cz, Math.PI / 2);
      addSign('↑ M1 → Selatan Permai · Stasiun Utara', '#2563eb', 4.9, 0.36, cx, gy + 3.48, -30.56, 0);
      addSign('↑ L1 → Harapan Timur / Harapan Barat', '#0d9488', 4.9, 0.36, cx, gy + 3.06, -30.56, 0);
      // Clean ground wayfinding only: one stair + lift tower per Peron now lives on each station itself
      paintWalk(13.8, -27.5, 16.6, -27.5, 1.5, 0x2563eb);
      paintWalk(11.5, -24.2, 11.5, -18.4, 1.5, 0x0d9488);
      paintWalk(12.6, -30.8, 12.6, -36.6, 1.4, 0x2563eb);
      // plaza lantern posts
      for (const [lx, lz] of [
        [15.2, -30.2],
        [17.6, -34.0],
        [10.0, -23.4],
        [16.4, -24.2],
      ] as const) {
        const lgy = getGroundY(world, lx, lz);
        addBox(hubGeo, lx, lgy, lz, 0.14, 3.1, 0.14, 0, 0x334155);
        addBox(hubGeo, lx, lgy + 3.1, lz, 0.34, 0.34, 0.34, 0, 0xffe9a8, 1.15);
      }
    }

    // ===== Transit 2 — Stasiun Selatan: five platforms linked by one elevated walking hall =====
    {
      const hx = 20.4;
      const hz0 = 108.8;
      const hz1 = 129.6;
      const hcz = (hz0 + hz1) / 2;
      const hlen = hz1 - hz0;
      const hw = 6.2;
      const floorTop = 5.6;
      const roofBottom = 9.16;
      // support columns + edge beams (kept off the main road span)
      for (const [cx, cz] of [
        [18.0, 109.0],
        [21.6, 109.0],
        [18.0, 128.9],
        [23.0, 128.9],
        [18.0, 113.2],
        [18.0, 126.8],
        [22.9, 126.8],
      ] as const) {
        const cgy = getGroundY(world, cx, cz);
        addBox(hubGeo, cx, cgy, cz, 0.55, 5.28 - cgy, 0.55, 0, 0x94a3b8);
      }
      for (const bx of [17.65, 23.15]) {
        addBox(hubGeo, bx, 4.86, hcz, 0.36, 0.5, hlen + 0.3, 0, 0x94a3b8);
      }
      // deck slab, paving, purple accents, warm guide strips
      addBox(hubGeo, hx, floorTop - 0.34, hcz, hw + 0.7, 0.34, hlen + 0.35, 0, 0xdbe2ea);
      addBox(hubGeo, hx, floorTop, hcz, hw, 0.045, hlen, 0, 0xe2e8f0);
      for (const [gx, gcol] of [
        [19.1, 0x2563eb],
        [20.4, 0x7c3aed],
        [21.7, 0xdc2626],
      ] as const) {
        addBox(hubGeo, gx, floorTop + 0.045, hcz, 0.3, 0.05, hlen - 0.7, 0, gcol);
      }
      for (const ax of [17.78, 23.02]) {
        addBox(hubGeo, ax, floorTop + 0.045, hcz, 0.22, 0.05, hlen - 0.7, 0, 0x7c3aed);
      }
      // columns + roof + light troughs + purple crown accent
      for (const cx of [17.38, 23.42]) {
        for (let i = 0; i <= 8; i++) {
          const cz = hz0 + 0.55 + (i * (hlen - 1.1)) / 8;
          addBox(hubGeo, cx, floorTop + 0.05, cz, 0.16, roofBottom - floorTop - 0.05, 0.16, 0, 0x334155);
        }
      }
      for (const rx of [17.38, 23.42]) {
        addBox(hubGeo, rx, roofBottom - 0.16, hcz, 0.22, 0.3, hlen + 0.2, 0, 0x334155);
      }
      addBox(hubGeo, hx, roofBottom, hcz, hw + 0.95, 0.24, hlen + 0.55, 0, 0xf1f5f9);
      addBox(hubGeo, hx, roofBottom + 0.17, hcz, hw + 0.55, 0.14, hlen + 0.25, 0, 0x7c3aed);
      for (const lx of [18.6, 22.2]) {
        addBox(hubGeo, lx, roofBottom - 0.14, hcz, 0.26, 0.05, hlen - 1.8, 0, 0xfff4cf, 1.0);
      }
      // glazed side walls with doorway gaps
      const eastSegs: [number, number][] = [
        [109.3, 114.6],
        [115.2, 118.4],
        [122.6, 126.2],
      ];
      const westSegs: [number, number][] = [
        [109.3, 111.5],
        [114.1, 119.7],
        [122.8, 129.1],
      ];
      const glassWall = (x: number, segs: [number, number][]) => {
        for (const [z0, z1] of segs) {
          const len = z1 - z0;
          const zc = (z0 + z1) / 2;
          hubGlass.add(boxGeo(0.06, 2.8, len), trs(x, floorTop + 1.55, zc));
          addBox(hubGeo, x, floorTop + 0.05, z0, 0.14, 3.05, 0.14, 0, 0x475569);
          addBox(hubGeo, x, floorTop + 0.05, z1, 0.14, 3.05, 0.14, 0, 0x475569);
          addBox(hubGeo, x, floorTop + 2.75, zc, 0.1, 0.12, len, 0, 0x7c3aed, 0.4);
        }
      };
      glassWall(23.48, eastSegs);
      glassWall(17.32, westSegs);
      // end walls glazed
      for (const ez of [hz0 + 0.04, hz1 - 0.04]) {
        hubGlass.add(boxGeo(hw - 0.3, 2.8, 0.06), trs(hx, floorTop + 1.55, ez));
        for (const ex of [17.5, 23.3]) addBox(hubGeo, ex, floorTop + 0.05, ez, 0.14, 3.05, 0.14, 0, 0x475569);
        addBox(hubGeo, hx, floorTop + 2.75, ez, hw - 0.3, 0.12, 0.1, 0, 0x7c3aed, 0.4);
      }
      // benches + info totems inside the hall
      for (const bz of [115.2, 124.4, 127.6]) {
        addBox(hubGeo, 22.25, floorTop + 0.28, bz, 0.5, 0.1, 2.2, 0, 0xd9b382);
        addBox(hubGeo, 22.47, floorTop + 0.38, bz, 0.08, 0.55, 2.2, 0, 0x64748b);
        addBox(hubGeo, 22.25, floorTop + 0.05, bz - 0.8, 0.32, 0.23, 0.12, 0, 0x475569);
        addBox(hubGeo, 22.25, floorTop + 0.05, bz + 0.8, 0.32, 0.23, 0.12, 0, 0x475569);
      }
      const totem = (tx: number, tz: number, label: string, bg: string, rotY: number) => {
        addBox(hubGeo, tx, floorTop + 0.05, tz, 0.26, 1.85, 0.16, rotY, 0x0f172a);
        addBox(hubGeo, tx, floorTop + 1.72, tz, 0.3, 0.06, 0.2, rotY, 0x7c3aed, 0.8);
        addSign(label, bg, 1.65, 0.34, tx, floorTop + 1.38, tz + (rotY === 0 ? 0.09 : 0), rotY);
      };
      totem(19.0, 116.6, 'M1 → Selatan Permai · Peron 1', '#2563eb', 0);
      totem(20.7, 118.8, 'M1 → Stasiun Utara · Peron 2', '#2563eb', 0);
      totem(21.8, 121.6, 'M2 → Pasar Lama · Peron 3-4', '#7c3aed', 0);
      totem(19.7, 125.8, 'T1 → Menara Lestari · Peron 5', '#dc2626', 0);
      // direction boards inside the hall at both ends (repeated at choice points)
      addSign('M1 → Selatan Permai · Peron 1', '#2563eb', 3.2, 0.32, hx, floorTop + 2.75, 112.0, 0);
      addSign('M1 → Stasiun Utara · Peron 2', '#2563eb', 3.2, 0.32, hx, floorTop + 2.35, 112.0, 0);
      addSign('M2 → Pasar Lama · Peron 3-4', '#7c3aed', 3.2, 0.32, hx, floorTop + 2.75, 126.4, 0);
      addSign('T1 → Menara Lestari · Peron 5', '#dc2626', 3.2, 0.32, hx, floorTop + 2.35, 126.4, 0);
      // big exterior hall signs
      addSign('STASIUN SELATAN · → PERON 1-5', '#7c3aed', 5.8, 0.48, 17.24, 8.42, 119.2, -Math.PI / 2);
      addSign('STASIUN SELATAN · → PERON 1-5', '#7c3aed', 5.8, 0.48, 23.56, 8.42, 119.2, Math.PI / 2);
      addSign('PERON 1-5 · SATU HALL', '#0f172a', 4.3, 0.42, hx, 8.42, 108.52, 0);
      addSign('LIFT · ALL PLATFORMS', '#1d4ed8', 3.2, 0.36, hx, 7.7, 108.52, 0);
      addSign('WALKING HALL → PERON 1-5', '#7c3aed', 4.1, 0.36, hx, 8.42, 129.88, 0);
      // lift tower A (SE): hall level -> M2 main platform + hall link
      addLiftTower(25.35, 127.9, 16.35, 0x7c3aed, 'LIFT · M2 → Pasar Lama · Peron 3');
      addBox(hubGeo, 23.95, floorTop - 0.1, 128.1, 1.5, 0.16, 1.7, 0, 0xdbe2ea);
      hubGlass.add(boxGeo(1.4, 2.1, 0.06), trs(23.95, floorTop + 1.15, 128.92));
      addBox(hubGeo, 23.95, floorTop + 2.32, 128.1, 1.6, 0.12, 1.9, 0, 0xf1f5f9);
      // bridge A at M2 platform level
      addBox(hubGeo, 25.35, 11.6, 125.65, 1.7, 0.17, 2.5, 0, 0xdbe2ea);
      addBox(hubGeo, 25.35, 11.77, 125.65, 0.4, 0.04, 2.2, 0, 0xfacc15);
      for (const bx of [24.52, 26.18]) {
        addBox(hubGeo, bx, 11.8, 125.65, 0.07, 1.0, 2.3, 0, 0xbfe4ff);
        addBox(hubGeo, bx, 12.8, 125.65, 0.1, 0.08, 2.3, 0, 0x7c3aed, 0.4);
      }
      addBox(hubGeo, 25.35, 14.55, 125.65, 2.0, 0.1, 2.75, 0, 0xf1f5f9);
      addBox(hubGeo, 25.35, 14.65, 125.65, 0.2, 0.05, 2.6, 0, 0x7c3aed, 0.6);
      addSign('M2 → Pasar Lama · Peron 3', '#7c3aed', 2.4, 0.34, 25.35, 13.15, 124.35, 0);
      // lift tower B (NW): secondary M2 platform
      addLiftTower(11.7, 104.9, 15.15, 0x2563eb, 'LIFT · M2 → Pasar Lama · Peron 4');
      addBox(hubGeo, 13.35, 11.6, 105.6, 1.45, 0.17, 1.8, 0, 0xdbe2ea);
      addBox(hubGeo, 13.35, 11.77, 105.6, 1.2, 0.04, 0.4, 0, 0xfacc15);
      for (const bz of [104.72, 106.48]) {
        addBox(hubGeo, 13.35, 11.8, bz, 1.25, 1.0, 0.07, 0, 0xbfe4ff);
        addBox(hubGeo, 13.35, 12.8, bz, 1.25, 0.08, 0.1, 0, 0x2563eb, 0.4);
      }
      addBox(hubGeo, 13.35, 14.25, 105.6, 1.7, 0.1, 2.1, 0, 0xf1f5f9);
      addSign('M2 → Pasar Lama · Peron 4', '#2563eb', 2.4, 0.34, 13.35, 13.0, 106.72, 0);
      // escalator 1: hall -> tram platform (east side, landing cleanly south of the T1 shelter at z=111.5)
      const tramY = getGroundY(world, 25.15, 114.6) + 0.18;
      addBox(hubGeo, 23.95, floorTop - 0.1, 123.2, 1.5, 0.16, 1.7, 0, 0xdbe2ea);
      hubGlass.add(boxGeo(1.4, 2.1, 0.06), trs(23.95, floorTop + 1.15, 122.32));
      addBox(hubGeo, 23.95, floorTop + 2.32, 123.2, 1.6, 0.12, 1.9, 0, 0xf1f5f9);
      addEscalator(25.15, floorTop, 123.4, 25.15, tramY, 114.6, 0xdc2626, 1.9);
      addBox(hubGeo, 25.15, tramY - 0.12, 114.0, 2.6, 0.08, 1.9, 0, 0xfacc15);
      paintWalk(25.15, 114.2, 25.8, 111.9, 2.1);
      addSign('T1 → Menara Lestari · Peron 5', '#dc2626', 2.8, 0.38, 25.15, tramY + 2.35, 115.6, 0);
      // escalator 2: hall -> MRT M1 south platform side (west-north)
      const westTopY = getGroundY(world, 16.6, 102.8) + 0.18;
      addBox(hubGeo, 17.15, floorTop - 0.1, 112.6, 1.5, 0.16, 1.7, 0, 0xdbe2ea);
      addEscalator(16.6, floorTop, 112.6, 16.6, westTopY, 102.8, 0x2563eb);
      addBox(hubGeo, 16.6, westTopY - 0.1, 102.6, 2.3, 0.08, 2.2, 0, 0xfacc15);
      addSign('M1 → Selatan Permai · Peron 1-2', '#2563eb', 2.8, 0.38, 16.6, westTopY + 2.35, 104.2, 0);
      addSign('M1 → Stasiun Utara · Peron 1-2', '#2563eb', 2.8, 0.34, 16.6, westTopY + 1.92, 104.2, 0);
      paintWalk(16.6, 102.8, 16.6, 108.4, 1.8);
      paintWalk(16.6, 108.4, 13.4, 108.4, 1.8);
      paintWalk(12.2, 105.2, 13.4, 108.2, 1.5);
      // escalator 3: hall -> ground transfer gallery (west-south)
      const galZ = 132.9;
      const galY = getGroundY(world, 16.6, galZ) + 0.16;
      addBox(hubGeo, 17.15, floorTop - 0.1, 121.4, 1.5, 0.16, 1.7, 0, 0xdbe2ea);
      addEscalator(16.6, floorTop, 121.4, 16.6, galY, galZ, 0x16a34a);
      // covered ground transfer gallery from escalator landing to MRT M1 north platform house
      const galX0 = -13.4;
      const galX1 = 16.6;
      const galCx = (galX0 + galX1) / 2;
      const galLen = galX1 - galX0;
      const galFloorTop = galY + 0.12;
      addBox(hubGeo, galCx, galY - 0.12, galZ, galLen + 0.6, 0.24, 2.9, 0, 0xdbe2ea);
      addBox(hubGeo, galCx, galFloorTop, galZ, galLen, 0.035, 2.45, 0, 0xe2e8f0);
      addBox(hubGeo, galCx, galFloorTop + 0.035, galZ, galLen - 0.6, 0.04, 0.5, 0, 0xfacc15);
      addBox(hubGeo, galCx, galFloorTop, galZ - 0.95, galLen - 0.4, 0.04, 0.18, 0, 0x16a34a);
      addBox(hubGeo, galCx, galFloorTop, galZ + 0.95, galLen - 0.4, 0.04, 0.18, 0, 0x16a34a);
      const galRoofY = galFloorTop + 2.95;
      addBox(hubGeo, galCx, galRoofY, galZ, galLen + 0.75, 0.18, 3.1, 0, 0xf1f5f9);
      addBox(hubGeo, galCx, galRoofY + 0.18, galZ, galLen + 0.55, 0.1, 0.45, 0, 0x16a34a, 0.35);
      addBox(hubGeo, galCx, galRoofY - 0.08, galZ, galLen - 1.2, 0.05, 0.3, 0, 0xfff4cf, 0.95);
      for (let px = galX0 + 1.2; px < galX1; px += 4.2) {
        for (const pz of [galZ - 1.32, galZ + 1.32]) {
          const pgy = getGroundY(world, px, pz);
          addBox(hubGeo, px, pgy, pz, 0.14, galRoofY - pgy, 0.14, 0, 0x475569);
        }
      }
      for (let gx = galX0 + 1.6; gx < galX1 - 1.8; gx += 3.9) {
        for (const pz of [galZ - 1.31, galZ + 1.31]) {
          const gy0 = getGroundY(world, gx, pz);
          hubGlass.add(boxGeo(3.2, Math.max(1.6, galRoofY - gy0 - 0.55), 0.06), trs(gx, gy0 + 0.25 + Math.max(1.6, galRoofY - gy0 - 0.55) / 2, pz));
          addBox(hubGeo, gx - 1.7, gy0, pz, 0.13, Math.max(1.9, galRoofY - gy0 - 0.5), 0.13, 0, 0x475569);
          addBox(hubGeo, gx + 1.7, gy0, pz, 0.13, Math.max(1.9, galRoofY - gy0 - 0.5), 0.13, 0, 0x475569);
        }
      }
      addSign('TRANSFER · M1 ↔ M2 ↔ T1', '#0f172a', 4.8, 0.38, 1.2, galRoofY + 0.72, galZ, 0);
      addSign('→ PERON 1-5 · M1 · M2 · T1', '#16a34a', 3.6, 0.34, 14.2, galRoofY + 0.72, galZ, 0);
      addBox(hubGeo, galX1 + 0.6, galFloorTop - 0.05, galZ, 1.5, 0.1, 2.2, 0, 0xfacc15);
    }

    // ===== Transit 1 — Stasiun Utara: four platforms across two levels =====
    {
      const pTop = ELEVATED_RAIL_Y.mrt + RIDE_FLOOR_Y;
      const px = -5;
      const pz = -346.2;
      const gy = getGroundY(world, px, pz);
      const roofY = pTop + 3.1;
      // mirrored island platform between inner and outer MRT tracks
      addBox(hubGeo, px, pTop - 0.32, pz, ELEV_STATION.platformW, 0.32, 12.8, 0, 0xc7cdd5);
      for (const sx of [-1, 1]) {
        addBox(hubGeo, px + sx * 1.34, pTop + 0.01, pz, 0.34, 0.05, 12.6, 0, 0xfacc15);
        addBox(hubGeo, px + sx * 0.9, pTop + 0.01, pz, 0.12, 0.03, 12.0, 0, 0xf8fafc);
      }
      for (const cz of [-4.6, 4.6]) {
        addBox(hubGeo, px, gy, pz + cz, 0.55, pTop - gy - 0.32, 0.55, 0, 0x94a3b8);
      }
      for (const cz of [-5.75, 0, 5.75]) {
        for (const sx of [-1, 1]) {
          addBox(hubGeo, px + sx * 1.44, pTop, pz + cz, 0.14, 3.0, 0.14, 0, 0x334155);
        }
      }
      addBox(hubGeo, px, roofY - 0.12, pz, ELEV_STATION.platformW + 0.9, 0.24, 13.2, 0, 0xf1f5f9);
      addBox(hubGeo, px, roofY + 0.12, pz, ELEV_STATION.platformW + 0.4, 0.07, 12.8, 0, 0x2563eb);
      addBox(hubGeo, px, roofY - 0.25, pz, 0.28, 0.05, 10.4, 0, 0xfff4cf, 0.95);
      // benches
      for (const bz of [-2.6, 2.6]) {
        addBox(hubGeo, px - 0.72, pTop + 0.27, pz + bz, 0.46, 0.08, 1.9, 0, 0xd9b382);
        addBox(hubGeo, px - 0.93, pTop + 0.35, pz + bz, 0.07, 0.5, 1.9, 0, 0x64748b);
        addBox(hubGeo, px - 0.72, pTop + 0.02, pz + bz - 0.65, 0.3, 0.22, 0.1, 0, 0x475569);
        addBox(hubGeo, px - 0.72, pTop + 0.02, pz + bz + 0.65, 0.3, 0.22, 0.1, 0, 0x475569);
      }
      addSign('M1 → Selatan Permai · Peron 3-4', '#2563eb', 3.6, 0.4, px, roofY + 0.48, pz + 6.5, 0);
      addSign('M1 → Selatan Permai · Peron 3-4', '#2563eb', 3.6, 0.4, px, roofY + 0.48, pz - 6.5, 0);
      // south-end escalator alongside access stair corridor
      const zTop = -339.8;
      const zBottom = -326.9;
      const rise = pTop - gy;
      const steps = 42;
      const dz = (zBottom - zTop) / steps;
      const stepThick = Math.max(0.26, (rise / steps) * 1.35);
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps;
        const t1 = (i + 1) / steps;
        const y = gy + rise * t1;
        const z = zBottom + (zTop - zBottom) * (t0 + t1) * 0.5;
        addBox(hubGeo, px, y - stepThick, z, ELEV_STATION.endStairW, stepThick, Math.abs(dz) + 0.04, 0, 0x94a3b8);
      }
      // stair side walls & handrails (matched to widened endStairW)
      const halfEndW = ELEV_STATION.endStairW * 0.5;
      for (const sx of [-1, 1]) {
        const ox = px + sx * (halfEndW + 0.08);
        addBeam(hubGeo, ox, gy + 1.28, zBottom, ox, pTop + 1.28, zTop, 0.08, 0.09, 0x334155);
        addBeam(hubGeo, ox, gy + 0.72, zBottom, ox, pTop + 0.72, zTop, 0.06, 0.72, 0x64748b);
      }
      // pitched stair canopy + accent spine + supports
      addBeam(hubGeo, px, gy + 2.88, zBottom + 0.2, px, pTop + 2.92, zTop - 0.1, ELEV_STATION.endStairW + 0.44, 0.14, 0xf1f5f9);
      addBeam(hubGeo, px, gy + 2.98, zBottom + 0.2, px, pTop + 3.02, zTop - 0.1, 0.26, 0.06, 0x2563eb, 0.65);
      addBeam(hubGeo, px, gy + 2.76, zBottom + 0.3, px, pTop + 2.8, zTop - 0.2, 0.26, 0.04, 0xfff4cf, 0.95);
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const pzz = zBottom + (zTop - zBottom) * t;
        const pyy = gy + rise * t;
        for (const sx of [-1, 1]) {
          addBox(hubGeo, px + sx * (halfEndW + 0.12), pyy, pzz, 0.07, 2.7, 0.07, 0, 0x334155);
        }
      }
      // illuminated tap-out barriers + landing pad
      addBox(hubGeo, px, gy, zBottom + 0.75, ELEV_STATION.endStairW + 0.7, 0.13, 2.3, 0, 0xdbe2ea);
      addBox(hubGeo, px, gy + 0.13, zBottom + 0.75, ELEV_STATION.endStairW + 0.25, 0.04, 1.9, 0, 0xfacc15);
      for (const sx of [-1, 1]) {
        addBox(hubGeo, px + sx * 0.95, gy + 0.13, zBottom + 0.05, 0.2, 0.94, 0.72, 0, 0xcbd5e1);
        addBox(hubGeo, px + sx * 0.95, gy + 1.07, zBottom - 0.1, 0.14, 0.04, 0.2, 0, 0x22c55e, 1.25);
        addBox(hubGeo, px + sx * 0.95, gy + 1.07, zBottom + 0.2, 0.14, 0.04, 0.2, 0, 0x38bdf8, 1.25);
        addBox(hubGeo, px + sx * 1.25, gy + 0.13, zBottom + 0.05, 0.07, 2.3, 0.07, 0, 0x334155);
      }
      addBox(hubGeo, px, gy + 2.4, zBottom + 0.05, ELEV_STATION.endStairW + 0.1, 0.16, 0.18, 0, 0x15803d);
      addSign('MRT M1 · TAP OUT', '#15803d', 1.8, 0.28, px, gy + 2.95, zBottom + 0.05, 0);
      addSign('↑ M1 → Selatan Permai · Peron 3-4', '#2563eb', 3.8, 0.38, px, gy + 3.35, zBottom + 0.4, 0);
      // yellow ground walking link MRT <-> K1 commuter hub
      paintWalk(px, zBottom + 1.4, 25.8, -326.8, 2.8);
      paintWalk(13.4, -337.6, 25.8, -337.6, 2.2);
      paintWalk(25.8, -326.8, 25.8, -408.2, 2.9);
      paintWalk(25.8, -408.2, 37.2, -408.2, 2.7);
      // wayfinding arches
      const archX = (ax: number, az: number, span: number, label: string, bg: string) => {
        const agy = getGroundY(world, ax, az);
        for (const sx of [-1, 1]) {
          addBox(hubGeo, ax + sx * (span / 2), agy, az, 0.18, 3.55, 0.18, 0, 0x334155);
          addBox(hubGeo, ax + sx * (span / 2), agy, az, 0.34, 0.16, 0.34, 0, 0x64748b);
        }
        addBox(hubGeo, ax, agy + 3.55, az, span + 0.6, 0.26, 0.24, 0, 0xf1f5f9);
        addBox(hubGeo, ax, agy + 3.66, az, span + 0.3, 0.1, 0.28, 0, 0x2563eb, 0.4);
        addSign(label, bg, span - 0.25, 0.42, ax, agy + 3.2, az + 0.14, 0);
        addSign(label, bg, span - 0.25, 0.42, ax, agy + 3.2, az - 0.14, Math.PI);
      };
      const archZ = (ax: number, az: number, span: number, label: string, bg: string) => {
        const agy = getGroundY(world, ax, az);
        for (const sz of [-1, 1]) {
          addBox(hubGeo, ax, agy, az + sz * (span / 2), 0.18, 3.55, 0.18, 0, 0x334155);
          addBox(hubGeo, ax, agy, az + sz * (span / 2), 0.34, 0.16, 0.34, 0, 0x64748b);
        }
        addBox(hubGeo, ax, agy + 3.55, az, 0.24, 0.26, span + 0.6, 0, 0xf1f5f9);
        addBox(hubGeo, ax, agy + 3.66, az, 0.28, 0.1, span + 0.3, 0, 0xdb2777, 0.4);
        addSign(label, bg, span - 0.25, 0.42, ax + 0.14, agy + 3.2, az, Math.PI / 2);
        addSign(label, bg, span - 0.25, 0.42, ax - 0.14, agy + 3.2, az, -Math.PI / 2);
      };
      archX(25.8, -333.5, 5.4, 'M1 → Selatan Permai · Peron 3-4', '#2563eb');
      archX(25.8, -394.0, 5.4, '→ M1 PERON 3-4 · → K1 PERON 1-2', '#1d4ed8');
      archZ(34.0, -408.2, 5.0, 'K1 → Gerbang Kebun · Peron 1-2', '#db2777');
      // K1 connection pad + hub sign at commuter house approach
      const k1y = getGroundY(world, 37.2, -408.2);
      addBox(hubGeo, 37.2, k1y, -408.2, 2.4, 0.12, 3.0, 0, 0xdbe2ea);
      addBox(hubGeo, 37.2, k1y + 0.12, -408.2, 2.0, 0.04, 2.6, 0, 0xfacc15);
      addSign('K1 → Gerbang Kebun · Peron 1-2', '#db2777', 3.2, 0.36, 35.8, k1y + 2.65, -408.2, Math.PI / 2);
      // benches / lamps along ground link
      for (const [lx, lz] of [
        [24.0, -344.5],
        [27.6, -353.5],
        [24.0, -366.0],
        [27.6, -377.0],
        [24.0, -388.5],
        [27.6, -399.5],
      ] as const) {
        const lgy = getGroundY(world, lx, lz);
        addBox(hubGeo, lx, lgy, lz, 0.13, 3.15, 0.13, 0, 0x334155);
        addBox(hubGeo, lx, lgy + 3.15, lz, 0.32, 0.32, 0.32, 0, 0xffe9a8, 1.15);
        addBox(hubGeo, lx + (lx < 25.8 ? 0.85 : -0.85), lgy + 0.22, lz, 0.45, 0.08, 1.5, 0, 0xd9b382);
        addBox(hubGeo, lx + (lx < 25.8 ? 0.64 : -0.64), lgy + 0.1, lz, 0.36, 0.2, 0.12, 0, 0x475569);
      }
    }

    // ===== Transit 4 — Harapan Barat: shaded & signed K1 ↔ D3 ↔ L1 transfer corridor =====
    {
      const addCoveredLink = (x0: number, z0: number, x1: number, z1: number, width: number, accent: number) => {
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        const mx = (x0 + x1) * 0.5;
        const mz = (z0 + z1) * 0.5;
        const yaw = Math.atan2(dx, dz);
        const gy = getGroundY(world, mx, mz);
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        // Paved walkway & yellow tactile strip
        addBox(hubGeo, mx, gy + 0.04, mz, width, 0.12, len + 0.4, yaw, 0xdbe2ea);
        addBox(hubGeo, mx, gy + 0.11, mz, 0.42, 0.03, len - 0.6, yaw, 0xfacc15);
        // Shaded white/accent canopy roof + warm LED light strip
        const roofY = gy + 3.05;
        addBox(hubGeo, mx, roofY, mz, width + 0.65, 0.16, len + 0.6, yaw, 0xf1f5f9);
        addBox(hubGeo, mx, roofY + 0.13, mz, 0.36, 0.08, len + 0.4, yaw, accent);
        addBox(hubGeo, mx, roofY - 0.09, mz, 0.28, 0.04, Math.max(2, len - 1.2), yaw, 0xfff4cf, 0.9);
        // Outer steel support posts + resting bench halfway
        const spans = Math.max(2, Math.round(len / 7.5));
        for (let i = 0; i <= spans; i++) {
          const t = i / spans - 0.5;
          const px = mx + dx * t;
          const pz = mz + dz * t;
          const pgy = getGroundY(world, px, pz);
          for (const side of [-1, 1]) {
            const ox = side * (width * 0.5 + 0.12);
            addBox(hubGeo, px + ox * c, pgy, pz - ox * s, 0.13, roofY - pgy, 0.13, yaw, 0x334155);
          }
        }
      };

      // West shaded corridor: K1 Harapan Barat (-404, -32) -> D3 Harapan Barat (-368, -18)
      addCoveredLink(-404.0, -32.0, -368.0, -18.0, 2.8, 0xdb2777);
      // Ground yellow crosswalk link across the -360 road (clear of traffic)
      paintWalk(-368.0, -18.0, -352.0, -12.5, 2.6);
      // East shaded corridor: road edge (-352, -12.5) -> L1 Harapan Barat (-332, -9.8)
      addCoveredLink(-352.0, -12.5, -332.0, -9.8, 2.8, 0x0d9488);

      // Clear wayfinding portals at K1, D3, and L1 transfer mouths
      const hbArch = (ax: number, az: number, label: string, bg: string, rotY: number) => {
        const agy = getGroundY(world, ax, az);
        const c = Math.cos(rotY);
        const s = Math.sin(rotY);
        for (const side of [-1, 1]) {
          addBox(hubGeo, ax + side * 1.85 * c, agy, az - side * 1.85 * s, 0.16, 3.65, 0.16, rotY, 0x334155);
        }
        addBox(hubGeo, ax, agy + 3.65, az, 4.1, 0.24, 0.24, rotY, 0xf1f5f9);
        addSign(label, bg, 3.7, 0.42, ax, agy + 3.25, az, rotY);
      };
      hbArch(-403.5, -31.8, '→ D3 & L1 · TRANSFER HARAPAN BARAT', '#db2777', Math.PI / 2);
      hbArch(-368.5, -18.2, '← K1 · → L1 · HALTE D3', '#0f172a', Math.PI / 2);
      hbArch(-333.0, -9.9, '← K1 & D3 · TRANSFER HARAPAN BARAT', '#0d9488', Math.PI / 2);
    }
  }
  const hubArchMesh = spatialSolid(hubGeo, 0xffffff, { castShadow: false });
  if (!hubGlass.empty) staticGlass.add(hubGlass.build());

  for (const l of world.lamps) {
    if (co.due()) await co.wait();
    const base = getGroundY(world, l.x, l.z);
    const dir = l.z < 0 ? 1 : -1;
    const c = chunkAt(l.x, l.z);
    c.detail.add(cylGeo(0.07, 0.1, 5.2, 6), trs(l.x, base + 2.6, l.z), 0x3a4048);
    c.detail.add(boxGeo(0.14, 0.1, 0.9), trs(l.x, base + 5.2, l.z + dir * 0.4), 0x3a4048);
    c.detail.add(boxGeo(0.42, 0.14, 0.6), trs(l.x, base + 5.1, l.z + dir * 0.78), 0xfff3c9, 0.7);
  }

  // ---------- sidewalk comfort furniture: shade pergolas, benches, planters, tree rings, bins & lamps ----------
  const spSteel = 0x334155;
  const spWood = 0x9f6b41;
  const spStone = 0x94a3b8;
  const spSoil = 0x4b3b2c;
  const spLeaf = 0x3f8f47;
  const spLeafLight = 0x5aad52;
  for (const sp of world.streetProps) {
    if (co.due()) await co.wait();
    const y = sp.y ?? WORLD.slabH;
    const c = chunkAt(sp.x, sp.z);
    const base = trs(sp.x, y, sp.z, sp.rot);
    const L = (lx: number, ly: number, lz: number, ry = 0, rx = 0, rz = 0) =>
      new Mat4().copy(base).multiply(trs(lx, ly, lz, ry, 1, rx, rz));

    if (sp.kind === 'canopy') {
      const len = sp.len;
      const w = sp.w;
      const accent = sp.accent ?? 0x0e7490;
      const isIndustrial = sp.style === 'industrial';
      const hz = w * 0.5 - 0.24;
      const colH = isIndustrial ? 4.55 : 5.05;
      const beamY = colH + 0.06;
      const bayXs = canopyBayOffsets(len);

      // Clean soaring steel bay columns + concrete plinth bases + longitudinal knee-brace brackets (100% walk-through underneath)
      for (let i = 0; i < bayXs.length; i++) {
        const lx = bayXs[i];
        for (const lz of [-hz, hz]) {
          c.detail.add(boxGeo(0.28, 0.16, 0.28), L(lx, 0.08, lz), 0x64748b);
          c.detail.add(boxGeo(0.16, colH, 0.16), L(lx, colH * 0.5, lz), spSteel);
          if (!isIndustrial) {
            if (i < bayXs.length - 1) {
              c.detail.add(boxGeo(0.08, 0.78, 0.08), L(lx + 0.28, colH - 0.36, lz, 0, 0, -0.78), spSteel);
            }
            if (i > 0) {
              c.detail.add(boxGeo(0.08, 0.78, 0.08), L(lx - 0.28, colH - 0.36, lz, 0, 0, 0.78), spSteel);
            }
          }
        }
        // Transverse steel rafter connecting left and right columns
        c.detail.add(boxGeo(0.13, 0.15, w - 0.24), L(lx, beamY, 0), spSteel);
      }

      // Continuous longitudinal steel fascia eaves along both sides
      for (const lz of [-hz, hz]) {
        c.detail.add(boxGeo(len + 0.12, 0.24, 0.16), L(0, beamY + 0.04, lz), accent);
      }

      if (isIndustrial) {
        // Raised monopitch corrugated-look steel shelter sloping gently toward the curb
        const roofSpan = w + 0.58;
        const slope = 0.08;
        const trimDrop = Math.sin(slope) * roofSpan * 0.48;
        c.detail.add(boxGeo(len + 0.42, 0.1, roofSpan), L(0, beamY + 0.28, 0, 0, -slope), 0xcbd5e1);
        c.detail.add(boxGeo(len + 0.48, 0.06, 0.18), L(0, beamY + 0.29 + trimDrop, roofSpan * 0.48), accent);
        c.detail.add(boxGeo(len + 0.48, 0.06, 0.18), L(0, beamY + 0.29 - trimDrop, -roofSpan * 0.48), accent);
        c.detail.add(boxGeo(len - 1.2, 0.04, 0.2), L(0, beamY - 0.05, 0), 0xfff3c9, 0.65);
      } else {
        // Grand double-pitched tropical gable roof raised high above the sidewalk (cool reflective deck + district ridge)
        const halfRun = w * 0.5 + 0.42;
        const rise = halfRun * 0.193;
        const slope = Math.atan2(rise, halfRun);
        const panelDepth = Math.hypot(halfRun, rise);
        const eaveY = beamY + 0.16;
        const midY = eaveY + rise * 0.5;
        c.detail.add(boxGeo(len + 0.52, 0.1, panelDepth), L(0, midY, halfRun * 0.5, 0, slope), 0xf8fafc);
        c.detail.add(boxGeo(len + 0.52, 0.1, panelDepth), L(0, midY, -halfRun * 0.5, 0, -slope), 0xf1f5f9);
        // District-colored ridge cap & rain drip edges
        c.detail.add(boxGeo(len + 0.56, 0.14, 0.32), L(0, eaveY + rise + 0.04, 0), accent);
        c.detail.add(boxGeo(len + 0.54, 0.1, 0.14), L(0, eaveY - 0.02, halfRun), accent);
        c.detail.add(boxGeo(len + 0.54, 0.1, 0.14), L(0, eaveY - 0.02, -halfRun), accent);

        // Warm tropical timber louver ceiling slats spanning cleanly under the gable
        const slatCount = Math.max(4, Math.floor(len / 1.9));
        for (let i = 0; i <= slatCount; i++) {
          const sx = -len * 0.5 + 0.5 + ((len - 1.0) * i) / slatCount;
          c.detail.add(boxGeo(0.11, 0.09, w - 0.52), L(sx, beamY - 0.04, 0), spWood);
        }

        // Continuous warm underside LED strip down the walkway centerline for inviting night walks
        c.detail.add(boxGeo(len - 1.6, 0.05, 0.24), L(0, beamY - 0.11, 0), 0xfff3c9, 0.82);
      }
    } else if (sp.kind === 'bench') {
      const bl = sp.len;
      // Dark steel legs & armrests
      for (const ox of [-bl * 0.4, bl * 0.4]) {
        c.detail.add(boxGeo(0.08, 0.42, 0.46), L(ox, 0.21, 0), spSteel);
        c.detail.add(boxGeo(0.06, 0.44, 0.06), L(ox, 0.62, -0.2, 0, -0.18), spSteel);
      }
      // Timber seat slats + angled backrest
      c.detail.add(boxGeo(bl, 0.075, 0.48), L(0, 0.45, 0.02), spWood);
      c.detail.add(boxGeo(bl, 0.36, 0.065), L(0, 0.72, -0.21, 0, -0.18), spWood);
    } else if (sp.kind === 'planter') {
      const len = sp.len;
      const w = sp.w;
      const spLeafDark = 0x2d6e36;
      const spFlowerWarm = 0xf59e0b;
      const spFlowerPink = 0xe11d48;
      // Stone planter trough with dark soil bed & subtle top coping lip
      c.detail.add(boxGeo(len, 0.44, w), L(0, 0.22, 0), spStone);
      c.detail.add(boxGeo(len + 0.08, 0.07, w + 0.08), L(0, 0.44, 0), 0xcbd5e1);
      c.detail.add(boxGeo(len - 0.16, 0.06, w - 0.16), L(0, 0.46, 0), spSoil);
      // Lush multi-tiered tropical shrubs & flowering accents
      const bushes = Math.max(2, Math.round(len / 0.82));
      for (let i = 0; i < bushes; i++) {
        const lx = -len * 0.5 + 0.46 + ((len - 0.92) * i) / Math.max(1, bushes - 1);
        const h = 0.36 + (i % 3) * 0.14;
        const leafCol = i % 3 === 0 ? spLeafDark : i % 2 === 0 ? spLeaf : spLeafLight;
        c.detail.add(boxGeo(0.68, h, w * 0.72), L(lx, 0.48 + h * 0.5, 0), leafCol);
        if (i % 2 === 1 && len >= 3.2) {
          c.detail.add(boxGeo(0.42, 0.32, w * 0.46), L(lx, 0.48 + h + 0.12, (i % 4 === 1 ? 1 : -1) * 0.08), spLeafLight);
        }
        if (i % 3 === 1) {
          c.detail.add(boxGeo(0.24, 0.16, 0.24), L(lx + 0.12, 0.52 + h, (i % 2 === 0 ? 1 : -1) * 0.1), i % 2 === 0 ? spFlowerPink : spFlowerWarm);
        }
      }
    } else if (sp.kind === 'tree-ring') {
      // Crisp stone tree pit frame sitting neatly under sidewalk shade trees
      c.detail.add(boxGeo(1.56, 0.16, 1.56), L(0, 0.08, 0), spStone);
      c.detail.add(boxGeo(1.24, 0.18, 1.24), L(0, 0.09, 0), spSoil);
    } else if (sp.kind === 'bin') {
      c.detail.add(cylGeo(0.22, 0.19, 0.66, 8), L(0, 0.33, 0), spSteel);
      c.detail.add(cylGeo(0.23, 0.23, 0.08, 8), L(0, 0.64, 0), 0x10b981);
    } else if (sp.kind === 'lamp') {
      c.detail.add(cylGeo(0.055, 0.08, 3.65, 6), L(0, 1.825, 0), 0x334155);
      c.detail.add(boxGeo(0.14, 0.08, 0.52), L(0, 3.68, -0.22), 0x334155);
      c.detail.add(boxGeo(0.32, 0.11, 0.42), L(0, 3.6, -0.4), 0xfff3c9, 0.78);
    } else if (sp.kind === 'village-shelter') {
      const len = sp.len;
      const w = sp.w;
      const isTrail = sp.style === 'trail' || w <= 2.95;
      const roofW = isTrail ? w + 0.95 : w + 0.69;
      const postH = isTrail ? 4.15 : 4.55;
      const tileCol = sp.accent ?? 0xa8442e;
      const woodPost = 0x6b4a2f;
      const woodBeam = 0x8b5e3c;
      const woodTrim = 0x5c3c24;
      const hz = w * 0.5 - (isTrail ? 0.08 : 0.12);
      const bayXs = canopyBayOffsets(len);
      const cs = Math.cos(sp.rot);
      const sn = Math.sin(sp.rot);
      const relGroundY = (lx: number, lz: number) =>
        isTrail ? hillHeightAt(world.hills, sp.x + lx * cs + lz * sn, sp.z - lx * sn + lz * cs) + WORLD.trailLift - y : 0;

      const bayBeamYs: number[] = [];
      for (let i = 0; i < Math.max(1, bayXs.length - 1); i++) {
        const lxMid = bayXs.length > 1 ? (bayXs[i] + bayXs[i + 1]) * 0.5 : 0;
        bayBeamYs.push(relGroundY(lxMid, 0) + postH);
      }

      // Multi-bay carved stone plinths, tall hardwood posts & diagonal Nusantara knee-brace brackets
      for (let i = 0; i < bayXs.length; i++) {
        const lx = bayXs[i];
        const prevBeamY = i > 0 ? bayBeamYs[i - 1] : bayBeamYs[0];
        const nextBeamY = i < bayBeamYs.length ? bayBeamYs[i] : bayBeamYs[bayBeamYs.length - 1];
        const topBeamY = isTrail ? Math.max(prevBeamY, nextBeamY) : postH;

        for (const lz of [-hz, hz]) {
          const baseY = relGroundY(lx, lz);
          const colLen = Math.max(1.2, topBeamY - baseY + 0.06);
          c.detail.add(boxGeo(0.3, 0.18, 0.3), L(lx, baseY + 0.09, lz), 0x9c8e78);
          c.detail.add(cylGeo(0.095, 0.115, colLen, 8), L(lx, baseY + colLen * 0.5, lz), woodPost);
          if (i < bayXs.length - 1) {
            c.detail.add(boxGeo(0.08, 0.84, 0.08), L(lx + 0.3, nextBeamY - 0.38, lz, 0, 0, -0.78), woodBeam);
          }
          if (i > 0) {
            c.detail.add(boxGeo(0.08, 0.84, 0.08), L(lx - 0.3, prevBeamY - 0.38, lz, 0, 0, 0.78), woodBeam);
          }
        }
        c.detail.add(boxGeo(0.14, 0.16, w - 0.08), L(lx, topBeamY + 0.04, 0), woodBeam);
      }

      const halfRun = roofW * 0.5 + 0.22;
      const rise = isTrail ? 0.72 : halfRun * 0.347;
      const slope = Math.atan2(rise, halfRun);
      const panelDepth = Math.hypot(halfRun, rise);

      const renderRoofSpan = (cx: number, spanLen: number, beamY: number) => {
        for (const lz of [-hz, hz]) {
          c.detail.add(boxGeo(spanLen + 0.16, 0.16, 0.14), L(cx, beamY + 0.02, lz), woodBeam);
        }
        const eaveY = beamY + 0.14;
        const midY = eaveY + rise * 0.5;
        c.detail.add(boxGeo(spanLen + 0.48, 0.09, panelDepth), L(cx, midY, halfRun * 0.5, 0, slope), tileCol);
        c.detail.add(boxGeo(spanLen + 0.48, 0.09, panelDepth), L(cx, midY, -halfRun * 0.5, 0, -slope), tileCol);
        // Dark timber ridge cap & warm sandstone-brown fascia eaves
        c.detail.add(boxGeo(spanLen + 0.56, 0.13, 0.28), L(cx, eaveY + rise + 0.03, 0), woodTrim);
        c.detail.add(boxGeo(spanLen + 0.5, 0.09, 0.14), L(cx, eaveY - 0.02, halfRun), woodTrim);
        c.detail.add(boxGeo(spanLen + 0.5, 0.09, 0.14), L(cx, eaveY - 0.02, -halfRun), woodTrim);

        // Exposed underside timber louver rafters
        const slatCount = Math.max(3, Math.floor(spanLen / 1.8));
        for (let si = 0; si <= slatCount; si++) {
          const sx = cx - spanLen * 0.5 + 0.4 + ((spanLen - 0.8) * si) / slatCount;
          c.detail.add(boxGeo(0.1, 0.08, w - 0.2), L(sx, beamY - 0.03, 0), woodPost);
        }
        // Continuous warm amber underside walkway lantern strip
        c.detail.add(boxGeo(Math.max(1.2, spanLen - 1.0), 0.045, 0.22), L(cx, beamY - 0.09, 0), 0xffe29a, 0.78);
      };

      if (isTrail && bayXs.length > 1) {
        for (let i = 0; i < bayXs.length - 1; i++) {
          const a = i === 0 ? -len * 0.5 : bayXs[i];
          const b = i === bayXs.length - 2 ? len * 0.5 : bayXs[i + 1];
          renderRoofSpan((a + b) * 0.5, b - a + 0.18, bayBeamYs[i]);
        }
      } else {
        renderRoofSpan(0, len, postH);
      }
    } else if (sp.kind === 'village-bench') {
      const bl = sp.len;
      for (const ox of [-bl * 0.38, bl * 0.38]) {
        c.detail.add(boxGeo(0.1, 0.42, 0.42), L(ox, 0.21, 0), 0x5c3e26);
      }
      c.detail.add(boxGeo(bl, 0.085, 0.46), L(0, 0.44, 0.02), 0x9c7248);
      c.detail.add(boxGeo(bl, 0.32, 0.07), L(0, 0.68, -0.19, 0, -0.16), 0x8b5e3c);
    } else if (sp.kind === 'village-planter') {
      const len = sp.len;
      const w = sp.w;
      c.detail.add(boxGeo(len, 0.38, w), L(0, 0.19, 0), 0x9c8e78);
      c.detail.add(boxGeo(len + 0.06, 0.06, w + 0.06), L(0, 0.38, 0), 0xb8966e);
      c.detail.add(boxGeo(len - 0.14, 0.05, w - 0.14), L(0, 0.4, 0), spSoil);
      const bushes = Math.max(2, Math.round(len / 0.75));
      for (let i = 0; i < bushes; i++) {
        const lx = -len * 0.5 + 0.4 + ((len - 0.8) * i) / Math.max(1, bushes - 1);
        const h = 0.32 + (i % 2) * 0.12;
        c.detail.add(boxGeo(0.56, h, w * 0.72), L(lx, 0.42 + h * 0.5, 0), i % 2 === 0 ? spLeaf : spLeafLight);
        if (i % 2 === 0) {
          c.detail.add(boxGeo(0.22, 0.14, 0.22), L(lx + 0.06, 0.46 + h, 0.05), i % 4 === 0 ? 0xf59e0b : 0xe11d48);
        }
      }
    } else if (sp.kind === 'village-lamp') {
      c.detail.add(cylGeo(0.05, 0.075, 3.25, 6), L(0, 1.625, 0), 0x443528);
      c.detail.add(boxGeo(0.11, 0.09, 0.44), L(0, 3.26, -0.18), 0x5c3c24);
      c.detail.add(boxGeo(0.28, 0.18, 0.28), L(0, 3.12, -0.34), 0xffe8a3, 0.86);
      c.detail.add(boxGeo(0.34, 0.08, 0.34), L(0, 3.23, -0.34), 0x3b2a1e);
    }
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
  {
    const hedgeGb = new GeoBuilder();
    for (const sz of [-894, 894]) hedgeGb.add(boxGeo(1788, 1.1, 1.3), trs(0, 0.55, sz), 0x4e7c39);
    for (const sx of [-894, 894]) hedgeGb.add(boxGeo(1.3, 1.1, 1788), trs(sx, 0.55, 0), 0x4e7c39);
    scene.addChild(solid(gfx, hedgeGb.build()));
  }

  const stopShelters = new SpatialBuilder(90);
  const mergeProps = (
    x: number,
    z: number,
    parts: { solid: GeoBuilder; glass: GeoBuilder; signs: SignSpec[]; art: ArtSpec[] },
    toStopLayer = false,
  ) => {
    if (toStopLayer) stopShelters.add(parts.solid.build());
    else chunkAt(x, z).detail.add(parts.solid.build());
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
    gateOutX: number;
    gateOutZ: number;
    openIn: number;
    openOut: number;
    flaps: { idx: number; x: number; y: number; z: number; yaw: number; side: number; w: number; role: 'in' | 'out' }[];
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
      mergeProps(house.x, house.z, stopPropParts(stop, gy, line.name, route), true);
      const layout = railStationLayout(stop, gy);
      if (layout) {
        flapGroups.push({
          lineId: line.id,
          stopId: stop.id,
          stopS: stop.s,
          gateX: layout.gateX,
          gateZ: layout.gateZ,
          gateOutX: layout.gateOutX,
          gateOutZ: layout.gateOutZ,
          openIn: 0,
          openOut: 0,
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
  for (const pl of PLACES) {
    const gy = getGroundY(world, pl.x, pl.z);
    const sgy = getGroundY(world, pl.stopX, pl.stopZ);
    mergeProps(pl.x, pl.z, placePropParts(pl, gy, sgy));
  }

  // ---------- chunk meshes ----------

  const pushLodAabb = (mesh: Mesh, b: Aabb, far: number) => {
    lodMeshes.push({ mesh, minX: b.min[0], maxX: b.max[0], minZ: b.min[2], maxZ: b.max[2], far });
  };
  const crown = crownGeo();
  const pineCrown = pineCrownGeo();
  for (let i = 0; i < chunks.length; i++) {
    if (co.due()) await co.wait();
    const c = chunks[i];
    if (c.boxes.length) {
      const data = makeInstanced(gl, boxGeo(1, 1, 1), c.boxes.length, true, true);
      c.boxes.forEach((b, k) => {
        data.setMatrix(k, b.m);
        data.setColor(k, b.color);
        data.setParam(k, b.param[0], b.param[1], b.param[2], b.param[3]);
      });
      data.flush();
      const mesh = instancedMesh(gfx, data, gfx.building, true, c.boxBounds.sphere());
      scene.addChild(mesh);
      pushLodAabb(mesh, c.boxBounds, VIEW.fadeEnd);
    }
    if (c.trunks.length) {
      const data = makeInstanced(gl, cylGeo(0.17, 0.27, 2.7, 6), c.trunks.length, false);
      c.trunks.forEach((m, k) => data.setMatrix(k, m));
      data.flush();
      const mesh = instancedMesh(gfx, data, gfx.litInst, true, c.trunkBounds.sphere());
      setLitMaterial(mesh, gfx.litInst, 0x6b4a2f);
      scene.addChild(mesh);
      pushLodAabb(mesh, c.trunkBounds, VIEW.fadeEnd);
    }
    if (c.crowns.length) {
      const data = makeInstanced(gl, crown, c.crowns.length, true);
      c.crowns.forEach((t, k) => {
        data.setMatrix(k, t.m);
        data.setColor(k, t.color);
      });
      data.flush();
      const mesh = instancedMesh(gfx, data, gfx.foliage, true, c.crownBounds.sphere());
      scene.addChild(mesh);
      pushLodAabb(mesh, c.crownBounds, VIEW.fadeEnd);
    }
    if (c.pines.length) {
      const data = makeInstanced(gl, pineCrown, c.pines.length, true);
      c.pines.forEach((t, k) => {
        data.setMatrix(k, t.m);
        data.setColor(k, t.color);
      });
      data.flush();
      const mesh = instancedMesh(gfx, data, gfx.foliage, true, c.pineBounds.sphere());
      scene.addChild(mesh);
      pushLodAabb(mesh, c.pineBounds, VIEW.fadeEnd);
    }
    if (!c.detail.empty) {
      // Buildings, trees and vehicles cast the readable shadows; chunk props are too big to
      // cull against the small shadow frustum and would re-rasterize 40k+ triangles per chunk.
      spatialSolid(c.detail, 0xffffff, {
        castShadow: false,
        far: VIEW.detailFar,
        fade: [VIEW.detailFadeStart, VIEW.detailFar],
      });
    }
    if (!c.decals.empty) {
      const mesh = decalMesh(gfx, c.decals.build(), VIEW.decalFadeStart, VIEW.decalFar);
      scene.addChild(mesh);
      mesh.geometry.computeBoundingSphere();
      const b = mesh.geometry.bounds;
      lodMeshes.push({ mesh, minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, far: VIEW.decalFar });
    }
  }

  if (!stopShelters.empty) {
    spatialSolid(stopShelters, 0xffffff, {
      castShadow: false,
      far: VIEW.fadeEnd,
      fade: [VIEW.fadeStart, VIEW.fadeEnd],
    });
  }
  if (!staticGlass.empty) scene.addChild(glassMesh(gfx, staticGlass.build(), 0xbfe4ff, 0.22));

  // every sign and landmark label in the world shares one atlas texture
  const allSignSpecs = [...signs, ...extraSigns.map((e) => e.spec), ...hubSigns];
  const uniqueSigns = new Set(allSignSpecs.map((s) => `${s.text}|${s.bg}|${s.fg ?? '#ffffff'}`)).size;
  const atlas = new SpriteAtlas(gl, uniqueSigns, world.labels.length);
  const signFade = [VIEW.signFadeStart, VIEW.signFar];
  const artFade = [VIEW.artFadeStart, VIEW.artFar];
  const labelFade = [VIEW.labelFadeStart, VIEW.labelFar];
  if (signs.length) {
    const gb = new GeoBuilder();
    for (let i = 0; i < signs.length; i++) {
      if ((i & 63) === 63 && co.due()) await co.wait();
      gb.add(atlas.quad(signs[i]));
    }
    const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build(), { uv: true, tint: false }), program: gfx.unlitTex, frustumCulled: false });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = atlas.texture();
      gfx.unlitTex.uniforms.uFade.value = signFade;
    });
    scene.addChild(mesh);
  }
  // Attach skybridge / Peron 2 / underpass signs directly to their matching mode-toggled mesh
  const signBuckets: { parent: Transform; specs: SignSpec[] }[] = [
    { parent: k1SkybridgeMesh, specs: extraSigns.filter((e) => e.lineId === 'k1' && e.kind === 'sb').map((e) => e.spec) },
    { parent: mrtSkybridgeMesh, specs: extraSigns.filter((e) => e.lineId === 'mrt' && e.kind === 'sb').map((e) => e.spec) },
    { parent: lrtSkybridgeMesh, specs: extraSigns.filter((e) => e.lineId === 'lrt' && e.kind === 'sb').map((e) => e.spec) },
    { parent: m2SkybridgeMesh, specs: extraSigns.filter((e) => e.lineId === 'm2' && e.kind === 'sb').map((e) => e.spec) },
    { parent: mrtUnderpassMesh, specs: extraSigns.filter((e) => e.lineId === 'mrt' && e.kind === 'up').map((e) => e.spec) },
    { parent: lrtUnderpassMesh, specs: extraSigns.filter((e) => e.lineId === 'lrt' && e.kind === 'up').map((e) => e.spec) },
    { parent: m2UnderpassMesh, specs: extraSigns.filter((e) => e.lineId === 'm2' && e.kind === 'up').map((e) => e.spec) },
  ];
  for (const b of signBuckets) {
    if (!b.specs.length) continue;
    const gb = new GeoBuilder();
    for (const sp of b.specs) gb.add(atlas.quad(sp));
    const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build(), { uv: true, tint: false }), program: gfx.unlitTex, frustumCulled: true });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = atlas.texture();
      gfx.unlitTex.uniforms.uFade.value = signFade;
    });
    b.parent.addChild(mesh);
  }
  if (hubSigns.length) {
    const gb = new GeoBuilder();
    for (const sp of hubSigns) gb.add(atlas.quad(sp));
    const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build(), { uv: true, tint: false }), program: gfx.unlitTex, frustumCulled: true });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = atlas.texture();
      gfx.unlitTex.uniforms.uFade.value = signFade;
    });
    hubArchMesh.addChild(mesh);
  }

  if (artSpecs.length) {
    const artAtlas = new StopArtAtlas(gl, artSpecs);
    const gb = new GeoBuilder();
    for (let i = 0; i < artSpecs.length; i++) {
      if (co.due()) await co.wait();
      gb.add(artAtlas.quad(artSpecs[i]));
    }
    const mesh = new Mesh(gl, { geometry: makeGeometry(gl, gb.build(), { uv: true, tint: false }), program: gfx.unlitTex, frustumCulled: false });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = artAtlas.texture();
      gfx.unlitTex.uniforms.uFade.value = artFade;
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
    const geo = makeGeometry(gl, raw, { uv: true, tint: false });
    const mesh = new Mesh(gl, { geometry: geo, program: gfx.unlitTex, frustumCulled: false });
    mesh.onBeforeRender(() => {
      gfx.unlitTex.uniforms.uTex.value = atlas.texture();
      gfx.unlitTex.uniforms.uFade.value = labelFade;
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
    curSpeed: number;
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
    const baseSpd = 11.5 + (i % 5) * 1.4;
    carInstData.setColor(i, CAR_COLORS[i % CAR_COLORS.length]);
    carInstData.setMatrix(i, trs(p.x, Y_ROAD, p.z, p.yaw));
    roadCars.push({
      loopIdx,
      s,
      speed: baseSpd,
      curSpeed: baseSpd,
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

  // ---------- instanced glowing traffic signal lenses ----------

  const MAX_ACTIVE_SIGNAL_SLOTS = 96;
  const makeBulbGeo = (r: number) => {
    const gb = new GeoBuilder();
    gb.add(sphereGeo(r, 6, 4), trs(0, 0, 0), 0xffffff, 2.6);
    return gb.build();
  };
  const vehBulbGeo = makeBulbGeo(0.19);
  const pedBulbGeo = makeBulbGeo(0.145);
  const sigRedData = makeInstanced(gl, vehBulbGeo, MAX_ACTIVE_SIGNAL_SLOTS, false);
  const sigAmberData = makeInstanced(gl, vehBulbGeo, MAX_ACTIVE_SIGNAL_SLOTS, false);
  const sigGreenData = makeInstanced(gl, vehBulbGeo, MAX_ACTIVE_SIGNAL_SLOTS, false);
  const pedStopData = makeInstanced(gl, pedBulbGeo, MAX_ACTIVE_SIGNAL_SLOTS, false);
  const pedWalkData = makeInstanced(gl, pedBulbGeo, MAX_ACTIVE_SIGNAL_SLOTS, false);
  const makeBulbMesh = (data: ReturnType<typeof makeInstanced>, hex: number) => {
    const m = instancedMesh(gfx, data, gfx.litInst, false);
    setLitMaterial(m, gfx.litInst, hex);
    m.frustumCulled = false;
    scene.addChild(m);
    return m;
  };
  sigRedData.geometry.setInstancedCount(0);
  sigAmberData.geometry.setInstancedCount(0);
  sigGreenData.geometry.setInstancedCount(0);
  pedStopData.geometry.setInstancedCount(0);
  pedWalkData.geometry.setInstancedCount(0);
  makeBulbMesh(sigRedData, 0xff3b30);
  makeBulbMesh(sigAmberData, 0xfbbf24);
  makeBulbMesh(sigGreenData, 0x22c55e);
  makeBulbMesh(pedStopData, 0xf87171);
  makeBulbMesh(pedWalkData, 0x34d399);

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
    resolveInfraCollisions(x, z, r, infra, playerY = 0) {
      let nx = x;
      let nz = z;
      const mrtGrade = infra?.mrt ?? 'elevated';
      const lrtGrade = infra?.lrt ?? 'at-grade';
      const m2Grade = infra?.m2 ?? 'elevated';
      if (mrtGrade === 'underground') {
        for (const [a, b] of MRT_GALLERY_SEGMENTS) {
          const mid = (a + b) * 0.5;
          const hd = (b - a) * 0.5;
          for (const sx of [-3.95, 3.95]) [nx, nz] = resolveCircleObb(nx, nz, r, sx, mid, 0.225, hd, 1, 0);
        }
      }
      if (lrtGrade === 'underground') {
        for (const [a, b] of LRT_GALLERY_SEGMENTS) {
          const mid = (a + b) * 0.5;
          const hw = (b - a) * 0.5;
          for (const sz of [-3.75, 3.75]) [nx, nz] = resolveCircleObb(nx, nz, r, mid, sz, hw, 0.225, 1, 0);
        }
      }
      if (m2Grade === 'underground') {
        for (const c of ringWallColliders) [nx, nz] = resolveCircleObb(nx, nz, r, c.cx, c.cz, c.hw, c.hd, c.cos, c.sin);
      }
      for (const f of stationFences) {
        const grade = f.lineId === 'k1' ? 'at-grade' : f.lineId === 'mrt' ? mrtGrade : f.lineId === 'lrt' ? lrtGrade : m2Grade;
        if (f.activeWhen === 'at-grade' && grade !== 'at-grade') continue;
        if (f.activeWhen === 'non-at-grade' && grade === 'at-grade') continue;
        if (f.activeWhen === 'elevated' && grade !== 'elevated') continue;
        if (f.maxY !== undefined && playerY > f.maxY) continue;
        [nx, nz] = resolveCircleObb(nx, nz, r, f.cx, f.cz, f.hw, f.hd, f.cos, f.sin);
      }
      if (playerY >= 3.2) {
        for (const g of skybridgeGuardrails) {
          if (g.lineId === 'mrt' && mrtGrade !== 'at-grade') continue;
          if (g.lineId === 'lrt' && lrtGrade !== 'at-grade') continue;
          if (g.lineId === 'm2' && m2Grade !== 'at-grade') continue;
          if (playerY >= g.minY) [nx, nz] = resolveCircleObb(nx, nz, r, g.cx, g.cz, g.hw, g.hd, g.cos, g.sin);
        }
      }
      return [nx, nz];
    },
    resolveInfraFareBarriers(prevX, prevZ, nx, nz, r, tappedIn, infra, playerY = 0) {
      const mrtGrade = infra?.mrt ?? 'elevated';
      const lrtGrade = infra?.lrt ?? 'at-grade';
      const m2Grade = infra?.m2 ?? 'elevated';
      let x = nx;
      let z = nz;
      let blocked = false;
      let exited = false;
      for (const b of infraFareBarriers) {
        const grade = b.lineId === 'mrt' ? mrtGrade : b.lineId === 'lrt' ? lrtGrade : m2Grade;
        if (grade !== b.activeWhen) continue;
        if (b.maxY !== undefined && playerY > b.maxY) continue;
        const prev = worldToStopLocal(b.stop, prevX, prevZ);
        const next = worldToStopLocal(b.stop, x, z);
        if (next.lx < b.minLx - r || next.lx > b.maxLx + r) continue;
        const prevOut = (prev.lz - b.lz) * b.outDir;
        const nextOut = (next.lz - b.lz) * b.outDir;
        if (prevOut > 0 && nextOut <= 0) {
          if (!tappedIn) {
            const clampedLz = b.lz + b.outDir * (r + 0.02);
            x = b.stop.x + next.lx * b.cos + clampedLz * b.sin;
            z = b.stop.z - next.lx * b.sin + clampedLz * b.cos;
            blocked = true;
          }
        } else if (prevOut < 0 && nextOut >= 0) {
          if (tappedIn) exited = true;
        }
      }
      return { x, z, blocked, exited };
    },
    resolveInfraGround(x, z, groundY, infra, curY) {
      const mrtGrade = infra?.mrt ?? 'elevated';
      const lrtGrade = infra?.lrt ?? 'at-grade';
      const m2Grade = infra?.m2 ?? 'elevated';
      const mrtElevated = mrtGrade === 'elevated';
      const lrtElevated = lrtGrade === 'elevated';
      const m2Elevated = m2Grade === 'elevated';
      let best = groundY;
      const pad = 0.14;
      // When curY is supplied, skip overhead decks/platforms/steps that are above step-up reach
      // so the player can walk freely underneath JPO skybridges and elevated stations.
      const maxReach = curY !== undefined ? curY + 0.95 : Infinity;
      const consider = (surfY: number) => {
        if (surfY <= maxReach) best = Math.max(best, surfY);
      };
      // Walkable cross-platform JPO skybridges & stairs (always active for K1; active when at-grade for M1/L1/M2)
      for (const sb of skybridges) {
        if (sb.lineId === 'mrt' && mrtGrade !== 'at-grade') continue;
        if (sb.lineId === 'lrt' && lrtGrade !== 'at-grade') continue;
        if (sb.lineId === 'm2' && m2Grade !== 'at-grade') continue;
        const dx = x - sb.cx;
        const dz = z - sb.cz;
        const lx = dx * sb.cos - dz * sb.sin;
        const lz = dx * sb.sin + dz * sb.cos;
        const u = lx * sb.sideSign;
        if (u >= sb.uMin - pad && u <= sb.uMax + pad && Math.abs(lz - sb.deckLz) <= sb.deckHalfW + pad) {
          consider(sb.deckY);
          continue;
        }
        const zLo = Math.min(sb.zTop, sb.zBottom) - pad;
        const zHi = Math.max(sb.zTop, sb.zBottom) + pad;
        if (lz >= zLo && lz <= zHi) {
          if (
            Math.abs(u - sb.stairU1) <= sb.stairW * 0.5 + pad ||
            Math.abs(u - sb.stairU2) <= sb.stairW * 0.5 + pad ||
            (sb.stairU3 !== undefined && Math.abs(u - sb.stairU3) <= sb.stairW * 0.5 + pad)
          ) {
            const t = Math.max(0, Math.min(1, (sb.zBottom - lz) / (sb.zBottom - sb.zTop)));
            const stepIdx = Math.min(sb.steps - 1, Math.floor(t * sb.steps));
            consider(sb.gy + (sb.deckY - sb.gy) * ((stepIdx + 1) / sb.steps));
          }
        }
      }
      if (!mrtElevated && !lrtElevated && !m2Elevated) return best;
      for (const st of elevatedStations) {
        if (st.lineId === 'mrt' && !mrtElevated) continue;
        if (st.lineId === 'lrt' && !lrtElevated) continue;
        if (st.lineId === 'm2' && !m2Elevated) continue;
        const dx = x - st.cx;
        const dz = z - st.cz;
        const lx = dx * st.cos - dz * st.sin;
        const lz = dx * st.sin + dz * st.cos;
        const onPlatform =
          Math.abs(lx - st.pCenterLx) <= st.pw / 2 + pad && Math.abs(lz - st.pCenterLz) <= st.pl / 2 + pad;
        if (onPlatform) {
          consider(st.top);
          continue;
        }
        if (
          Math.abs(lx - st.lift.padLx) <= st.lift.padW / 2 + pad &&
          Math.abs(lz - st.lift.padLz) <= st.lift.padL / 2 + pad
        ) {
          consider(st.lift.topY);
        }
        for (const ld of st.landings) {
          if (Math.abs(lx - ld.lx) <= ld.w / 2 + pad && Math.abs(lz - ld.lz) <= ld.l / 2 + pad) {
            consider(ld.y);
          }
        }
        for (const f of st.flights) {
          const zLo = Math.min(f.zTop, f.zBottom) - pad;
          const zHi = Math.max(f.zTop, f.zBottom) + pad;
          if (Math.abs(lx - f.lx) <= f.w / 2 + pad && lz >= zLo && lz <= zHi) {
            const denom = f.zTop - f.zBottom || 1;
            const t = Math.max(0, Math.min(1, (lz - f.zBottom) / denom));
            const stepIdx = Math.min(f.steps - 1, Math.floor(t * f.steps));
            consider(f.yBottom + (f.yTop - f.yBottom) * ((stepIdx + 1) / f.steps));
          }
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
      mrtSkybridgeMesh.visible = mrtGrade === 'at-grade';
      lrtSkybridgeMesh.visible = lrtGrade === 'at-grade';
      m2SkybridgeMesh.visible = m2Grade === 'at-grade';
      mrtTransferMesh.visible = mrtGrade === 'elevated';
      lrtTransferMesh.visible = lrtGrade === 'elevated';
      m2TransferMesh.visible = m2Grade === 'elevated';
      mrtUnderpassMesh.visible = mrtGrade === 'underground';
      lrtUnderpassMesh.visible = lrtGrade === 'underground';
      m2UnderpassMesh.visible = m2Grade === 'underground';
      mrtRailsMesh.visible = mrtGrade !== 'elevated';
      lrtRailsMesh.visible = lrtGrade !== 'elevated';
      m2RailsMesh.visible = m2Grade !== 'elevated';
      mrtTiesMesh.visible = mrtGrade !== 'elevated';
      lrtTiesMesh.visible = lrtGrade !== 'elevated';
      m2TiesMesh.visible = m2Grade !== 'elevated';
      lrtCatenaryMesh.visible = lrtGrade === 'at-grade';
      thirdMesh.visible = mrtGrade !== 'elevated';

      // Update dynamic private cars: yield at red/amber intersection signals and maintain safe headway behind lead cars
      const carRatio = envState?.carRatio ?? 0.78;
      const activeCars = Math.max(0, Math.min(MAX_CARS, Math.round(MAX_CARS * carRatio)));
      const trafficSpeedFactor = envState?.gridlock ? 0.34 : 1;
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
        let targetSpeed = car.speed * trafficSpeedFactor;

        // 1. Check upcoming urban signal stop line along current heading
        const hx = Math.sin(car.yaw);
        const hz = Math.cos(car.yaw);
        const movingEw = Math.abs(hx) > Math.abs(hz);
        for (const r of ROADS) {
          const forwardCoord = movingEw ? car.x : car.z;
          const dir = movingEw ? Math.sign(hx) : Math.sign(hz);
          const distToCenter = (r - forwardCoord) * dir;
          if (distToCenter > 9.4 && distToCenter < 34) {
            const crossRoad = movingEw
              ? Math.round(car.z / 120) * 120
              : Math.round(car.x / 120) * 120;
            if (r === 0 && crossRoad === 0) continue;
            const ix = movingEw ? r : crossRoad;
            const iz = movingEw ? crossRoad : r;
            const phase = getSignalPhase(animTime, ix, iz);
            const light = movingEw ? phase.ew : phase.ns;
            const distToStop = distToCenter - 10.6;
            if (light === 'red' || (light === 'amber' && distToStop > 3.2)) {
              const limit = distToStop <= 0.6 ? 0 : Math.min(targetSpeed, Math.sqrt(Math.max(0, 2 * 5.2 * distToStop)));
              if (limit < targetSpeed) targetSpeed = limit;
            }
            break;
          }
        }

        // 2. Maintain safe following distance behind any active lead car on the same loop
        for (let j = 0; j < activeCars; j++) {
          if (i === j) continue;
          const other = roadCars[j];
          if (!other.active || other.loopIdx !== car.loopIdx) continue;
          const gap = (other.s - car.s + loop.totalLen) % loop.totalLen;
          if (gap > 0.1 && gap < 15.5) {
            const safeGap = 7.4;
            const factor = Math.max(0, (gap - safeGap) / (15.5 - safeGap));
            const followLimit = factor === 0 ? 0 : other.curSpeed * 0.9 + car.speed * 0.6 * factor;
            if (followLimit < targetSpeed) targetSpeed = followLimit;
          }
        }

        // 3. Yield safely if the player is on the road directly ahead of this car
        if (
          envState &&
          !envState.onElevated &&
          envState.playerX !== undefined &&
          envState.playerZ !== undefined
        ) {
          const pdx = envState.playerX - car.x;
          const pdz = envState.playerZ - car.z;
          const ahead = pdx * hx + pdz * hz;
          const lateral = Math.abs(pdx * hz - pdz * hx);
          if (ahead > 1.2 && ahead < 13.5 && lateral < 2.2) {
            const stopDist = Math.max(0, ahead - 3.6);
            const pedLimit = stopDist <= 0.4 ? 0 : Math.min(targetSpeed, Math.sqrt(2 * 6.5 * stopDist));
            if (pedLimit < targetSpeed) targetSpeed = pedLimit;
          }
        }

        const rate = targetSpeed < car.curSpeed ? 12.5 : 4.8;
        car.curSpeed += (targetSpeed - car.curSpeed) * Math.min(1, dt * rate);
        if (car.curSpeed < 0.05 && targetSpeed === 0) car.curSpeed = 0;

        car.s = (car.s + car.curSpeed * dt) % loop.totalLen;
        const p = sampleTrafficLoop(loop, car.s);
        car.x = p.x;
        car.z = p.z;
        car.yaw = p.yaw;
        const cdx = p.x - camera.position.x;
        const cdz = p.z - camera.position.z;
        if (cdx * cdx + cdz * cdz >= VIEW.roadCarFar * VIEW.roadCarFar) carInstData.setMatrix(i, carZeroMat);
        else carInstData.setMatrix(i, trs(p.x, Y_ROAD, p.z, p.yaw));
      }
      carInstData.flush();

      // Update glowing traffic signal lenses within 240 m of camera
      let redCount = 0;
      let amberCount = 0;
      let greenCount = 0;
      let pedStopCount = 0;
      let pedWalkCount = 0;
      for (const slot of signalLampSlots) {
        if (Math.abs(slot.x - camera.position.x) > 235 || Math.abs(slot.z - camera.position.z) > 235) continue;
        const phase = getSignalPhase(animTime, slot.ix, slot.iz);
        if (slot.ped) {
          const canWalk = slot.axis === 'ew' ? phase.pedWalkAcrossEw : phase.pedWalkAcrossNs;
          if (canWalk) {
            if (pedWalkCount < MAX_ACTIVE_SIGNAL_SLOTS) pedWalkData.setMatrix(pedWalkCount++, trs(slot.x, slot.y - 0.13, slot.z));
          } else {
            if (pedStopCount < MAX_ACTIVE_SIGNAL_SLOTS) pedStopData.setMatrix(pedStopCount++, trs(slot.x, slot.y + 0.13, slot.z));
          }
        } else {
          const color = slot.axis === 'ew' ? phase.ew : phase.ns;
          if (color === 'red' && redCount < MAX_ACTIVE_SIGNAL_SLOTS) {
            sigRedData.setMatrix(redCount++, trs(slot.x, slot.y + 0.27, slot.z));
          } else if (color === 'amber' && amberCount < MAX_ACTIVE_SIGNAL_SLOTS) {
            sigAmberData.setMatrix(amberCount++, trs(slot.x, slot.y, slot.z));
          } else if (color === 'green' && greenCount < MAX_ACTIVE_SIGNAL_SLOTS) {
            sigGreenData.setMatrix(greenCount++, trs(slot.x, slot.y - 0.27, slot.z));
          }
        }
      }
      sigRedData.geometry.setInstancedCount(redCount);
      sigAmberData.geometry.setInstancedCount(amberCount);
      sigGreenData.geometry.setInstancedCount(greenCount);
      pedStopData.geometry.setInstancedCount(pedStopCount);
      pedWalkData.geometry.setInstancedCount(pedWalkCount);
      sigRedData.flush();
      sigAmberData.flush();
      sigGreenData.flush();
      pedStopData.flush();
      pedWalkData.flush();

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
        const camX = camera.position.x;
        const camZ = camera.position.z;
        const labelFarSq = VIEW.labelFar * VIEW.labelFar;
        let o = 0;
        for (const lb of world.labels) {
          const ldx = lb.x - camX;
          const ldz = lb.z - camZ;
          if (ldx * ldx + ldz * ldz >= labelFarSq) {
            for (let k = 0; k < 4; k++) {
              labelPos[o++] = lb.x;
              labelPos[o++] = lb.y;
              labelPos[o++] = lb.z;
            }
            continue;
          }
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
          if (sim.line.id !== 'k1' || !sim.active || sim.offDuty) continue;
          if (sim.altTrack) {
            const np = sim.nosePose();
            const d = Math.hypot(np.x - cr.x, np.z - cr.z);
            if (d < 85) {
              active = true;
              break;
            }
          } else {
            const ahead = (cr.s - sim.s + k1Length) % k1Length;
            const passed = (sim.s - cr.s + k1Length) % k1Length;
            if (ahead < 95 || passed < k1TrainLen + 14) {
              active = true;
              break;
            }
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

      // update K1 trackside block signals (Red while CW or CCW train occupies block ahead, else Green)
      for (const sig of blockSignals) {
        let occupied = false;
        for (const sim of sims) {
          if (sim.line.id !== 'k1' || !sim.active || sim.offDuty) continue;
          if (sim.altTrack) continue;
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

      // animate station fare gate flaps independently for Masuk vs Keluar banks
      if (flapData) {
        let dirty = false;
        for (const fg of flapGroups) {
          const playerAtIn = Math.hypot(fx - fg.gateX, fz - fg.gateZ) < 3.4;
          const playerAtOut = Math.hypot(fx - fg.gateOutX, fz - fg.gateOutZ) < 3.4;
          let commuterFlow = false;
          if (!playerAtIn || !playerAtOut) {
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
          // An untapped player at either gate keeps that gate's flaps shut, so barriers read as locked.
          const targetIn = (playerAtIn && playerTappedIn) || (!playerAtIn && commuterFlow) ? 1 : 0;
          const targetOut = (playerAtOut && playerTappedIn) || (!playerAtOut && commuterFlow) ? 1 : 0;
          const inChanged = Math.abs(targetIn - fg.openIn) > 0.005;
          const outChanged = Math.abs(targetOut - fg.openOut) > 0.005;
          if (inChanged || outChanged) {
            const step = Math.min(1, dt * 8.5);
            if (inChanged) {
              fg.openIn += (targetIn - fg.openIn) * step;
              if (Math.abs(targetIn - fg.openIn) < 0.008) fg.openIn = targetIn;
            }
            if (outChanged) {
              fg.openOut += (targetOut - fg.openOut) * step;
              if (Math.abs(targetOut - fg.openOut) < 0.008) fg.openOut = targetOut;
            }
            for (const f of fg.flaps) {
              const open = f.role === 'in' ? fg.openIn : fg.openOut;
              const col = open > 0.45 ? (f.role === 'out' ? 0x7dd3fc : 0x4ade80) : 0x38bdf8;
              const ang = f.yaw + f.side * open * 1.44;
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

      const lodCamX = camera.position.x;
      const lodCamZ = camera.position.z;
      for (const l of lodMeshes) {
        const dx = Math.max(l.minX - lodCamX, 0, lodCamX - l.maxX);
        const dz = Math.max(l.minZ - lodCamZ, 0, lodCamZ - l.maxZ);
        l.mesh.visible = dx * dx + dz * dz < l.far * l.far;
      }

      return { nearestActiveDist, anyActiveNearPlayer };
    },
    getAnimTime() {
      return animTime;
    },
  };
}
