import { WORLD } from './worldMeta';

export type LightColor = 'green' | 'amber' | 'red';

export interface IntersectionSignalDef {
  id: string;
  x: number;
  z: number;
  kind: 'urban' | 'rural';
  /** half-width of roadways meeting here (6 urban, 5 rural) */
  roadHalf: number;
  /** whether EW road carries motor traffic across this junction */
  hasEw: boolean;
  /** whether NS road carries motor traffic across this junction */
  hasNs: boolean;
  /** crosswalk strip endpoints for paved junctions */
  crossEw: boolean;
  crossNs: boolean;
}

export interface SignalPhaseState {
  ew: LightColor;
  ns: LightColor;
  /** true when pedestrians can safely walk N<->S across the EW road (at x = ix ± offset) */
  pedWalkAcrossEw: boolean;
  /** true when pedestrians can safely walk E<->W across the NS road (at z = iz ± offset) */
  pedWalkAcrossNs: boolean;
  /** seconds remaining in current green/amber phase */
  remaining: number;
}

export const SIGNAL_CYCLE = 20;

const ROADS = WORLD.roads as readonly number[];

const RURAL_JUNCTIONS: { x: number; z: number; crossEw: boolean; crossNs: boolean }[] = [
  { x: -600, z: -600, crossEw: true, crossNs: true },
  { x: -360, z: -600, crossEw: true, crossNs: true },
  { x: 0, z: -600, crossEw: true, crossNs: true },
  { x: 240, z: -600, crossEw: true, crossNs: true },
  { x: 360, z: -600, crossEw: true, crossNs: true },
  { x: 660, z: -600, crossEw: true, crossNs: true },
  { x: -600, z: -360, crossEw: true, crossNs: true },
  { x: 660, z: -360, crossEw: true, crossNs: true },
  { x: -600, z: 0, crossEw: true, crossNs: true },
  { x: 660, z: 0, crossEw: true, crossNs: true },
  { x: -600, z: 360, crossEw: true, crossNs: true },
  { x: 660, z: 360, crossEw: true, crossNs: true },
  { x: -600, z: 600, crossEw: true, crossNs: true },
  { x: -360, z: 600, crossEw: true, crossNs: true },
  { x: 0, z: 600, crossEw: true, crossNs: true },
  { x: 360, z: 600, crossEw: true, crossNs: true },
  { x: 660, z: 600, crossEw: true, crossNs: true },
];

export const SIGNAL_INTERSECTIONS: IntersectionSignalDef[] = (() => {
  const out: IntersectionSignalDef[] = [];
  for (const rx of ROADS) {
    for (const rz of ROADS) {
      if (rx === 0 && rz === 0) continue;
      const hasEw = rz !== 0;
      const hasNs = rx !== 0;
      out.push({
        id: `u:${rx},${rz}`,
        x: rx,
        z: rz,
        kind: 'urban',
        roadHalf: 6,
        hasEw,
        hasNs,
        crossEw: rx !== 0,
        crossNs: rz !== 0,
      });
    }
  }
  for (const r of RURAL_JUNCTIONS) {
    out.push({
      id: `r:${r.x},${r.z}`,
      x: r.x,
      z: r.z,
      kind: 'rural',
      roadHalf: 5,
      hasEw: true,
      hasNs: true,
      crossEw: r.crossEw,
      crossNs: r.crossNs,
    });
  }
  return out;
})();

export const RURAL_CROSSWALK_DEFS = RURAL_JUNCTIONS;

/** Deterministic green-wave stagger offset based on grid cell coordinates. */
export function signalOffsetFor(x: number, z: number): number {
  const gx = Math.round(x / 120);
  const gz = Math.round(z / 120);
  return (((gx + gz) % 4) + 4) % 4 * 5;
}

/**
 * Computes vehicular & pedestrian phase at intersection (x, z) for elapsed simulation time.
 * Cycle (20s):
 *   0.0 -  7.4 : EW Green  (NS Red,  pedestrians walk across NS street)
 *   7.4 -  9.2 : EW Amber  (NS Red,  all pedestrians wait)
 *   9.2 - 10.0 : All-Red clearance
 *  10.0 - 17.4 : NS Green  (EW Red,  pedestrians walk across EW street)
 *  17.4 - 19.2 : NS Amber  (EW Red,  all pedestrians wait)
 *  19.2 - 20.0 : All-Red clearance
 */
export function getSignalPhase(timeSec: number, x: number, z: number): SignalPhaseState {
  const t = (((timeSec + signalOffsetFor(x, z)) % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE;
  if (t < 7.4) {
    return { ew: 'green', ns: 'red', pedWalkAcrossEw: false, pedWalkAcrossNs: true, remaining: 7.4 - t };
  }
  if (t < 9.2) {
    return { ew: 'amber', ns: 'red', pedWalkAcrossEw: false, pedWalkAcrossNs: false, remaining: 9.2 - t };
  }
  if (t < 10.0) {
    return { ew: 'red', ns: 'red', pedWalkAcrossEw: false, pedWalkAcrossNs: false, remaining: 10.0 - t };
  }
  if (t < 17.4) {
    return { ew: 'red', ns: 'green', pedWalkAcrossEw: true, pedWalkAcrossNs: false, remaining: 17.4 - t };
  }
  if (t < 19.2) {
    return { ew: 'red', ns: 'amber', pedWalkAcrossEw: false, pedWalkAcrossNs: false, remaining: 19.2 - t };
  }
  return { ew: 'red', ns: 'red', pedWalkAcrossEw: false, pedWalkAcrossNs: false, remaining: SIGNAL_CYCLE - t };
}
