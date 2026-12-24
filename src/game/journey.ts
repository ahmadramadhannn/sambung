import { LINES, type LineDef, type LineMode, type StopInfo } from './transit';

export interface JourneyLeg {
  lineId: string;
  code: string;
  name: string;
  color: string;
  mode: LineMode;
  fromStop: StopInfo;
  toStop: StopInfo;
  stopCount: number;
  distance: number;
  duration: number;
  fare: number;
}

export interface JourneyPlan {
  destinationId: string;
  destinationName: string;
  legs: JourneyLeg[];
  totalFare: number;
  totalDistance: number;
  totalDuration: number;
  transfers: number;
}

export interface JourneyOption {
  destinationId: string;
  destinationName: string;
  plan: JourneyPlan;
  eta: number;
}

export const MODE_FARE: Record<LineMode, number> = { mrt: 8000, lrt: 6000, tram: 3000, bus: 4000, angkot: 3000, train: 3000 };

const STOPS = LINES.flatMap((line) => line.stops);
const STOP_BY_ID = new Map(STOPS.map((stop) => [stop.id, stop]));
const CLUSTERS = new Map<string, StopInfo[]>();
for (const stop of STOPS) {
  const key = stop.name.toLowerCase();
  const list = CLUSTERS.get(key);
  if (list) list.push(stop);
  else CLUSTERS.set(key, [stop]);
}

export function clusterId(stop: StopInfo): string {
  return stop.name.toLowerCase();
}

export function getStop(id: string): StopInfo | undefined {
  return STOP_BY_ID.get(id);
}

export interface DisruptionFlags {
  floodCisambung: boolean;
  lrtSignalFault: boolean;
  rushHourGridlock: boolean;
}

export type InfraGrade = 'at-grade' | 'brt' | 'elevated' | 'underground';
export type InfraConfig = Record<string, InfraGrade>;

export interface PlanOptions {
  integratedFare?: boolean;
  urbanPriority?: boolean;
  allowRural?: boolean;
  disruptions?: DisruptionFlags;
  personaId?: 'umum' | 'lansia' | 'shift-malam' | 'pedagang';
  infra?: InfraConfig;
  weather?: 'clear' | 'rain';
}

export function resolveLineInfra(line: Pick<LineDef, 'id' | 'mode'>, opts?: Pick<PlanOptions, 'infra' | 'urbanPriority'>): InfraGrade {
  const configured = opts?.infra?.[line.id];
  if (configured) return configured;
  if (line.id === 'mrt' || line.id === 'm2') return 'elevated';
  if (opts?.urbanPriority && (line.mode === 'bus' || line.mode === 'tram')) return 'brt';
  return 'at-grade';
}

function rideLeg(lineId: string, from: StopInfo, to: StopInfo, opts?: PlanOptions): JourneyLeg | null {
  const line = LINES.find((candidate) => candidate.id === lineId);
  if (!line || from.lineId !== lineId || to.lineId !== lineId) return null;
  if (opts?.allowRural === false && line.mode === 'angkot') return null;
  if (opts?.disruptions?.floodCisambung && line.id === 'd2') return null;
  const fromIdx = line.stops.findIndex((stop) => stop.id === from.id);
  const toIdx = line.stops.findIndex((stop) => stop.id === to.id);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return null;
  const stopCount = (toIdx - fromIdx + line.stops.length) % line.stops.length;
  const distance = (to.s - from.s + line.length) % line.length;

  const grade = resolveLineInfra(line, opts);
  let speedMult = 1;
  if (grade === 'underground') speedMult *= 1.28;
  else if (grade === 'elevated') speedMult *= 1.14;
  else if (grade === 'brt') speedMult *= 1.22;

  if (opts?.disruptions?.lrtSignalFault && line.id === 'lrt') {
    speedMult *= grade === 'underground' ? 0.72 : 0.5;
  }
  if (opts?.disruptions?.rushHourGridlock && grade === 'at-grade') {
    if (line.mode === 'bus' || line.mode === 'tram') speedMult *= 0.58;
    else if (line.mode === 'angkot') speedMult *= 0.72;
    else if (line.mode === 'lrt' || line.mode === 'mrt') speedMult *= 0.84;
  }
  if (opts?.weather === 'rain' && grade === 'at-grade' && (line.mode === 'bus' || line.mode === 'tram' || line.mode === 'angkot')) {
    speedMult *= 0.92;
  }

  const fareMult = opts?.personaId === 'lansia' ? 0.5 : 1;
  const fare = Math.round((MODE_FARE[line.mode] * fareMult) / 500) * 500;
  return {
    lineId,
    code: line.code,
    name: line.name,
    color: line.color,
    mode: line.mode,
    fromStop: from,
    toStop: to,
    stopCount,
    distance,
    duration: distance / (line.speed * speedMult) + Math.max(0, stopCount - 1) * line.dwell,
    fare,
  };
}

export function planJourney(fromId: string, destinationId: string, opts?: PlanOptions): JourneyPlan | null {
  const from = STOP_BY_ID.get(fromId);
  const destination = STOP_BY_ID.get(destinationId);
  if (!from || !destination || clusterId(from) === clusterId(destination)) return null;

  const transferExtra = opts?.personaId === 'lansia' ? 28 : opts?.personaId === 'pedagang' ? 12 : 0;

  interface Node {
    id: string;
    cost: number;
  }
  const costs = new Map<string, number>([[from.id, 0]]);
  const previous = new Map<string, { id: string; leg: JourneyLeg | null }>();
  const queue: Node[] = [{ id: from.id, cost: 0 }];
  const goalCluster = clusterId(destination);
  let goalId: string | null = null;

  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;
    if (current.cost !== costs.get(current.id)) continue;
    const stop = STOP_BY_ID.get(current.id)!;
    if (clusterId(stop) === goalCluster) {
      goalId = current.id;
      break;
    }

    const push = (id: string, cost: number, leg: JourneyLeg | null) => {
      if (cost >= (costs.get(id) ?? Number.POSITIVE_INFINITY)) return;
      costs.set(id, cost);
      previous.set(id, { id: current.id, leg });
      queue.push({ id, cost });
    };

    const line = LINES.find((candidate) => candidate.id === stop.lineId)!;
    const fromIdx = line.stops.findIndex((candidate) => candidate.id === stop.id);
    for (let step = 1; step < line.stops.length; step++) {
      const to = line.stops[(fromIdx + step) % line.stops.length];
      const leg = rideLeg(line.id, stop, to, opts);
      if (leg) push(to.id, current.cost + leg.duration, leg);
    }

    for (const transfer of CLUSTERS.get(clusterId(stop)) ?? []) {
      if (transfer.id !== stop.id) {
        const walkCost = 15 + transferExtra + Math.hypot(stop.x - transfer.x, stop.z - transfer.z) / 3.8;
        push(transfer.id, current.cost + walkCost, null);
      }
    }
  }

  if (!goalId) return null;
  const legs: JourneyLeg[] = [];
  let cursor = goalId;
  while (cursor !== from.id) {
    const prev = previous.get(cursor);
    if (!prev) return null;
    if (prev.leg) legs.push(prev.leg);
    cursor = prev.id;
  }
  legs.reverse();
  if (!legs.length) return null;

  const merged: JourneyLeg[] = [];
  for (const leg of legs) {
    const last = merged[merged.length - 1];
    if (last && last.lineId === leg.lineId && last.toStop.id === leg.fromStop.id) {
      last.toStop = leg.toStop;
      last.stopCount += leg.stopCount;
      last.distance += leg.distance;
      last.duration += leg.duration;
    } else {
      merged.push({ ...leg });
    }
  }

  // Continuing on the same mode group (e.g. M1 <-> M2 within the MRT network) is one fare.
  for (let i = 1; i < merged.length; i++) {
    if (merged[i].mode === merged[i - 1].mode) merged[i].fare = 0;
  }

  if (opts?.integratedFare && merged.length > 1) {
    for (let i = 1; i < merged.length; i++) {
      merged[i].fare = Math.round((merged[i].fare * 0.5) / 500) * 500;
    }
  }
  let totalFare = merged.reduce((sum, leg) => sum + leg.fare, 0);
  if (opts?.integratedFare && totalFare > 10000) {
    totalFare = 10000;
  }

  return {
    destinationId,
    destinationName: destination.name,
    legs: merged,
    totalFare,
    totalDistance: merged.reduce((sum, leg) => sum + leg.distance, 0),
    totalDuration: merged.reduce((sum, leg) => sum + leg.duration, 0),
    transfers: Math.max(0, merged.length - 1),
  };
}

export function destinationOptions(fromId: string, opts?: PlanOptions): { id: string; name: string }[] {
  const from = STOP_BY_ID.get(fromId);
  if (!from) return [];
  const seen = new Set<string>();
  const options: { id: string; name: string }[] = [];
  for (const stop of STOPS) {
    const cluster = clusterId(stop);
    if (cluster === clusterId(from) || seen.has(cluster)) continue;
    seen.add(cluster);
    options.push({ id: stop.id, name: stop.name });
  }
  return options.sort((a, b) => {
    const pa = planJourney(fromId, a.id, opts);
    const pb = planJourney(fromId, b.id, opts);
    return (pa?.totalDuration ?? Infinity) - (pb?.totalDuration ?? Infinity);
  });
}

export function formatDuration(seconds: number, lang: 'id' | 'en' = 'id'): string {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} ${lang === 'en' ? 'sec' : 'dtk'}`;
  return `${Math.round(seconds / 60)} ${lang === 'en' ? 'min' : 'mnt'}`;
}

/** Short wait estimate including the ± prefix, e.g. "sebentar lagi", "±25 dtk", "±2 mnt". */
export function formatEta(seconds: number, lang: 'id' | 'en' = 'id'): string {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds < 10) return lang === 'en' ? 'arriving soon' : 'sebentar lagi';
  if (seconds < 60) return `±${Math.round(seconds)} ${lang === 'en' ? 'sec' : 'dtk'}`;
  return `±${formatDuration(seconds, lang)}`;
}

export function formatRupiah(value: number, lang: 'id' | 'en' = 'id'): string {
  return `Rp${value.toLocaleString(lang === 'en' ? 'en-US' : 'id-ID')}`;
}
