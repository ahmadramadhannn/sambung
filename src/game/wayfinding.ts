import { getGroundY, type WorldData } from './layout';
import type { Lang } from './i18n';

export type WayKind =
  | 'ticket'
  | 'entry'
  | 'exit'
  | 'platform'
  | 'stairs'
  | 'escalator'
  | 'lift'
  | 'hall'
  | 'transfer'
  | 'shops'
  | 'stop';

export interface WayText {
  id: string;
  en: string;
}

export interface WayFeature {
  id: string;
  zoneKey: string;
  kind: WayKind;
  x: number;
  y: number;
  z: number;
  label: WayText;
  sub?: WayText;
  color: string;
  priority: number;
  lineCode?: string;
  /** true = requires Tap-In (rail), false = no Tap-In (tram/bus/angkot), undefined = neutral hub structure */
  rail?: boolean;
}

export interface WayStopSeed {
  key: string;
  name: string;
  x: number;
  z: number;
  rail: boolean;
}

export interface WayZone {
  key: string;
  name: string;
  hub: boolean;
  rail: boolean;
  center: { x: number; z: number };
  radius: number;
  features: WayFeature[];
}

const text = (id: string, en: string): WayText => ({ id, en });

function hubStaticFeatures(world: WorldData): Record<string, WayFeature[]> {
  const t = (
    zoneKey: string,
    id: string,
    kind: WayKind,
    x: number,
    y: number,
    z: number,
    label: WayText,
    sub: WayText,
    color: string,
    priority: number,
    lineCode?: string,
  ): WayFeature => ({ id, zoneKey, kind, x, y, z, label, sub, color, priority, lineCode });

  const persatuan: WayFeature[] = [];
  {
    const key = 'persatuan';
    const gy = getGroundY(world, 11.5, -27.5);
    persatuan.push(
      t(key, 'hub-persatuan-pavilion', 'shops', 11.5, gy + 1.7, -27.5,
        text('Paviliun · Toko & Info', 'Pavilion · Shops & Info'),
        text('Lantai dasar · gerbang menuju peron M1 & L1', 'Ground floor · gates to M1 & L1 platforms'),
        '#f59e0b', 5),
    );
  }

  const selatan: WayFeature[] = [];
  {
    const key = 'stasiun selatan';
    const gy = getGroundY(world, 20.4, 119.2);
    selatan.push(
      t(key, 'hub-selatan-transfer', 'transfer', 20.4, gy + 1.8, 119.2,
        text('Transfer M1 · M2 · T1', 'M1 · M2 · T1 Transfer'),
        text('Ikuti jalur ungu dari pintu keluar stasiun ke peron lain', 'Follow the purple path between station exits and platforms'),
        '#7c3aed', 8),
    );
  }

  const utara: WayFeature[] = [];
  {
    const key = 'stasiun utara';
    utara.push(
      t(key, 'hub-utara-link', 'transfer', 25.8, getGroundY(world, 25.8, -367.5) + 1.9, -367.5,
        text('Jalur M1 ↔ K1', 'M1 ↔ K1 Walking Link'),
        text('Ikuti jalur kuning ±400 m ke hub K1 Komuter', 'Follow the yellow path ±400 m to the K1 Commuter hub'),
        '#db2777', 8),
      t(key, 'hub-utara-k1', 'platform', 37.2, getGroundY(world, 37.2, -408.2) + 1.8, -408.2,
        text('K1 Komuter → Gerbang Kebun · Peron 1-2', 'K1 Commuter → Gerbang Kebun · Peron 1-2'),
        text('Naik K1 Komuter · wajib Tap-In', 'Board K1 Commuter · Tap-In required'),
        '#db2777', 8, 'K1'),
    );
  }

  const harapanBarat: WayFeature[] = [];
  {
    const key = 'harapan barat';
    const gy = getGroundY(world, -368, -18);
    harapanBarat.push(
      t(key, 'hub-harapan-barat', 'transfer', -368, gy + 1.8, -18,
        text('Transfer K1 ↔ D3 ↔ L1', 'K1 ↔ D3 ↔ L1 Transfer'),
        text('Jalur beratap ke halte D3 & peron L1', 'Shaded walkway to D3 stop & L1 platform'),
        '#db2777', 8),
    );
  }

  return {
    persatuan,
    'stasiun selatan': selatan,
    'stasiun utara': utara,
    'harapan barat': harapanBarat,
  };
}

const HUB_META: { key: string; name: string; center: { x: number; z: number }; radius: number }[] = [
  { key: 'persatuan', name: 'Persatuan', center: { x: 0, z: 0 }, radius: 42 },
  { key: 'stasiun selatan', name: 'Stasiun Selatan', center: { x: 13, z: 120 }, radius: 36 },
  { key: 'stasiun utara', name: 'Stasiun Utara', center: { x: 10, z: -362 }, radius: 58 },
  { key: 'harapan barat', name: 'Harapan Barat', center: { x: -373, z: -18 }, radius: 42 },
];

export function buildWayZones(world: WorldData, seeds: WayStopSeed[], dynamic: WayFeature[]): WayZone[] {
  const hubs = new Map(HUB_META.map((h) => [h.key, h]));
  const seedInfo = new Map<string, { name: string; sx: number; sz: number; n: number; rail: boolean }>();
  for (const seed of seeds) {
    const cur = seedInfo.get(seed.key);
    if (cur) {
      cur.sx += seed.x;
      cur.sz += seed.z;
      cur.n += 1;
      cur.rail = cur.rail || seed.rail;
    } else {
      seedInfo.set(seed.key, { name: seed.name, sx: seed.x, sz: seed.z, n: 1, rail: seed.rail });
    }
  }

  const zones = new Map<string, WayZone>();
  for (const [key, info] of seedInfo) {
    const hub = hubs.get(key);
    zones.set(key, {
      key,
      name: hub ? hub.name : info.name,
      hub: !!hub,
      rail: info.rail,
      center: hub ? { ...hub.center } : { x: info.sx / info.n, z: info.sz / info.n },
      radius: hub ? hub.radius : info.rail ? 16 : 11,
      features: [],
    });
  }

  for (const feature of dynamic) {
    zones.get(feature.zoneKey)?.features.push(feature);
  }
  const statics = hubStaticFeatures(world);
  for (const [key, features] of Object.entries(statics)) {
    const zone = zones.get(key);
    if (!zone) continue;
    const ids = new Set(zone.features.map((f) => f.id));
    for (const feature of features) {
      if (!ids.has(feature.id)) zone.features.push(feature);
    }
  }
  return [...zones.values()];
}

export function wayZoneLevel(zone: WayZone, footY: number, lang: Lang): string {
  const en = lang === 'en';
  if (zone.key === 'persatuan') {
    if (footY < 2.6) return en ? 'Ground Floor · Pavilion & Shops' : 'Lantai Dasar · Paviliun & Toko';
    if (footY < 8.8) return en ? 'Level 1 · M1 MRT Skydeck' : 'Level 1 · Skydeck MRT M1';
    return en ? 'Level 2 · L1 LRT Mezzanine' : 'Level 2 · Mezzanine LRT L1';
  }
  if (zone.key === 'stasiun selatan') {
    if (footY < 4.2) return en ? 'Ground Level · Street Access & Platforms' : 'Lantai Dasar · Akses Jalan & Peron';
    return en ? 'Level 1 · 5-Platform Walking Hall' : 'Lantai 1 · Walking Hall 5 Peron';
  }
  if (zone.key === 'stasiun utara') {
    if (footY < 4.2) return en ? 'Ground Level · M1 & K1 Hub' : 'Lantai Dasar · Hub M1 & K1';
    return en ? 'Elevated Platform · M1 Platforms 3-4' : 'Peron Layang · MRT M1 Peron 3-4';
  }
  if (zone.key === 'harapan barat') {
    return en ? 'K1 · D3 · L1 Transfer Corridor' : 'Koridor Transfer K1 · D3 · L1';
  }
  if (zone.rail) return en ? 'Station · Tap-In Required' : 'Stasiun · Wajib Tap-In';
  return en ? 'Stop · No Tap-In Needed' : 'Halte · Tanpa Tap-In';
}
