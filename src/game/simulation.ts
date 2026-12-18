import { LINES, type LineDef } from './transit';
import { planJourney, type JourneyPlan } from './journey';

export type PersonaId = 'umum' | 'lansia' | 'shift-malam' | 'pedagang';

export interface PersonaDef {
  id: PersonaId;
  name: string;
  badge: string;
  tag: string;
  summary: string;
  walkMult: number;
  canSprint: boolean;
  canBike: boolean;
  fareMult: number;
  transferPenaltySec: number;
  missionBonusRp: number;
}

export const PERSONAS: PersonaDef[] = [
  {
    id: 'umum',
    name: 'Komuter Umum',
    badge: 'Umum',
    tag: 'Standar · Sepeda & Lari aktif',
    summary: 'Warga harian serba bisa: bebas berjalan cepat, berlari, dan meminjam sepeda bersama untuk jarak awal/akhir.',
    walkMult: 1,
    canSprint: true,
    canBike: true,
    fareMult: 1,
    transferPenaltySec: 0,
    missionBonusRp: 0,
  },
  {
    id: 'lansia',
    name: 'Warga Lansia',
    badge: 'Lansia',
    tag: 'Tanpa Lari/Sepeda · Tarif 50%',
    summary: 'Berjalan lebih pelan, tidak bisa berlari atau bersepeda, dan butuh lebih banyak waktu transfer antar-platform.',
    walkMult: 0.68,
    canSprint: false,
    canBike: false,
    fareMult: 0.5,
    transferPenaltySec: 28,
    missionBonusRp: 0,
  },
  {
    id: 'shift-malam',
    name: 'Pekerja Shift Malam',
    badge: 'Shift Malam',
    tag: 'Pulang Malam · Rawan Terdampar',
    summary: 'Sering pulang mendekati atau lewat pkl 19:00. Tanpa angkot malam atau jalur rel, perjalanan pulang ke desa terputus.',
    walkMult: 1,
    canSprint: true,
    canBike: true,
    fareMult: 1,
    transferPenaltySec: 0,
    missionBonusRp: 10000,
  },
  {
    id: 'pedagang',
    name: 'Pedagang & Logistik',
    badge: 'Pedagang',
    tag: 'Bawa Dagangan · +Rp15.000/misi',
    summary: 'Selalu membawa barang dagangan sehingga tidak bisa berlari atau bersepeda, tetapi mendapat bonus hasil jualan tiap misi.',
    walkMult: 0.85,
    canSprint: false,
    canBike: false,
    fareMult: 1,
    transferPenaltySec: 12,
    missionBonusRp: 15000,
  },
];

export function getPersona(id: PersonaId): PersonaDef {
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
}

export interface PolicyState {
  /** Extra vehicles added to each rural angkot line (D1-D3): 0 = 1/line, 1 = 2/line, 2 = 3/line */
  ruralFleetBoost: 0 | 1 | 2;
  /** Extends rural angkot (D1-D3) operating hours from 19:00 to 23:30 */
  ruralNightService: boolean;
  /** 50% transfer discount + Rp10.000 single-trip fare cap */
  integratedFare: boolean;
  /** Dedicated bus/tram lanes & signal priority (+22% surface speed & jam bypass) */
  urbanPriority: boolean;
}

export const DEFAULT_POLICIES: PolicyState = {
  ruralFleetBoost: 0,
  ruralNightService: false,
  integratedFare: false,
  urbanPriority: false,
};

export interface DisruptionState {
  /** Flood on Sungai Cisambung cuts rural angkot D2; commuters must reroute via K1 commuter rail */
  floodCisambung: boolean;
  /** Signal fault slows LRT L1 by 50% */
  lrtSignalFault: boolean;
  /** Rush-hour gridlock slows private cars and un-prioritized road transit (B1/B2/T1) */
  rushHourGridlock: boolean;
}

export const DEFAULT_DISRUPTIONS: DisruptionState = {
  floodCisambung: false,
  lrtSignalFault: false,
  rushHourGridlock: false,
};

export type WeatherKind = 'clear' | 'rain';

/** 1 real second = 0.25 simulated minutes (15 sim seconds/sec; 4 real sec = 1 sim minute) */
export const SIM_MIN_PER_REAL_SEC = 0.25;

export function formatClock(minutes: number): string {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function isRuralLine(line: Pick<LineDef, 'mode'>): boolean {
  return line.mode === 'angkot';
}

export function isLineDisrupted(line: Pick<LineDef, 'id' | 'mode'>, disruptions: DisruptionState = DEFAULT_DISRUPTIONS): string | null {
  if (disruptions.floodCisambung && line.id === 'd2') return 'Putus Banjir Cisambung';
  if (disruptions.lrtSignalFault && line.id === 'lrt') return 'Gangguan Sinyal (−50%)';
  if (disruptions.rushHourGridlock && (line.mode === 'bus' || line.mode === 'tram' || line.mode === 'angkot')) {
    return 'Padat Jam Sibuk';
  }
  return null;
}

export function isLineBlocked(line: Pick<LineDef, 'id'>, disruptions: DisruptionState = DEFAULT_DISRUPTIONS): boolean {
  return disruptions.floodCisambung && line.id === 'd2';
}

export function serviceHoursFor(line: Pick<LineDef, 'mode'>, policies: PolicyState): { open: number; close: number } {
  if (isRuralLine(line)) {
    return { open: 5 * 60 + 30, close: policies.ruralNightService ? 23 * 60 + 30 : 19 * 60 };
  }
  return { open: 5 * 60, close: 23 * 60 + 30 };
}

export function isLineInService(
  line: Pick<LineDef, 'id' | 'mode'>,
  clockMinutes: number,
  policies: PolicyState,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
): boolean {
  if (isLineBlocked(line, disruptions)) return false;
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  const { open, close } = serviceHoursFor(line, policies);
  return m >= open && m < close;
}

export function activeFleetCount(line: LineDef, policies: PolicyState): number {
  if (isRuralLine(line)) {
    return Math.min(line.vehicleCount, 1 + policies.ruralFleetBoost);
  }
  return line.vehicleCount;
}

export function lineSpeedMultiplier(
  line: Pick<LineDef, 'id' | 'mode'>,
  policies: PolicyState,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
): number {
  let mult = 1;
  if (policies.urbanPriority && (line.mode === 'bus' || line.mode === 'tram')) {
    mult *= 1.22;
  }
  if (disruptions.lrtSignalFault && line.id === 'lrt') {
    mult *= 0.5;
  }
  if (disruptions.rushHourGridlock) {
    if ((line.mode === 'bus' || line.mode === 'tram') && !policies.urbanPriority) {
      mult *= 0.58;
    } else if (line.mode === 'angkot') {
      mult *= 0.72;
    }
  }
  return mult;
}

export function effectiveLineSpeed(
  line: LineDef,
  policies: PolicyState,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
): number {
  return line.speed * lineSpeedMultiplier(line, policies, disruptions);
}

export function expectedHeadwaySimMinutes(
  line: LineDef,
  policies: PolicyState,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
): number {
  if (isLineBlocked(line, disruptions)) return Number.POSITIVE_INFINITY;
  const count = Math.max(1, activeFleetCount(line, policies));
  const speed = effectiveLineSpeed(line, policies, disruptions);
  const totalDwell = line.stops.length * line.dwell;
  const loopRealSec = line.length / speed + totalDwell;
  const headwayRealSec = loopRealSec / count;
  return headwayRealSec * SIM_MIN_PER_REAL_SEC;
}

export function activeCarTrafficRatio(policies: PolicyState, disruptions: DisruptionState): number {
  let ratio = 0.78;
  if (policies.urbanPriority) ratio -= 0.24;
  if (policies.integratedFare) ratio -= 0.16;
  if (policies.ruralFleetBoost > 0) ratio -= policies.ruralFleetBoost * 0.08;
  if (policies.ruralNightService) ratio -= 0.08;
  if (disruptions.rushHourGridlock) ratio += 0.22;
  return Math.max(0.18, Math.min(1, ratio));
}

export interface GhostCarComparison {
  destinationName: string;
  distanceKm: number;
  transitDurationMin: number;
  transitFareRp: number;
  transitCo2Kg: number;
  carDurationMin: number;
  carCostRp: number;
  carCo2Kg: number;
  savedRp: number;
  savedCo2Kg: number;
  /** Positive means transit was faster or equal; negative means car was faster */
  timeDiffMin: number;
  usedBikeOrPass: boolean;
}

export function computeGhostCarComparison(
  plan: JourneyPlan,
  actualTransitMin: number,
  paidFareRp: number,
  policies: PolicyState,
  usedDayPass = false,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
): GhostCarComparison {
  const metersPerUnit = 5;
  const distanceKm = Math.max(0.6, (plan.totalDistance * metersPerUnit) / 1000);
  let avgCarKmh = policies.urbanPriority ? 32 : 26;
  if (disruptions.rushHourGridlock) avgCarKmh = 15;
  const parkPenaltyMin = disruptions.rushHourGridlock ? 7.5 : 4.5;
  const carDurationMin = Math.max(4, Math.round((distanceKm / avgCarKmh) * 60 + parkPenaltyMin));

  const carCostRp = Math.round((distanceKm * 3150 + 5000) / 100) * 100;
  const carCo2Kg = Number((distanceKm * 0.21).toFixed(2));
  const transitCo2Kg = Number((distanceKm * 0.045).toFixed(2));

  const transitDurationMin = Math.max(1, Math.round(actualTransitMin));
  const savedRp = carCostRp - paidFareRp;
  const savedCo2Kg = Number(Math.max(0, carCo2Kg - transitCo2Kg).toFixed(2));

  return {
    destinationName: plan.destinationName,
    distanceKm: Number(distanceKm.toFixed(1)),
    transitDurationMin,
    transitFareRp: paidFareRp,
    transitCo2Kg,
    carDurationMin,
    carCostRp,
    carCo2Kg,
    savedRp,
    savedCo2Kg,
    timeDiffMin: carDurationMin - transitDurationMin,
    usedBikeOrPass: usedDayPass,
  };
}

export interface DailyMissionDef {
  id: string;
  title: string;
  story: string;
  originStopName: string;
  destinationStopName: string;
  budgetMinutes: number;
  cargoLabel: string | null;
  heavyCargo: boolean;
  rewardRp: number;
  points: number;
  recommendedHour?: string;
}

export const DAILY_MISSIONS: DailyMissionDef[] = [
  {
    id: 'clinic-cikaret',
    title: 'Antar Obat ke Klinik Desa Cikaret',
    story: 'Puskesmas Desa Cikaret kehabisan stok obat demam. Gunakan jaringan MRT & Angkot Desa sebelum batas waktu.',
    originStopName: 'Stasiun Selatan',
    destinationStopName: 'Desa Cikaret',
    budgetMinutes: 55,
    cargoLabel: 'Kotak Obat Klinik (3 kg)',
    heavyCargo: false,
    rewardRp: 45000,
    points: 120,
  },
  {
    id: 'rice-pasar-lama',
    title: 'Kirim Karung Beras ke Pasar Lama',
    story: 'Hasil panen dari Sawah Barat harus tiba di Pasar Lama. Karung berat tidak bisa dibawa bersepeda!',
    originStopName: 'Sawah Barat',
    destinationStopName: 'Pasar Lama',
    budgetMinutes: 60,
    cargoLabel: 'Karung Beras 15 kg',
    heavyCargo: true,
    rewardRp: 55000,
    points: 150,
  },
  {
    id: 'campus-commute',
    title: 'Komuter Kampus & Jemput Adik',
    story: 'Dari kawasan Kampus Utara menuju Taman Selatan tepat waktu sebelum jam pulang.',
    originStopName: 'Kampus Utara',
    destinationStopName: 'Taman Selatan',
    budgetMinutes: 42,
    cargoLabel: 'Tas Kuliah & Proyek',
    heavyCargo: false,
    rewardRp: 35000,
    points: 110,
  },
  {
    id: 'situ-before-dusk',
    title: 'Pulang Sebelum Angkot Terakhir (19:00)',
    story: 'Selesaikan urusan di Situ Rawa Biru dan kembali ke Harapan Timur — uji rute cadangan K1 saat Sungai Cisambung banjir.',
    originStopName: 'Situ Rawa Biru',
    destinationStopName: 'Harapan Timur',
    budgetMinutes: 70,
    cargoLabel: 'Hasil Tangkapan Situ',
    heavyCargo: true,
    rewardRp: 65000,
    points: 180,
    recommendedHour: 'Sore sebelum 19:00',
  },
  {
    id: 'gudang-shift',
    title: 'Antar Suku Cadang Kawasan Gudang',
    story: 'Teknisi di Kawasan Gudang menunggu komponen dari Stasiun Selatan. Gunakan jalur lingkar kota.',
    originStopName: 'Stasiun Selatan',
    destinationStopName: 'Kawasan Gudang',
    budgetMinutes: 45,
    cargoLabel: 'Peti Suku Cadang 12 kg',
    heavyCargo: true,
    rewardRp: 40000,
    points: 130,
  },
  {
    id: 'bukit-kabut-supply',
    title: 'Logistik Pos Bukit Kabut',
    story: 'Pos pantau Bukit Kabut butuh logistik dari Stasiun Utara. Rasakan tantangan frekuensi pedesaan!',
    originStopName: 'Stasiun Utara',
    destinationStopName: 'Bukit Kabut',
    budgetMinutes: 65,
    cargoLabel: 'Ransel Logistik 10 kg',
    heavyCargo: true,
    rewardRp: 60000,
    points: 170,
  },
];

export interface ActiveMissionState {
  def: DailyMissionDef;
  startedAtClock: number;
  deadlineClock: number;
  stage: 'to-pickup' | 'to-dropoff';
}

export interface PersonaImpact {
  id: PersonaId;
  name: string;
  status: 'Aman' | 'Terbebani' | 'Terdampar';
  note: string;
}

export interface ProvinceScorecard {
  reachableWithin30Pct: number;
  avgUrbanWaitMin: number;
  avgRuralWaitMin: number;
  ruralEveningActive: boolean;
  fareboxRecoveryPct: number;
  carFreeGrade: 'A+' | 'A' | 'B' | 'C' | 'D';
  verdictSummary: string;
  personaImpacts: PersonaImpact[];
}

export function computeProvinceScorecard(
  policies: PolicyState,
  clockMinutes: number,
  missionsDone: number,
  missionsFailed: number,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
  personaId: PersonaId = 'umum',
): ProvinceScorecard {
  const urbanLines = LINES.filter((l) => !isRuralLine(l));
  const ruralLines = LINES.filter((l) => isRuralLine(l));
  const activeRuralLines = ruralLines.filter((l) => !isLineBlocked(l, disruptions));

  const avgUrbanWaitMin =
    urbanLines.reduce((acc, l) => acc + expectedHeadwaySimMinutes(l, policies, disruptions) * 0.5, 0) /
    Math.max(1, urbanLines.length);

  const avgRuralWaitMin = activeRuralLines.length
    ? activeRuralLines.reduce((acc, l) => acc + expectedHeadwaySimMinutes(l, policies, disruptions) * 0.5, 0) /
      activeRuralLines.length
    : 45;

  const hub = LINES[0].stops.find((s) => s.name === 'Stasiun Selatan') ?? LINES[0].stops[0];
  const seenClusters = new Set<string>();
  let totalClusters = 0;
  let reachableWithin30 = 0;
  const mDay = ((clockMinutes % 1440) + 1440) % 1440;
  const eveningBlocked = mDay >= 19 * 60 && !policies.ruralNightService;

  for (const line of LINES) {
    for (const st of line.stops) {
      const key = st.name.toLowerCase();
      if (seenClusters.has(key)) continue;
      seenClusters.add(key);
      totalClusters++;
      if (key === hub.name.toLowerCase()) {
        reachableWithin30++;
        continue;
      }
      const plan = planJourney(hub.id, st.id, {
        integratedFare: policies.integratedFare,
        urbanPriority: policies.urbanPriority,
        allowRural: !eveningBlocked,
        disruptions,
        personaId,
      });
      if (!plan) continue;
      const waitMin = plan.legs.reduce((sum, leg) => {
        const l = LINES.find((c) => c.id === leg.lineId)!;
        return sum + expectedHeadwaySimMinutes(l, policies, disruptions) * 0.5;
      }, 0);
      const rideMin = plan.totalDuration * SIM_MIN_PER_REAL_SEC;
      if (waitMin + rideMin <= 30) reachableWithin30++;
    }
  }

  const reachableWithin30Pct = Math.round((reachableWithin30 / Math.max(1, totalClusters)) * 100);

  let fareboxRecoveryPct = 78;
  fareboxRecoveryPct -= policies.ruralFleetBoost * 9;
  if (policies.ruralNightService) fareboxRecoveryPct -= 11;
  if (policies.integratedFare) fareboxRecoveryPct -= 14;
  if (policies.urbanPriority) fareboxRecoveryPct += 7;
  if (disruptions.floodCisambung) fareboxRecoveryPct -= 6;
  if (disruptions.lrtSignalFault) fareboxRecoveryPct -= 5;
  if (disruptions.rushHourGridlock && policies.urbanPriority) fareboxRecoveryPct += 6;
  fareboxRecoveryPct = Math.max(24, Math.min(96, fareboxRecoveryPct));

  let score = reachableWithin30Pct * 0.55;
  score += Math.max(0, 22 - avgRuralWaitMin) * 1.4;
  if (policies.ruralNightService) score += 14;
  if (policies.integratedFare) score += 8;
  if (policies.urbanPriority) score += 8;
  if (disruptions.floodCisambung) score -= 9;
  if (disruptions.lrtSignalFault) score -= 6;
  if (disruptions.rushHourGridlock && !policies.urbanPriority) score -= 11;
  if (personaId === 'lansia' && avgRuralWaitMin > 12) score -= 6;
  if (personaId === 'shift-malam' && !policies.ruralNightService) score -= 12;
  score += Math.min(10, missionsDone * 3) - Math.min(12, missionsFailed * 4);

  let carFreeGrade: ProvinceScorecard['carFreeGrade'] = 'D';
  if (score >= 86) carFreeGrade = 'A+';
  else if (score >= 74) carFreeGrade = 'A';
  else if (score >= 58) carFreeGrade = 'B';
  else if (score >= 42) carFreeGrade = 'C';

  let verdictSummary =
    'Jaringan kota kuat, tetapi desa & kelompok rentan masih tertinggal — warga berisiko terdampar atau terpaksa membeli mobil.';
  if (disruptions.floodCisambung || disruptions.lrtSignalFault || (disruptions.rushHourGridlock && !policies.urbanPriority)) {
    verdictSummary =
      'Jaringan sedang diuji gangguan krisis! Periksa rute cadangan kereta K1 atau aktifkan Jalur Khusus Bus agar warga tidak terjebak.';
  } else if (carFreeGrade === 'A+' || carFreeGrade === 'A') {
    verdictSummary =
      'Hidup tanpa mobil pribadi kini realistis di kota maupun desa! Tantangannya tinggal menjaga subsidi publik tetap berkelanjutan.';
  } else if (carFreeGrade === 'B') {
    verdictSummary =
      'Sebagian besar wilayah mulai terhubung baik, namun frekuensi desa & jam malam masih menentukan keadilan mobilitas.';
  }

  const personaImpacts: PersonaImpact[] = [
    {
      id: 'lansia',
      name: 'Warga Lansia',
      status:
        disruptions.rushHourGridlock && !policies.urbanPriority
          ? 'Terbebani'
          : avgRuralWaitMin <= 11 && policies.integratedFare
            ? 'Aman'
            : 'Terbebani',
      note:
        avgRuralWaitMin <= 11 && policies.integratedFare
          ? 'Tunggu singkat & tarif terjangkau tanpa perlu berlari.'
          : 'Tunggu desa terlalu lama atau transit mahal bagi lansia yang tidak bisa bersepeda.',
    },
    {
      id: 'shift-malam',
      name: 'Shift Malam',
      status: policies.ruralNightService
        ? disruptions.floodCisambung
          ? 'Terbebani'
          : 'Aman'
        : eveningBlocked
          ? 'Terdampar'
          : 'Terbebani',
      note: policies.ruralNightService
        ? disruptions.floodCisambung
          ? 'Angkot malam aktif, tapi wilayah timur harus memutar lewat Kereta K1.'
          : 'Terjamin pulang dengan angkot malam hingga 23:30.'
        : 'Terdampar di desa setelah pkl 19:00 bila angkot malam belum aktif.',
    },
    {
      id: 'pedagang',
      name: 'Pedagang',
      status: disruptions.floodCisambung
        ? 'Terdampar'
        : policies.urbanPriority && policies.integratedFare
          ? 'Aman'
          : 'Terbebani',
      note: disruptions.floodCisambung
        ? 'Angkot timur D2 putus karena banjir — logistik desa hanya bisa mengandalkan K1.'
        : policies.urbanPriority && policies.integratedFare
          ? 'Bus lancar membawa dagangan dengan biaya lintas moda hemat.'
          : 'Macet jalanan & tarif transfer penuh memotong margin dagangan.',
    },
  ];

  return {
    reachableWithin30Pct,
    avgUrbanWaitMin: Number(avgUrbanWaitMin.toFixed(1)),
    avgRuralWaitMin: Number(avgRuralWaitMin.toFixed(1)),
    ruralEveningActive: policies.ruralNightService,
    fareboxRecoveryPct,
    carFreeGrade,
    verdictSummary,
    personaImpacts,
  };
}

export function lineByCode(code: string): LineDef | undefined {
  return LINES.find((l) => l.code === code);
}
