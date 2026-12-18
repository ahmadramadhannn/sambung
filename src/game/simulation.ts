import { MODE_FARE, planJourney, type InfraConfig, type InfraGrade, type JourneyPlan } from './journey';
import { LINES as TRANSIT_LINES, type LineDef, type StopInfo } from './transit';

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
export type { InfraGrade, InfraConfig };

export interface InfraMetaDef {
  id: InfraGrade;
  label: string;
  short: string;
  speedMult: number;
  capMult: number;
  dailyCostRp: number;
  gridlockImmune: boolean;
  weatherImmune: boolean;
  desc: string;
}

export const INFRA_META: Record<InfraGrade, InfraMetaDef> = {
  'at-grade': {
    id: 'at-grade',
    label: 'Sebidang Jalan',
    short: 'Sebidang',
    speedMult: 1.0,
    capMult: 1.0,
    dailyCostRp: 0,
    gridlockImmune: false,
    weatherImmune: false,
    desc: 'Berbagi persimpangan jalan raya; biaya murah tetapi rentan macet jam sibuk.',
  },
  brt: {
    id: 'brt',
    label: 'Jalur Khusus BRT/Trem',
    short: 'Jalur Khusus',
    speedMult: 1.22,
    capMult: 1.25,
    dailyCostRp: 450000,
    gridlockImmune: true,
    weatherImmune: false,
    desc: 'Lajur merah terpisah & prioritas lampu lalu lintas — bebas macet jalan raya.',
  },
  elevated: {
    id: 'elevated',
    label: 'Layang (Viaduct)',
    short: 'Layang',
    speedMult: 1.14,
    capMult: 1.32,
    dailyCostRp: 1800000,
    gridlockImmune: true,
    weatherImmune: true,
    desc: 'Lintas melayang di atas jalan raya & persimpangan Persatuan — cepat & steril macet.',
  },
  underground: {
    id: 'underground',
    label: 'Bawah Tanah (Subway)',
    short: 'Bawah Tanah',
    speedMult: 1.28,
    capMult: 1.48,
    dailyCostRp: 4200000,
    gridlockImmune: true,
    weatherImmune: true,
    desc: 'Terowongan eksklusif berkapasitas terbesar & tahan cuaca, tapi investasi harian tinggi.',
  },
};

export const DEFAULT_INFRA: InfraConfig = {
  mrt: 'elevated',
  m2: 'elevated',
  lrt: 'at-grade',
  tram: 'at-grade',
  b1: 'at-grade',
  b2: 'at-grade',
  k1: 'at-grade',
  d1: 'at-grade',
  d2: 'at-grade',
  d3: 'at-grade',
};

export const CONFIGURABLE_INFRA_LINES: {
  lineId: string;
  code: string;
  name: string;
  options: InfraGrade[];
}[] = [
  { lineId: 'mrt', code: 'M1', name: 'MRT Utara–Selatan', options: ['at-grade', 'elevated', 'underground'] },
  { lineId: 'm2', code: 'M2', name: 'MRT Lingkar Kota', options: ['at-grade', 'elevated', 'underground'] },
  { lineId: 'lrt', code: 'L1', name: 'LRT Timur–Barat', options: ['at-grade', 'elevated', 'underground'] },
  { lineId: 'b1', code: 'B1', name: 'TransKota Utara', options: ['at-grade', 'brt'] },
  { lineId: 'b2', code: 'B2', name: 'TransKota Selatan', options: ['at-grade', 'brt'] },
  { lineId: 'tram', code: 'T1', name: 'Trem Selatan', options: ['at-grade', 'brt'] },
];

export function lineInfraGrade(
  line: Pick<LineDef, 'id' | 'mode'>,
  infra: InfraConfig = DEFAULT_INFRA,
  policies: PolicyState = DEFAULT_POLICIES,
): InfraGrade {
  const configured = infra[line.id];
  if (configured) return configured;
  if (line.id === 'mrt' || line.id === 'm2') return 'elevated';
  if (policies.urbanPriority && (line.mode === 'bus' || line.mode === 'tram')) return 'brt';
  return 'at-grade';
}

export interface ZoneDemographics {
  population: number;
  jobs: number;
  downtown?: boolean;
}

export const ZONE_DEMOGRAPHICS: Record<string, ZoneDemographics> = {
  persatuan: { population: 18500, jobs: 26000, downtown: true },
  'stasiun selatan': { population: 21000, jobs: 17500, downtown: true },
  'stasiun utara': { population: 19000, jobs: 14500, downtown: true },
  'alun-alun utara': { population: 16500, jobs: 13500, downtown: true },
  'pusat kota': { population: 14000, jobs: 19500, downtown: true },
  'menara lestari': { population: 12000, jobs: 17500, downtown: true },
  'kampus utara': { population: 14500, jobs: 12000, downtown: true },
  'pasar lama': { population: 15000, jobs: 11000, downtown: true },
  'taman kota': { population: 11500, jobs: 7500, downtown: true },
  'taman utara': { population: 11000, jobs: 8500, downtown: true },
  'harapan tengah': { population: 12500, jobs: 9500, downtown: true },
  'harapan barat': { population: 10500, jobs: 7200 },
  'harapan timur': { population: 11200, jobs: 7800 },
  'kawasan gudang': { population: 4200, jobs: 14000 },
  'selatan timur': { population: 9800, jobs: 5400 },
  'bundaran selatan': { population: 10400, jobs: 5800 },
  'selatan permai': { population: 11800, jobs: 6200 },
  'taman selatan': { population: 9200, jobs: 4800 },
  'kampung lereng': { population: 4600, jobs: 1800 },
  'desa sukamaju': { population: 4400, jobs: 1900 },
  'desa mekar jaya': { population: 4100, jobs: 1600 },
  'desa rawa indah': { population: 4800, jobs: 2100 },
  'desa cibodas': { population: 4300, jobs: 1700 },
  'desa cikaret': { population: 4500, jobs: 1800 },
  'hutan kota utara': { population: 1400, jobs: 1100 },
  'bukit kabut': { population: 1100, jobs: 600 },
  'sawah utara': { population: 1800, jobs: 1400 },
  'perkebunan teh': { population: 1600, jobs: 2300 },
  'situ rawa biru': { population: 1900, jobs: 2100 },
  'peternakan selatan': { population: 1700, jobs: 1900 },
  'hutan lindung': { population: 900, jobs: 700 },
  'sawah barat': { population: 2100, jobs: 1600 },
  'gerbang kebun': { population: 2200, jobs: 1500 },
  'gerbang situ': { population: 2400, jobs: 1700 },
  'lembah cisambung': { population: 3100, jobs: 1900 },
};

export function stopDemographics(name: string): ZoneDemographics {
  return ZONE_DEMOGRAPHICS[name.toLowerCase()] ?? { population: 3000, jobs: 1500 };
}

export function stopDemandWeight(name: string): number {
  const d = stopDemographics(name);
  return (d.population + d.jobs) / 1000;
}

export function isDowntownStop(name: string): boolean {
  return Boolean(stopDemographics(name).downtown);
}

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

export function isLineDisrupted(
  line: Pick<LineDef, 'id' | 'mode'>,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
  infra: InfraConfig = DEFAULT_INFRA,
  policies: PolicyState = DEFAULT_POLICIES,
): string | null {
  if (disruptions.floodCisambung && line.id === 'd2') return 'Putus Banjir Cisambung';
  const grade = lineInfraGrade(line, infra, policies);
  if (disruptions.lrtSignalFault && line.id === 'lrt') {
    return grade === 'underground' ? 'Sinyal L1 Cadangan (−28%)' : 'Gangguan Sinyal (−50%)';
  }
  if (disruptions.rushHourGridlock && grade === 'at-grade' && (line.mode === 'bus' || line.mode === 'tram' || line.mode === 'angkot' || line.mode === 'lrt' || line.mode === 'mrt')) {
    return 'Macet Jam Sibuk';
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
  infra: InfraConfig = DEFAULT_INFRA,
  weather: WeatherKind = 'clear',
): number {
  const grade = lineInfraGrade(line, infra, policies);
  let mult = INFRA_META[grade].speedMult;
  if (disruptions.lrtSignalFault && line.id === 'lrt') {
    mult *= grade === 'underground' ? 0.72 : 0.5;
  }
  if (disruptions.rushHourGridlock && grade === 'at-grade') {
    if (line.mode === 'bus' || line.mode === 'tram') mult *= 0.58;
    else if (line.mode === 'angkot') mult *= 0.72;
    else if (line.mode === 'lrt' || line.mode === 'mrt') mult *= 0.84;
  }
  if (weather === 'rain' && grade === 'at-grade' && (line.mode === 'bus' || line.mode === 'tram' || line.mode === 'angkot')) {
    mult *= 0.92;
  }
  return mult;
}

export function effectiveLineSpeed(
  line: LineDef,
  policies: PolicyState,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
  infra: InfraConfig = DEFAULT_INFRA,
  weather: WeatherKind = 'clear',
): number {
  return line.speed * lineSpeedMultiplier(line, policies, disruptions, infra, weather);
}

export function expectedHeadwaySimMinutes(
  line: LineDef,
  policies: PolicyState,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
  infra: InfraConfig = DEFAULT_INFRA,
  weather: WeatherKind = 'clear',
): number {
  if (isLineBlocked(line, disruptions)) return Number.POSITIVE_INFINITY;
  const count = Math.max(1, activeFleetCount(line, policies));
  const speed = effectiveLineSpeed(line, policies, disruptions, infra, weather);
  const totalDwell = line.stops.length * line.dwell;
  const loopRealSec = line.length / speed + totalDwell;
  const headwayRealSec = loopRealSec / count;
  return headwayRealSec * SIM_MIN_PER_REAL_SEC;
}

const CAR_CAP_BY_MODE: Record<LineDef['mode'], number> = {
  mrt: 190,
  lrt: 145,
  train: 175,
  tram: 82,
  bus: 62,
  angkot: 12,
};

export interface LineDemandMetrics {
  lineId: string;
  code: string;
  dailyRiders: number;
  hourlyDemand: number;
  hourlyCapacity: number;
  loadRatio: number;
  crowded: boolean;
}

export function timeOfDayDemandFactor(clockMinutes: number): number {
  const h = (((clockMinutes % 1440) + 1440) % 1440) / 60;
  if ((h >= 6.5 && h <= 9.2) || (h >= 16.5 && h <= 19.3)) return 1.48;
  if (h >= 11 && h <= 15.5) return 0.92;
  if (h >= 19.5 || h < 5.5) return 0.42;
  return 1.05;
}

export function computeLineDemand(
  line: LineDef,
  policies: PolicyState,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
  clockMinutes = 480,
  infra: InfraConfig = DEFAULT_INFRA,
  weather: WeatherKind = 'clear',
): LineDemandMetrics {
  if (isLineBlocked(line, disruptions)) {
    return {
      lineId: line.id,
      code: line.code,
      dailyRiders: 0,
      hourlyDemand: 0,
      hourlyCapacity: 0,
      loadRatio: 0,
      crowded: false,
    };
  }
  const uniqueStops = new Set(line.stops.map((s) => s.name.toLowerCase()));
  let corridorWeight = 0;
  for (const name of uniqueStops) corridorWeight += stopDemandWeight(name);

  const grade = lineInfraGrade(line, infra, policies);
  const headway = expectedHeadwaySimMinutes(line, policies, disruptions, infra, weather);
  const freqFactor = Math.max(0.45, Math.min(1.65, 11 / Math.max(2.5, headway)));
  const fareBoost = policies.integratedFare ? 1.16 : 1.0;
  const nightBoost = isRuralLine(line) && policies.ruralNightService ? 1.18 : 1.0;
  const infraAppeal = grade === 'underground' ? 1.18 : grade === 'elevated' ? 1.1 : grade === 'brt' ? 1.12 : 1.0;
  const rainShift = weather === 'rain' && (grade === 'underground' || grade === 'elevated') ? 1.1 : weather === 'rain' ? 0.94 : 1.0;
  const signalPenalty = disruptions.lrtSignalFault && line.id === 'lrt' ? 0.72 : 1.0;

  // Daily boardings driven by real corridor population + jobs and service frequency
  const baseShare = isRuralLine(line) ? 18 : line.mode === 'bus' ? 24 : 34;
  const dailyRiders = Math.round(corridorWeight * baseShare * freqFactor * fareBoost * nightBoost * infraAppeal * rainShift * signalPenalty);

  const tod = timeOfDayDemandFactor(clockMinutes);
  const serviceHours = isRuralLine(line) && !policies.ruralNightService ? 13.5 : 18.0;
  const hourlyDemand = (dailyRiders / serviceHours) * tod;

  const tripsPerHour = Math.max(0.5, 60 / Math.max(1.5, headway));
  const perVehicleCap = line.cars * CAR_CAP_BY_MODE[line.mode] * INFRA_META[grade].capMult;
  const hourlyCapacity = tripsPerHour * perVehicleCap;
  const loadRatio = Number((hourlyDemand / Math.max(1, hourlyCapacity)).toFixed(2));

  return {
    lineId: line.id,
    code: line.code,
    dailyRiders,
    hourlyDemand: Math.round(hourlyDemand),
    hourlyCapacity: Math.round(hourlyCapacity),
    loadRatio,
    crowded: loadRatio > 1.02,
  };
}

export function activeCarTrafficRatio(
  policies: PolicyState,
  disruptions: DisruptionState,
  infra: InfraConfig = DEFAULT_INFRA,
): number {
  let ratio = 0.78;
  const brtLines = ['b1', 'b2', 'tram'].filter((id) => lineInfraGrade({ id, mode: id === 'tram' ? 'tram' : 'bus' }, infra, policies) === 'brt').length;
  if (policies.urbanPriority || brtLines > 0) ratio -= Math.max(policies.urbanPriority ? 0.24 : 0, brtLines * 0.08);
  if (policies.integratedFare) ratio -= 0.16;
  if (policies.ruralFleetBoost > 0) ratio -= policies.ruralFleetBoost * 0.08;
  if (policies.ruralNightService) ratio -= 0.08;
  if (infra.mrt && infra.mrt !== 'at-grade') ratio -= 0.08;
  if (infra.m2 && infra.m2 !== 'at-grade') ratio -= 0.08;
  if (infra.lrt && infra.lrt !== 'at-grade') ratio -= 0.07;
  if (disruptions.rushHourGridlock) ratio += 0.22;
  return Math.max(0.18, Math.min(1, ratio));
}

export interface BudgetLineItem {
  label: string;
  amountRp: number;
}

export interface BudgetSummary {
  subsidyPoolRp: number;
  fareRevenueRp: number;
  totalRevenueRp: number;
  operatingCostRp: number;
  balanceRp: number;
  overBudget: boolean;
  fareboxRecoveryPct: number;
  costBreakdown: BudgetLineItem[];
}

export function computeBudgetSummary(
  policies: PolicyState,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
  infra: InfraConfig = DEFAULT_INFRA,
  clockMinutes = 480,
  weather: WeatherKind = 'clear',
): BudgetSummary {
  const subsidyPoolRp = 11500000;
  let fareRevenueRp = 0;

  for (const line of TRANSIT_LINES) {
    const demand = computeLineDemand(line, policies, disruptions, clockMinutes, infra, weather);
    const baseFare = MODE_FARE[line.mode];
    const avgEffectiveFare = baseFare * (policies.integratedFare ? 0.78 : 0.94);
    fareRevenueRp += demand.dailyRiders * avgEffectiveFare;
  }
  fareRevenueRp = Math.round(fareRevenueRp / 1000) * 1000;

  const baseNetworkOps = 8000000;
  const fleetExtraOps = policies.ruralFleetBoost * 950000;
  const nightOps = policies.ruralNightService ? 1350000 : 0;
  const fareClearingOps = policies.integratedFare ? 1400000 : 0;

  let infraDailyCost = 0;
  const seenBrt = new Set<string>();
  for (const cfg of CONFIGURABLE_INFRA_LINES) {
    const lineRef = TRANSIT_LINES.find((l) => l.id === cfg.lineId);
    if (!lineRef) continue;
    const grade = lineInfraGrade(lineRef, infra, policies);
    if (grade === 'brt') seenBrt.add(cfg.code);
    infraDailyCost += INFRA_META[grade].dailyCostRp;
  }
  if (policies.urbanPriority && seenBrt.size === 0) {
    infraDailyCost += INFRA_META.brt.dailyCostRp * 3;
  }

  const costBreakdown: BudgetLineItem[] = [
    { label: `Operasional dasar ${TRANSIT_LINES.length} lin transit`, amountRp: baseNetworkOps },
  ];
  if (fleetExtraOps > 0) {
    costBreakdown.push({ label: `Ekstra armada angkot (+${policies.ruralFleetBoost} unit/lin)`, amountRp: fleetExtraOps });
  }
  if (nightOps > 0) {
    costBreakdown.push({ label: 'Shift malam angkot desa (19:00–23:30)', amountRp: nightOps });
  }
  if (fareClearingOps > 0) {
    costBreakdown.push({ label: 'Kompensasi Tarif Terintegrasi & diskon', amountRp: fareClearingOps });
  }
  if (infraDailyCost > 0) {
    costBreakdown.push({ label: 'Cicilan infrastruktur (BRT/Layang/Bawah Tanah)', amountRp: infraDailyCost });
  }

  const operatingCostRp = baseNetworkOps + fleetExtraOps + nightOps + fareClearingOps + infraDailyCost;
  const totalRevenueRp = subsidyPoolRp + fareRevenueRp;
  const balanceRp = totalRevenueRp - operatingCostRp;
  const overBudget = balanceRp < 0;
  const fareboxRecoveryPct = Math.max(15, Math.min(125, Math.round((fareRevenueRp / Math.max(1, operatingCostRp)) * 100)));

  return {
    subsidyPoolRp,
    fareRevenueRp,
    totalRevenueRp,
    operatingCostRp,
    balanceRp,
    overBudget,
    fareboxRecoveryPct,
    costBreakdown,
  };
}

export const GHOST_CAR_ASSUMPTIONS = [
  'Jarak mobil = jarak jalan lurus grid (Manhattan) asal → tujuan, bukan panjang rel/rute lingkar transit.',
  'Kecepatan mobil rata-rata 26 km/jam (24 km/jam jika lajur dialokasikan ke BRT, 14 km/jam saat macet jam sibuk).',
  'Biaya mobil: BBM + aus Rp3.150/km + parkir pusat kota Rp8.000 (atau Rp3.000 di luar pusat).',
  'Emisi rata-rata: mobil pribadi 0,21 kg CO₂/km vs angkutan umum 0,045 kg CO₂/km.',
];

export interface GhostCarComparison {
  destinationName: string;
  originName: string;
  carDistanceKm: number;
  transitDistanceKm: number;
  parkingCostRp: number;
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
  /** Extra minutes incurred compared to a clean normal day (crowding/disruptions/weather) */
  messyDelayMin: number;
  expectedNormalMin: number;
  usedBikeOrPass: boolean;
}

export function computeGhostCarComparison(
  plan: JourneyPlan,
  actualTransitMin: number,
  paidFareRp: number,
  policies: PolicyState,
  usedDayPass = false,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
  infra: InfraConfig = DEFAULT_INFRA,
  expectedNormalMin?: number,
): GhostCarComparison {
  const metersPerUnit = 5;
  const originStop = plan.legs[0].fromStop;
  const destStop = plan.legs[plan.legs.length - 1].toStop;
  const directUnits = Math.abs(destStop.x - originStop.x) + Math.abs(destStop.z - originStop.z);
  const carDistanceKm = Math.max(0.6, (directUnits * metersPerUnit) / 1000);
  const transitDistanceKm = Math.max(0.6, (plan.totalDistance * metersPerUnit) / 1000);

  const anyBrt =
    policies.urbanPriority ||
    lineInfraGrade({ id: 'b1', mode: 'bus' }, infra, policies) === 'brt' ||
    lineInfraGrade({ id: 'b2', mode: 'bus' }, infra, policies) === 'brt' ||
    lineInfraGrade({ id: 'tram', mode: 'tram' }, infra, policies) === 'brt';

  // Private cars NEVER gain speed from bus priority lanes — reallocation slightly narrows general lanes instead
  let avgCarKmh = anyBrt ? 24 : 26;
  if (disruptions.rushHourGridlock) avgCarKmh = 14;
  const parkPenaltyMin = disruptions.rushHourGridlock ? 7.5 : isDowntownStop(destStop.name) ? 5.5 : 3.0;
  const carDurationMin = Math.max(4, Math.round((carDistanceKm / avgCarKmh) * 60 + parkPenaltyMin));

  const parkingCostRp = isDowntownStop(destStop.name) ? 8000 : 3000;
  const carCostRp = Math.round((carDistanceKm * 3150 + parkingCostRp) / 100) * 100;
  const carCo2Kg = Number((carDistanceKm * 0.21).toFixed(2));
  const transitCo2Kg = Number((transitDistanceKm * 0.045).toFixed(2));

  const transitDurationMin = Math.max(1, Math.round(actualTransitMin));
  const savedRp = carCostRp - paidFareRp;
  const savedCo2Kg = Number((carCo2Kg - transitCo2Kg).toFixed(2));
  const baselineNormal = expectedNormalMin ? Math.max(1, Math.round(expectedNormalMin)) : transitDurationMin;
  const messyDelayMin = Math.max(0, transitDurationMin - baselineNormal);

  return {
    destinationName: plan.destinationName,
    originName: originStop.name,
    carDistanceKm: Number(carDistanceKm.toFixed(1)),
    transitDistanceKm: Number(transitDistanceKm.toFixed(1)),
    parkingCostRp,
    transitDurationMin,
    transitFareRp: paidFareRp,
    transitCo2Kg,
    carDurationMin,
    carCostRp,
    carCo2Kg,
    savedRp,
    savedCo2Kg,
    timeDiffMin: carDurationMin - transitDurationMin,
    messyDelayMin,
    expectedNormalMin: baselineNormal,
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
  passedTrips: number;
  totalTrips: number;
  note: string;
}

export interface BenchmarkTripDef {
  id: string;
  personaId: PersonaId;
  from: string;
  to: string;
  maxMin: number;
  maxFareRp: number;
  evening?: boolean;
}

export const BENCHMARK_TRIPS: BenchmarkTripDef[] = [
  // Komuter Umum (3)
  { id: 'u1', personaId: 'umum', from: 'Kampus Utara', to: 'Taman Selatan', maxMin: 36, maxFareRp: 18000 },
  { id: 'u2', personaId: 'umum', from: 'Stasiun Selatan', to: 'Kawasan Gudang', maxMin: 34, maxFareRp: 16000 },
  { id: 'u3', personaId: 'umum', from: 'Harapan Barat', to: 'Pusat Kota', maxMin: 24, maxFareRp: 12000 },
  // Warga Lansia (3)
  { id: 'l1', personaId: 'lansia', from: 'Alun-Alun Utara', to: 'Taman Kota', maxMin: 34, maxFareRp: 10000 },
  { id: 'l2', personaId: 'lansia', from: 'Stasiun Selatan', to: 'Pasar Lama', maxMin: 28, maxFareRp: 9000 },
  { id: 'l3', personaId: 'lansia', from: 'Desa Sukamaju', to: 'Stasiun Utara', maxMin: 40, maxFareRp: 10000 },
  // Pekerja Shift Malam (3 — diuji malam pkl 20:30)
  { id: 's1', personaId: 'shift-malam', from: 'Kawasan Gudang', to: 'Desa Cikaret', maxMin: 56, maxFareRp: 14000, evening: true },
  { id: 's2', personaId: 'shift-malam', from: 'Pusat Kota', to: 'Desa Sukamaju', maxMin: 52, maxFareRp: 14000, evening: true },
  { id: 's3', personaId: 'shift-malam', from: 'Menara Lestari', to: 'Situ Rawa Biru', maxMin: 58, maxFareRp: 14000, evening: true },
  // Pedagang & Logistik (3)
  { id: 'p1', personaId: 'pedagang', from: 'Sawah Barat', to: 'Pasar Lama', maxMin: 52, maxFareRp: 14000 },
  { id: 'p2', personaId: 'pedagang', from: 'Situ Rawa Biru', to: 'Harapan Timur', maxMin: 48, maxFareRp: 14000 },
  { id: 'p3', personaId: 'pedagang', from: 'Desa Cibodas', to: 'Pusat Kota', maxMin: 50, maxFareRp: 15000 },
];

export interface ProvinceScorecard {
  reachableWithin30Pct: number;
  outcomePassRatePct: number;
  passedBenchmarkCount: number;
  totalBenchmarkCount: number;
  avgUrbanWaitMin: number;
  avgRuralWaitMin: number;
  ruralEveningActive: boolean;
  crowdedLines: string[];
  budget: BudgetSummary;
  fareboxRecoveryPct: number;
  rawGrade: 'A+' | 'A' | 'B' | 'C' | 'D';
  carFreeGrade: 'A+' | 'A' | 'B' | 'C' | 'D';
  gradeCappedByBudget: boolean;
  verdictSummary: string;
  personaImpacts: PersonaImpact[];
}

function findStopByName(name: string): StopInfo | undefined {
  const key = name.toLowerCase();
  for (const l of TRANSIT_LINES) {
    const match = l.stops.find((s) => s.name.toLowerCase() === key);
    if (match) return match;
  }
  return undefined;
}

const COVERAGE_ORIGINS = ['Stasiun Selatan', 'Stasiun Utara', 'Kampung Lereng', 'Desa Rawa Indah'];

export function computeProvinceScorecard(
  policies: PolicyState,
  clockMinutes: number,
  missionsDone: number,
  missionsFailed: number,
  disruptions: DisruptionState = DEFAULT_DISRUPTIONS,
  personaId: PersonaId = 'umum',
  infra: InfraConfig = DEFAULT_INFRA,
  weather: WeatherKind = 'clear',
): ProvinceScorecard {
  const urbanLines = TRANSIT_LINES.filter((l) => !isRuralLine(l));
  const ruralLines = TRANSIT_LINES.filter((l) => isRuralLine(l));
  const activeRuralLines = ruralLines.filter((l) => !isLineBlocked(l, disruptions));

  const avgUrbanWaitMin =
    urbanLines.reduce((acc, l) => acc + expectedHeadwaySimMinutes(l, policies, disruptions, infra, weather) * 0.5, 0) /
    Math.max(1, urbanLines.length);

  const avgRuralWaitMin = activeRuralLines.length
    ? activeRuralLines.reduce((acc, l) => acc + expectedHeadwaySimMinutes(l, policies, disruptions, infra, weather) * 0.5, 0) /
      activeRuralLines.length
    : 45;

  const lineDemands = new Map<string, LineDemandMetrics>();
  const crowdedLines: string[] = [];
  for (const l of TRANSIT_LINES) {
    const d = computeLineDemand(l, policies, disruptions, clockMinutes, infra, weather);
    lineDemands.set(l.id, d);
    if (d.crowded) crowdedLines.push(l.code);
  }

  const mDay = ((clockMinutes % 1440) + 1440) % 1440;
  const eveningBlocked = mDay >= 19 * 60 && !policies.ruralNightService;

  // Multi-origin population+jobs weighted 30-min coverage (#1)
  const clusterNames: string[] = [];
  const seenCluster = new Set<string>();
  for (const line of TRANSIT_LINES) {
    for (const st of line.stops) {
      const key = st.name.toLowerCase();
      if (!seenCluster.has(key)) {
        seenCluster.add(key);
        clusterNames.push(st.name);
      }
    }
  }

  let weightedPairsTotal = 0;
  let weightedPairsReached = 0;
  for (const originName of COVERAGE_ORIGINS) {
    const originStop = findStopByName(originName);
    if (!originStop) continue;
    const originW = Math.sqrt(stopDemandWeight(originName));
    for (const destName of clusterNames) {
      const pairW = originW * stopDemandWeight(destName);
      weightedPairsTotal += pairW;
      if (destName.toLowerCase() === originName.toLowerCase()) {
        weightedPairsReached += pairW;
        continue;
      }
      const destStop = findStopByName(destName);
      if (!destStop) continue;
      const plan = planJourney(originStop.id, destStop.id, {
        integratedFare: policies.integratedFare,
        urbanPriority: policies.urbanPriority,
        allowRural: !eveningBlocked,
        disruptions,
        personaId,
        infra,
        weather,
      });
      if (!plan) continue;
      const waitMin = plan.legs.reduce((sum, leg) => {
        const l = TRANSIT_LINES.find((c) => c.id === leg.lineId)!;
        const crowdDelay = lineDemands.get(l.id)?.crowded ? expectedHeadwaySimMinutes(l, policies, disruptions, infra, weather) * 0.45 : 0;
        return sum + expectedHeadwaySimMinutes(l, policies, disruptions, infra, weather) * 0.5 + crowdDelay;
      }, 0);
      const rideMin = plan.totalDuration * SIM_MIN_PER_REAL_SEC;
      if (waitMin + rideMin <= 30) weightedPairsReached += pairW;
    }
  }
  const reachableWithin30Pct = Math.round((weightedPairsReached / Math.max(1, weightedPairsTotal)) * 100);

  // Outcome evaluator across 12 real benchmark trips (#7)
  let totalWeightedBench = 0;
  let passedWeightedBench = 0;
  let passedBenchmarkCount = 0;
  const personaStats = new Map<PersonaId, { passed: number; total: number; failReasons: string[] }>();

  for (const trip of BENCHMARK_TRIPS) {
    const stat = personaStats.get(trip.personaId) ?? { passed: 0, total: 0, failReasons: [] };
    stat.total++;
    const fromStop = findStopByName(trip.from);
    const toStop = findStopByName(trip.to);
    const w = (stopDemandWeight(trip.from) + stopDemandWeight(trip.to)) * 0.5;
    totalWeightedBench += w;

    if (!fromStop || !toStop) {
      personaStats.set(trip.personaId, stat);
      continue;
    }
    const allowRural = trip.evening ? policies.ruralNightService : !eveningBlocked;
    const plan = planJourney(fromStop.id, toStop.id, {
      integratedFare: policies.integratedFare,
      urbanPriority: policies.urbanPriority,
      allowRural,
      disruptions,
      personaId: trip.personaId,
      infra,
      weather,
    });

    if (!plan) {
      stat.failReasons.push(trip.evening && !policies.ruralNightService ? 'angkot tutup malam' : 'rute terputus');
      personaStats.set(trip.personaId, stat);
      continue;
    }

    const waitMin = plan.legs.reduce((sum, leg) => {
      const l = TRANSIT_LINES.find((c) => c.id === leg.lineId)!;
      const hw = expectedHeadwaySimMinutes(l, policies, disruptions, infra, weather);
      const crowdPenalty = lineDemands.get(l.id)?.crowded ? hw * 0.45 : 0;
      return sum + hw * 0.5 + crowdPenalty;
    }, 0);
    const rideMin = plan.totalDuration * SIM_MIN_PER_REAL_SEC;
    const totalMin = waitMin + rideMin;
    const timeOk = totalMin <= trip.maxMin;
    const fareOk = plan.totalFare <= trip.maxFareRp;

    if (timeOk && fareOk) {
      stat.passed++;
      passedBenchmarkCount++;
      passedWeightedBench += w;
    } else {
      if (!fareOk) stat.failReasons.push('tarif terlalu mahal');
      else stat.failReasons.push('waktu tempuh terlalu lama');
    }
    personaStats.set(trip.personaId, stat);
  }

  const outcomePassRatePct = Math.round((passedWeightedBench / Math.max(1, totalWeightedBench)) * 100);
  const budget = computeBudgetSummary(policies, disruptions, infra, clockMinutes, weather);

  // Grade derives directly from real trip outcomes & coverage + minor player mission credit (#7)
  let score = outcomePassRatePct * 0.72 + reachableWithin30Pct * 0.25;
  score += Math.min(5, missionsDone * 1.5) - Math.min(6, missionsFailed * 2);
  score -= Math.min(8, crowdedLines.length * 2.5);

  const gradeFromScore = (val: number): ProvinceScorecard['carFreeGrade'] => {
    if (val >= 88) return 'A+';
    if (val >= 75) return 'A';
    if (val >= 58) return 'B';
    if (val >= 40) return 'C';
    return 'D';
  };

  const rawGrade = gradeFromScore(score);
  const gradeCappedByBudget = budget.overBudget && (rawGrade === 'A+' || rawGrade === 'A');
  const carFreeGrade: ProvinceScorecard['carFreeGrade'] = gradeCappedByBudget ? 'B' : rawGrade;

  let verdictSummary =
    'Sebagian warga masih tertinggal karena waktu tunggu desa lama, tarif transfer tinggi, atau akses malam tertutup.';
  if (gradeCappedByBudget) {
    verdictSummary =
      `Skor layanan mencapai ${rawGrade}, namun tertahan di B karena APBD defisit (${formatBudgetDiff(budget.balanceRp)}). Sesuaikan infrastruktur atau kebijakan agar tetap terjangkau!`;
  } else if (disruptions.floodCisambung || disruptions.lrtSignalFault || (disruptions.rushHourGridlock && !policies.urbanPriority)) {
    verdictSummary =
      'Jaringan sedang diuji gangguan krisis! Periksa jalur cadangan K1, upgrade jalur layang/BRT, atau pantau warga yang terdampak.';
  } else if (carFreeGrade === 'A+' || carFreeGrade === 'A') {
    verdictSummary =
      'Hidup tanpa mobil pribadi kini layak secara layanan DAN berkelanjutan secara APBD! Mayoritas perjalanan warga lolos tepat waktu dan hemat.';
  } else if (carFreeGrade === 'B') {
    verdictSummary =
      'Sebagian besar rute utama terlayani baik, namun kelompok rentan atau koridor tertentu masih melebihi batas waktu atau biaya.';
  }

  const buildImpact = (id: PersonaId, name: string, fallbackOkNote: string): PersonaImpact => {
    const s = personaStats.get(id) ?? { passed: 0, total: 3, failReasons: [] };
    const status: PersonaImpact['status'] = s.passed >= s.total ? 'Aman' : s.passed >= 1 ? 'Terbebani' : 'Terdampar';
    const note =
      status === 'Aman'
        ? `${s.passed}/${s.total} perjalanan uji lolos: ${fallbackOkNote}`
        : `${s.passed}/${s.total} perjalanan uji lolos · kendala: ${[...new Set(s.failReasons)].slice(0, 2).join(', ') || 'akses terbatas'}.`;
    return { id, name, status, passedTrips: s.passed, totalTrips: s.total, note };
  };

  const personaImpacts: PersonaImpact[] = [
    buildImpact('lansia', 'Warga Lansia', 'tunggu singkat & tarif 50% terjangkau tanpa berlari.'),
    buildImpact('shift-malam', 'Shift Malam', 'angkot malam aktif s.d. 23:30 dan rute pulang tersambung.'),
    buildImpact('pedagang', 'Pedagang', 'koridor lancar membawa dagangan dengan biaya lintas moda hemat.'),
  ];

  return {
    reachableWithin30Pct,
    outcomePassRatePct,
    passedBenchmarkCount,
    totalBenchmarkCount: BENCHMARK_TRIPS.length,
    avgUrbanWaitMin: Number(avgUrbanWaitMin.toFixed(1)),
    avgRuralWaitMin: Number(avgRuralWaitMin.toFixed(1)),
    ruralEveningActive: policies.ruralNightService,
    crowdedLines,
    budget,
    fareboxRecoveryPct: budget.fareboxRecoveryPct,
    rawGrade,
    carFreeGrade,
    gradeCappedByBudget,
    verdictSummary,
    personaImpacts,
  };
}

function formatBudgetDiff(balanceRp: number): string {
  const abs = Math.abs(Math.round(balanceRp));
  return `${balanceRp < 0 ? '−' : '+'}Rp${abs.toLocaleString('id-ID')}`;
}

export function lineByCode(code: string): LineDef | undefined {
  return TRANSIT_LINES.find((l) => l.code === code);
}
