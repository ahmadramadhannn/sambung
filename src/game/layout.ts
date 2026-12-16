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

export const WORLD = {
  half: 454,
  playHalf: 444,
  roadHalf: 6,
  roads: [-360, -240, -120, 0, 120, 240, 360],
  slabSize: 108,
  slabInset: 4,
  slabH: 0.14,
  innerH: 0.2,
  metersPerUnit: 5,
  loreAreaKm2: 20.6,
} as const;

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
}

export interface LampDef {
  x: number;
  z: number;
  rot: number;
}

export type LabelTone = 'nature' | 'civic' | 'market' | 'tower' | 'industrial';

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
  kind: BlockKind;
}

export interface ColliderDef {
  x: number;
  z: number;
  hw: number;
  hd: number;
}

export interface AvoidPoint {
  x: number;
  z: number;
  r: number;
}

export interface WorldData {
  blocks: BlockDef[];
  buildings: BuildingDef[];
  colliders: ColliderDef[];
  trees: TreeDef[];
  lamps: LampDef[];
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
];

export const WARUNG_DEFS: WarungDef[] = [
  { id: 'pasar-lama', name: 'Warung Kopi Pasar Lama', x: -216, z: 214, rot: 0.3 },
  { id: 'taman-kota', name: 'Warung Kopi Taman Kota', x: 40, z: 204, rot: -0.4 },
  { id: 'alun-alun', name: 'Warung Kopi Alun-Alun', x: 94, z: -146, rot: 2.6 },
];

const RES_COLORS = [0xe3d5bd, 0xd7a07e, 0xb8c7a8, 0xa9c1d4, 0xece3d3, 0xc59b85, 0xd9c48c, 0xcfd8dc];
const COM_COLORS = [0xc9d1da, 0xdcd4c6, 0xb4c4d6, 0xd1bfa7, 0xe6dccb, 0xbfc8cf];
const GLASS_COLORS = [0x5f83a3, 0x4d6f8f, 0x6d93b3, 0x476a84, 0x7ba4bf, 0x557b9e, 0x3f668a];
const CAMPUS_COLORS = [0xb9684c, 0xdccfb8, 0xa65a45, 0xcbb08a];
const WAREHOUSE_COLORS = [0x8e98a4, 0x9ba6b1, 0x7e8996, 0x8a94a0];
const MARKET_COLORS = [0xd95d52, 0xefa74c, 0x5aa9c9, 0x63b36b, 0xe2803a, 0xa377c9];
const TREE_TINTS = [0x4f8a3d, 0x5b9a45, 0x6aa84f, 0x3f7a38, 0x77a84a];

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

  const pushBuilding = (b: Omit<BuildingDef, 'style' | 'seed'>, style: number) => {
    // position-derived so adding buildings never shifts the random stream that lays out the rest of the block
    const seed = Math.abs(Math.sin(b.x * 12.9898 + b.z * 78.233) * 43758.5453) % 1;
    buildings.push({ ...b, style, seed });
  };

  const isBlocked = (x: number, z: number, hw: number, hd: number) => {
    for (const a of avoid) {
      if (Math.abs(x - a.x) < hw + a.r && Math.abs(z - a.z) < hd + a.r) return true;
    }
    return false;
  };

  const addTree = (x: number, z: number, rng: () => number, s?: number) => {
    for (const a of avoid) {
      if (Math.abs(x - a.x) < a.r + 1.5 && Math.abs(z - a.z) < a.r + 1.5) return;
    }
    for (const f of fountains) {
      if (Math.hypot(x - f.x, z - f.z) < f.r + 3) return;
    }
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.hw + 1.8 && Math.abs(z - b.z) < b.hd + 1.8) return;
    }
    trees.push({
      x,
      z,
      s: s ?? 0.85 + rng() * 0.5,
      tint: TREE_TINTS[Math.floor(rng() * TREE_TINTS.length) % TREE_TINTS.length],
    });
  };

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

  const streetRng = mulberry32(4242);
  const nearRoad = (v: number, tol: number) => ROADS.some((rd) => Math.abs(v - rd) < tol);

  // boulevard street trees
  for (let x = -430; x <= 430; x += 18) {
    if (nearRoad(x, 15)) continue;
    addTree(x, -8.1, streetRng);
    addTree(x, 8.1, streetRng);
  }
  // MRT corridor street trees
  for (let z = -426; z <= 426; z += 22) {
    if (Math.abs(z) < 16 || nearRoad(z, 15)) continue;
    addTree(-8.1, z, streetRng);
    addTree(8.1, z, streetRng);
  }
  // rim trees
  for (let i = 0; i < 90; i++) {
    const x = -450 + streetRng() * 900;
    const z = -450 + streetRng() * 900;
    if (Math.abs(x) <= 372 && Math.abs(z) <= 372) continue;
    addTree(x, z, streetRng, 0.9 + streetRng() * 0.6);
  }

  // boulevard lamps
  for (let x = -421; x <= 421; x += 36) {
    if (nearRoad(x, 13)) continue;
    lamps.push({ x, z: -9.2, rot: 0 });
    lamps.push({ x, z: 9.2, rot: Math.PI });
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

  const colliders: ColliderDef[] = buildings.map((b) => ({ x: b.x, z: b.z, hw: b.hw, hd: b.hd }));
  colliders.push({ x: TOWER_CENTER.x, z: TOWER_CENTER.z, hw: 14, hd: 14 });
  for (const f of fountains) colliders.push({ x: f.x, z: f.z, hw: f.r * 0.8, hd: f.r * 0.8 });

  return {
    blocks,
    buildings,
    colliders,
    trees,
    lamps,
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
  if (Math.abs(z) <= WORLD.roadHalf) return { city: 'Kota Utara & Kota Selatan', area: 'Boulevard Persatuan' };
  const city = z < 0 ? 'Kota Utara' : 'Kota Selatan';
  if (Math.abs(x) <= WORLD.roadHalf) return { city, area: 'Koridor MRT' };
  if (Math.abs(x) > 360 || Math.abs(z) > 360) return { city, area: 'Pinggiran Kota' };
  return { city, area: 'Jalan Kota' };
}

export interface CollisionWorld {
  resolve(x: number, z: number, r: number): [number, number];
}

export function createCollision(colliders: ColliderDef[]): CollisionWorld {
  const CELL = 24;
  const map = new Map<string, number[]>();
  colliders.forEach((c, i) => {
    const x0 = Math.floor((c.x - c.hw) / CELL);
    const x1 = Math.floor((c.x + c.hw) / CELL);
    const z0 = Math.floor((c.z - c.hd) / CELL);
    const z1 = Math.floor((c.z + c.hd) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = `${ix},${iz}`;
        const arr = map.get(k);
        if (arr) arr.push(i);
        else map.set(k, [i]);
      }
    }
  });

  return {
    resolve(px, pz, r) {
      let x = px;
      let z = pz;
      const seen = new Set<number>();
      for (let pass = 0; pass < 2; pass++) {
        const cx = Math.floor(x / CELL);
        const cz = Math.floor(z / CELL);
        for (let ix = cx - 1; ix <= cx + 1; ix++) {
          for (let iz = cz - 1; iz <= cz + 1; iz++) {
            const arr = map.get(`${ix},${iz}`);
            if (!arr) continue;
            for (const idx of arr) {
              if (pass === 0) seen.add(idx);
              else if (!seen.has(idx)) continue;
              const c = colliders[idx];
              const nx = Math.max(c.x - c.hw, Math.min(x, c.x + c.hw));
              const nz = Math.max(c.z - c.hd, Math.min(z, c.z + c.hd));
              const dx = x - nx;
              const dz = z - nz;
              const d2 = dx * dx + dz * dz;
              if (d2 >= r * r) continue;
              if (d2 > 1e-8) {
                const d = Math.sqrt(d2);
                const push = r - d;
                x += (dx / d) * push;
                z += (dz / d) * push;
              } else {
                const ox = c.hw - Math.abs(x - c.x);
                const oz = c.hd - Math.abs(z - c.z);
                if (ox < oz) x = c.x + Math.sign(x - c.x || 1) * (c.hw + r);
                else z = c.z + Math.sign(z - c.z || 1) * (c.hd + r);
              }
            }
          }
        }
      }
      return [x, z];
    },
  };
}
