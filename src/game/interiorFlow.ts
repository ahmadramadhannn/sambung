import type { WayKind } from './wayfinding';

export type VerticalDir = 'up' | 'down' | null;

export interface ChevronSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: number;
  phase: number;
  scale?: number;
}

export interface LevelArrowSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  dir: 'up' | 'down';
  color: number;
  phase: number;
  scale?: number;
}

export interface WayFeatureSummary {
  id: string;
  kind: WayKind;
  lineCode?: string;
  rail?: boolean;
  y: number;
  distU: number;
}

export interface PrimarySelectInput {
  tappedIn: boolean;
  wantLine: string | null;
  railLeg: boolean;
  playerFootY: number;
  levelMismatch: boolean;
  preferExit?: boolean;
}

export interface StationFlowAnchors {
  groundY: number;
  platformTopY: number;
  isElevated: boolean;
  tappedIn: boolean;
  preferExit: boolean;
  lowBalance?: boolean;
  hasActiveBoardHere?: boolean;
  lineColorHex: number;
  /** World ground entry door / forecourt */
  entryDoor?: { x: number; z: number };
  /** World entry turnstile (ground lobby) */
  gateIn: { x: number; z: number };
  /** World exit turnstile (ground lobby) */
  gateOut: { x: number; z: number };
  /** World ground exit door / street */
  exitDoor?: { x: number; z: number };
  /** Ticket kiosk / vending machine */
  ticket?: { x: number; z: number };
  /** Ground-level rail platform point (or main platform center) */
  platform: { x: number; z: number; y: number };
  /** Paid concourse midpoint behind gates */
  concourseMid?: { x: number; z: number };
  /** Ground foot of stairs (elevated station or JPO) */
  stairFoot?: { x: number; z: number };
  /** Upper stairhead on elevated platform */
  stairTop?: { x: number; z: number };
  /** Ground foot of escalator (elevated high-rise station) */
  escFoot?: { x: number; z: number };
  /** Upper escalator landing on elevated platform */
  escTop?: { x: number; z: number };
  /** Glass lift lower/upper landing pad */
  liftPad?: { x: number; z: number };
  /** Opposite-platform JPO stair foot (at-grade 2-track rail station) */
  jpoFoot?: { x: number; z: number };
}

export interface InteriorIndicatorsResult {
  chevrons: ChevronSpec[];
  levelArrows: LevelArrowSpec[];
}

export const COLOR_ENTRY = 0x22c55e;
export const COLOR_EXIT = 0x0ea5e9;
export const COLOR_TICKET = 0xf59e0b;
export const COLOR_VERTICAL = 0x38bdf8;
export const COLOR_WARN = 0xfbbf24;

export function computeLevelDir(playerFootY: number, targetY: number, threshold = 2.4): VerticalDir {
  const dy = targetY - playerFootY;
  if (dy > threshold) return 'up';
  if (dy < -threshold) return 'down';
  return null;
}

export function selectPrimaryFeatureId(
  features: readonly WayFeatureSummary[],
  opts: PrimarySelectInput,
): string | null {
  if (!features.length) return null;
  const isVertical = (k: WayKind) => k === 'stairs' || k === 'escalator' || k === 'lift';
  const matchLine = (list: readonly WayFeatureSummary[]) =>
    (opts.wantLine ? list.find((f) => f.lineCode === opts.wantLine) : undefined) ?? list[0];

  if (opts.levelMismatch) {
    const verts = features.filter((f) => isVertical(f.kind));
    if (verts.length > 0) {
      return matchLine(verts)?.id ?? verts[0].id;
    }
  }

  if (opts.railLeg) {
    if (!opts.tappedIn) {
      const entries = features.filter((f) => f.kind === 'entry');
      if (entries.length > 0) return matchLine(entries)!.id;
      const tickets = features.filter((f) => f.kind === 'ticket');
      if (tickets.length > 0) return matchLine(tickets)!.id;
    } else if (opts.preferExit) {
      const exits = features.filter((f) => f.kind === 'exit');
      if (exits.length > 0) return matchLine(exits)!.id;
    } else {
      const plats = features.filter((f) => f.kind === 'platform' || f.kind === 'stop');
      if (plats.length > 0) return matchLine(plats)!.id;
      const exits = features.filter((f) => f.kind === 'exit');
      if (exits.length > 0) return matchLine(exits)!.id;
    }
  } else {
    const stops = features.filter((f) => f.kind === 'stop' || f.kind === 'platform');
    if (stops.length > 0) return matchLine(stops)!.id;
  }

  return features[0].id;
}

export function buildChevronStrip(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  y: number,
  color: number,
  phaseStart = 0,
  spacing = 1.65,
  maxCount = 7,
  scale = 1,
): ChevronSpec[] {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.75) return [];
  const yaw = Math.atan2(dx, dz);
  const ux = dx / dist;
  const uz = dz / dist;
  const margin = Math.min(0.65, dist * 0.16);
  const usable = Math.max(0.2, dist - margin * 2);
  const count = Math.max(1, Math.min(maxCount, Math.floor(usable / spacing) + 1));
  const out: ChevronSpec[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const d = margin + usable * t;
    out.push({
      x: fromX + ux * d,
      y,
      z: fromZ + uz * d,
      yaw,
      color,
      phase: phaseStart + i * 0.18,
      scale,
    });
  }
  return out;
}

export function computeStationInteriorIndicators(
  a: StationFlowAnchors,
  playerFootY: number,
): InteriorIndicatorsResult {
  const chevrons: ChevronSpec[] = [];
  const levelArrows: LevelArrowSpec[] = [];
  const onUpperFloor = a.isElevated && playerFootY - a.groundY > 2.4;
  const floorChevY = a.groundY + 0.175;
  const upperChevY = a.platformTopY + 0.045;

  const pushLevelArrowPair = (
    pos: { x: number; z: number },
    y: number,
    dir: 'up' | 'down',
    color: number,
    targetYawRef?: { x: number; z: number },
    scale = 1,
  ) => {
    const yaw = targetYawRef
      ? Math.atan2(targetYawRef.x - pos.x, targetYawRef.z - pos.z)
      : 0;
    levelArrows.push({
      x: pos.x,
      y,
      z: pos.z,
      yaw,
      dir,
      color,
      phase: dir === 'up' ? 0 : 0.35,
      scale,
    });
  };

  if (!a.tappedIn) {
    // Player still needs to Tap-In at the Entry Gate
    if (onUpperFloor) {
      // Standing upstairs without Tap-In: show unambiguous DOWN arrows back to ground Entry Gate
      if (a.stairTop) {
        levelArrows.push(...buildDownArrowsAt(a.stairTop, a.platformTopY + 1.55, COLOR_WARN, a.stairFoot));
        chevrons.push(
          ...buildChevronStrip(a.platform.x, a.platform.z, a.stairTop.x, a.stairTop.z, upperChevY, COLOR_WARN, 0, 2.2, 6),
        );
      }
      if (a.escTop) {
        pushLevelArrowPair(a.escTop, a.platformTopY + 1.55, 'down', COLOR_WARN, a.escFoot);
      }
      if (a.liftPad) {
        pushLevelArrowPair(a.liftPad, a.platformTopY + 1.65, 'down', COLOR_WARN, a.platform);
      }
      return { chevrons, levelArrows };
    }

    // Ground level unpaid: guide cleanly through Entry Gate (and Ticket Machine if low balance)
    const fromPt = a.entryDoor ?? { x: a.gateIn.x, z: a.gateIn.z + 3.2 };
    chevrons.push(
      ...buildChevronStrip(fromPt.x, fromPt.z, a.gateIn.x, a.gateIn.z, floorChevY, COLOR_ENTRY, 0, 1.45, 5),
    );
    if (a.lowBalance && a.ticket) {
      chevrons.push(
        ...buildChevronStrip(fromPt.x, fromPt.z, a.ticket.x, a.ticket.z, floorChevY + 0.004, COLOR_TICKET, 0.1, 1.35, 3, 0.85),
      );
    }

    // Forward hint beyond gate toward concourse / vertical access
    if (a.isElevated) {
      const firstVert = a.stairFoot ?? a.liftPad;
      if (firstVert) {
        chevrons.push(
          ...buildChevronStrip(a.gateIn.x, a.gateIn.z, firstVert.x, firstVert.z, floorChevY, COLOR_ENTRY, 0.45, 1.75, 4, 0.88),
        );
      }
      if (a.stairFoot) pushLevelArrowPair(a.stairFoot, a.groundY + 1.7, 'up', COLOR_ENTRY, a.gateIn);
      if (a.escFoot) pushLevelArrowPair(a.escFoot, a.groundY + 1.7, 'up', COLOR_VERTICAL, a.gateIn);
      if (a.liftPad) pushLevelArrowPair(a.liftPad, a.groundY + 1.85, 'up', COLOR_VERTICAL, a.gateIn, 0.92);
    } else if (a.concourseMid) {
      chevrons.push(
        ...buildChevronStrip(a.gateIn.x, a.gateIn.z, a.concourseMid.x, a.concourseMid.z, floorChevY, COLOR_ENTRY, 0.4, 1.5, 3, 0.88),
      );
    }
    return { chevrons, levelArrows };
  }

  // Player IS Tapped-In
  if (a.preferExit && !a.hasActiveBoardHere) {
    // Exiting station: guide cleanly from upper/platform down & out through the Exit Gate (never back into Entry Gate)
    if (onUpperFloor) {
      if (a.stairTop) {
        chevrons.push(
          ...buildChevronStrip(a.platform.x, a.platform.z, a.stairTop.x, a.stairTop.z, upperChevY, COLOR_EXIT, 0, 2.0, 6),
        );
        pushLevelArrowPair(a.stairTop, a.platformTopY + 1.65, 'down', COLOR_EXIT, a.platform);
      }
      if (a.escTop) {
        pushLevelArrowPair(a.escTop, a.platformTopY + 1.65, 'down', COLOR_EXIT, a.platform);
      }
      if (a.liftPad) {
        chevrons.push(
          ...buildChevronStrip(a.platform.x, a.platform.z, a.liftPad.x, a.liftPad.z, upperChevY, COLOR_EXIT, 0.15, 1.8, 4, 0.9),
        );
        pushLevelArrowPair(a.liftPad, a.platformTopY + 1.8, 'down', COLOR_EXIT, a.platform, 0.92);
      }
      return { chevrons, levelArrows };
    }

    const fromGround = a.isElevated
      ? (a.stairFoot ?? a.concourseMid ?? a.platform)
      : (a.concourseMid ?? a.platform);
    chevrons.push(
      ...buildChevronStrip(fromGround.x, fromGround.z, a.gateOut.x, a.gateOut.z, floorChevY, COLOR_EXIT, 0, 1.6, 5),
    );
    if (a.exitDoor) {
      chevrons.push(
        ...buildChevronStrip(a.gateOut.x, a.gateOut.z, a.exitDoor.x, a.exitDoor.z, floorChevY, COLOR_EXIT, 0.5, 1.35, 4),
      );
    }
    return { chevrons, levelArrows };
  }

  // Boarding / riding flow (tapped in, heading to platform)
  if (a.isElevated) {
    if (onUpperFloor) {
      const fromTop = a.stairTop ?? a.liftPad ?? a.platform;
      chevrons.push(
        ...buildChevronStrip(fromTop.x, fromTop.z, a.platform.x, a.platform.z, upperChevY, a.lineColorHex, 0, 2.0, 6),
      );
      if (a.stairTop) pushLevelArrowPair(a.stairTop, a.platformTopY + 1.65, 'down', COLOR_EXIT, a.platform, 0.88);
      if (a.liftPad) pushLevelArrowPair(a.liftPad, a.platformTopY + 1.8, 'down', COLOR_EXIT, a.platform, 0.85);
    } else {
      const concOrigin = a.concourseMid ?? a.gateIn;
      if (a.stairFoot) {
        chevrons.push(
          ...buildChevronStrip(concOrigin.x, concOrigin.z, a.stairFoot.x, a.stairFoot.z, floorChevY, COLOR_VERTICAL, 0, 1.65, 5),
        );
        pushLevelArrowPair(a.stairFoot, a.groundY + 1.75, 'up', COLOR_VERTICAL, concOrigin);
      }
      if (a.escFoot) {
        chevrons.push(
          ...buildChevronStrip(concOrigin.x, concOrigin.z, a.escFoot.x, a.escFoot.z, floorChevY, COLOR_VERTICAL, 0.15, 1.65, 4, 0.9),
        );
        pushLevelArrowPair(a.escFoot, a.groundY + 1.75, 'up', COLOR_VERTICAL, concOrigin);
      }
      if (a.liftPad) {
        chevrons.push(
          ...buildChevronStrip(concOrigin.x, concOrigin.z, a.liftPad.x, a.liftPad.z, floorChevY, a.lineColorHex, 0.25, 1.65, 4, 0.88),
        );
        pushLevelArrowPair(a.liftPad, a.groundY + 1.9, 'up', a.lineColorHex, concOrigin, 0.95);
      }
      // Subtle exit lane hint from Exit Gate to Exit Door so players see one-way Exit clearly
      if (a.exitDoor) {
        chevrons.push(
          ...buildChevronStrip(a.gateOut.x, a.gateOut.z, a.exitDoor.x, a.exitDoor.z, floorChevY, COLOR_EXIT, 0.4, 1.45, 3, 0.8),
        );
      }
    }
  } else {
    // At-grade rail station
    const concStart = a.concourseMid ?? a.gateIn;
    chevrons.push(
      ...buildChevronStrip(a.gateIn.x, a.gateIn.z, concStart.x, concStart.z, floorChevY, a.lineColorHex, 0, 1.5, 4),
    );
    chevrons.push(
      ...buildChevronStrip(concStart.x, concStart.z, a.platform.x, a.platform.z, floorChevY, a.lineColorHex, 0.4, 1.65, 5),
    );
    if (a.jpoFoot) {
      pushLevelArrowPair(a.jpoFoot, a.groundY + 1.75, 'up', COLOR_VERTICAL, concStart, 0.92);
    }
    if (a.exitDoor) {
      chevrons.push(
        ...buildChevronStrip(a.gateOut.x, a.gateOut.z, a.exitDoor.x, a.exitDoor.z, floorChevY, COLOR_EXIT, 0.3, 1.45, 3, 0.8),
      );
    }
  }

  return { chevrons, levelArrows };
}

function buildDownArrowsAt(
  pos: { x: number; z: number },
  y: number,
  color: number,
  ref?: { x: number; z: number },
): LevelArrowSpec[] {
  return [
    {
      x: pos.x,
      y,
      z: pos.z,
      yaw: ref ? Math.atan2(ref.x - pos.x, ref.z - pos.z) : 0,
      dir: 'down',
      color,
      phase: 0.2,
      scale: 1,
    },
  ];
}
