export type CityId = 'selatan' | 'utara';

export type BlockKind =
  | 'residential'
  | 'commercial'
  | 'downtown'
  | 'campus'
  | 'market'
  | 'warehouse'
  | 'park'
  | 'alun'
  | 'tower';

export type ZoneKind = 'village' | 'remote' | 'sawah' | 'plantation' | 'pasture' | 'forest' | 'lake';

import { WORLD } from './worldMeta';
import { LINES } from './transit';

export { WORLD };

const ROADS = WORLD.roads as readonly number[];

export interface BlockDef {
  c: number;
  r: number;
  city: CityId;
  kind: BlockKind;
  name: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  ix0: number;
  ix1: number;
  iz0: number;
  iz1: number;
}

export interface RuralRoadDef {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  kind: 'paved' | 'dirt';
}

export interface RuralSidewalkDef {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  kind: 'village-stone' | 'trail-plank';
  followsHills: boolean;
  axis: 'x' | 'z';
  side: -1 | 1;
}

export interface BridgeDef {
  x: number;
  z: number;
  span: number;
  halfW: number;
  name: string;
}

export interface RailCrossingDef {
  x: number;
  z: number;
  /** 'ns' if road runs North-South crossing East-West rail, 'ew' if road runs East-West crossing North-South rail */
  roadAxis: 'ns' | 'ew';
  roadHalf: number;
}

export interface LakeDef {
  id: string;
  name: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
  island?: { x: number; z: number; r: number };
}

export interface ZoneDef {
  id: string;
  name: string;
  region: string;
  kind: ZoneKind;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export type VillageStructureKind =
  | 'house'
  | 'stilt'
  | 'balai'
  | 'masjid'
  | 'lumbung'
  | 'saung'
  | 'gardu'
  | 'barn'
  | 'school'
  | 'pos';

export interface VillageStructureDef {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rot: number;
  kind: VillageStructureKind;
  wallColor: number;
  roofColor: number;
}

export interface PaddyDef {
  x: number;
  z: number;
  w: number;
  d: number;
  flooded: boolean;
}

export interface TeaRowDef {
  x: number;
  z: number;
  len: number;
  rot: number;
}

export interface FenceRunDef {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface PierDef {
  x: number;
  z: number;
  len: number;
  w: number;
  rot: number;
  withBoat: boolean;
}

export interface HillMoundDef {
  x: number;
  z: number;
  rx: number;
  rz: number;
  h: number;
  color: number;
}

export interface BuildingDef {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
  color: number;
  /** facade style: 0 residential, 1 commercial, 2 glass tower, 3 campus, 4 warehouse, 5 market */
  style: number;
  seed: number;
}

export interface TreeDef {
  x: number;
  z: number;
  s: number;
  tint: number;
  pine?: boolean;
}

export interface LampDef {
  x: number;
  z: number;
  rot: number;
}

export type LabelTone = 'nature' | 'civic' | 'market' | 'tower' | 'industrial' | 'village' | 'remote';

export interface LabelDef {
  text: string;
  x: number;
  y: number;
  z: number;
  tone: LabelTone;
  scale: number;
}

export interface FountainDef {
  x: number;
  z: number;
  r: number;
}

export interface DockDef {
  id: string;
  name: string;
  x: number;
  z: number;
  rot: number;
}

export interface WarungDef {
  id: string;
  name: string;
  x: number;
  z: number;
  rot: number;
}

export interface LandmarkDef {
  name: string;
  x: number;
  z: number;
  kind: BlockKind | ZoneKind;
}

export interface ColliderDef {
  x: number;
  z: number;
  hw: number;
  hd: number;
  rot?: number;
}

export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}

export interface AvoidPoint {
  x: number;
  z: number;
  r: number;
}

export type StreetPropKind =
  | 'canopy'
  | 'bench'
  | 'planter'
  | 'tree-ring'
  | 'bin'
  | 'lamp'
  | 'village-shelter'
  | 'village-bench'
  | 'village-planter'
  | 'village-lamp';

export interface StreetPropDef {
  kind: StreetPropKind;
  x: number;
  z: number;
  /** rotation around Y (0 = length along X axis, PI/2 = length along Z axis) */
  rot: number;
  len: number;
  w: number;
  accent?: number;
  /** optional surface elevation override (defaults to WORLD.slabH) */
  y?: number;
  /** architectural finish for covered walkways */
  style?: 'civic' | 'industrial' | 'village' | 'trail';
}

/** Shared bay column offsets along local X for continuous covered walkways (exact match between visuals and collision). */
export function canopyBayOffsets(len: number): number[] {
  const half = Math.max(0, len * 0.5 - 0.35);
  if (half < 1) return [0];
  const bays = Math.max(1, Math.round(len / 9.2));
  const out: number[] = [];
  for (let i = 0; i <= bays; i++) {
    out.push(-half + (half * 2 * i) / bays);
  }
  return out;
}

export interface WorldData {
  blocks: BlockDef[];
  ruralRoads: RuralRoadDef[];
  ruralSidewalks: RuralSidewalkDef[];
  river: [number, number, number][];
  lake: LakeDef;
  bridges: BridgeDef[];
  zones: ZoneDef[];
  villageStructures: VillageStructureDef[];
  paddies: PaddyDef[];
  teaRows: TeaRowDef[];
  fences: FenceRunDef[];
  piers: PierDef[];
  hills: HillMoundDef[];
  buildings: BuildingDef[];
  colliders: ColliderDef[];
  circles: CircleCollider[];
  trees: TreeDef[];
  lamps: LampDef[];
  streetProps: StreetPropDef[];
  labels: LabelDef[];
  fountains: FountainDef[];
  docks: DockDef[];
  warungs: WarungDef[];
  landmarks: LandmarkDef[];
  tower: { x: number; z: number };
}

const KIND_MAP: BlockKind[][] = [
  ['park', 'residential', 'residential', 'residential', 'residential', 'warehouse'],
  ['residential', 'residential', 'residential', 'alun', 'residential', 'warehouse'],
  ['residential', 'campus', 'residential', 'commercial', 'residential', 'warehouse'],
  ['residential', 'commercial', 'commercial', 'downtown', 'tower', 'commercial'],
  ['residential', 'market', 'commercial', 'park', 'commercial', 'commercial'],
  ['park', 'residential', 'residential', 'residential', 'residential', 'residential'],
];

const SPECIAL: Record<string, { name: string; kind: BlockKind }> = {
  '0,0': { name: 'Hutan Kota Utara', kind: 'park' },
  '1,3': { name: 'Alun-Alun Utara', kind: 'alun' },
  '2,1': { name: 'Kampus Utara', kind: 'campus' },
  '3,3': { name: 'Pusat Kota Selatan', kind: 'downtown' },
  '3,4': { name: 'Plaza Menara Lestari', kind: 'tower' },
  '4,1': { name: 'Pasar Lama', kind: 'market' },
  '4,3': { name: 'Taman Kota Selatan', kind: 'park' },
  '5,0': { name: 'Taman Selatan', kind: 'park' },
};

export const FOUNTAIN_DEFS: FountainDef[] = [
  { x: 60, z: 180, r: 4.5 },
  { x: 60, z: -180, r: 6 },
];

export const TOWER_CENTER = { x: 180, z: 60 };

export const RIVER_PTS: [number, number, number][] = [
  [510, -900, 18],
  [500, -600, 17],
  [530, -360, 17],
  [490, 0, 19],
  [520, 360, 18],
  [540, 600, 18],
  [575, 700, 24],
  [660, 820, 22],
  [760, 900, 24],
];

export const LAKE_DEF: LakeDef = {
  id: 'situ-rawa-biru',
  name: 'Situ Rawa Biru',
  x: 645,
  z: 745,
  rx: 118,
  rz: 84,
  island: { x: 690, z: 755, r: 19 },
};

export const BRIDGE_DEFS: BridgeDef[] = [
  { x: 500, z: -600, span: 44, halfW: 6, name: 'Jembatan Sawah Utara' },
  { x: 530, z: -360, span: 44, halfW: 6, name: 'Jembatan Kebun' },
  { x: 490, z: 0, span: 48, halfW: 6, name: 'Jembatan Cisambung' },
  { x: 520, z: 360, span: 46, halfW: 6, name: 'Jembatan Rawa Indah' },
  { x: 540, z: 600, span: 46, halfW: 6, name: 'Jembatan Situ' },
];

export const RAIL_BRIDGE_DEFS: BridgeDef[] = [
  { x: 523, z: -416.9, span: 56, halfW: 5.5, name: 'Jembatan Kereta Utara' },
  { x: 525, z: 413.1, span: 56, halfW: 5.5, name: 'Jembatan Kereta Selatan' },
];

/**
 * Local perpendicular gate offsets (szMin, szMax) for a K1 double-track crossing in crossing-frame
 * coordinates (ns: +sz is +z south; ew: +sz is +x east).
 */
export function railCrossingSpan(rc: RailCrossingDef): [number, number] {
  if (rc.roadAxis === 'ns') return [-7.2, 3.4]; // north & south legs both place track 2 north (-z)
  return rc.x < 0 ? [-3.4, 7.2] : [-7.2, 3.4]; // west leg expands east (+x); east leg expands west (-x)
}

export const RAIL_CROSSINGS: RailCrossingDef[] = [
  { x: -360, z: -415, roadAxis: 'ns', roadHalf: 5 },
  { x: 0, z: -415, roadAxis: 'ns', roadHalf: 5 },
  { x: 240, z: -415, roadAxis: 'ns', roadHalf: 5 },
  { x: 360, z: -415, roadAxis: 'ns', roadHalf: 5 },
  { x: -360, z: 415, roadAxis: 'ns', roadHalf: 5 },
  { x: 0, z: 415, roadAxis: 'ns', roadHalf: 5 },
  { x: 360, z: 415, roadAxis: 'ns', roadHalf: 5 },
  { x: -415, z: -360, roadAxis: 'ew', roadHalf: 5 },
  { x: -415, z: 0, roadAxis: 'ew', roadHalf: 5 },
  { x: -415, z: 360, roadAxis: 'ew', roadHalf: 5 },
  { x: 615, z: -360, roadAxis: 'ew', roadHalf: 5 },
  { x: 615, z: 0, roadAxis: 'ew', roadHalf: 5 },
  { x: 615, z: 110, roadAxis: 'ew', roadHalf: 3 },
  { x: 615, z: 360, roadAxis: 'ew', roadHalf: 5 },
];

export const RURAL_ROADS: RuralRoadDef[] = [
  // North-South paved rural roads (half width 5)
  { x0: -605, x1: -595, z0: -605, z1: 605, kind: 'paved' },
  { x0: -365, x1: -355, z0: -605, z1: -360, kind: 'paved' },
  { x0: -365, x1: -355, z0: 360, z1: 605, kind: 'paved' },
  { x0: -5, x1: 5, z0: -605, z1: -360, kind: 'paved' },
  { x0: -5, x1: 5, z0: 360, z1: 605, kind: 'paved' },
  { x0: 235, x1: 245, z0: -605, z1: -360, kind: 'paved' },
  { x0: 355, x1: 365, z0: -605, z1: -360, kind: 'paved' },
  { x0: 355, x1: 365, z0: 360, z1: 605, kind: 'paved' },
  { x0: 655, x1: 665, z0: -605, z1: 605, kind: 'paved' },

  // East-West paved rural roads (half width 5)
  { x0: -605, x1: 665, z0: -605, z1: -595, kind: 'paved' },
  { x0: -605, x1: -360, z0: -365, z1: -355, kind: 'paved' },
  { x0: 360, x1: 665, z0: -365, z1: -355, kind: 'paved' },
  { x0: -605, x1: -360, z0: -5, z1: 5, kind: 'paved' },
  { x0: 360, x1: 665, z0: -5, z1: 5, kind: 'paved' },
  { x0: -605, x1: -360, z0: 355, z1: 365, kind: 'paved' },
  { x0: 360, x1: 665, z0: 355, z1: 365, kind: 'paved' },
  { x0: -605, x1: 665, z0: 595, z1: 605, kind: 'paved' },

  // Remote dirt / gravel trails (half width 3)
  { x0: -780, x1: -605, z0: -603, z1: -597, kind: 'dirt' },
  { x0: -763, x1: -757, z0: -650, z1: -597, kind: 'dirt' },
  { x0: -815, x1: -605, z0: -3, z1: 3, kind: 'dirt' },
  { x0: -783, x1: -777, z0: -210, z1: 250, kind: 'dirt' },
  { x0: 665, x1: 815, z0: -483, z1: -477, kind: 'dirt' },
  { x0: 617, x1: 623, z0: 605, z1: 662, kind: 'dirt' },
  { x0: 530, x1: 655, z0: 107, z1: 113, kind: 'dirt' },
];

export const ZONE_DEFS: ZoneDef[] = [
  { id: 'bukit-kabut', name: 'Bukit Kabut & Hutan Pinus', region: 'Kawasan Terpencil', kind: 'remote', x0: -880, x1: -430, z0: -880, z1: -490 },
  { id: 'kampung-lereng', name: 'Kampung Lereng', region: 'Wilayah Desa', kind: 'village', x0: -700, x1: -380, z0: -490, z1: -260 },
  { id: 'sawah-utara', name: 'Hamparan Sawah Utara', region: 'Pedesaan Utara', kind: 'sawah', x0: -380, x1: -120, z0: -840, z1: -400 },
  { id: 'desa-sukamaju', name: 'Desa Sukamaju', region: 'Wilayah Desa', kind: 'village', x0: -120, x1: 160, z0: -820, z1: -400 },
  { id: 'desa-mekar-jaya', name: 'Desa Mekar Jaya', region: 'Wilayah Desa', kind: 'village', x0: 160, x1: 450, z0: -820, z1: -400 },
  { id: 'perkebunan-teh', name: 'Perkebunan Teh & Kopi', region: 'Kawasan Terpencil', kind: 'plantation', x0: 545, x1: 880, z0: -860, z1: -290 },
  { id: 'desa-rawa-indah', name: 'Desa Rawa Indah', region: 'Wilayah Desa', kind: 'village', x0: 545, x1: 860, z0: -230, z1: 230 },
  { id: 'situ-rawa-biru', name: 'Situ Rawa Biru & Kampung Nelayan', region: 'Kawasan Terpencil', kind: 'lake', x0: 440, x1: 880, z0: 400, z1: 880 },
  { id: 'peternakan', name: 'Padang Rumput & Peternakan', region: 'Pedesaan Selatan', kind: 'pasture', x0: 160, x1: 440, z0: 400, z1: 840 },
  { id: 'desa-cikaret', name: 'Desa Cikaret', region: 'Wilayah Desa', kind: 'village', x0: -180, x1: 160, z0: 400, z1: 840 },
  { id: 'sawah-barat', name: 'Sawah Terasering Barat', region: 'Pedesaan Selatan', kind: 'sawah', x0: -820, x1: -180, z0: 400, z1: 840 },
  { id: 'desa-cibodas', name: 'Desa Cibodas', region: 'Wilayah Desa', kind: 'village', x0: -680, x1: -380, z0: -220, z1: 220 },
  { id: 'hutan-lindung', name: 'Hutan Lindung Barat', region: 'Kawasan Terpencil', kind: 'forest', x0: -880, x1: -680, z0: -260, z1: 400 },
];

export const HILL_MOUNDS: HillMoundDef[] = [
  { x: -760, z: -735, rx: 92, rz: 88, h: 10.5, color: 0x5c8549 },
  { x: -815, z: -560, rx: 64, rz: 56, h: 6.2, color: 0x648d4d },
  { x: -790, z: 240, rx: 72, rz: 70, h: 5.4, color: 0x5b8248 },
  { x: 790, z: -710, rx: 78, rz: 74, h: 6.8, color: 0x6a954f },
];

export const DOCK_DEFS: DockDef[] = [
  { id: 'stasiun-selatan', name: 'Dock Stasiun Selatan', x: 24, z: 140, rot: 0 },
  { id: 'persatuan', name: 'Dock Persatuan', x: 22, z: -22, rot: 0 },
  { id: 'kampus', name: 'Dock Kampus Utara', x: -170, z: -18, rot: 0 },
  { id: 'alun-alun', name: 'Dock Alun-Alun', x: 22, z: -142, rot: 0 },
  { id: 'pasar-lama', name: 'Dock Pasar Lama', x: -142, z: 144, rot: 0 },
  { id: 'taman-kota', name: 'Dock Taman Kota', x: 96, z: 156, rot: 0 },
  { id: 'stasiun-utara', name: 'Dock Stasiun Utara', x: 24, z: -338, rot: 0 },
  { id: 'selatan-permai', name: 'Dock Selatan Permai', x: -20, z: 338, rot: 0 },
  { id: 'harapan-timur', name: 'Dock Harapan Timur', x: 220, z: -220, rot: 0 },
  { id: 'taman-selatan', name: 'Dock Taman Selatan', x: -270, z: 312, rot: 0 },
  // Village & rural docks
  { id: 'desa-sukamaju', name: 'Dock Desa Sukamaju', x: 22, z: -582, rot: 0 },
  { id: 'bukit-kabut', name: 'Dock Bukit Kabut', x: -582, z: -582, rot: 0 },
  { id: 'desa-cibodas', name: 'Dock Desa Cibodas', x: -582, z: 22, rot: 0 },
  { id: 'desa-cikaret', name: 'Dock Desa Cikaret', x: -42, z: 582, rot: 0 },
  { id: 'desa-rawa-indah', name: 'Dock Desa Rawa Indah', x: 642, z: 22, rot: 0 },
  { id: 'situ-rawa-biru', name: 'Dock Situ Rawa Biru', x: 642, z: 582, rot: 0 },
];

export const WARUNG_DEFS: WarungDef[] = [
  { id: 'pasar-lama', name: 'Warung Kopi Pasar Lama', x: -216, z: 214, rot: 0.3 },
  { id: 'taman-kota', name: 'Warung Kopi Taman Kota', x: 40, z: 204, rot: -0.4 },
  { id: 'alun-alun', name: 'Warung Kopi Alun-Alun', x: 94, z: -146, rot: 2.6 },
  { id: 'warung-sukamaju', name: 'Warung Mbak Yanti · Sukamaju', x: -26, z: -616, rot: 0.1 },
  { id: 'warung-bukit', name: 'Pondok Kopi Bukit Kabut', x: -628, z: -616, rot: -0.2 },
  { id: 'warung-situ', name: 'Saung Kopi Situ Rawa Biru', x: 604, z: 636, rot: 0.15 },
];

const RES_COLORS = [0xe3d5bd, 0xd7a07e, 0xb8c7a8, 0xa9c1d4, 0xece3d3, 0xc59b85, 0xd9c48c, 0xcfd8dc];
const COM_COLORS = [0xc9d1da, 0xdcd4c6, 0xb4c4d6, 0xd1bfa7, 0xe6dccb, 0xbfc8cf];
const GLASS_COLORS = [0x5f83a3, 0x4d6f8f, 0x6d93b3, 0x476a84, 0x7ba4bf, 0x557b9e, 0x3f668a];
const CAMPUS_COLORS = [0xb9684c, 0xdccfb8, 0xa65a45, 0xcbb08a];
const WAREHOUSE_COLORS = [0x8e98a4, 0x9ba6b1, 0x7e8996, 0x8a94a0];
const MARKET_COLORS = [0xd95d52, 0xefa74c, 0x5aa9c9, 0x63b36b, 0xe2803a, 0xa377c9];
const TREE_TINTS = [0x4f8a3d, 0x5b9a45, 0x6aa84f, 0x3f7a38, 0x77a84a];
const PINE_TINTS = [0x2d5e3a, 0x356b43, 0x265232, 0x3f7749];
const VILLAGE_WALLS = [0xf2ead7, 0xe6d4b5, 0xd8c39e, 0xc9b28a, 0xefe6d5, 0xd4a373];
const VILLAGE_ROOFS = [0xb84e35, 0xa8442e, 0xc45d3b, 0x7c533c, 0x6d5243];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: T[]): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function defaultName(kind: BlockKind, city: CityId): string {
  switch (kind) {
    case 'residential':
      return city === 'utara' ? 'Permukiman Harapan' : 'Permukiman Selatan';
    case 'commercial':
      return city === 'utara' ? 'Ruko Utara' : 'Ruko Selatan';
    case 'warehouse':
      return 'Kawasan Gudang';
    case 'downtown':
      return 'Pusat Kota Selatan';
    case 'park':
      return 'Taman Kota';
    case 'alun':
      return 'Alun-Alun';
    case 'campus':
      return 'Kampus';
    case 'market':
      return 'Pasar';
    case 'tower':
      return 'Plaza';
  }
}

/** Distance from point (x, z) to the center line of Sungai Cisambung minus its local half-width. */
export function riverClearance(x: number, z: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < RIVER_PTS.length - 1; i++) {
    const [ax, az, aw] = RIVER_PTS[i];
    const [bx, bz, bw] = RIVER_PTS[i + 1];
    const abx = bx - ax;
    const abz = bz - az;
    const len2 = abx * abx + abz * abz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / len2));
    const px = ax + abx * t;
    const pz = az + abz * t;
    const w = aw + (bw - aw) * t;
    const d = Math.hypot(x - px, z - pz) - w;
    if (d < best) best = d;
  }
  return best;
}

export function isInWater(x: number, z: number): boolean {
  for (const br of BRIDGE_DEFS) {
    if (Math.abs(x - br.x) <= br.span / 2 && Math.abs(z - br.z) <= br.halfW + 1) return false;
  }
  for (const br of RAIL_BRIDGE_DEFS) {
    if (Math.abs(x - br.x) <= br.span / 2 && Math.abs(z - br.z) <= br.halfW + 1) return false;
  }
  if (riverClearance(x, z) < 0) return true;
  const dx = (x - LAKE_DEF.x) / LAKE_DEF.rx;
  const dz = (z - LAKE_DEF.z) / LAKE_DEF.rz;
  if (dx * dx + dz * dz < 1) {
    if (LAKE_DEF.island && Math.hypot(x - LAKE_DEF.island.x, z - LAKE_DEF.island.z) < LAKE_DEF.island.r) return false;
    return true;
  }
  return false;
}

function nearRailCorridor(x: number, z: number, pad = 4): boolean {
  const r = 3.2 + pad;
  if (x >= -415 - r && x <= 615 + r && (Math.abs(z + 415) < r || Math.abs(z - 415) < r)) return true;
  if (z >= -415 - r && z <= 415 + r && (Math.abs(x + 415) < r || Math.abs(x - 615) < r)) return true;
  return false;
}

function nearRuralRoad(x: number, z: number, pad = 2.5, pavedOnly = false): boolean {
  for (const rd of RURAL_ROADS) {
    if (pavedOnly && rd.kind !== 'paved') continue;
    const hw = (rd.kind === 'paved' ? 5 : 3) + pad;
    const cx = (rd.x0 + rd.x1) / 2;
    const cz = (rd.z0 + rd.z1) / 2;
    const rx = Math.abs(rd.x1 - rd.x0) / 2;
    const rz = Math.abs(rd.z1 - rd.z0) / 2;
    const halfX = rx < 6 ? hw : rx + pad;
    const halfZ = rz < 6 ? hw : rz + pad;
    if (Math.abs(x - cx) < halfX && Math.abs(z - cz) < halfZ) return true;
  }
  return false;
}

export function hillHeightAt(hills: HillMoundDef[], x: number, z: number): number {
  let y = 0;
  for (const m of hills) {
    const dx = (x - m.x) / m.rx;
    const dz = (z - m.z) / m.rz;
    const r2 = dx * dx + dz * dz;
    if (r2 >= 1) continue;
    const f = 1 - r2;
    y = Math.max(y, m.h * f * f);
  }
  return y;
}

export function generateWorld(avoid: AvoidPoint[]): WorldData {
  const blocks: BlockDef[] = [];
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      const key = `${r},${c}`;
      const special = SPECIAL[key];
      const kind = special?.kind ?? KIND_MAP[r][c];
      const x0 = ROADS[c] + WORLD.roadHalf;
      const x1 = ROADS[c + 1] - WORLD.roadHalf;
      const z0 = ROADS[r] + WORLD.roadHalf;
      const z1 = ROADS[r + 1] - WORLD.roadHalf;
      const ins = WORLD.slabInset;
      const city: CityId = r < 3 ? 'utara' : 'selatan';
      blocks.push({
        c,
        r,
        city,
        kind,
        name: special?.name ?? defaultName(kind, city),
        x0,
        x1,
        z0,
        z1,
        ix0: x0 + ins,
        ix1: x1 - ins,
        iz0: z0 + ins,
        iz1: z1 - ins,
      });
    }
  }

  const buildings: BuildingDef[] = [];
  const trees: TreeDef[] = [];
  const lamps: LampDef[] = [];
  const fountains = FOUNTAIN_DEFS;
  const villageStructures: VillageStructureDef[] = [];
  const paddies: PaddyDef[] = [];
  const teaRows: TeaRowDef[] = [];
  const fences: FenceRunDef[] = [];
  const piers: PierDef[] = [];

  const pushBuilding = (b: Omit<BuildingDef, 'style' | 'seed'>, style: number) => {
    const seed = Math.abs(Math.sin(b.x * 12.9898 + b.z * 78.233) * 43758.5453) % 1;
    buildings.push({ ...b, style, seed });
  };

  const isBlocked = (x: number, z: number, hw: number, hd: number) => {
    for (const a of avoid) {
      if (Math.abs(x - a.x) < hw + a.r && Math.abs(z - a.z) < hd + a.r) return true;
    }
    return false;
  };

  const isRuralBlocked = (x: number, z: number, hw: number, hd: number, allowWater = false) => {
    if (Math.abs(x) < 372 && Math.abs(z) < 372) return true;
    if (isBlocked(x, z, hw, hd)) return true;
    if (nearRuralRoad(x, z, Math.max(hw, hd) + 4.5)) return true;
    if (nearRailCorridor(x, z, Math.max(hw, hd) + 3)) return true;
    if (!allowWater && (riverClearance(x, z) < Math.max(hw, hd) + 5 || isInWater(x, z))) return true;
    for (const vs of villageStructures) {
      if (Math.abs(x - vs.x) < hw + vs.w / 2 + 2.5 && Math.abs(z - vs.z) < hd + vs.d / 2 + 2.5) return true;
    }
    return false;
  };

  const ruralSidewalks: RuralSidewalkDef[] = [];
  const isOnRuralSidewalk = (x: number, z: number, pad = 0): boolean => {
    for (const sw of ruralSidewalks) {
      if (x >= sw.x0 - pad && x <= sw.x1 + pad && z >= sw.z0 - pad && z <= sw.z1 + pad) return true;
    }
    return false;
  };

  const addTree = (x: number, z: number, rng: () => number, s?: number, pine = false) => {
    if (Math.abs(x) > WORLD.playHalf - 4 || Math.abs(z) > WORLD.playHalf - 4) return;
    if (isInWater(x, z) || riverClearance(x, z) < 3.5) return;
    if (nearRuralRoad(x, z, 2.2) || isOnRuralSidewalk(x, z, 1.15)) return;
    if (nearRailCorridor(x, z, 3.2)) return;
    for (const a of avoid) {
      if (Math.abs(x - a.x) < a.r + 1.5 && Math.abs(z - a.z) < a.r + 1.5) return;
    }
    for (const f of fountains) {
      if (Math.hypot(x - f.x, z - f.z) < f.r + 3) return;
    }
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.hw + 1.8 && Math.abs(z - b.z) < b.hd + 1.8) return;
    }
    for (const vs of villageStructures) {
      if (Math.abs(x - vs.x) < vs.w / 2 + 1.8 && Math.abs(z - vs.z) < vs.d / 2 + 1.8) return;
    }
    for (const p of paddies) {
      if (Math.abs(x - p.x) < p.w / 2 + 1.2 && Math.abs(z - p.z) < p.d / 2 + 1.2) return;
    }
    trees.push({
      x,
      z,
      s: s ?? 0.85 + rng() * 0.5,
      tint: pine ? pick(rng, PINE_TINTS) : pick(rng, TREE_TINTS),
      pine,
    });
  };

  // ---------- urban blocks ----------
  for (const b of blocks) {
    const rng = mulberry32(b.r * 131 + b.c * 17 + 7);
    const ux0 = b.ix0 + 5;
    const uz0 = b.iz0 + 5;
    const lot = 40;
    const gap = 10;

    if (b.kind === 'residential') {
      for (let lr = 0; lr < 2; lr++) {
        for (let lc = 0; lc < 2; lc++) {
          const cx = ux0 + lot / 2 + lc * (lot + gap);
          const cz = uz0 + lot / 2 + lr * (lot + gap);
          if (rng() < 0.14) {
            addTree(cx + (rng() - 0.5) * 16, cz + (rng() - 0.5) * 16, rng);
            continue;
          }
          const w = 20 + rng() * 10;
          const d = 17 + rng() * 11;
          const h = 8 + rng() * 7;
          const jx = (rng() - 0.5) * Math.max(0, lot - w - 4);
          const jz = (rng() - 0.5) * Math.max(0, lot - d - 4);
          const x = cx + jx;
          const z = cz + jz;
          if (isBlocked(x, z, w / 2, d / 2)) {
            addTree(cx, cz, rng);
            continue;
          }
          pushBuilding({ x, z, hw: w / 2, hd: d / 2, h, color: pick(rng, RES_COLORS) }, 0);
          if (rng() < 0.6) {
            addTree(
              cx + (lc ? 1 : -1) * (lot / 2 - 2) + (rng() - 0.5) * 3,
              cz + (lr ? 1 : -1) * (lot / 2 - 2) + (rng() - 0.5) * 3,
              rng,
              0.7 + rng() * 0.3,
            );
          }
        }
      }
    } else if (b.kind === 'commercial') {
      for (let lr = 0; lr < 2; lr++) {
        for (let lc = 0; lc < 2; lc++) {
          const cx = ux0 + lot / 2 + lc * (lot + gap);
          const cz = uz0 + lot / 2 + lr * (lot + gap);
          if (rng() < 0.1) {
            addTree(cx - 7, cz + 5, rng);
            addTree(cx + 7, cz - 5, rng);
            continue;
          }
          const w = 26 + rng() * 10;
          const d = 24 + rng() * 12;
          const h = 14 + rng() * 16;
          const jx = (rng() - 0.5) * Math.max(0, lot - w - 2);
          const jz = (rng() - 0.5) * Math.max(0, lot - d - 2);
          const x = cx + jx;
          const z = cz + jz;
          if (isBlocked(x, z, w / 2, d / 2)) continue;
          pushBuilding({ x, z, hw: w / 2, hd: d / 2, h, color: pick(rng, COM_COLORS) }, 1);
        }
      }
    } else if (b.kind === 'downtown') {
      for (let lr = 0; lr < 2; lr++) {
        for (let lc = 0; lc < 2; lc++) {
          const cx = ux0 + lot / 2 + lc * (lot + gap);
          const cz = uz0 + lot / 2 + lr * (lot + gap);
          const w = 28 + rng() * 8;
          const d = 26 + rng() * 10;
          const h = 34 + rng() * 46;
          const x = cx + (rng() - 0.5) * Math.max(0, lot - w - 3);
          const z = cz + (rng() - 0.5) * Math.max(0, lot - d - 3);
          pushBuilding({ x, z, hw: w / 2, hd: d / 2, h, color: pick(rng, GLASS_COLORS) }, 2);
        }
      }
    } else if (b.kind === 'tower') {
      pushBuilding({ x: 212, z: 28, hw: 8, hd: 8, h: 40, color: 0x557b9e }, 2);
      pushBuilding({ x: 144, z: 94, hw: 9, hd: 7, h: 26, color: 0x6d93b3 }, 2);
      for (let i = 0; i < 10; i++) {
        addTree(b.ix0 + 10 + rng() * 80, b.iz0 + 10 + rng() * 80, rng);
      }
    } else if (b.kind === 'campus') {
      pushBuilding({ x: -192, z: -92, hw: 23, hd: 7, h: 13, color: CAMPUS_COLORS[0] }, 3);
      pushBuilding({ x: -208, z: -46, hw: 9, hd: 12, h: 10, color: CAMPUS_COLORS[1] }, 3);
      pushBuilding({ x: -152, z: -42, hw: 11, hd: 17, h: 11, color: CAMPUS_COLORS[2] }, 3);
      for (let i = 0; i < 12; i++) {
        addTree(b.ix0 + 10 + rng() * 80, b.iz0 + 10 + rng() * 80, rng);
      }
    } else if (b.kind === 'market') {
      const mLot = 41;
      const mGap = 8;
      for (let lr = 0; lr < 2; lr++) {
        for (let lc = 0; lc < 2; lc++) {
          const cx = ux0 + mLot / 2 + lc * (mLot + mGap);
          const cz = uz0 + mLot / 2 + lr * (mLot + mGap);
          const w = 30;
          const d = 22;
          if (isBlocked(cx, cz, w / 2, d / 2)) continue;
          pushBuilding({ x: cx, z: cz, hw: w / 2, hd: d / 2, h: 4.6, color: pick(rng, MARKET_COLORS) }, 5);
        }
      }
    } else if (b.kind === 'warehouse') {
      const cx = (b.ix0 + b.ix1) / 2;
      const cz = (b.iz0 + b.iz1) / 2;
      for (const sx of [-22, 22]) {
        const h = 10 + rng() * 3;
        pushBuilding({ x: cx + sx, z: cz, hw: 19, hd: 17, h, color: pick(rng, WAREHOUSE_COLORS) }, 4);
      }
    }
  }

  // taman & alun-alun trees
  for (const b of blocks) {
    if (b.kind !== 'park' && b.kind !== 'alun') continue;
    const rng = mulberry32(b.r * 977 + b.c * 53 + 11);
    let count = 16;
    if (b.r === 0 && b.c === 0) count = 28;
    else if (b.r === 5 && b.c === 0) count = 22;
    else if (b.kind === 'alun') count = 12;
    else count = 15;
    for (let i = 0; i < count; i++) {
      addTree(b.ix0 + 7 + rng() * 86, b.iz0 + 7 + rng() * 86, rng);
    }
  }

  // ---------- villages, farmlands & remote areas ----------
  const ruralRng = mulberry32(90210);
  const placeVillage = (s: VillageStructureDef) => {
    if (isRuralBlocked(s.x, s.z, s.w / 2, s.d / 2)) return false;
    villageStructures.push(s);
    return true;
  };

  // 1. Desa Sukamaju (north of Stasiun Utara, centered around (0, -600))
  placeVillage({ x: -34, z: -565, w: 18, d: 14, h: 4.5, rot: 0, kind: 'balai', wallColor: 0xf4ebd9, roofColor: 0xa6442d });
  placeVillage({ x: 34, z: -565, w: 14, d: 14, h: 5.5, rot: 0, kind: 'masjid', wallColor: 0xf8fafc, roofColor: 0x1e6f4c });
  placeVillage({ x: 18, z: -620, w: 4.5, d: 4.5, h: 2.8, rot: 0, kind: 'pos', wallColor: 0xd9c29c, roofColor: 0x8d5238 });
  for (let i = 0; i < 20; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (28 + (i % 5) * 24) + (ruralRng() - 0.5) * 8;
    const z = -645 - Math.floor(i / 4) * 28 + (ruralRng() - 0.5) * 8;
    placeVillage({
      x,
      z,
      w: 8 + ruralRng() * 4,
      d: 7 + ruralRng() * 3,
      h: 3.3 + ruralRng() * 1.4,
      rot: (ruralRng() - 0.5) * 0.25,
      kind: 'house',
      wallColor: pick(ruralRng, VILLAGE_WALLS),
      roofColor: pick(ruralRng, VILLAGE_ROOFS),
    });
  }
  for (let i = 0; i < 12; i++) {
    const x = -110 + ruralRng() * 220;
    const z = -545 + ruralRng() * 95;
    placeVillage({
      x,
      z,
      w: 8 + ruralRng() * 3.5,
      d: 7 + ruralRng() * 3,
      h: 3.2 + ruralRng() * 1.2,
      rot: (ruralRng() - 0.5) * 0.3,
      kind: 'house',
      wallColor: pick(ruralRng, VILLAGE_WALLS),
      roofColor: pick(ruralRng, VILLAGE_ROOFS),
    });
  }

  // 2. Desa Mekar Jaya (north-east village around (260, -600))
  placeVillage({ x: 268, z: -568, w: 14, d: 11, h: 4.0, rot: 0, kind: 'balai', wallColor: 0xf1e7d2, roofColor: 0xb04c34 });
  for (let i = 0; i < 18; i++) {
    const x = 185 + (i % 6) * 34 + (ruralRng() - 0.5) * 10;
    const z = -635 - Math.floor(i / 6) * 36 + (ruralRng() - 0.5) * 10;
    placeVillage({
      x,
      z,
      w: 8 + ruralRng() * 3.5,
      d: 7 + ruralRng() * 3,
      h: 3.2 + ruralRng() * 1.5,
      rot: (ruralRng() - 0.5) * 0.25,
      kind: 'house',
      wallColor: pick(ruralRng, VILLAGE_WALLS),
      roofColor: pick(ruralRng, VILLAGE_ROOFS),
    });
  }

  // 3. Kampung Lereng (north-west hamlet around (-540, -390))
  placeVillage({ x: -560, z: -395, w: 11, d: 9, h: 3.8, rot: 0.2, kind: 'masjid', wallColor: 0xf8fafc, roofColor: 0x22684b });
  for (let i = 0; i < 14; i++) {
    const x = -650 + (i % 5) * 48 + (ruralRng() - 0.5) * 10;
    const z = -470 + Math.floor(i / 5) * 42 + (ruralRng() - 0.5) * 10;
    placeVillage({
      x,
      z,
      w: 7.5 + ruralRng() * 3,
      d: 6.5 + ruralRng() * 3,
      h: 3.1 + ruralRng() * 1.2,
      rot: (ruralRng() - 0.5) * 0.35,
      kind: 'house',
      wallColor: pick(ruralRng, VILLAGE_WALLS),
      roofColor: pick(ruralRng, VILLAGE_ROOFS),
    });
  }

  // 4. Bukit Kabut & Hutan Pinus (remote highland lookout + ranger post)
  // Wooden lookout tower on top of Bukit Kabut hill mound (-760, -735)
  villageStructures.push({
    x: -760,
    z: -735,
    w: 7,
    d: 7,
    h: 12,
    rot: 0.4,
    kind: 'gardu',
    wallColor: 0x8b5e3c,
    roofColor: 0x5d4037,
  });
  placeVillage({ x: -730, z: -632, w: 10, d: 8, h: 3.4, rot: 0, kind: 'pos', wallColor: 0xd9c29c, roofColor: 0x4e6b3f });
  placeVillage({ x: -640, z: -635, w: 7, d: 6, h: 3.0, rot: 0.15, kind: 'saung', wallColor: 0x9c7248, roofColor: 0x8a6d3b });

  // 5. Desa Cibodas (west village around (-560, 0))
  placeVillage({ x: -560, z: -38, w: 15, d: 12, h: 4.2, rot: 0, kind: 'balai', wallColor: 0xf4ebd9, roofColor: 0xb64b35 });
  placeVillage({ x: -555, z: 42, w: 13, d: 12, h: 5.2, rot: Math.PI, kind: 'masjid', wallColor: 0xf8fafc, roofColor: 0x1d684a });
  for (let i = 0; i < 20; i++) {
    const x = -645 + (i % 5) * 44 + (ruralRng() - 0.5) * 8;
    const z = -150 + Math.floor(i / 5) * 78 + (ruralRng() - 0.5) * 14;
    placeVillage({
      x,
      z,
      w: 8 + ruralRng() * 3.5,
      d: 7 + ruralRng() * 3,
      h: 3.2 + ruralRng() * 1.4,
      rot: (ruralRng() - 0.5) * 0.2,
      kind: 'house',
      wallColor: pick(ruralRng, VILLAGE_WALLS),
      roofColor: pick(ruralRng, VILLAGE_ROOFS),
    });
  }

  // 6. Hutan Lindung Barat (remote forest ranger observatory)
  placeVillage({ x: -780, z: 120, w: 8, d: 8, h: 8.5, rot: 0.5, kind: 'gardu', wallColor: 0x7f5539, roofColor: 0x4b5e36 });
  placeVillage({ x: -780, z: -130, w: 7, d: 6, h: 3.2, rot: 0, kind: 'saung', wallColor: 0x9c7248, roofColor: 0x7d6538 });

  // 7. Desa Cikaret (south village around (-20, 600))
  placeVillage({ x: -95, z: 565, w: 20, d: 12, h: 4.0, rot: 0, kind: 'school', wallColor: 0xfbf7ef, roofColor: 0xb64b35 });
  placeVillage({ x: 55, z: 565, w: 12, d: 10, h: 4.5, rot: 0, kind: 'masjid', wallColor: 0xf8fafc, roofColor: 0x1e6f4c });
  for (const lx of [-135, -118, 95, 114]) {
    placeVillage({ x: lx, z: 642, w: 5.5, d: 5.5, h: 5.5, rot: 0, kind: 'lumbung', wallColor: 0xa67c52, roofColor: 0x6c4c34 });
  }
  for (let i = 0; i < 20; i++) {
    const x = -145 + (i % 6) * 55 + (ruralRng() - 0.5) * 12;
    const z = 640 + Math.floor(i / 6) * 38 + (ruralRng() - 0.5) * 10;
    placeVillage({
      x,
      z,
      w: 8 + ruralRng() * 3.5,
      d: 7 + ruralRng() * 3,
      h: 3.2 + ruralRng() * 1.4,
      rot: (ruralRng() - 0.5) * 0.25,
      kind: 'house',
      wallColor: pick(ruralRng, VILLAGE_WALLS),
      roofColor: pick(ruralRng, VILLAGE_ROOFS),
    });
  }

  // 8. Padang Rumput & Peternakan (south-central farm around (280, 560))
  placeVillage({ x: 245, z: 540, w: 18, d: 13, h: 6.2, rot: 0, kind: 'barn', wallColor: 0xa93c32, roofColor: 0x5c473e });
  placeVillage({ x: 300, z: 548, w: 9, d: 7, h: 3.4, rot: 0, kind: 'house', wallColor: 0xf2ead7, roofColor: 0xb84e35 });
  // fenced pasture paddocks
  fences.push(
    { x0: 195, z0: 630, x1: 340, z1: 630 },
    { x0: 340, z0: 630, x1: 340, z1: 770 },
    { x0: 340, z0: 770, x1: 195, z1: 770 },
    { x0: 195, z0: 770, x1: 195, z1: 630 },
    { x0: 268, z0: 630, x1: 268, z1: 770 },
  );

  // 9. Desa Rawa Indah (east riverside village around (690, 0), stilt & village houses + river pier)
  placeVillage({ x: 705, z: -45, w: 14, d: 11, h: 4.0, rot: -Math.PI / 2, kind: 'balai', wallColor: 0xf1e7d2, roofColor: 0xb04c34 });
  for (let i = 0; i < 8; i++) {
    const z = -150 + i * 42 + (ruralRng() - 0.5) * 8;
    const x = 570 + (ruralRng() - 0.5) * 18;
    placeVillage({
      x,
      z,
      w: 7.5,
      d: 7,
      h: 4.2,
      rot: -Math.PI / 2,
      kind: 'stilt',
      wallColor: 0xb98b5b,
      roofColor: 0x7c533c,
    });
  }
  for (let i = 0; i < 14; i++) {
    const x = 695 + (i % 3) * 44 + (ruralRng() - 0.5) * 8;
    const z = -165 + Math.floor(i / 3) * 68 + (ruralRng() - 0.5) * 12;
    placeVillage({
      x,
      z,
      w: 8 + ruralRng() * 3,
      d: 7 + ruralRng() * 2.5,
      h: 3.3 + ruralRng() * 1.1,
      rot: (ruralRng() - 0.5) * 0.2,
      kind: 'house',
      wallColor: pick(ruralRng, VILLAGE_WALLS),
      roofColor: pick(ruralRng, VILLAGE_ROOFS),
    });
  }
  piers.push({ x: 526, z: 110, len: 22, w: 4.2, rot: -Math.PI / 2, withBoat: true });

  // 10. Situ Rawa Biru & Kampung Nelayan (south-east lake, pier, stilt huts, lakeside saung)
  piers.push({ x: 620, z: 660, len: 38, w: 5.0, rot: 0, withBoat: true });
  placeVillage({ x: 465, z: 642, w: 8, d: 7, h: 4.3, rot: 0.2, kind: 'stilt', wallColor: 0xb98b5b, roofColor: 0x7c533c });
  placeVillage({ x: 495, z: 648, w: 8, d: 7, h: 4.3, rot: -0.1, kind: 'stilt', wallColor: 0xc29668, roofColor: 0x8d5238 });
  placeVillage({ x: 465, z: 690, w: 8, d: 7, h: 4.3, rot: 0.3, kind: 'stilt', wallColor: 0xab7f52, roofColor: 0x6d4c3d });
  placeVillage({ x: 560, z: 632, w: 6.5, d: 6.5, h: 3.2, rot: 0, kind: 'saung', wallColor: 0x9c7248, roofColor: 0x8a6d3b });
  placeVillage({ x: 695, z: 632, w: 6.5, d: 6.5, h: 3.2, rot: 0, kind: 'saung', wallColor: 0x9c7248, roofColor: 0x8a6d3b });

  // 11. Hamparan Sawah Utara & Sawah Terasering Barat (rice paddies + saung huts)
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 4; c++) {
      const px = -335 + c * 52;
      const pz = -790 + r * 44;
      if (!nearRuralRoad(px, pz, 24)) {
        paddies.push({ x: px, z: pz, w: 44, d: 36, flooded: (r + c) % 3 === 0 });
      }
    }
  }
  placeVillage({ x: -230, z: -635, w: 5.5, d: 5.5, h: 3.0, rot: 0, kind: 'saung', wallColor: 0x9c7248, roofColor: 0x8a6d3b });

  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 8; c++) {
      const px = -760 + c * 68;
      const pz = 445 + r * 54;
      if (!nearRuralRoad(px, pz, 28) && !isRuralBlocked(px, pz, 26, 20)) {
        paddies.push({ x: px, z: pz, w: 56, d: 42, flooded: (r + c) % 2 === 0 });
      }
    }
  }
  placeVillage({ x: -450, z: 632, w: 5.5, d: 5.5, h: 3.0, rot: 0, kind: 'saung', wallColor: 0x9c7248, roofColor: 0x8a6d3b });

  // 12. Perkebunan Teh & Kopi (north-east tea hedge rows + pondok kebun)
  placeVillage({ x: 705, z: -450, w: 12, d: 9, h: 3.6, rot: 0, kind: 'pos', wallColor: 0xeee5d3, roofColor: 0x4b7444 });
  for (let r = 0; r < 18; r++) {
    const z = -820 + r * 26;
    if (Math.abs(z + 600) < 16 || Math.abs(z + 480) < 12 || Math.abs(z + 360) < 16) continue;
    for (const cx of [605, 755]) {
      if (cx === 605 && riverClearance(cx, z) < 35) continue;
      teaRows.push({ x: cx, z, len: 64, rot: 0 });
    }
  }

  // ---------- village & remote sidewalks (adapted to paved village roads & hillside trails) ----------
  const onRoadAsphaltOrDirt = (x: number, z: number): boolean => {
    if (Math.abs(x) <= 366 && Math.abs(z) <= 366) {
      for (const r of ROADS) {
        if (Math.abs(x - r) < 5.95 || Math.abs(z - r) < 5.95) return true;
      }
    }
    for (const rd of RURAL_ROADS) {
      if (x >= rd.x0 + 0.05 && x <= rd.x1 - 0.05 && z >= rd.z0 + 0.05 && z <= rd.z1 - 0.05) return true;
    }
    return false;
  };
  const onBridgeZone = (x: number, z: number): boolean => {
    for (const br of BRIDGE_DEFS) {
      if (Math.abs(x - br.x) <= br.span * 0.5 + 8.5 && Math.abs(z - br.z) <= br.halfW + 2.8) return true;
    }
    return false;
  };
  const canPlaceRuralSidewalkCell = (px: number, pz: number, halfSpan: number): boolean => {
    if (Math.abs(px) >= WORLD.playHalf - 3 || Math.abs(pz) >= WORLD.playHalf - 3) return false;
    if (Math.abs(px) < 365.8 && Math.abs(pz) < 365.8) return false;
    if (onRoadAsphaltOrDirt(px, pz) || onBridgeZone(px, pz)) return false;
    if (isInWater(px, pz) || riverClearance(px, pz) < 3.0) return false;
    if (nearRailCorridor(px, pz, 2.6)) return false;
    for (const a of avoid) {
      if (a.r >= 7.0 && Math.abs(px - a.x) < a.r + halfSpan && Math.abs(pz - a.z) < a.r + halfSpan) return false;
    }
    for (const vs of villageStructures) {
      if (Math.abs(px - vs.x) < vs.w * 0.5 + halfSpan + 0.4 && Math.abs(pz - vs.z) < vs.d * 0.5 + halfSpan + 0.4) return false;
    }
    for (const p of paddies) {
      if (Math.abs(px - p.x) < p.w * 0.5 + halfSpan + 0.3 && Math.abs(pz - p.z) < p.d * 0.5 + halfSpan + 0.3) return false;
    }
    for (const t of teaRows) {
      if (Math.abs(px - t.x) < t.len * 0.5 + halfSpan + 0.3 && Math.abs(pz - t.z) < 1.2 + halfSpan) return false;
    }
    return true;
  };
  const marchSidewalkStrip = (
    axis: 'x' | 'z',
    u0: number,
    u1: number,
    w0: number,
    w1: number,
    side: -1 | 1,
    kind: 'village-stone' | 'trail-plank',
    followsHills: boolean,
  ) => {
    const step = 2.0;
    const wMid = (w0 + w1) * 0.5;
    const wHalf = Math.abs(w1 - w0) * 0.5;
    let runStart: number | null = null;
    const flush = (a: number, bEnd: number) => {
      if (bEnd - a < 3.5) return;
      if (axis === 'x') {
        ruralSidewalks.push({ x0: a, x1: bEnd, z0: Math.min(w0, w1), z1: Math.max(w0, w1), kind, followsHills, axis, side });
      } else {
        ruralSidewalks.push({ x0: Math.min(w0, w1), x1: Math.max(w0, w1), z0: a, z1: bEnd, kind, followsHills, axis, side });
      }
    };
    for (let u = u0; u <= u1 - step * 0.5; u += step) {
      const uMid = Math.min(u1, u + step * 0.5);
      const px = axis === 'x' ? uMid : wMid;
      const pz = axis === 'x' ? wMid : uMid;
      const ok = canPlaceRuralSidewalkCell(px, pz, wHalf);
      if (ok && runStart === null) runStart = u;
      else if (!ok && runStart !== null) {
        flush(runStart, u);
        runStart = null;
      }
    }
    if (runStart !== null) flush(runStart, u1);
  };

  // Paved rural roads: spacious 5.6 m warm village sandstone sidewalks hugging both curbs
  const VILLAGE_SW_W = 5.6;
  for (const rd of RURAL_ROADS) {
    if (rd.kind !== 'paved') continue;
    const w = rd.x1 - rd.x0;
    const d = rd.z1 - rd.z0;
    if (w >= d) {
      const cz = (rd.z0 + rd.z1) * 0.5;
      for (const side of [-1, 1] as const) {
        marchSidewalkStrip('x', rd.x0, rd.x1, cz + side * 5.0, cz + side * (5.0 + VILLAGE_SW_W), side, 'village-stone', false);
      }
    } else {
      const cx = (rd.x0 + rd.x1) * 0.5;
      for (const side of [-1, 1] as const) {
        marchSidewalkStrip('z', rd.z0, rd.z1, cx + side * 5.0, cx + side * (5.0 + VILLAGE_SW_W), side, 'village-stone', false);
      }
    }
  }
  // Outer ring perimeter walkway along ±366 urban edges (5.6 m wide connecting city stops straight to village roads)
  for (const side of [-1, 1] as const) {
    marchSidewalkStrip('x', -366, 366, side * 366.0, side * (366.0 + VILLAGE_SW_W), side, 'village-stone', false);
    marchSidewalkStrip('z', -366, 366, side * 366.0, side * (366.0 + VILLAGE_SW_W), side, 'village-stone', false);
  }
  // Dirt remote trails: generous 2.8 m terrain-following compacted stone & timber footpath along one scenic shoulder
  const trailSides: (-1 | 1)[] = [-1, 1, -1, 1, 1, -1, -1];
  let dirtIdx = 0;
  for (const rd of RURAL_ROADS) {
    if (rd.kind !== 'dirt') continue;
    const side = trailSides[dirtIdx % trailSides.length];
    dirtIdx++;
    const w = rd.x1 - rd.x0;
    const d = rd.z1 - rd.z0;
    if (w >= d) {
      const cz = (rd.z0 + rd.z1) * 0.5;
      marchSidewalkStrip('x', rd.x0, rd.x1, cz + side * 3.0, cz + side * 7.6, side, 'trail-plank', true);
    } else {
      const cx = (rd.x0 + rd.x1) * 0.5;
      marchSidewalkStrip('z', rd.z0, rd.z1, cx + side * 3.0, cx + side * 7.6, side, 'trail-plank', true);
    }
  }

  // ---------- trees ----------
  const streetRng = mulberry32(4242);
  const nearUrbanRoad = (v: number, tol: number) => ROADS.some((rd) => Math.abs(v - rd) < tol);

  // leafy village shade trees planted neatly behind the village sidewalk & planters (never inside the footpath)
  for (const sw of ruralSidewalks) {
    if (sw.kind !== 'village-stone') continue;
    const span = sw.axis === 'x' ? sw.x1 - sw.x0 : sw.z1 - sw.z0;
    if (span < 22) continue;
    const acrossMid = sw.axis === 'x' ? (sw.z0 + sw.z1) * 0.5 : (sw.x0 + sw.x1) * 0.5;
    const treeOff = (sw.axis === 'x' ? sw.z1 - sw.z0 : sw.x1 - sw.x0) * 0.5 + 1.95;
    for (let t = 11; t <= span - 11; t += 24) {
      const px = sw.axis === 'x' ? sw.x0 + t : acrossMid + sw.side * treeOff;
      const pz = sw.axis === 'x' ? acrossMid + sw.side * treeOff : sw.z0 + t;
      if (Math.abs(px) <= 372 && Math.abs(pz) <= 372) continue;
      addTree(px, pz, streetRng, 0.92 + streetRng() * 0.25, false);
    }
  }

  // boulevard street trees (only along rural gateway approaches; urban blocks have covered walkways + setback trees)
  for (let x = -430; x <= 430; x += 18) {
    if (Math.abs(x) <= 362 || nearUrbanRoad(x, 15)) continue;
    addTree(x, -8.1, streetRng);
    addTree(x, 8.1, streetRng);
  }
  // MRT corridor street trees (only along rural approaches; urban blocks have covered walkways + setback trees)
  for (let z = -426; z <= 426; z += 22) {
    if (Math.abs(z) <= 362 || nearUrbanRoad(z, 15)) continue;
    addTree(-8.1, z, streetRng);
    addTree(8.1, z, streetRng);
  }
  // Bukit Kabut & Hutan Lindung pine/forest clusters
  for (let i = 0; i < 160; i++) {
    const x = -875 + streetRng() * 430;
    const z = -875 + streetRng() * 390;
    if (Math.hypot(x + 760, z + 735) < 11) continue;
    addTree(x, z, streetRng, 1.15 + streetRng() * 0.75, true);
  }
  for (let i = 0; i < 140; i++) {
    const x = -875 + streetRng() * 200;
    const z = -260 + streetRng() * 640;
    addTree(x, z, streetRng, 1.05 + streetRng() * 0.7, streetRng() < 0.45);
  }
  // Countryside & riverside scattered trees
  for (let i = 0; i < 240; i++) {
    const x = -875 + streetRng() * 1750;
    const z = -875 + streetRng() * 1750;
    if (Math.abs(x) <= 372 && Math.abs(z) <= 372) continue;
    addTree(x, z, streetRng, 0.9 + streetRng() * 0.65, false);
  }
  // Island trees in Situ Rawa Biru
  if (LAKE_DEF.island) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const r = 4 + streetRng() * 8;
      trees.push({
        x: LAKE_DEF.island.x + Math.cos(a) * r,
        z: LAKE_DEF.island.z + Math.sin(a) * r,
        s: 0.9 + streetRng() * 0.5,
        tint: pick(streetRng, TREE_TINTS),
      });
    }
  }

  // boulevard lamps (within urban core + main rural gateway)
  for (let x = -421; x <= 421; x += 36) {
    if (nearUrbanRoad(x, 13)) continue;
    for (const z of [-9.2, 9.2]) {
      if (avoid.some((a) => Math.abs(x - a.x) < a.r + 1.0 && Math.abs(z - a.z) < a.r + 1.0)) continue;
      lamps.push({ x, z, rot: z < 0 ? 0 : Math.PI });
    }
  }

  // ---------- urban sidewalk comfort: continuous covered pedestrian walkways, shade trees, benches, planters & lamps ----------
  const streetProps: StreetPropDef[] = [];
  const placedCanopies: { x: number; z: number; rot: number; len: number; w: number }[] = [];
  const isPointClearOfAvoid = (x: number, z: number, pad: number): boolean => {
    if (Math.abs(x) > WORLD.playHalf - 4 || Math.abs(z) > WORLD.playHalf - 4) return false;
    if (nearRailCorridor(x, z, 5.4)) return false;
    for (const a of avoid) {
      if (Math.hypot(x - a.x, z - a.z) < a.r + pad) return false;
    }
    return true;
  };
  const isUnderCanopy = (x: number, z: number, pad = 0.6): boolean => {
    for (const cp of placedCanopies) {
      const cs = Math.cos(cp.rot);
      const sn = Math.sin(cp.rot);
      const dx = x - cp.x;
      const dz = z - cp.z;
      const lx = dx * cs - dz * sn;
      const lz = dx * sn + dz * cs;
      if (Math.abs(lx) <= cp.len * 0.5 + pad && Math.abs(lz) <= cp.w * 0.5 + pad) return true;
    }
    return false;
  };
  const canopyAccentFor = (kind: BlockKind): number => {
    if (kind === 'park' || kind === 'alun') return 0x0f766e;
    if (kind === 'campus') return 0x2563eb;
    if (kind === 'downtown' || kind === 'tower') return 0x334155;
    if (kind === 'commercial') return 0x0284c7;
    if (kind === 'market') return 0xb45309;
    if (kind === 'warehouse') return 0x475569;
    return 0x0e7490;
  };

  // Covered walkway canopy & furniture offsets derived from the sidewalk slab width
  const swW = WORLD.slabInset;
  const canopyWidth = swW + 0.55; // overhangs the full sidewalk slab with crisp weather eaves
  const canopyInward = swW * 0.5 + 0.08;
  const borderPlanterInward = swW + 0.95;
  const benchInward = swW - 0.55;
  const binInward = swW - 0.5;
  const approachPlanterInward = swW - 0.75;
  const shadeTreeInward = swW + 2.75;
  const lampInward = 0.65;

  for (const b of blocks) {
    const rng = mulberry32(b.r * 313 + b.c * 97 + 42);
    const accent = canopyAccentFor(b.kind);
    const isWarehouse = b.kind === 'warehouse';
    const isGreen = b.kind === 'park' || b.kind === 'alun' || b.kind === 'campus' || b.kind === 'tower';
    const lenX = b.x1 - b.x0;
    const lenZ = b.z1 - b.z0;

    // Define the 4 sidewalk edges:
    // (origin x,z), unit tangent (tx,tz), unit inward toward block interior (ix,iz), rot for length along edge
    const edges: {
      ox: number;
      oz: number;
      tx: number;
      tz: number;
      ix: number;
      iz: number;
      length: number;
      rot: number;
      benchRot: number;
    }[] = [
      // North edge (z = b.z0, runs +x, inward +z, bench faces -z)
      { ox: b.x0, oz: b.z0, tx: 1, tz: 0, ix: 0, iz: 1, length: lenX, rot: 0, benchRot: Math.PI },
      // South edge (z = b.z1, runs +x, inward -z, bench faces +z)
      { ox: b.x0, oz: b.z1, tx: 1, tz: 0, ix: 0, iz: -1, length: lenX, rot: 0, benchRot: 0 },
      // West edge (x = b.x0, runs +z, inward +x, bench faces -x)
      { ox: b.x0, oz: b.z0, tx: 0, tz: 1, ix: 1, iz: 0, length: lenZ, rot: Math.PI / 2, benchRot: -Math.PI / 2 },
      // East edge (x = b.x1, runs +z, inward -x, bench faces +x)
      { ox: b.x1, oz: b.z0, tx: 0, tz: 1, ix: -1, iz: 0, length: lenZ, rot: Math.PI / 2, benchRot: Math.PI / 2 },
    ];

    const addLawnShadeTree = (px: number, pz: number, s: number) => {
      if (!isPointClearOfAvoid(px, pz, 1.5)) return;
      const before = trees.length;
      addTree(px, pz, rng, s, false);
      if (trees.length > before) {
        streetProps.push({
          kind: 'tree-ring',
          x: px,
          z: pz,
          rot: 0,
          len: 1.75,
          w: 1.75,
          y: WORLD.innerH,
        });
      }
    };

    for (let ei = 0; ei < edges.length; ei++) {
      const e = edges[ei];
      const pt = (t: number, inward: number) => ({
        x: e.ox + e.tx * t + e.ix * inward,
        z: e.oz + e.tz * t + e.iz * inward,
      });

      const edgeStyle: 'civic' | 'industrial' = isWarehouse ? 'industrial' : 'civic';

      // Build continuous covered walkway runs by scanning along the edge and cleanly breaking only for stops, warungs, docks, and corners.
      const pushCanopyRuns = (tStart: number, tEnd: number) => {
        const step = 2.0;
        let runStart: number | null = null;
        const flush = (a: number, bEnd: number) => {
          const spanLen = bEnd - a;
          if (spanLen < 8.5) return;
          const midT = (a + bEnd) * 0.5;
          const cp = pt(midT, canopyInward);
          streetProps.push({
            kind: 'canopy',
            x: cp.x,
            z: cp.z,
            rot: e.rot,
            len: spanLen,
            w: canopyWidth,
            accent,
            style: edgeStyle,
          });
          placedCanopies.push({ x: cp.x, z: cp.z, rot: e.rot, len: spanLen, w: canopyWidth });

          // Separate lush ground-level planter beds paired directly alongside the canopy (on the inner landscaped border strip)
          const planterStep = edgeStyle === 'industrial' ? 14.0 : 8.5;
          const planterCount = Math.max(1, Math.floor((spanLen - 2.0) / planterStep));
          for (let pi = 0; pi < planterCount; pi++) {
            const pLen = edgeStyle === 'industrial' ? 4.2 : 5.4;
            const frac = planterCount === 1 ? 0.5 : (pi + 0.5) / planterCount;
            const pT = a + 3.0 + (spanLen - 6.0) * frac;
            const pp = pt(pT, borderPlanterInward);
            if (isPointClearOfAvoid(pp.x, pp.z, 1.3)) {
              streetProps.push({
                kind: 'planter',
                x: pp.x,
                z: pp.z,
                rot: e.rot,
                len: Math.min(pLen, Math.max(2.6, spanLen - 2.5)),
                w: 1.15,
                y: WORLD.innerH,
              });
            }
          }

          // Integrated resting benches & waste bins tucked neatly inside the inner edge of every shaded walkway
          if (spanLen >= 11) {
            const benchCount = Math.max(1, Math.floor((spanLen - 6) / 24) + 1);
            for (let bi = 0; bi < benchCount; bi++) {
              const frac = benchCount === 1 ? 0.5 : (bi + 0.5) / benchCount;
              const bt = a + 3.2 + (spanLen - 6.4) * frac;
              const bp = pt(bt, benchInward);
              streetProps.push({ kind: 'bench', x: bp.x, z: bp.z, rot: e.benchRot, len: 2.5, w: 0.56 });
              if (bi % 2 === 0 && bt + 2.3 < bEnd - 1.5) {
                const binP = pt(bt + 2.2, binInward);
                streetProps.push({ kind: 'bin', x: binP.x, z: binP.z, rot: 0, len: 0.46, w: 0.46 });
              }
            }
          }
        };

        for (let t = tStart; t <= tEnd + 0.01; t += step) {
          const p = pt(Math.min(t, tEnd), canopyInward);
          const clear = isPointClearOfAvoid(p.x, p.z, 1.15);
          if (clear && runStart === null) {
            runStart = t;
          } else if (!clear && runStart !== null) {
            flush(runStart, Math.max(runStart, t - step));
            runStart = null;
          }
        }
        if (runStart !== null) {
          flush(runStart, tEnd);
        }
      };

      if (isWarehouse) {
        // Industrial blocks get utilitarian outer covered walkway runs while keeping the mid-block loading zone open & warmer
        pushCanopyRuns(10.0, 36.0);
        pushCanopyRuns(e.length - 36.0, e.length - 10.0);
        for (const t of [18, e.length - 18]) {
          const p = pt(t, shadeTreeInward);
          addLawnShadeTree(p.x, p.z, 0.88 + rng() * 0.14);
        }
        for (const t of [e.length * 0.5]) {
          const lp = pt(t, lampInward);
          if (isPointClearOfAvoid(lp.x, lp.z, 1.1) && !isUnderCanopy(lp.x, lp.z, 0.8)) {
            streetProps.push({ kind: 'lamp', x: lp.x, z: lp.z, rot: e.benchRot, len: 0.3, w: 0.3 });
          }
        }
        continue;
      }

      // 1. Long continuous covered pedestrian walkway spanning nearly corner to corner (up to ~90m per edge!)
      pushCanopyRuns(9.0, e.length - 9.0);

      // 2. Lush shade trees planted along the open green setback strip behind the planter beds
      const treeSlots = [16, 35, e.length * 0.5, e.length - 35, e.length - 16];
      for (let ti = 0; ti < treeSlots.length; ti++) {
        const t = treeSlots[ti];
        const p = pt(t, shadeTreeInward);
        addLawnShadeTree(p.x, p.z, (isGreen ? 1.06 : 0.94) + rng() * 0.16);
      }

      // 3. Low lush planters framing crosswalk approaches outside the canopy ends
      for (const t of [6.0, e.length - 6.0]) {
        const pp = pt(t, approachPlanterInward);
        if (isPointClearOfAvoid(pp.x, pp.z, 1.0) && !isUnderCanopy(pp.x, pp.z, 0.4)) {
          streetProps.push({ kind: 'planter', x: pp.x, z: pp.z, rot: e.rot, len: 2.2, w: 0.82 });
        }
      }

      // 4. Pedestrian lamps only along uncovered sidewalk stretches (canopies already have continuous underside LED strip lighting)
      for (const t of [27, e.length * 0.5, e.length - 27]) {
        const lp = pt(t, lampInward);
        if (isPointClearOfAvoid(lp.x, lp.z, 1.2) && !isUnderCanopy(lp.x, lp.z, 1.2)) {
          streetProps.push({ kind: 'lamp', x: lp.x, z: lp.z, rot: e.benchRot, len: 0.3, w: 0.3 });
        }
      }
    }
  }

  // ---------- village & remote sidewalk canopies & furniture: tall multi-bay timber canopies, benches, planters & lamps ----------
  const placedRuralProps: { x: number; z: number; r: number }[] = [];
  const placedVillageCanopies: { x: number; z: number; rot: number; len: number; w: number }[] = [];
  const isUnderVillageCanopy = (x: number, z: number, pad = 0.6): boolean => {
    for (const cp of placedVillageCanopies) {
      const cs = Math.cos(cp.rot);
      const sn = Math.sin(cp.rot);
      const dx = x - cp.x;
      const dz = z - cp.z;
      const lx = dx * cs - dz * sn;
      const lz = dx * sn + dz * cs;
      if (Math.abs(lx) <= cp.len * 0.5 + pad && Math.abs(lz) <= cp.w * 0.5 + pad) return true;
    }
    return false;
  };
  const canPlaceRuralProp = (px: number, pz: number, r: number, allowStopZone = false): boolean => {
    if (!isPointClearOfAvoid(px, pz, allowStopZone ? 0.5 : 1.4)) return false;
    if (isInWater(px, pz) || riverClearance(px, pz) < 3.2) return false;
    if (onRoadAsphaltOrDirt(px, pz) || onBridgeZone(px, pz)) return false;
    for (const vs of villageStructures) {
      if (Math.abs(px - vs.x) < vs.w * 0.5 + r + 1.1 && Math.abs(pz - vs.z) < vs.d * 0.5 + r + 1.1) return false;
    }
    for (const a of avoid) {
      if (!allowStopZone && Math.hypot(px - a.x, pz - a.z) < a.r + r + 0.8) return false;
      if (allowStopZone && a.r >= 7.0 && Math.hypot(px - a.x, pz - a.z) < a.r + r) return false;
    }
    for (const pr of placedRuralProps) {
      if (Math.hypot(px - pr.x, pz - pr.z) < pr.r + r) return false;
    }
    return true;
  };
  const canPlaceVillageCanopyCell = (px: number, pz: number, isTrail: boolean): boolean => {
    if (Math.abs(px) < 365.5 && Math.abs(pz) < 365.5) return false;
    if (Math.abs(px) >= WORLD.playHalf - 5 || Math.abs(pz) >= WORLD.playHalf - 5) return false;
    if (isInWater(px, pz) || riverClearance(px, pz) < 3.4) return false;
    if (onRoadAsphaltOrDirt(px, pz) || onBridgeZone(px, pz)) return false;
    if (nearRailCorridor(px, pz, 4.5)) return false;
    for (const a of avoid) {
      if (Math.hypot(px - a.x, pz - a.z) < a.r + (isTrail ? 1.5 : 2.1)) return false;
    }
    for (const vs of villageStructures) {
      if (Math.abs(px - vs.x) < vs.w * 0.5 + 2.2 && Math.abs(pz - vs.z) < vs.d * 0.5 + 2.2) return false;
    }
    for (const p of paddies) {
      if (Math.abs(px - p.x) < p.w * 0.5 + 1.1 && Math.abs(pz - p.z) < p.d * 0.5 + 1.1) return false;
    }
    return true;
  };
  const zoneKindAt = (x: number, z: number): ZoneKind | null => {
    for (const zn of ZONE_DEFS) {
      if (x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1) return zn.kind;
    }
    return null;
  };

  for (const sw of ruralSidewalks) {
    const isTrail = sw.kind === 'trail-plank';
    const span = sw.axis === 'x' ? sw.x1 - sw.x0 : sw.z1 - sw.z0;
    const crossW = sw.axis === 'x' ? sw.z1 - sw.z0 : sw.x1 - sw.x0;
    const swHalf = crossW * 0.5;
    const midAcross = sw.axis === 'x' ? (sw.z0 + sw.z1) * 0.5 : (sw.x0 + sw.x1) * 0.5;
    const canopyAcross = midAcross;
    const canopyColW = isTrail ? 4.3 : crossW + 0.06;
    const canopyRoofW = isTrail ? 5.2 : crossW + 0.75;
    const benchOff = swHalf - (isTrail ? 0.85 : 0.96);
    const planterOff = swHalf + 0.95;
    const lampOff = swHalf - 0.42;
    const propRot = sw.axis === 'x' ? 0 : Math.PI / 2;
    const faceRoadRot =
      sw.axis === 'x' ? (sw.side > 0 ? 0 : Math.PI) : sw.side > 0 ? Math.PI / 2 : -Math.PI / 2;

    if (span < 9) continue;

    // 1. Long continuous multi-bay Nusantara timber-and-terracotta village & trail canopies
    if (span >= 14) {
      const uStartBase = sw.axis === 'x' ? sw.x0 : sw.z0;
      const step = 2.0;
      let runStart: number | null = null;

      const emitCanopySpan = (segA: number, segB: number) => {
        const segLen = segB - segA;
        if (segLen < 10.5) return;
        const uMid = (segA + segB) * 0.5;
        const sx = sw.axis === 'x' ? uMid : canopyAcross;
        const sz = sw.axis === 'x' ? canopyAcross : uMid;
        const zKind = zoneKindAt(sx, sz);
        const sy = isTrail ? hillHeightAt(HILL_MOUNDS, sx, sz) + WORLD.trailLift : WORLD.ruralSlabH;
        const sAccent =
          zKind === 'lake' ? 0x0f766e : zKind === 'plantation' ? 0x4d7c0f : zKind === 'pasture' ? 0x9a3412 : 0xa8442e;
        streetProps.push({
          kind: 'village-shelter',
          x: sx,
          z: sz,
          rot: propRot,
          len: segLen,
          w: canopyColW,
          y: sy,
          accent: sAccent,
          style: isTrail ? 'trail' : 'village',
        });
        placedVillageCanopies.push({ x: sx, z: sz, rot: propRot, len: segLen, w: canopyRoofW });

        // Integrated wooden benches tucked neatly near the outer edge leaving a wide clear walkway
        const benchCount = Math.max(1, Math.floor((segLen - 4) / 16) + 1);
        for (let bi = 0; bi < benchCount; bi++) {
          const frac = benchCount === 1 ? 0.5 : (bi + 0.5) / benchCount;
          const bu = segA + 3.0 + (segLen - 6.0) * frac;
          const bx = sw.axis === 'x' ? bu : midAcross + sw.side * benchOff;
          const bz = sw.axis === 'x' ? midAcross + sw.side * benchOff : bu;
          const by = isTrail ? hillHeightAt(HILL_MOUNDS, bx, bz) + WORLD.trailLift : WORLD.ruralSlabH;
          streetProps.push({ kind: 'village-bench', x: bx, z: bz, rot: faceRoadRot, len: 2.35, w: 0.5, y: by });
          placedRuralProps.push({ x: bx, z: bz, r: 1.4 });
        }

        // Companion ground-level village planters framing outside the full-width sidewalk edge
        if (!isTrail) {
          const pStep = 14.0;
          const pCount = Math.max(1, Math.floor((segLen - 2.0) / pStep));
          for (let pi = 0; pi < pCount; pi++) {
            const frac = pCount === 1 ? 0.5 : (pi + 0.5) / pCount;
            const pu = segA + 3.2 + (segLen - 6.4) * frac;
            const px = sw.axis === 'x' ? pu : midAcross + sw.side * planterOff;
            const pz = sw.axis === 'x' ? midAcross + sw.side * planterOff : pu;
            if (canPlaceRuralProp(px, pz, 1.3)) {
              streetProps.push({
                kind: 'village-planter',
                x: px,
                z: pz,
                rot: propRot,
                len: Math.min(4.4, Math.max(2.6, segLen - 3.0)),
                w: 0.85,
                y: 0,
              });
              placedRuralProps.push({ x: px, z: pz, r: 1.4 });
            }
          }
        }
      };

      const flushClearRun = (a: number, bEnd: number) => {
        const clearLen = bEnd - a;
        if (clearLen < 11.0) return;
        const uMid = (a + bEnd) * 0.5;
        const mx = sw.axis === 'x' ? uMid : canopyAcross;
        const mz = sw.axis === 'x' ? canopyAcross : uMid;
        const zKind = zoneKindAt(mx, mz);
        const isSettlement = zKind === 'village' || zKind === 'pasture' || zKind === 'lake' || zKind === 'plantation';
        const maxSpan = isTrail ? 22 : isSettlement ? 42 : 28;
        const gap = isTrail ? 14 : isSettlement ? 8 : 12;

        let cursor = a + 3.0;
        const limit = bEnd - 3.0;
        while (limit - cursor >= 11.0) {
          const remaining = limit - cursor;
          const spanHere = remaining <= maxSpan + gap * 0.7 ? remaining : maxSpan;
          emitCanopySpan(cursor, cursor + spanHere);
          cursor += spanHere + gap;
        }
      };

      for (let u = 0; u <= span; u += step) {
        const absU = uStartBase + Math.min(u, span);
        const px = sw.axis === 'x' ? absU : canopyAcross;
        const pz = sw.axis === 'x' ? canopyAcross : absU;
        const ok = canPlaceVillageCanopyCell(px, pz, isTrail);
        if (ok && runStart === null) runStart = uStartBase + u;
        else if (!ok && runStart !== null) {
          flushClearRun(runStart, uStartBase + Math.max(0, u - step));
          runStart = null;
        }
      }
      if (runStart !== null) {
        flushClearRun(runStart, uStartBase + span);
      }
    }

    // 2. Standalone wooden benches & warm village lanterns strictly along uncovered sidewalk stretches
    const stepItem = isTrail ? 38 : 26;
    let slot = 0;
    for (let u = 8; u <= span - 8; u += stepItem) {
      const ix = sw.axis === 'x' ? sw.x0 + u : midAcross + sw.side * benchOff;
      const iz = sw.axis === 'x' ? midAcross + sw.side * benchOff : sw.z0 + u;
      if (Math.abs(ix) <= 372 && Math.abs(iz) <= 372) {
        slot++;
        continue;
      }
      if (isUnderVillageCanopy(ix, iz, 0.9)) {
        slot++;
        continue;
      }
      const baseY = isTrail ? hillHeightAt(HILL_MOUNDS, ix, iz) + WORLD.trailLift : WORLD.ruralSlabH;
      if (slot % 2 === 0 && canPlaceRuralProp(ix, iz, 2.0)) {
        streetProps.push({ kind: 'village-bench', x: ix, z: iz, rot: faceRoadRot, len: 2.0, w: 0.48, y: baseY });
        placedRuralProps.push({ x: ix, z: iz, r: 1.8 });
      } else if (!isTrail) {
        const lx = sw.axis === 'x' ? sw.x0 + u : midAcross + sw.side * lampOff;
        const lz = sw.axis === 'x' ? midAcross + sw.side * lampOff : sw.z0 + u;
        if (canPlaceRuralProp(lx, lz, 1.8, true)) {
          streetProps.push({ kind: 'village-lamp', x: lx, z: lz, rot: faceRoadRot, len: 0.3, w: 0.3, y: WORLD.ruralSlabH });
          placedRuralProps.push({ x: lx, z: lz, r: 1.6 });
        }
      }
      slot++;
    }
  }

  // Remove any boulevard street lamp poles that would sit inside a covered pedestrian walkway roof
  for (let i = lamps.length - 1; i >= 0; i--) {
    if (isUnderCanopy(lamps[i].x, lamps[i].z, 0.85) || isUnderVillageCanopy(lamps[i].x, lamps[i].z, 0.85)) {
      lamps.splice(i, 1);
    }
  }

  // Global sweep: ensure zero trees anywhere stand on raised urban/rural sidewalks or clip through covered walkways
  const isOnUrbanSidewalk = (x: number, z: number): boolean => {
    for (const b of blocks) {
      if (x >= b.x0 - 0.5 && x <= b.x1 + 0.5 && z >= b.z0 - 0.5 && z <= b.z1 + 0.5) {
        const insideLawn = x >= b.ix0 + 0.8 && x <= b.ix1 - 0.8 && z >= b.iz0 + 0.8 && z <= b.iz1 - 0.8;
        if (!insideLawn) return true;
      }
    }
    return false;
  };
  for (let i = trees.length - 1; i >= 0; i--) {
    const t = trees[i];
    if (
      isUnderCanopy(t.x, t.z, 1.15) ||
      isUnderVillageCanopy(t.x, t.z, 0.9) ||
      isOnUrbanSidewalk(t.x, t.z) ||
      isOnRuralSidewalk(t.x, t.z, 0.9)
    ) {
      trees.splice(i, 1);
    }
  }
  for (let i = streetProps.length - 1; i >= 0; i--) {
    const sp = streetProps[i];
    if (sp.kind !== 'tree-ring') continue;
    const hasTree = trees.some((t) => Math.abs(t.x - sp.x) < 0.4 && Math.abs(t.z - sp.z) < 0.4);
    if (!hasTree) streetProps.splice(i, 1);
  }

  // ---------- transit stop shade trees: canopy cover around every stop approach ----------
  const stopShadeRng = mulberry32(97531);
  const seenStopClusters = new Set<string>();
  for (const line of LINES) {
    for (const stop of line.stops) {
      const key = stop.name.toLowerCase();
      if (seenStopClusters.has(key)) continue;
      seenStopClusters.add(key);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        for (const dist of [9, 16]) {
          const tx = stop.x + Math.cos(ang) * dist;
          const tz = stop.z + Math.sin(ang) * dist;
          const tries: [number, number][] = [[0, 0]];
          for (const r of [2.4, 4.2, 6.2]) {
            for (let k = 0; k < 8; k++) {
              tries.push([Math.cos((k * Math.PI) / 4) * r, Math.sin((k * Math.PI) / 4) * r]);
            }
          }
          for (const [ox, oz] of tries) {
            const px = tx + ox;
            const pz = tz + oz;
            if (Math.abs(px) > WORLD.playHalf - 4 || Math.abs(pz) > WORLD.playHalf - 4) continue;
            if (onRoadAsphaltOrDirt(px, pz) || onBridgeZone(px, pz)) continue;
            if (nearUrbanRoad(px, 7.2) || nearUrbanRoad(pz, 7.2)) continue;
            if (isOnUrbanSidewalk(px, pz)) continue;
            if (isUnderCanopy(px, pz, 1.5) || isUnderVillageCanopy(px, pz, 1.2)) continue;
            const before = trees.length;
            addTree(px, pz, stopShadeRng, 2.0 + stopShadeRng() * 0.15, false);
            if (trees.length > before) break;
          }
        }
      }
    }
  }

  const labels: LabelDef[] = [
    { text: 'HUTAN KOTA UTARA', x: -300, y: 9, z: -300, tone: 'nature', scale: 4.2 },
    { text: 'ALUN-ALUN UTARA', x: 60, y: 8, z: -180, tone: 'civic', scale: 4.4 },
    { text: 'KAMPUS UTARA', x: -180, y: 18, z: -64, tone: 'civic', scale: 5.2 },
    { text: 'PASAR LAMA', x: -180, y: 8, z: 180, tone: 'market', scale: 4.6 },
    { text: 'TAMAN KOTA SELATAN', x: 60, y: 8, z: 180, tone: 'nature', scale: 4.6 },
    { text: 'TAMAN SELATAN', x: -300, y: 8, z: 300, tone: 'nature', scale: 4.4 },
    { text: 'MENARA LESTARI', x: 180, y: 168, z: 60, tone: 'tower', scale: 5.4 },
    { text: 'KAWASAN GUDANG', x: 300, y: 14, z: -180, tone: 'industrial', scale: 4.4 },
    // Villages & remote areas
    { text: 'DESA SUKAMAJU', x: 0, y: 12, z: -600, tone: 'village', scale: 5.0 },
    { text: 'DESA MEKAR JAYA', x: 268, y: 11, z: -600, tone: 'village', scale: 4.6 },
    { text: 'KAMPUNG LERENG', x: -560, y: 11, z: -390, tone: 'village', scale: 4.6 },
    { text: 'BUKIT KABUT', x: -760, y: 27, z: -735, tone: 'remote', scale: 5.4 },
    { text: 'PERKEBUNAN TEH', x: 705, y: 14, z: -480, tone: 'remote', scale: 5.0 },
    { text: 'DESA RAWA INDAH', x: 690, y: 12, z: 0, tone: 'village', scale: 4.8 },
    { text: 'SITU RAWA BIRU', x: 645, y: 14, z: 745, tone: 'remote', scale: 5.4 },
    { text: 'DESA CIKARET', x: -20, y: 12, z: 600, tone: 'village', scale: 5.0 },
    { text: 'PETERNAKAN', x: 265, y: 12, z: 600, tone: 'village', scale: 4.4 },
    { text: 'DESA CIBODAS', x: -560, y: 12, z: 0, tone: 'village', scale: 4.8 },
    { text: 'HUTAN LINDUNG', x: -780, y: 16, z: 120, tone: 'remote', scale: 5.0 },
  ];

  const landmarks: LandmarkDef[] = [];
  for (const b of blocks) {
    if (b.kind === 'park' || b.kind === 'alun' || b.kind === 'campus' || b.kind === 'market') {
      landmarks.push({ name: b.name, x: (b.ix0 + b.ix1) / 2, z: (b.iz0 + b.iz1) / 2, kind: b.kind });
    }
  }
  landmarks.push({
    name: 'Menara Lestari',
    x: TOWER_CENTER.x,
    z: TOWER_CENTER.z,
    kind: 'tower',
  });
  for (const z of ZONE_DEFS) {
    landmarks.push({
      name: z.name,
      x: (z.x0 + z.x1) / 2,
      z: (z.z0 + z.z1) / 2,
      kind: z.kind,
    });
  }

  const colliders: ColliderDef[] = buildings.map((b) => ({ x: b.x, z: b.z, hw: b.hw, hd: b.hd }));
  const circles: CircleCollider[] = [];
  colliders.push({ x: TOWER_CENTER.x, z: TOWER_CENTER.z, hw: 14, hd: 14 });
  for (const f of fountains) circles.push({ x: f.x, z: f.z, r: f.r });
  for (const vs of villageStructures) {
    if (vs.kind === 'saung') {
      const cs = Math.cos(vs.rot);
      const sn = Math.sin(vs.rot);
      for (const sx of [-vs.w * 0.42, vs.w * 0.42]) {
        for (const sz of [-vs.d * 0.42, vs.d * 0.42]) {
          circles.push({ x: vs.x + sx * cs + sz * sn, z: vs.z - sx * sn + sz * cs, r: 0.14 });
        }
      }
      continue;
    }
    colliders.push({ x: vs.x, z: vs.z, hw: vs.w / 2, hd: vs.d / 2, rot: vs.rot });
    if (vs.kind === 'school') {
      const lz = vs.d / 2 + 3.8;
      circles.push({ x: vs.x + lz * Math.sin(vs.rot), z: vs.z + lz * Math.cos(vs.rot), r: 0.1 });
    }
  }
  for (const t of trees) circles.push({ x: t.x, z: t.z, r: 0.27 * t.s });
  for (const l of lamps) circles.push({ x: l.x, z: l.z, r: 0.12 });
  for (const sp of streetProps) {
    const cs = Math.cos(sp.rot);
    const sn = Math.sin(sp.rot);
    if (sp.kind === 'canopy') {
      // Only slim bay columns along the outer edges collide — players walk & cycle freely underneath!
      const hz = sp.w * 0.5 - 0.24;
      for (const lx of canopyBayOffsets(sp.len)) {
        for (const lz of [-hz, hz]) {
          circles.push({ x: sp.x + lx * cs + lz * sn, z: sp.z - lx * sn + lz * cs, r: 0.12 });
        }
      }
    } else if (sp.kind === 'village-shelter') {
      // Multi-bay timber posts along outer sidewalk edges so pedestrians & cyclists walk freely underneath
      const isTrail = sp.style === 'trail' || sp.w <= 2.95;
      const hz = sp.w * 0.5 - (isTrail ? 0.08 : 0.12);
      for (const lx of canopyBayOffsets(sp.len)) {
        for (const lz of [-hz, hz]) {
          circles.push({ x: sp.x + lx * cs + lz * sn, z: sp.z - lx * sn + lz * cs, r: 0.12 });
        }
      }
    } else if (sp.kind === 'bench' || sp.kind === 'village-bench') {
      colliders.push({ x: sp.x, z: sp.z, hw: sp.len * 0.48, hd: sp.w * 0.46, rot: sp.rot });
    } else if (sp.kind === 'planter' || sp.kind === 'village-planter') {
      colliders.push({ x: sp.x, z: sp.z, hw: sp.len * 0.48, hd: sp.w * 0.46, rot: sp.rot });
    } else if (sp.kind === 'bin') {
      circles.push({ x: sp.x, z: sp.z, r: 0.24 });
    } else if (sp.kind === 'lamp' || sp.kind === 'village-lamp') {
      circles.push({ x: sp.x, z: sp.z, r: 0.1 });
    }
  }
  for (const row of teaRows) {
    colliders.push({ x: row.x, z: row.z, hw: row.len / 2, hd: 1.05, rot: row.rot });
  }
  for (const f of fences) {
    const cx = (f.x0 + f.x1) / 2;
    const cz = (f.z0 + f.z1) / 2;
    const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
    const rot = Math.atan2(f.x1 - f.x0, f.z1 - f.z0);
    colliders.push({ x: cx, z: cz, hw: 0.16, hd: len / 2 + 0.12, rot });
  }
  for (const w of WARUNG_DEFS) {
    const cs = Math.cos(w.rot);
    const sn = Math.sin(w.rot);
    const lz = -0.32;
    colliders.push({ x: w.x + lz * sn, z: w.z + lz * cs, hw: 1.08, hd: 0.32, rot: w.rot });
  }
  for (const d of DOCK_DEFS) {
    const cs = Math.cos(d.rot);
    const sn = Math.sin(d.rot);
    const lz = -0.58;
    colliders.push({ x: d.x + lz * sn, z: d.z + lz * cs, hw: 1.85, hd: 0.34, rot: d.rot });
    circles.push({ x: d.x - 1.95 * cs - 1.0 * sn, z: d.z + 1.95 * sn - 1.0 * cs, r: 0.12 });
  }
  for (const rc of RAIL_CROSSINGS) {
    const rot = rc.roadAxis === 'ns' ? 0 : Math.PI / 2;
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    const [szMin, szMax] = railCrossingSpan(rc);
    for (const sz of [szMin, szMax]) {
      const px = sz < 0 ? -(rc.roadHalf + 1.0) : rc.roadHalf + 1.0;
      colliders.push({
        x: rc.x + px * cs + sz * sn,
        z: rc.z - px * sn + sz * cs,
        hw: 0.18,
        hd: 0.18,
        rot,
      });
    }
  }
  for (const br of BRIDGE_DEFS) {
    for (const sz of [-br.halfW + 0.2, br.halfW - 0.2]) {
      colliders.push({ x: br.x, z: br.z + sz, hw: br.span / 2 + 0.5, hd: 0.16 });
    }
  }

  return {
    blocks,
    ruralRoads: RURAL_ROADS,
    ruralSidewalks,
    river: RIVER_PTS,
    lake: LAKE_DEF,
    bridges: BRIDGE_DEFS,
    zones: ZONE_DEFS,
    villageStructures,
    paddies,
    teaRows,
    fences,
    piers,
    hills: HILL_MOUNDS,
    buildings,
    colliders,
    circles,
    trees,
    lamps,
    streetProps,
    labels,
    fountains,
    docks: DOCK_DEFS,
    warungs: WARUNG_DEFS,
    landmarks,
    tower: TOWER_CENTER,
  };
}

export function getGroundY(world: WorldData, x: number, z: number): number {
  for (const b of world.blocks) {
    if (x >= b.ix0 && x <= b.ix1 && z >= b.iz0 && z <= b.iz1) return WORLD.innerH;
    if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return WORLD.slabH;
  }
  for (const br of world.bridges) {
    if (Math.abs(z - br.z) <= br.halfW + 0.5) {
      const dx = Math.abs(x - br.x);
      const halfSpan = br.span / 2;
      if (dx <= halfSpan) return 0.72;
      if (dx <= halfSpan + 8) {
        const t = 1 - (dx - halfSpan) / 8;
        return t * 0.72;
      }
    }
  }
  for (const br of RAIL_BRIDGE_DEFS) {
    if (Math.abs(x - br.x) <= br.span / 2 && Math.abs(z - br.z) <= br.halfW + 0.5) return 0.14;
  }
  for (const p of world.piers) {
    const dx = x - p.x;
    const dz = z - p.z;
    const c = Math.cos(-p.rot);
    const s = Math.sin(-p.rot);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) <= p.w / 2 && lz >= -1 && lz <= p.len) return 0.45;
  }
  for (const sw of world.ruralSidewalks) {
    if (x >= sw.x0 && x <= sw.x1 && z >= sw.z0 && z <= sw.z1) {
      return sw.followsHills
        ? hillHeightAt(world.hills, x, z) + WORLD.trailLift
        : WORLD.ruralSlabH;
    }
  }
  const hill = hillHeightAt(world.hills, x, z);
  if (hill > 0.01 && !nearRuralRoad(x, z, 1, true)) return hill;
  return 0;
}

export interface LocationInfo {
  city: string;
  area: string;
}

export function getLocation(world: WorldData, x: number, z: number): LocationInfo {
  for (const b of world.blocks) {
    if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) {
      return { city: b.city === 'utara' ? 'Kota Utara' : 'Kota Selatan', area: b.name };
    }
  }
  if (Math.abs(x) <= 366 && Math.abs(z) <= WORLD.roadHalf) {
    return { city: 'Kota Utara & Kota Selatan', area: 'Boulevard Persatuan' };
  }
  if (Math.abs(x) <= 366 && Math.abs(z) <= 366) {
    const city = z < 0 ? 'Kota Utara' : 'Kota Selatan';
    if (Math.abs(x) <= WORLD.roadHalf) return { city, area: 'Koridor MRT' };
    return { city, area: 'Jalan Kota' };
  }
  for (const br of world.bridges) {
    if (Math.abs(x - br.x) <= br.span / 2 + 4 && Math.abs(z - br.z) <= br.halfW + 4) {
      return { city: 'Lembah Cisambung', area: br.name };
    }
  }
  for (const br of RAIL_BRIDGE_DEFS) {
    if (Math.abs(x - br.x) <= br.span / 2 + 4 && Math.abs(z - br.z) <= br.halfW + 4) {
      return { city: 'Lembah Cisambung', area: br.name };
    }
  }
  if (nearRailCorridor(x, z, 2)) {
    return { city: 'Jalur Rel Provinsi', area: 'Koridor Kereta Komuter (K1)' };
  }
  if (riverClearance(x, z) < 6) return { city: 'Lembah Cisambung', area: 'Sungai Cisambung' };
  for (const zone of world.zones) {
    if (x >= zone.x0 && x <= zone.x1 && z >= zone.z0 && z <= zone.z1) {
      return { city: zone.region, area: zone.name };
    }
  }
  return { city: 'Pedesaan Banten', area: 'Jalan Pedesaan' };
}

export function resolveCircleObb(
  px: number,
  pz: number,
  r: number,
  cx: number,
  cz: number,
  hw: number,
  hd: number,
  cos = 1,
  sin = 0,
): [number, number] {
  const dx = px - cx;
  const dz = pz - cz;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const nx = Math.max(-hw, Math.min(lx, hw));
  const nz = Math.max(-hd, Math.min(lz, hd));
  const ox = lx - nx;
  const oz = lz - nz;
  const d2 = ox * ox + oz * oz;
  if (d2 >= r * r) return [px, pz];
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    const push = r - d;
    const pxL = (ox / d) * push;
    const pzL = (oz / d) * push;
    return [px + pxL * cos + pzL * sin, pz - pxL * sin + pzL * cos];
  }
  const penX = hw - Math.abs(lx);
  const penZ = hd - Math.abs(lz);
  let tx = lx;
  let tz = lz;
  if (penX < penZ) tx = Math.sign(lx || 1) * (hw + r);
  else tz = Math.sign(lz || 1) * (hd + r);
  return [cx + tx * cos + tz * sin, cz - tx * sin + tz * cos];
}

export function resolveCirclePoint(
  px: number,
  pz: number,
  pr: number,
  cx: number,
  cz: number,
  cr: number,
): [number, number] {
  const dx = px - cx;
  const dz = pz - cz;
  const minD = pr + cr;
  const d2 = dx * dx + dz * dz;
  if (d2 >= minD * minD) return [px, pz];
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    const push = minD - d;
    return [px + (dx / d) * push, pz + (dz / d) * push];
  }
  return [px + minD, pz];
}

export interface CollisionWorld {
  resolve(x: number, z: number, r: number): [number, number];
}

interface PreparedBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  cos: number;
  sin: number;
  ex: number;
  ez: number;
}

export function createCollision(colliders: ColliderDef[], circles: CircleCollider[] = []): CollisionWorld {
  const CELL = 24;
  const boxes: PreparedBox[] = colliders.map((c) => {
    const rot = c.rot ?? 0;
    const cos = rot ? Math.cos(rot) : 1;
    const sin = rot ? Math.sin(rot) : 0;
    const ex = Math.abs(cos) * c.hw + Math.abs(sin) * c.hd;
    const ez = Math.abs(sin) * c.hw + Math.abs(cos) * c.hd;
    return { x: c.x, z: c.z, hw: c.hw, hd: c.hd, cos, sin, ex, ez };
  });

  const boxMap = new Map<string, number[]>();
  boxes.forEach((b, i) => {
    const x0 = Math.floor((b.x - b.ex) / CELL);
    const x1 = Math.floor((b.x + b.ex) / CELL);
    const z0 = Math.floor((b.z - b.ez) / CELL);
    const z1 = Math.floor((b.z + b.ez) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = `${ix},${iz}`;
        const arr = boxMap.get(k);
        if (arr) arr.push(i);
        else boxMap.set(k, [i]);
      }
    }
  });

  const circleMap = new Map<string, number[]>();
  circles.forEach((c, i) => {
    const x0 = Math.floor((c.x - c.r) / CELL);
    const x1 = Math.floor((c.x + c.r) / CELL);
    const z0 = Math.floor((c.z - c.r) / CELL);
    const z1 = Math.floor((c.z + c.r) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = `${ix},${iz}`;
        const arr = circleMap.get(k);
        if (arr) arr.push(i);
        else circleMap.set(k, [i]);
      }
    }
  });

  return {
    resolve(px, pz, r) {
      let x = px;
      let z = pz;
      const seenBoxes = new Set<number>();
      const seenCircles = new Set<number>();
      const cx = Math.floor(x / CELL);
      const cz = Math.floor(z / CELL);
      for (let ix = cx - 1; ix <= cx + 1; ix++) {
        for (let iz = cz - 1; iz <= cz + 1; iz++) {
          const bArr = boxMap.get(`${ix},${iz}`);
          if (bArr) for (const idx of bArr) seenBoxes.add(idx);
          const cArr = circleMap.get(`${ix},${iz}`);
          if (cArr) for (const idx of cArr) seenCircles.add(idx);
        }
      }
      if (seenBoxes.size === 0 && seenCircles.size === 0) return [x, z];

      for (let pass = 0; pass < 3; pass++) {
        for (const idx of seenBoxes) {
          const b = boxes[idx];
          if (Math.abs(x - b.x) >= b.ex + r || Math.abs(z - b.z) >= b.ez + r) continue;
          [x, z] = resolveCircleObb(x, z, r, b.x, b.z, b.hw, b.hd, b.cos, b.sin);
        }
        for (const idx of seenCircles) {
          const c = circles[idx];
          if (Math.abs(x - c.x) >= c.r + r || Math.abs(z - c.z) >= c.r + r) continue;
          [x, z] = resolveCirclePoint(x, z, r, c.x, c.z, c.r);
        }
      }
      return [x, z];
    },
  };
}
