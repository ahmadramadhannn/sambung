import type { Lang } from './i18n';

export type PlaceId = 'home' | 'school' | 'market' | 'clinic' | 'park';

export interface PlaceDef {
  id: PlaceId;
  name: Record<Lang, string>;
  signText: string;
  signBg: string;
  signFg: string;
  accentHex: number;
  wallHex: number;
  roofHex: number;
  /** Building centre */
  x: number;
  z: number;
  /** Facing angle (radians, +z when 0) toward its front door and nearest stop */
  rotY: number;
  /** Half-width and half-depth of the solid building collider */
  hw: number;
  hd: number;
  /** Interactive front door / entry ring position */
  doorX: number;
  doorZ: number;
  /** Nearest transit stop coordinate for the paved walking path */
  stopX: number;
  stopZ: number;
  nearestStopName: string;
  nearestLineCode: string;
  stopToDoorDistM: number;
  /** Action label shown in the E prompt */
  actionHint: Record<Lang, string>;
  /** Whether the entrance has shade trees along the walking path */
  shadedPath: boolean;
  /** Whether the entrance includes an accessible ramp */
  hasRamp: boolean;
}

export const PLACES: readonly PlaceDef[] = [
  {
    id: 'home',
    name: { id: 'Rumah Desa Cikaret', en: 'Cikaret Village Home' },
    signText: 'RUMAH CIKARET',
    signBg: '#9a3412',
    signFg: '#ffedd5',
    accentHex: 0xc2410c,
    wallHex: 0xfef3c7,
    roofHex: 0x9a3412,
    x: -48,
    z: 626,
    rotY: Math.PI, // door faces north (-z) toward D3 stop
    hw: 3.4,
    hd: 2.8,
    doorX: -48,
    doorZ: 621.8,
    stopX: -32,
    stopZ: 612,
    nearestStopName: 'Desa Cikaret',
    nearestLineCode: 'D3',
    stopToDoorDistM: Math.round(Math.hypot(-48 - -32, 621.8 - 612) * 5),
    actionHint: {
      id: 'Mulai atau akhiri Hari Desa di pintu rumah',
      en: 'Start or finish Village Day at the front door',
    },
    shadedPath: true,
    hasRamp: true,
  },
  {
    id: 'clinic',
    name: { id: 'Klinik Desa Cikaret', en: 'Cikaret Village Clinic' },
    signText: 'KLINIK DESA',
    signBg: '#047857',
    signFg: '#ecfdf5',
    accentHex: 0x059669,
    wallHex: 0xf8fafc,
    roofHex: 0x047857,
    x: -12,
    z: 626,
    rotY: Math.PI, // door faces north (-z) toward D3 stop
    hw: 3.8,
    hd: 2.8,
    doorX: -12,
    doorZ: 621.8,
    stopX: -32,
    stopZ: 612,
    nearestStopName: 'Desa Cikaret',
    nearestLineCode: 'D3',
    stopToDoorDistM: Math.round(Math.hypot(-12 - -32, 621.8 - 612) * 5),
    actionHint: {
      id: 'Antar obat atau istirahat di klinik',
      en: 'Deliver medicine or recover at the clinic',
    },
    shadedPath: true,
    hasRamp: true,
  },
  {
    id: 'school',
    name: { id: 'Kampus Utara', en: 'North Campus' },
    signText: 'KAMPUS UTARA',
    signBg: '#1e3a8a',
    signFg: '#dbeafe',
    accentHex: 0x1d4ed8,
    wallHex: 0xe2e8f0,
    roofHex: 0x1e3a8a,
    x: -178,
    z: -26,
    rotY: 0, // door faces south (+z) toward L1 Kampus Utara stop
    hw: 4.4,
    hd: 3.0,
    doorX: -178,
    doorZ: -21.5,
    stopX: -180,
    stopZ: -11.5,
    nearestStopName: 'Kampus Utara',
    nearestLineCode: 'L1',
    stopToDoorDistM: Math.round(Math.hypot(-178 - -180, -21.5 - -11.5) * 5),
    actionHint: {
      id: 'Masuk kelas sebelum pkl 09:00',
      en: 'Check in for class before 09:00',
    },
    shadedPath: true,
    hasRamp: true,
  },
  {
    id: 'market',
    name: { id: 'Pasar Lama', en: 'Old Market' },
    signText: 'PASAR LAMA',
    signBg: '#b45309',
    signFg: '#fef3c7',
    accentHex: 0xd97706,
    wallHex: 0xfffbeb,
    roofHex: 0xb45309,
    x: -84,
    z: 150,
    rotY: Math.PI, // door faces north (-z) toward M2 Pasar Lama stop
    hw: 4.4,
    hd: 3.0,
    doorX: -84,
    doorZ: 145.5,
    stopX: -84,
    stopZ: 132.5,
    nearestStopName: 'Pasar Lama',
    nearestLineCode: 'M2',
    stopToDoorDistM: Math.round(Math.hypot(-84 - -84, 145.5 - 132.5) * 5),
    actionHint: {
      id: 'Beli belanjaan untuk dibawa pulang',
      en: 'Buy groceries to carry home',
    },
    shadedPath: true,
    hasRamp: true,
  },
  {
    id: 'park',
    name: { id: 'Taman Kota Selatan', en: 'South City Park' },
    signText: 'TAMAN KOTA',
    signBg: '#166534',
    signFg: '#dcfce7',
    accentHex: 0x15803d,
    wallHex: 0xd6d3d1,
    roofHex: 0x166534,
    x: 60,
    z: 224,
    rotY: 0, // gazebo entry faces south (+z) toward T1 Taman Kota stop
    hw: 2.2,
    hd: 2.2,
    doorX: 60,
    doorZ: 228.5,
    stopX: 60,
    stopZ: 244,
    nearestStopName: 'Taman Kota',
    nearestLineCode: 'T1',
    stopToDoorDistM: Math.round(Math.hypot(60 - 60, 228.5 - 244) * 5),
    actionHint: {
      id: 'Istirahat di bawah pohon teduh',
      en: 'Rest in the shade and recover comfort',
    },
    shadedPath: true,
    hasRamp: true,
  },
];

export function getPlaceById(id: PlaceId): PlaceDef {
  return PLACES.find((p) => p.id === id) ?? PLACES[0];
}

export function placeColliders(): { x: number; z: number; hw: number; hd: number; rot: number }[] {
  return PLACES.filter((p) => p.id !== 'park').map((p) => ({
    x: p.x,
    z: p.z,
    hw: p.hw,
    hd: p.hd,
    rot: 0,
  }));
}

export type VillageDayStage = 'idle' | 'to-school' | 'to-market' | 'to-home' | 'done';

export interface VillageDayState {
  stage: VillageDayStage;
  startedAtMin: number;
  endedAtMin: number | null;
  schoolDeadlineMin: number;
  arrivedSchoolAtMin: number | null;
  arrivedSchoolOnTime: boolean | null;
  boughtMarketGoods: boolean;
  carryingGoods: boolean;
  walkSec: number;
  waitSec: number;
  fareRp: number;
  gotHome: boolean;
  reachedAfterCutoff: boolean;
  /** Latest angkot cutoff hour in minutes (e.g. 19 * 60 or 22 * 60) */
  cutoffMin: number;
  summaryOpen: boolean;
}

export const INITIAL_VILLAGE_DAY: VillageDayState = {
  stage: 'idle',
  startedAtMin: 7 * 60,
  endedAtMin: null,
  schoolDeadlineMin: 9 * 60,
  arrivedSchoolAtMin: null,
  arrivedSchoolOnTime: null,
  boughtMarketGoods: false,
  carryingGoods: false,
  walkSec: 0,
  waitSec: 0,
  fareRp: 0,
  gotHome: false,
  reachedAfterCutoff: false,
  cutoffMin: 19 * 60,
  summaryOpen: false,
};
