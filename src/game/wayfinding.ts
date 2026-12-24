import { getGroundY, type WorldData } from './layout';
import { RIDE_FLOOR_Y } from './models';
import { ELEVATED_RAIL_Y } from './transit';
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
    const escGy = getGroundY(world, 17.4, -37.5);
    persatuan.push(
      t(key, 'hub-persatuan-pavilion', 'shops', 11.5, gy + 1.7, -27.5,
        text('Paviliun · Toko & Info', 'Pavilion · Shops & Info'),
        text('Lantai dasar · area tunggu, toko, dan papan info', 'Ground floor · waiting area, shops & info board'),
        '#f59e0b', 5),
      t(key, 'hub-persatuan-lift', 'lift', 13.5, getGroundY(world, 13.5, -20.5) + 2.2, -20.5,
        text('Lift 3 Level · → M1 & L1', '3-Level Lift · → M1 & L1'),
        text('Lantai dasar ↔ Skydeck M1 ↔ Mezzanine L1', 'Ground ↔ M1 Skydeck ↔ L1 Mezzanine'),
        '#0ea5e9', 8),
      t(key, 'hub-persatuan-esc-skydeck', 'escalator', 17.4, (escGy + 0.22 + 5.62) / 2, -30.0,
        text('Eskalator → Skydeck M1', 'Escalator → M1 Skydeck'),
        text('Naik ke Level 1 · M1 → Selatan Permai / Stasiun Utara', 'Up to Level 1 · M1 → Selatan Permai / Stasiun Utara'),
        '#38bdf8', 8, 'M1'),
      t(key, 'hub-persatuan-skydeck', 'hall', 15.0, 6.35, -20.2,
        text('Skydeck MRT M1', 'M1 Skydeck'),
        text('Level 1 · M1 → Selatan Permai · M1 → Stasiun Utara', 'Level 1 · M1 → Selatan Permai · M1 → Stasiun Utara'),
        '#2563eb', 7, 'M1'),
      t(key, 'hub-persatuan-esc-mezz', 'escalator', 11.4, (5.62 + 11.85) / 2, -24.85,
        text('Eskalator → Mezzanine L1', 'Escalator → L1 Mezzanine'),
        text('Naik ke Level 2 · L1 → Harapan Timur / Harapan Barat', 'Up to Level 2 · L1 → Harapan Timur / Harapan Barat'),
        '#2dd4bf', 8, 'L1'),
      t(key, 'hub-persatuan-mezz', 'hall', 11.4, 12.35, -32.8,
        text('Mezzanine · LRT L1', 'Mezzanine · LRT L1'),
        text('Level 2 · L1 → Harapan Timur · L1 → Harapan Barat', 'Level 2 · L1 → Harapan Timur · L1 → Harapan Barat'),
        '#0d9488', 7, 'L1'),
    );
  }

  const selatan: WayFeature[] = [];
  {
    const key = 'stasiun selatan';
    const floorTop = 5.6;
    const tramY = getGroundY(world, 25.0, 109.4) + 0.18;
    const westTopY = getGroundY(world, 16.6, 102.8) + 0.18;
    const galY = getGroundY(world, 16.6, 132.9) + 0.16;
    selatan.push(
      t(key, 'hub-selatan-hall', 'hall', 20.4, floorTop + 1.8, 119.2,
        text('Walking Hall · 5 Peron', 'Walking Hall · 5 Platforms'),
        text('Lantai 1 · M1 Peron 1-2 · M2 Peron 3-4 · T1 Peron 5', 'Level 1 · M1 Peron 1-2 · M2 Peron 3-4 · T1 Peron 5'),
        '#7c3aed', 9),
      t(key, 'hub-selatan-lift-a', 'lift', 25.35, floorTop + 2.6, 127.9,
        text('Lift A · M2 → Pasar Lama · Peron 3', 'Lift A · M2 → Pasar Lama · Peron 3'),
        text('Hall ↔ M2 Peron 3 (elevasi)', 'Hall ↔ M2 Platform 3 (elevated)'),
        '#7c3aed', 8, 'M2'),
      t(key, 'hub-selatan-lift-b', 'lift', 11.7, floorTop + 2.3, 104.9,
        text('Lift B · M2 → Pasar Lama · Peron 4', 'Lift B · M2 → Pasar Lama · Peron 4'),
        text('Hall ↔ M2 Peron 4 (elevasi)', 'Hall ↔ M2 Platform 4 (elevated)'),
        '#2563eb', 8, 'M2'),
      t(key, 'hub-selatan-esc-tram', 'escalator', 25.15, (floorTop + tramY) / 2, 115.0,
        text('Eskalator → T1 Menara Lestari · Peron 5', 'Escalator → T1 Menara Lestari · Peron 5'),
        text('Turun ke Peron 5 · Tram T1', 'Down to Platform 5 · T1 Tram'),
        '#dc2626', 8, 'T1'),
      t(key, 'hub-selatan-esc-mrt', 'escalator', 16.6, (floorTop + westTopY) / 2, 107.7,
        text('Eskalator → M1 · Peron 1-2', 'Escalator → M1 · Peron 1-2'),
        text('Turun ke Peron 1-2 · M1 → Selatan Permai / Stasiun Utara', 'Down to Peron 1-2 · M1 → Selatan Permai / Stasiun Utara'),
        '#2563eb', 8, 'M1'),
      t(key, 'hub-selatan-esc-gallery', 'escalator', 16.6, (floorTop + galY) / 2, 127.15,
        text('Eskalator ke Galeri', 'Escalator to Gallery'),
        text('Turun ke MRT M1, M2 & Tram', 'Down to M1 MRT, M2 & Tram'),
        '#16a34a', 8),
      t(key, 'hub-selatan-gallery', 'transfer', 8.0, getGroundY(world, 8, 132.9) + 1.9, 132.9,
        text('Galeri Transfer', 'Transfer Gallery'),
        text('Jalur darat tertutup antar peron', 'Covered ground link between platforms'),
        '#16a34a', 7),
    );
  }

  const utara: WayFeature[] = [];
  {
    const key = 'stasiun utara';
    const pTop = ELEVATED_RAIL_Y.mrt + RIDE_FLOOR_Y;
    const gyPlatform = getGroundY(world, -5, -346.2);
    utara.push(
      t(key, 'hub-utara-platform-m1', 'platform', -5, pTop + 1.1, -346.2,
        text('Peron M1 → Selatan Permai', 'M1 Platform → Selatan Permai'),
        text('MRT M1 · Peron 3-4 di lintasan layang', 'M1 MRT · Peron 3-4 on elevated track'),
        '#2563eb', 8, 'M1'),
      t(key, 'hub-utara-stairs', 'stairs', -5, (gyPlatform + pTop) / 2 + 1.0, -333.35,
        text('Tangga → M1 Selatan Permai · Peron 3-4', 'Stairs → M1 Selatan Permai · Peron 3-4'),
        text('Naik dari lantai dasar ke peron layang', 'Up from ground to elevated platform'),
        '#38bdf8', 9, 'M1'),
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

  return {
    persatuan,
    'stasiun selatan': selatan,
    'stasiun utara': utara,
  };
}

const HUB_META: { key: string; name: string; center: { x: number; z: number }; radius: number }[] = [
  { key: 'persatuan', name: 'Persatuan', center: { x: 0, z: 0 }, radius: 42 },
  { key: 'stasiun selatan', name: 'Stasiun Selatan', center: { x: 13, z: 120 }, radius: 36 },
  { key: 'stasiun utara', name: 'Stasiun Utara', center: { x: 10, z: -362 }, radius: 58 },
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
  if (zone.rail) return en ? 'Station · Tap-In Required' : 'Stasiun · Wajib Tap-In';
  return en ? 'Stop · No Tap-In Needed' : 'Halte · Tanpa Tap-In';
}
