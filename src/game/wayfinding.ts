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
  lineId?: string;
  requiresInfra?: 'elevated' | 'at-grade';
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

  const multiHubDefs: {
    key: string;
    x: number;
    z: number;
    labelId: string;
    labelEn: string;
    subId: string;
    subEn: string;
    color: string;
  }[] = [
    {
      key: 'alun-alun utara',
      x: 17.5,
      z: -120,
      labelId: 'Transfer M1 · M2 · B1',
      labelEn: 'M1 · M2 · B1 Transfer',
      subId: 'Koridor plaza penghubung MRT, M2 & halte bus B1',
      subEn: 'Plaza link between MRT, M2 & B1 bus stop',
      color: '#2563eb',
    },
    {
      key: 'selatan permai',
      x: -10.5,
      z: 381,
      labelId: 'Transfer M1 · K1 · B2 · D3',
      labelEn: 'M1 · K1 · B2 · D3 Transfer',
      subId: 'Hub selatan penghubung rel, bus B2 & angkot D3',
      subEn: 'South hub linking rail, B2 bus & D3 minibus',
      color: '#db2777',
    },
    {
      key: 'taman selatan',
      x: -274,
      z: 385,
      labelId: 'Transfer K1 · B2 · D3',
      labelEn: 'K1 · B2 · D3 Transfer',
      subId: 'Jalur kaki antara K1 Komuter, bus B2 & angkot D3',
      subEn: 'Walking link between K1 Commuter, B2 bus & D3',
      color: '#db2777',
    },
    {
      key: 'menara lestari',
      x: 117,
      z: 141,
      labelId: 'Transfer M2 · T1 · B2',
      labelEn: 'M2 · T1 · B2 Transfer',
      subId: 'Hub timur laut Menara: M2, trem T1 & bus B2',
      subEn: 'Menara hub linking M2, T1 tram & B2 bus',
      color: '#7c3aed',
    },
    {
      key: 'harapan tengah',
      x: 151.6,
      z: -88.3,
      labelId: 'Transfer M2 ↔ B1',
      labelEn: 'M2 ↔ B1 Transfer',
      subId: 'Akses langsung antara M2 dan koridor bus B1',
      subEn: 'Direct link between M2 and B1 bus corridor',
      color: '#7c3aed',
    },
    {
      key: 'pusat kota',
      x: 151.6,
      z: 11.6,
      labelId: 'Transfer M2 ↔ L1',
      labelEn: 'M2 ↔ L1 Transfer',
      subId: 'Hub timur penghubung M2 dan LRT L1',
      subEn: 'East hub linking M2 and L1 LRT',
      color: '#0d9488',
    },
    {
      key: 'kampus utara',
      x: -151.6,
      z: 11.6,
      labelId: 'Transfer M2 ↔ L1',
      labelEn: 'M2 ↔ L1 Transfer',
      subId: 'Hub kampus penghubung M2 dan LRT L1',
      subEn: 'Campus hub linking M2 and L1 LRT',
      color: '#0d9488',
    },
    {
      key: 'pasar lama',
      x: -106.3,
      z: 141.6,
      labelId: 'Transfer M2 ↔ T1',
      labelEn: 'M2 ↔ T1 Transfer',
      subId: 'Jalur kaki antara M2 dan halte trem T1',
      subEn: 'Walking link between M2 and T1 tram stop',
      color: '#7c3aed',
    },
    {
      key: 'harapan timur',
      x: 350,
      z: -6.5,
      labelId: 'Transfer L1 ↔ D2',
      labelEn: 'L1 ↔ D2 Transfer',
      subId: 'Pintu timur LRT L1 menuju angkot D2',
      subEn: 'East LRT L1 gate toward D2 minibus stop',
      color: '#0d9488',
    },
    {
      key: 'desa rawa indah',
      x: 643.8,
      z: 16,
      labelId: 'Transfer K1 ↔ D2',
      labelEn: 'K1 ↔ D2 Transfer',
      subId: 'Hub desa penghubung K1 Komuter & angkot D2',
      subEn: 'Village hub linking K1 Commuter & D2 minibus',
      color: '#db2777',
    },
    {
      key: 'selatan timur',
      x: 359.8,
      z: 200,
      labelId: 'Transfer B2 ↔ D2',
      labelEn: 'B2 ↔ D2 Transfer',
      subId: 'Pertukaran jalanan bus B2 & angkot D2',
      subEn: 'Curbside transfer between B2 bus & D2 minibus',
      color: '#f59e0b',
    },
  ];

  const extras: Record<string, WayFeature[]> = {};
  for (const h of multiHubDefs) {
    extras[h.key] = [
      t(
        h.key,
        `hub-${h.key.replace(/\s+/g, '-')}`,
        'transfer',
        h.x,
        getGroundY(world, h.x, h.z) + 1.8,
        h.z,
        text(h.labelId, h.labelEn),
        text(h.subId, h.subEn),
        h.color,
        8,
      ),
    ];
  }

  return {
    persatuan,
    'stasiun selatan': selatan,
    'stasiun utara': utara,
    'harapan barat': harapanBarat,
    ...extras,
  };
}

const HUB_META: { key: string; name: string; center: { x: number; z: number }; radius: number }[] = [
  { key: 'persatuan', name: 'Persatuan', center: { x: 0, z: 0 }, radius: 42 },
  { key: 'stasiun selatan', name: 'Stasiun Selatan', center: { x: 15.5, z: 120 }, radius: 46 },
  { key: 'stasiun utara', name: 'Stasiun Utara', center: { x: 1, z: -376 }, radius: 64 },
  { key: 'harapan barat', name: 'Harapan Barat', center: { x: -375.8, z: -13.6 }, radius: 66 },
  { key: 'alun-alun utara', name: 'Alun-Alun Utara', center: { x: 17.5, z: -120 }, radius: 46 },
  { key: 'selatan permai', name: 'Selatan Permai', center: { x: -10.5, z: 380.8 }, radius: 62 },
  { key: 'taman selatan', name: 'Taman Selatan', center: { x: -274.3, z: 384.8 }, radius: 62 },
  { key: 'menara lestari', name: 'Menara Lestari', center: { x: 117, z: 140.8 }, radius: 63 },
  { key: 'harapan tengah', name: 'Harapan Tengah', center: { x: 151.6, z: -88.3 }, radius: 54 },
  { key: 'pusat kota', name: 'Pusat Kota', center: { x: 151.6, z: 11.6 }, radius: 52 },
  { key: 'kampus utara', name: 'Kampus Utara', center: { x: -151.6, z: 11.6 }, radius: 52 },
  { key: 'pasar lama', name: 'Pasar Lama', center: { x: -106.3, z: 141.6 }, radius: 48 },
  { key: 'harapan timur', name: 'Harapan Timur', center: { x: 350, z: -6.5 }, radius: 42 },
  { key: 'desa rawa indah', name: 'Desa Rawa Indah', center: { x: 643.8, z: 16 }, radius: 48 },
  { key: 'selatan timur', name: 'Selatan Timur', center: { x: 359.8, z: 200 }, radius: 28 },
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
  if (zone.hub) {
    if (zone.rail) {
      return footY > 4.2
        ? en ? 'Elevated Platform · Transfer Hub' : 'Peron Layang · Hub Transfer'
        : en ? 'Ground Level · Transfer Hub' : 'Lantai Dasar · Hub Transfer';
    }
    return en ? 'Surface Hub · No Tap-In' : 'Hub Jalanan · Tanpa Tap-In';
  }
  if (zone.rail) return en ? 'Station · Tap-In Required' : 'Stasiun · Wajib Tap-In';
  return en ? 'Stop · No Tap-In Needed' : 'Halte · Tanpa Tap-In';
}
