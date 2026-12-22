import {
  type InfraConfig,
  type PersonaDef,
  type PolicyState,
  type WeatherKind,
  lineInfraGrade,
} from './simulation';
import type { BuildingDef, TreeDef, WarungDef, WorldData } from './layout';
import type { LineDef, StopInfo } from './transit';
import { isRailCanopyStop, METRO_CONCOURSE, stopFrame, stopLocal, streetHouseLx, TRAIN_HALL } from './models';

export type ComfortSurface =
  | 'station'
  | 'park'
  | 'sidewalk'
  | 'rural-sidewalk'
  | 'rural-trail'
  | 'plaza'
  | 'road'
  | 'rural-paved'
  | 'rural-dirt'
  | 'grass';

export type ComfortCover = 'none' | 'tree' | 'building' | 'canopy' | 'viaduct' | 'warung' | 'bench';

export type ComfortTone = 'cool' | 'warm' | 'hot' | 'rain';

export interface ComfortSample {
  surface: ComfortSurface;
  surfaceLabel: string;
  cover: ComfortCover;
  coverLabel: string;
  shade: number;
  ambientC: number;
  feelsLikeC: number;
  heatStress: number;
  rainExposure: number;
  tone: ComfortTone;
}

export interface NetworkShadeStats {
  avgStopShadePct: number;
  exposedStopsCount: number;
  totalSampledStops: number;
  shadedStopPct: number;
}

export const SURFACE_LABELS: Record<ComfortSurface, string> = {
  station: 'Peron',
  park: 'Taman',
  sidewalk: 'Trotoar',
  'rural-sidewalk': 'Trotoar Desa',
  'rural-trail': 'Setapak Desa',
  plaza: 'Plaza',
  road: 'Aspal',
  'rural-paved': 'Jl. Desa',
  'rural-dirt': 'Tanah',
  grass: 'Rumput',
};

export const COVER_LABELS: Record<ComfortCover, string> = {
  none: 'Terbuka',
  tree: 'Pohon',
  building: 'Bayangan',
  canopy: 'Kanopi',
  viaduct: 'Bawah Layang',
  warung: 'Warung',
  bench: 'Bangku',
};

const CELL = 28;

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/** Smooth tropical Indonesian ambient air temperature curve (°C). */
export function ambientTempC(clockMinutes: number, weather: WeatherKind): number {
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  const hour = m / 60;
  // Cool dawn ~23.5°C around 04:30, pleasant morning ~28-30°C (08:30-10:00), peak ~33.2°C around 13:15
  const phase = ((hour - 13.25) / 24) * Math.PI * 2;
  const wave = (Math.cos(phase) + 1) * 0.5;
  let temp = 23.5 + Math.pow(wave, 1.35) * 9.7;
  if (weather === 'rain') temp -= 4.5;
  return temp;
}

/** Normalized solar intensity (0 = night/rain, 1 = fierce midday clear sky). */
export function solarStrengthAt(clockMinutes: number, weather: WeatherKind): number {
  if (weather === 'rain') return 0;
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  const hour = m / 60;
  if (hour <= 6 || hour >= 18) return 0;
  const s = Math.sin(((hour - 6) / 12) * Math.PI);
  return Math.max(0, Math.min(1, s));
}

/** Approximate horizontal sun shadow vector (points away from the sun). */
function sunShadowVector(clockMinutes: number): { sx: number; sz: number; lenFactor: number } {
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  const hour = m / 60;
  if (hour <= 6 || hour >= 18) return { sx: 0, sz: 0, lenFactor: 0 };
  const t = (hour - 6) / 12; // 0 = sunrise (east), 0.5 = noon, 1 = sunset (west)
  const elev = Math.max(0.22, Math.sin(t * Math.PI) * 1.18); // steeper at midday
  // Sun rises in +x, sets in -x, slight south offset matching tropical sky
  const sunX = Math.cos(t * Math.PI);
  const sunZ = 0.28;
  const hLen = Math.hypot(sunX, sunZ) || 1;
  // Shadow stretches opposite the sun vector
  return {
    sx: -sunX / hLen,
    sz: -sunZ / hLen,
    lenFactor: Math.min(1.65, 1 / Math.tan(elev)),
  };
}

interface StopCoverZone {
  x: number;
  z: number;
  cos: number;
  sin: number;
  hw: number;
  hd: number;
  lineId: string;
  mode: string;
  isTrainHall: boolean;
}

export interface ComfortSampler {
  sample(
    x: number,
    z: number,
    clockMinutes: number,
    weather: WeatherKind,
    infra: InfraConfig,
    policies: PolicyState,
    onElevatedSurface?: boolean,
  ): ComfortSample;
  networkShadeStats(clockMinutes: number, infra: InfraConfig, policies: PolicyState): NetworkShadeStats;
}

export function createComfortSampler(world: WorldData, lines: readonly LineDef[]): ComfortSampler {
  // Spatial grid of trees
  const treeGrid = new Map<string, TreeDef[]>();
  const addTree = (t: TreeDef) => {
    const cx = Math.floor(t.x / CELL);
    const cz = Math.floor(t.z / CELL);
    const key = cellKey(cx, cz);
    let bucket = treeGrid.get(key);
    if (!bucket) {
      bucket = [];
      treeGrid.set(key, bucket);
    }
    bucket.push(t);
  };
  for (const t of world.trees) addTree(t);

  // Spatial grid of buildings (including oversized footprints across cells)
  const bldgGrid = new Map<string, BuildingDef[]>();
  for (const b of world.buildings) {
    const pad = Math.min(24, b.h * 1.15);
    const cx0 = Math.floor((b.x - b.hw - pad) / CELL);
    const cx1 = Math.floor((b.x + b.hw + pad) / CELL);
    const cz0 = Math.floor((b.z - b.hd - pad) / CELL);
    const cz1 = Math.floor((b.z + b.hd + pad) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = cellKey(cx, cz);
        let bucket = bldgGrid.get(key);
        if (!bucket) {
          bucket = [];
          bldgGrid.set(key, bucket);
        }
        bucket.push(b);
      }
    }
  }

  // Stop canopies & station houses
  const coverGrid = new Map<string, StopCoverZone[]>();
  const pushCover = (zone: StopCoverZone) => {
    const hx = Math.abs(zone.cos) * zone.hw + Math.abs(zone.sin) * zone.hd + 1;
    const hz = Math.abs(zone.sin) * zone.hw + Math.abs(zone.cos) * zone.hd + 1;
    const cx0 = Math.floor((zone.x - hx) / CELL);
    const cx1 = Math.floor((zone.x + hx) / CELL);
    const cz0 = Math.floor((zone.z - hz) / CELL);
    const cz1 = Math.floor((zone.z + hz) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = cellKey(cx, cz);
        let bucket = coverGrid.get(key);
        if (!bucket) {
          bucket = [];
          coverGrid.set(key, bucket);
        }
        bucket.push(zone);
      }
    }
  };

  const allStops: StopInfo[] = [];
  for (const line of lines) {
    for (const stop of line.stops) {
      allStops.push(stop);
      const { yaw, sideSign } = stopFrame(stop);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const isTrain = stop.mode === 'train';
      const dz = stop.canopy ? -4.2 : -2.4;
      pushCover({
        x: stop.x,
        z: stop.z,
        cos,
        sin,
        hw: isTrain ? 2.4 : stop.canopy ? 2.3 : 1.75,
        hd: isTrain ? 10.6 : stop.canopy ? 7.0 : 2.9,
        lineId: stop.lineId,
        mode: stop.mode,
        isTrainHall: false,
      });
      if (isTrain) {
        const H = TRAIN_HALL;
        const concCenter = stopLocal(stop, sideSign * ((H.backU + H.trackU) * 0.5), dz + (H.concourseZ0 + H.wallZ0) * 0.5);
        pushCover({
          x: concCenter.x,
          z: concCenter.z,
          cos,
          sin,
          hw: (H.trackU - H.backU) * 0.5 + 0.4,
          hd: (H.wallZ0 - H.concourseZ0) * 0.5 + 0.25,
          lineId: stop.lineId,
          mode: stop.mode,
          isTrainHall: false,
        });
        const inHall = stopLocal(stop, sideSign * H.doorCenterU, dz + (H.wallZ0 + H.roofZ1) * 0.5);
        pushCover({
          x: inHall.x,
          z: inHall.z,
          cos,
          sin,
          hw: (H.inInnerU - H.backU) * 0.5 + 0.35,
          hd: (H.roofZ1 - H.wallZ0) * 0.5 + 0.1,
          lineId: stop.lineId,
          mode: stop.mode,
          isTrainHall: true,
        });
        const outHall = stopLocal(stop, sideSign * H.exitCenterU, dz + (H.wallZ0 + H.exitRoofZ1) * 0.5);
        pushCover({
          x: outHall.x,
          z: outHall.z,
          cos,
          sin,
          hw: (H.trackU - H.outInnerU) * 0.5 + 0.35,
          hd: (H.exitRoofZ1 - H.wallZ0) * 0.5 + 0.1,
          lineId: stop.lineId,
          mode: stop.mode,
          isTrainHall: true,
        });
      } else if (isRailCanopyStop(stop)) {
        const M = METRO_CONCOURSE;
        const shiftLx = streetHouseLx(stop);
        const concU1 = stop.lineId === 'm2' ? 4.0 : M.outU1;
        const concCenter = stopLocal(stop, shiftLx + sideSign * ((M.inU0 + concU1) * 0.5), dz + 7.15);
        pushCover({
          x: concCenter.x,
          z: concCenter.z,
          cos,
          sin,
          hw: (concU1 - M.inU0) * 0.5 + 0.2,
          hd: 1.4,
          lineId: stop.lineId,
          mode: stop.mode,
          isTrainHall: false,
        });
        const inPav = stopLocal(stop, shiftLx + sideSign * M.inCenterU, dz + (M.gateZ + M.inFrontZ) * 0.5 + 0.15);
        pushCover({
          x: inPav.x,
          z: inPav.z,
          cos,
          sin,
          hw: (M.inU1 - M.inU0) * 0.5 + 0.25,
          hd: (M.inFrontZ - M.gateZ) * 0.5 + 0.45,
          lineId: stop.lineId,
          mode: stop.mode,
          isTrainHall: false,
        });
        const outPav = stopLocal(stop, shiftLx + sideSign * M.outCenterU, dz + (M.gateZ + M.outFrontZ) * 0.5 + 0.15);
        pushCover({
          x: outPav.x,
          z: outPav.z,
          cos,
          sin,
          hw: (M.outU1 - M.outU0) * 0.5 + 0.25,
          hd: (M.outFrontZ - M.gateZ) * 0.5 + 0.45,
          lineId: stop.lineId,
          mode: stop.mode,
          isTrainHall: false,
        });
      }
    }
  }

  // Register walk-through pedestrian shade canopies, village shelters & benches
  const benchGrid = new Map<string, { x: number; z: number }[]>();
  for (const sp of world.streetProps) {
    if (sp.kind === 'canopy' || sp.kind === 'village-shelter') {
      const overhangW =
        sp.kind === 'village-shelter' ? (sp.style === 'trail' || sp.w <= 2.95 ? sp.w + 0.95 : sp.w + 0.69) : sp.w;
      pushCover({
        x: sp.x,
        z: sp.z,
        cos: Math.cos(sp.rot),
        sin: Math.sin(sp.rot),
        hw: sp.len * 0.5 + 0.25,
        hd: overhangW * 0.5 + 0.25,
        lineId: '',
        mode: 'sidewalk',
        isTrainHall: false,
      });
    } else if (sp.kind === 'bench' || sp.kind === 'village-bench') {
      const key = cellKey(Math.floor(sp.x / CELL), Math.floor(sp.z / CELL));
      let bucket = benchGrid.get(key);
      if (!bucket) {
        bucket = [];
        benchGrid.set(key, bucket);
      }
      bucket.push({ x: sp.x, z: sp.z });
    }
  }

  const nearBench = (x: number, z: number): boolean => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = benchGrid.get(cellKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (const b of bucket) {
          if (Math.hypot(x - b.x, z - b.z) <= 2.35) return true;
        }
      }
    }
    return false;
  };

  // Ring-line (M2) polyline for elevated viaduct shade band
  const m2Line = lines.find((l) => l.id === 'm2');
  const m2Pts = m2Line?.pts ?? [];

  const nearWarung = (x: number, z: number): WarungDef | null => {
    for (const w of world.warungs) {
      if (Math.hypot(x - w.x, z - w.z) <= 4.3) return w;
    }
    return null;
  };

  const onM2ViaductBand = (x: number, z: number): boolean => {
    if (m2Pts.length < 2) return false;
    // Quick bounding box cull
    if (Math.abs(x) > 395 || Math.abs(z) > 395) return false;
    for (let i = 0; i < m2Pts.length; i++) {
      const a = m2Pts[i];
      const b = m2Pts[(i + 1) % m2Pts.length];
      const vx = b[0] - a[0];
      const vz = b[1] - a[1];
      const len2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / len2));
      const px = a[0] + vx * t;
      const pz = a[1] + vz * t;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 <= 5.2 * 5.2) return true;
    }
    return false;
  };

  const classifySurface = (x: number, z: number, onStationPad: boolean): ComfortSurface => {
    if (onStationPad) return 'station';
    for (const b of world.blocks) {
      if (x >= b.ix0 && x <= b.ix1 && z >= b.iz0 && z <= b.iz1) {
        return b.kind === 'park' || b.kind === 'alun' ? 'park' : 'plaza';
      }
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) {
        return 'sidewalk';
      }
    }
    for (const br of world.bridges) {
      if (Math.abs(x - br.x) <= br.span / 2 + 8) {
        const dz = Math.abs(z - br.z);
        if (dz >= 4.45 && dz <= br.halfW - 0.15) return 'rural-sidewalk';
        if (dz <= br.halfW + 0.6) return 'road';
      }
    }
    for (const sw of world.ruralSidewalks) {
      if (x >= sw.x0 && x <= sw.x1 && z >= sw.z0 && z <= sw.z1) {
        return sw.kind === 'village-stone' ? 'rural-sidewalk' : 'rural-trail';
      }
    }
    if (Math.abs(x) <= 366 && Math.abs(z) <= 366) {
      for (const r of [ -360, -240, -120, 0, 120, 240, 360 ]) {
        if (Math.abs(x - r) <= 6.2 || Math.abs(z - r) <= 6.2) return 'road';
      }
    }
    for (const rd of world.ruralRoads) {
      const hw = rd.kind === 'paved' ? 5.2 : 3.4;
      const cx = (rd.x0 + rd.x1) / 2;
      const cz = (rd.z0 + rd.z1) / 2;
      const rx = Math.abs(rd.x1 - rd.x0) / 2;
      const rz = Math.abs(rd.z1 - rd.z0) / 2;
      const halfX = rx < 6 ? hw : rx + 1.5;
      const halfZ = rz < 6 ? hw : rz + 1.5;
      if (Math.abs(x - cx) <= halfX && Math.abs(z - cz) <= halfZ) {
        return rd.kind === 'paved' ? 'rural-paved' : 'rural-dirt';
      }
    }
    return 'grass';
  };

  const sampleCover = (
    x: number,
    z: number,
    clockMinutes: number,
    infra: InfraConfig,
    policies: PolicyState,
    onElevatedSurface: boolean,
  ): { cover: ComfortCover; shade: number; onStationPad: boolean } => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let onStationPad = onElevatedSurface;

    // 1. Station canopies & indoor halls (solid sun + rain protection)
    const covBucket = coverGrid.get(cellKey(cx, cz));
    if (covBucket) {
      for (const zone of covBucket) {
        const dx = x - zone.x;
        const dz = z - zone.z;
        const lx = dx * zone.cos - dz * zone.sin;
        const lz = dx * zone.sin + dz * zone.cos;
        if (Math.abs(lx) <= zone.hw && Math.abs(lz) <= zone.hd) {
          if (zone.mode !== 'sidewalk') onStationPad = true;
          return { cover: 'canopy', shade: zone.isTrainHall ? 1.0 : 0.92, onStationPad };
        }
      }
    }

    // 2. Warung verandas
    if (nearWarung(x, z)) {
      return { cover: 'warung', shade: 0.9, onStationPad };
    }

    // 3. Elevated viaduct shade band (when walking on ground beneath M1 / L1 / M2)
    if (!onElevatedSurface) {
      const mrtElev = lineInfraGrade({ id: 'mrt', mode: 'mrt' }, infra, policies) === 'elevated';
      const lrtElev = lineInfraGrade({ id: 'lrt', mode: 'lrt' }, infra, policies) === 'elevated';
      const m2Elev = lineInfraGrade({ id: 'm2', mode: 'mrt' }, infra, policies) === 'elevated';
      if (mrtElev && Math.abs(x) <= 5.2 && Math.abs(z) <= 355) {
        return { cover: 'viaduct', shade: 0.88, onStationPad };
      }
      if (lrtElev && Math.abs(z) <= 5.2 && Math.abs(x) <= 355) {
        return { cover: 'viaduct', shade: 0.88, onStationPad };
      }
      if (m2Elev && onM2ViaductBand(x, z)) {
        return { cover: 'viaduct', shade: 0.85, onStationPad };
      }
    }

    // 4. Tree canopy shade (matches exact 3D crown radius + slight sun offset)
    const sun = sunShadowVector(clockMinutes);
    const treeOffX = sun.sx * Math.min(2.4, sun.lenFactor * 1.4);
    const treeOffZ = sun.sz * Math.min(2.4, sun.lenFactor * 1.4);
    let bestTreeShade = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = treeGrid.get(cellKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (const t of bucket) {
          const r = (t.pine ? 2.05 : 2.65) * t.s;
          const d = Math.hypot(x - (t.x + treeOffX * t.s), z - (t.z + treeOffZ * t.s));
          if (d <= r) {
            const core = d <= r * 0.72 ? 0.84 : 0.62;
            if (core > bestTreeShade) bestTreeShade = core;
          }
        }
      }
    }
    if (bestTreeShade > 0) {
      return { cover: 'tree', shade: bestTreeShade, onStationPad };
    }

    // 5. Directional cast shadows from nearby buildings (short at midday, long morning/afternoon)
    if (sun.lenFactor > 0.05) {
      const bBucket = bldgGrid.get(cellKey(cx, cz));
      if (bBucket) {
        for (const b of bBucket) {
          const shadowDist = Math.min(22, b.h * sun.lenFactor * 0.78);
          // Test if point sits inside the building's shifted shadow rectangle
          const rx = x - b.x;
          const rz = z - b.z;
          const proj = rx * sun.sx + rz * sun.sz;
          if (proj >= 0 && proj <= shadowDist + Math.max(b.hw, b.hd)) {
            const shiftX = Math.max(0, Math.min(shadowDist, proj)) * sun.sx;
            const shiftZ = Math.max(0, Math.min(shadowDist, proj)) * sun.sz;
            if (Math.abs(x - (b.x + shiftX)) <= b.hw + 0.5 && Math.abs(z - (b.z + shiftZ)) <= b.hd + 0.5) {
              return { cover: 'building', shade: 0.72, onStationPad };
            }
          }
        }
      }
    }

    return { cover: 'none', shade: 0, onStationPad };
  };

  const sample = (
    x: number,
    z: number,
    clockMinutes: number,
    weather: WeatherKind,
    infra: InfraConfig,
    policies: PolicyState,
    onElevatedSurface = false,
  ): ComfortSample => {
    const { cover, shade, onStationPad } = sampleCover(x, z, clockMinutes, infra, policies, onElevatedSurface);
    const surface = classifySurface(x, z, onStationPad);
    const ambientC = ambientTempC(clockMinutes, weather);
    const solar = solarStrengthAt(clockMinutes, weather);

    // Urban heat island & radiant surface delta
    let surfaceHeat = 0;
    if (surface === 'road') surfaceHeat = 1.2 + solar * 2.1;
    else if (surface === 'plaza') surfaceHeat = 0.6 + solar * 1.5;
    else if (surface === 'sidewalk') surfaceHeat = 0.5 + solar * 1.2;
    else if (surface === 'rural-sidewalk') surfaceHeat = 0.32 + solar * 0.85;
    else if (surface === 'rural-trail') surfaceHeat = 0.1 + solar * 0.55;
    else if (surface === 'rural-paved') surfaceHeat = 0.7 + solar * 1.4;
    else if (surface === 'park') surfaceHeat = -1.5 - solar * 0.4;
    else if (surface === 'grass') surfaceHeat = -1.1;
    else if (surface === 'rural-dirt') surfaceHeat = 0.2 + solar * 0.8;
    else if (surface === 'station') surfaceHeat = -1.1;

    // Direct sun adds radiant heat; real shade cuts it dramatically
    const sunGain = solar * 2.8 * (1 - shade);
    const shadeCool =
      cover === 'canopy' || cover === 'warung'
        ? -2.8
        : cover === 'viaduct'
          ? -2.5
          : cover === 'tree'
            ? -2.2
            : cover === 'building'
              ? -1.4
              : 0;

    const restingOnBench = nearBench(x, z);
    const effectiveCover: ComfortCover = restingOnBench && cover === 'none' ? 'bench' : cover;
    const feelsLikeC = ambientC + surfaceHeat + sunGain + shadeCool - (restingOnBench ? 0.6 : 0);
    const heatStress = Math.max(0, Math.min(1, (feelsLikeC - 31.8) / 7.2));

    let rainExposure = 0;
    if (weather === 'rain') {
      if (cover === 'canopy' || cover === 'warung' || cover === 'viaduct') rainExposure = 0;
      else if (cover === 'tree') rainExposure = 0.45;
      else rainExposure = 1;
    }

    let tone: ComfortTone = 'cool';
    if (weather === 'rain' && rainExposure > 0.2) tone = 'rain';
    else if (feelsLikeC >= 35.8 && shade < 0.5) tone = 'hot';
    else if (feelsLikeC >= 32.8 && shade < 0.5) tone = 'warm';

    return {
      surface,
      surfaceLabel: SURFACE_LABELS[surface],
      cover: effectiveCover,
      coverLabel: restingOnBench && cover !== 'none' ? `Bangku · ${COVER_LABELS[cover]}` : COVER_LABELS[effectiveCover],
      shade: restingOnBench ? Math.max(shade, 0.35) : shade,
      ambientC,
      feelsLikeC,
      heatStress,
      rainExposure,
      tone,
    };
  };

  // Evaluate real shade coverage along pedestrian approaches around every unique stop cluster
  const networkShadeStats = (
    clockMinutes: number,
    infra: InfraConfig,
    policies: PolicyState,
  ): NetworkShadeStats => {
    const seen = new Set<string>();
    let totalShade = 0;
    let exposed = 0;
    let count = 0;
    for (const stop of allStops) {
      const key = stop.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      // Sample 8 points on the walking approach (10 m and 18 m from stop center)
      let stopShade = 0;
      const samples = 8;
      for (let i = 0; i < samples; i++) {
        const ang = (i / samples) * Math.PI * 2;
        const dist = i % 2 === 0 ? 9 : 16;
        const sx = stop.x + Math.cos(ang) * dist;
        const sz = stop.z + Math.sin(ang) * dist;
        const cov = sampleCover(sx, sz, clockMinutes, infra, policies, false);
        stopShade += cov.shade;
      }
      const avg = stopShade / samples;
      totalShade += avg;
      if (avg < 0.25) exposed++;
      count++;
    }
    const avgStopShadePct = count ? Math.round((totalShade / count) * 100) : 0;
    return {
      avgStopShadePct,
      exposedStopsCount: exposed,
      totalSampledStops: count,
      shadedStopPct: count ? Math.round(((count - exposed) / count) * 100) : 0,
    };
  };

  return { sample, networkShadeStats };
}

/** Real footing speed multiplier from walking surface & persona sensitivity. */
export function surfaceSpeedMult(surface: ComfortSurface, persona: PersonaDef): number {
  let basePenalty = 0;
  if (surface === 'road') basePenalty = 0.05;
  else if (surface === 'rural-dirt') basePenalty = 0.11;
  else if (surface === 'grass') basePenalty = 0.08;
  else if (surface === 'rural-paved') basePenalty = 0.02;
  return Math.max(0.72, 1 - basePenalty * persona.surfaceSensitivity);
}

/** Comfort delta per real second (negative = drains comfort, positive = recovers). */
export function comfortDeltaPerSec(
  sample: ComfortSample,
  persona: PersonaDef,
  moving: boolean,
  sprinting: boolean,
  carryingHeavy: boolean,
): number {
  let drain = 0;

  // Midday / radiant heat load (fair pacing: ~40-65s exposed midday before exhaustion)
  if (sample.heatStress > 0.04) {
    const activity = moving ? (sprinting ? 1.65 : 1.0) : 0.3;
    const cargo = carryingHeavy ? 1.25 : 1;
    drain += sample.heatStress * 1.95 * persona.heatSensitivity * activity * cargo;
  }

  // Uncovered rain load
  if (sample.rainExposure > 0) {
    drain += sample.rainExposure * 1.85 * persona.rainSensitivity * (moving ? 1.05 : 0.5);
  }

  // Poor walking surfaces add extra fatigue when moving (uneven dirt / hot traffic lanes)
  if (moving) {
    if (sample.surface === 'rural-dirt') drain += 0.85 * persona.surfaceSensitivity;
    else if (sample.surface === 'road') drain += 0.65 * persona.surfaceSensitivity;
    else if (sample.surface === 'grass') drain += 0.35 * persona.surfaceSensitivity;
  }

  // Resting beside a street bench restores comfort swiftly even on warm days
  const benchBoost = sample.coverLabel.startsWith('Bangku') && !moving ? 10.5 : sample.cover === 'bench' ? 4.5 : 0;
  if (benchBoost > 0) return Math.max(benchBoost - drain * 0.35, 3.5);

  // Active shade, park, canopy, or warung relief restores comfort
  if (drain < 0.75) {
    let recovery = 3.8;
    if (sample.cover === 'warung') recovery = 12.0;
    else if (sample.cover === 'canopy') recovery = 8.4;
    else if (sample.cover === 'viaduct' || sample.cover === 'tree') recovery = 7.0;
    else if (sample.surface === 'park') recovery = 6.0;
    else if (sample.feelsLikeC <= 29.5) recovery = 5.2;
    return recovery - drain;
  }

  return -drain;
}
