// ---------- shared character rig ----------
//
// All figures (player hero and the instanced NPC crowd) share these proportions so a pose
// solved once on the hero rig is biomechanically meaningful for every character.  Units are
// metres.  Characters face +Z, so +X is their left side when viewed from behind.
//
// Conventions used by `Pose`:
//   • limb root angles (`legL/R`, `armL/R`) are `rotation.x` values: positive swings the limb
//     backwards and negative swings it forwards (right-handed X rotation).
//   • knee / elbow values are flexion, positive = folds backwards/forwards naturally.
//   • `footL/R` is the DESIRED world-space toe pitch (positive = toes down).  The engine
//     subtracts the accumulated parent X rotations when writing the ankle transform.

export const RIG = {
  hipHeight: 0.92,
  hipX: 0.105,
  thigh: 0.43,
  shin: 0.39,
  ankleHeight: 0.1,
  upperArm: 0.27,
  forearm: 0.27,
  armX: 0.232,
  armY: 1.405,
  /** rest arm chain reaches about 0.54 m from the shoulder to the middle of the hand */
  armReach: 0.545,
  bones: {
    pelvis: 0.92,
    waist: 1.1,
    chest: 1.27,
    neck: 1.46,
    head: 1.59,
    shoulder: 1.405,
    hip: 0.92,
    knee: 0.49,
    ankle: 0.1,
    elbow: 1.135,
    wrist: 0.865,
  },
  standing: {
    hipsY: 0.915,
  },
} as const;

export const TAU = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export function dampAngle(cur: number, target: number, lambda: number, dt: number): number {
  return cur + wrapAngle(target - cur) * (1 - Math.exp(-lambda * dt));
}

/** smoothstep between edges, clamped */
export function smooth01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

// ---------- 2-bone IK ----------

export interface Solved2Bone {
  /** forward swing angle from straight-down (radians): + = swung towards +Z */
  root: number;
  /** flexion of the child joint: always non-negative (knee folds back / elbow folds forward) */
  bend: number;
  /** true when the target had to be clamped to the chain's reachable range */
  clamped: boolean;
}

interface Solve2BoneOptions {
  /** minimum flexion allowed (radians), e.g. so a resting knee never locks */
  minBend?: number;
  /** when the target is too close, keep this flexion instead of collapsing the chain */
  keep?: number;
  /** arms fold the other way from knees: the elbow drops behind the shoulder→hand line */
  flip?: boolean;
}

/**
 * Sagittal-plane two-bone solver for chains authored along -Y.
 * `dy` and `dz` are the target offset from the root joint: `dy` is negative below the joint and
 * `dz` is positive forwards.  The middle joint is placed on the natural (forward for a leg,
 * downward/back for an arm) side of the root-target line.
 */
export function solve2Bone(
  dy: number,
  dz: number,
  upper: number,
  lower: number,
  opts: Solve2BoneOptions = {},
): Solved2Bone {
  let d = Math.hypot(dz, dy);
  const maxReach = (upper + lower) * 0.998 - 0.001;
  const minReach = Math.abs(upper - lower) + 0.02;
  let clamped = false;
  if (d > maxReach) {
    d = maxReach;
    clamped = true;
  } else if (d < minReach) {
    d = minReach;
    clamped = true;
  }
  const base = Math.atan2(dz, -dy); // direction of the target from straight-down, + = forward
  const cosA = clamp((upper * upper + d * d - lower * lower) / Math.max(1e-6, 2 * upper * d), -1, 1);
  const cosB = clamp((upper * upper + lower * lower - d * d) / Math.max(1e-6, 2 * upper * lower), -1, 1);
  const alpha = Math.acos(cosA);
  let bend = Math.PI - Math.acos(cosB);
  if (bend < (opts.minBend ?? 0)) bend = opts.keep ?? opts.minBend ?? 0;
  // Knees bend with the middle joint ahead (+Z) of the root→target line; elbows fold the other
  // way so they hang down/behind a hand reaching forward.
  return { root: opts.flip ? base - alpha : base + alpha, bend, clamped };
}

/** Arm IK for a target relative to the shoulder in torso-local space (hand target). */
export function solveArmTarget(
  dx: number,
  dy: number,
  dz: number,
  opts: Solve2BoneOptions = {},
): Solved2Bone & { roll: number } {
  const d = Math.hypot(dx, dy, dz) || 1e-5;
  const planar = Math.hypot(dy, dz) || 1e-5;
  const roll = Math.asin(clamp(dx / d, -1, 1));
  // Undo the lateral roll so the planar solve uses the true chain length.
  const scale = d / planar;
  const s = solve2Bone(dy * scale, dz * scale, RIG.upperArm, RIG.forearm, { ...opts, flip: true });
  return { ...s, roll };
}

// ---------- pose ----------

export interface Pose {
  /** pelvis height above the character's foot plane (world Y) */
  hipsY: number;
  /** pelvis forward/back offset from the character root (bike saddle / seat placement) */
  hipsZ: number;
  pelvisPitch: number;
  pelvisRoll: number;
  pelvisYaw: number;
  waistPitch: number;
  waistRoll: number;
  waistYaw: number;
  chestPitch: number;
  chestRoll: number;
  chestYaw: number;
  neckPitch: number;
  neckRoll: number;
  neckYaw: number;
  headPitch: number;
  headRoll: number;
  headYaw: number;
  /** hip rotation.x (positive = leg back, negative = leg forward) */
  legL: number;
  legR: number;
  kneeL: number;
  kneeR: number;
  /** desired toe pitch in character space (positive = toes down) */
  footL: number;
  footR: number;
  /** shoulder rotation.x (positive = arm back, negative = arm forward) */
  armL: number;
  armR: number;
  /** shoulder rotation.z (positive swings a hanging arm towards +X) */
  armRollL: number;
  armRollR: number;
  armYawL: number;
  armYawR: number;
  /** forearm rotation.x (flexion is negative) */
  elbowL: number;
  elbowR: number;
  handL: number;
  handR: number;
}

const POSE_KEYS: (keyof Pose)[] = [
  'hipsY',
  'hipsZ',
  'pelvisPitch',
  'pelvisRoll',
  'pelvisYaw',
  'waistPitch',
  'waistRoll',
  'waistYaw',
  'chestPitch',
  'chestRoll',
  'chestYaw',
  'neckPitch',
  'neckRoll',
  'neckYaw',
  'headPitch',
  'headRoll',
  'headYaw',
  'legL',
  'legR',
  'kneeL',
  'kneeR',
  'footL',
  'footR',
  'armL',
  'armR',
  'armRollL',
  'armRollR',
  'armYawL',
  'armYawR',
  'elbowL',
  'elbowR',
  'handL',
  'handR',
];

export function makePose(): Pose {
  return {
    hipsY: RIG.standing.hipsY,
    hipsZ: 0,
    pelvisPitch: 0,
    pelvisRoll: 0,
    pelvisYaw: 0,
    waistPitch: 0,
    waistRoll: 0,
    waistYaw: 0,
    chestPitch: 0,
    chestRoll: 0,
    chestYaw: 0,
    neckPitch: 0,
    neckRoll: 0,
    neckYaw: 0,
    headPitch: 0,
    headRoll: 0,
    headYaw: 0,
    legL: 0,
    legR: 0,
    kneeL: 0.04,
    kneeR: 0.04,
    footL: 0,
    footR: 0,
    armL: 0.04,
    armR: 0.04,
    armRollL: -0.09,
    armRollR: 0.09,
    armYawL: 0,
    armYawR: 0,
    elbowL: -0.24,
    elbowR: -0.24,
    handL: 0.08,
    handR: 0.08,
  };
}

export function copyPose(out: Pose, a: Pose): void {
  for (const k of POSE_KEYS) out[k] = a[k];
}

export function blendPose(a: Pose, b: Pose, t: number, out: Pose = makePose()): Pose {
  for (const k of POSE_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

export function dampPose(cur: Pose, target: Pose, lambda: number, dt: number, out: Pose = cur): Pose {
  const t = 1 - Math.exp(-lambda * dt);
  for (const k of POSE_KEYS) out[k] = cur[k] + (target[k] - cur[k]) * t;
  return out;
}

export function addPose(base: Pose, add: Pose, w = 1, out: Pose = base): Pose {
  for (const k of POSE_KEYS) out[k] = base[k] + add[k] * w;
  return out;
}

// ---------- procedural gait ----------

export interface GaitParams {
  /** stride cycle phase (radians); 0 = left heel strike */
  phase: number;
  /** 0 = walk, 1 = sprint */
  effort: number;
  /** forward ground speed (m/s) */
  speed: number;
  /** +1 = forwards, -1 = backwards */
  dir?: number;
  /** hero only: pick walk / jog / run from the ground speed so planted feet don't skate */
  matchSpeed?: boolean;
}

const GAIT = {
  walk: {
    stanceFrac: 0.62,
    hipsY: 0.892,
    bounce: 0.018,
    stride: 0.52,
    footLift: 0.1,
    lean: 0.06,
    sideSway: 0.018,
    pelvisYaw: 0.07,
    chestYaw: 0.12,
    armSwing: 0.42,
    elbow: 0.42,
    armAbduct: 0.09,
  },
  run: {
    stanceFrac: 0.37,
    hipsY: 0.862,
    bounce: 0.028,
    stride: 0.68,
    footLift: 0.3,
    lean: 0.24,
    sideSway: 0.012,
    pelvisYaw: 0.13,
    chestYaw: 0.2,
    armSwing: 0.82,
    elbow: 1.25,
    armAbduct: 0.12,
  },
};

/**
 * Speed-matched gaits. A planted foot travels `stride` in `stanceFrac` of a cycle, so one cycle
 * must cover `stride / stanceFrac` metres of ground.
 */
function speedGait(speed: number) {
  const jog = smooth01((speed - 1.8) / 1.6);
  const run = smooth01((speed - 4) / 1.4);
  const pick = (w: number, j: number, r: number) => mix(mix(w, j, jog), r, run);
  return {
    stanceFrac: pick(0.6, 0.27, 0.23),
    hipsY: pick(0.885, 0.85, 0.84),
    bounce: pick(0.02, 0.035, 0.04),
    stride: pick(0.6, 0.62, 0.7),
    footLift: pick(0.09, 0.2, 0.32),
    lean: pick(0.05, 0.12, 0.22),
    sideSway: pick(0.018, 0.012, 0.01),
    pelvisYaw: pick(0.07, 0.1, 0.13),
    chestYaw: pick(0.1, 0.13, 0.18),
    armSwing: pick(0.38, 0.55, 0.8),
    elbow: pick(0.3, 1.15, 1.35),
    armAbduct: 0.09,
  };
}

/** Ground covered by one full stride cycle of the speed-matched gait. */
export function strideCycleLength(speed: number): number {
  const g = speedGait(speed);
  return g.stride / g.stanceFrac;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface FootStep {
  z: number;
  lift: number;
  pitch: number;
}

/**
 * Foot trajectory for one leg.  The stance foot sweeps back at constant ground speed while it
 * is planted; the swing foot arcs forward with the toe lifting clear of the ground.
 */
function strideFoot(cycle: number, stanceFrac: number, frontFrac: number, strideLen: number, lift: number): FootStep {
  const c = ((cycle % 1) + 1) % 1;
  const frontZ = strideLen * frontFrac;
  const backZ = -strideLen * (1 - frontFrac);
  if (c < stanceFrac) {
    const t = c / stanceFrac;
    const z = mix(frontZ, backZ, t);
    const heel = Math.max(0, 1 - t * 4.5);
    const toe = Math.max(0, (t - 0.74) / 0.26);
    // heel strike rolls toe-up, push-off rolls onto the toes (and lifts the ankle a touch)
    return { z, lift: toe * 0.075, pitch: -heel * 0.24 + toe * 0.5 };
  }
  const t = (c - stanceFrac) / (1 - stanceFrac);
  const s = smooth01(t);
  const z = mix(backZ, frontZ, s);
  const arc = Math.sin(t * Math.PI);
  const liftArc = lift * Math.pow(Math.max(0, arc), 0.85);
  // roll off the toes, dorsiflex through mid-swing, then flatten for the next contact
  const pitch = 0.45 * Math.pow(1 - t, 2.4) - 0.26 * Math.sin(t * Math.PI);
  return { z, lift: liftArc, pitch };
}

export function buildStridePose(g: GaitParams, out: Pose = makePose()): Pose {
  const e = clamp(g.effort, 0, 1);
  const dir = g.dir ?? 1;
  const P = g.matchSpeed ? speedGait(g.speed) : {
    stanceFrac: mix(GAIT.walk.stanceFrac, GAIT.run.stanceFrac, e),
    hipsY: mix(GAIT.walk.hipsY, GAIT.run.hipsY, e),
    bounce: mix(GAIT.walk.bounce, GAIT.run.bounce, e),
    stride: mix(GAIT.walk.stride, GAIT.run.stride, e),
    footLift: mix(GAIT.walk.footLift, GAIT.run.footLift, e),
    lean: mix(GAIT.walk.lean, GAIT.run.lean, e),
    sideSway: mix(GAIT.walk.sideSway, GAIT.run.sideSway, e),
    pelvisYaw: mix(GAIT.walk.pelvisYaw, GAIT.run.pelvisYaw, e),
    chestYaw: mix(GAIT.walk.chestYaw, GAIT.run.chestYaw, e),
    armSwing: mix(GAIT.walk.armSwing, GAIT.run.armSwing, e),
    elbow: mix(GAIT.walk.elbow, GAIT.run.elbow, e),
    armAbduct: mix(GAIT.walk.armAbduct, GAIT.run.armAbduct, e),
  };
  const speedScale = clamp(g.speed / (e > 0.5 ? 6.0 : 3.8), 0.7, 1.12);
  const strideLen = g.matchSpeed ? P.stride : P.stride * speedScale;
  const frontFrac = mix(0.5, 0.37, e);
  const cycle = g.phase / TAU;

  const l = strideFoot(cycle, P.stanceFrac, frontFrac, strideLen, P.footLift);
  const r = strideFoot(cycle + 0.5, P.stanceFrac, frontFrac, strideLen, P.footLift);

  const sin1 = Math.sin(cycle * TAU);
  const cos1 = Math.cos(cycle * TAU);
  // directional phase for backwards walking mirrors the sagittal motion
  const lz = l.z * dir;
  const rz = r.z * dir;

  // Body rises over the stance leg and dips during double support (walk) or just after landing (run)
  const bob = -Math.cos(cycle * TAU * 2) * P.bounce * (0.55 + 0.45 * e);
  const flight =
    e > 0.01
      ? Math.max(0, Math.sin((cycle - P.stanceFrac) * TAU)) * 0.014 * e +
        Math.max(0, Math.sin((cycle + 0.5 - P.stanceFrac) * TAU)) * 0.014 * e
      : 0;
  out.hipsY = P.hipsY + bob + flight;
  out.hipsZ = 0;

  // pelvis and torso counter-rotate; the swing leg drives a tiny lateral weight shift
  const sway = sin1 * P.sideSway * (0.45 + 0.55 * e) * dir;
  const pelvisRoll = sin1 * 0.05 * (1 - e * 0.45) * dir;
  const pelvisYaw = -sin1 * P.pelvisYaw * dir;
  const torsoLean = P.lean * (dir >= 0 ? 1 : 0.55);
  out.pelvisPitch = torsoLean * 0.26;
  out.pelvisRoll = pelvisRoll;
  out.pelvisYaw = pelvisYaw;
  out.waistPitch = torsoLean * 0.28 + Math.max(0, -cos1) * 0.012 * e;
  out.waistRoll = -pelvisRoll * 0.3;
  out.waistYaw = -pelvisYaw * 0.35;
  out.chestPitch = torsoLean * 0.46;
  out.chestRoll = -pelvisRoll * 0.62 + sway * 0.22;
  out.chestYaw = sin1 * P.chestYaw * dir;
  const torsoPitchSum = out.pelvisPitch + out.waistPitch + out.chestPitch;
  const totalYaw = out.pelvisYaw + out.waistYaw + out.chestYaw;
  out.neckPitch = -torsoPitchSum * 0.3;
  out.neckRoll = -pelvisRoll * 0.2;
  out.neckYaw = -totalYaw * 0.45;
  out.headPitch = -torsoPitchSum * 0.5 + Math.abs(cos1) * 0.02 * e;
  out.headRoll = pelvisRoll * 0.28;
  out.headYaw = -totalYaw * 0.55;

  // legs: solve each foot to its stride target, then counter-rotate the ankle so the sole rolls
  // through heel strike / toe-off instead of staying welded to the shin
  const solveLeg = (foot: FootStep, z: number) => {
    const ankleY = RIG.ankleHeight + foot.lift;
    const s = solve2Bone(ankleY - out.hipsY, z, RIG.thigh, RIG.shin, { minBend: 0.02 });
    const legRx = -s.root;
    const footRx = foot.pitch * (dir >= 0 ? 1 : -1);
    return { legRx, knee: s.bend, footRx };
  };
  const sl = solveLeg(l, lz);
  const sr = solveLeg(r, rz);
  out.legL = sl.legRx;
  out.kneeL = sl.knee;
  out.footL = sl.footRx;
  out.legR = sr.legRx;
  out.kneeR = sr.knee;
  out.footR = sr.footRx;

  // arms: left arm swings opposite the left leg (right arm forward at left heel strike).
  // The swing target is posed in torso space so the shoulder is rotated so the hand ends up in
  // front of / behind the hip in character space regardless of the torso lean.
  const armCos = cos1 * dir;
  const swingL = armCos * P.armSwing;
  const swingR = -armCos * P.armSwing;
  const solveSwingArm = (swing: number, side: number) => {
    const reach = 0.93; // relaxed elbow leaves the hand a little short of full reach
    const targetZ = Math.sin(swing) * reach + Math.sin(torsoPitchSum) * 0.2;
    const targetY = -Math.cos(swing) * reach + 0.02;
    const lateral = side * 0.055 + swing * 0.02;
    const bend = P.elbow + Math.max(0, swing) * (0.5 + 0.12 * e);
    const s = solveArmTarget(lateral, targetY, targetZ, { minBend: bend, keep: bend });
    return { root: s.root, bend: s.bend, roll: s.roll, bendHint: bend };
  };
  const al = solveSwingArm(swingL, -1);
  const ar = solveSwingArm(swingR, 1);
  out.armL = -al.root;
  out.armR = -ar.root;
  out.elbowL = -Math.max(al.bend, al.bendHint);
  out.elbowR = -Math.max(ar.bend, ar.bendHint);
  out.armRollL = al.roll;
  out.armRollR = ar.roll;
  out.armYawL = -totalYaw * 0.3 + sin1 * 0.04 * dir;
  out.armYawR = -totalYaw * 0.3 - sin1 * 0.04 * dir;
  out.handL = 0.08 + e * 0.08;
  out.handR = 0.08 + e * 0.08;
  return out;
}

// ---------- idle / standing ----------

export interface StandOptions {
  time: number;
  /** 0..1 how lively the idle is (0 = still, 1 = full breathing and shifting) */
  lively?: number;
  lookYaw?: number;
  lookPitch?: number;
  weightShift?: number;
  /** 0..1 knee softening, e.g. while catching breath after a sprint */
  breath?: number;
}

/** Relaxed idle: planted feet, soft knees, breathing and a little weight shift. */
export function buildStandPose(opts: StandOptions, out: Pose = makePose()): Pose {
  const lively = opts.lively ?? 1;
  const t = opts.time;
  const breathe = Math.sin(t * 1.85) * lively + (opts.breath ?? 0) * Math.sin(t * 4.2) * 0.6;
  const sway = Math.sin(t * 0.52) * lively;
  const shift = opts.weightShift ?? 1;

  out.hipsY = RIG.standing.hipsY - 0.004 + breathe * 0.0035 - Math.abs(sway) * 0.005 * shift;
  out.hipsZ = 0;
  out.pelvisPitch = 0.025 + breathe * 0.004;
  out.pelvisRoll = sway * 0.024 * shift;
  out.pelvisYaw = sway * 0.03 * shift;
  out.waistPitch = 0.02 + breathe * 0.012;
  out.waistRoll = -sway * 0.012 * shift;
  out.waistYaw = Math.sin(t * 0.33) * 0.025 * lively;
  out.chestPitch = 0.02 + breathe * 0.016;
  out.chestRoll = sway * 0.008 * shift;
  out.chestYaw = Math.sin(t * 0.27 + 0.7) * 0.02 * lively;
  out.neckPitch = -breathe * 0.008;
  out.neckRoll = 0;
  out.neckYaw = (opts.lookYaw ?? 0) * 0.35;
  out.headPitch = (opts.lookPitch ?? 0) + Math.sin(t * 1.15) * 0.018 * lively - 0.015;
  out.headRoll = Math.sin(t * 0.42) * 0.018 * lively;
  out.headYaw = (opts.lookYaw ?? 0) * 0.65 + Math.sin(t * 0.6) * 0.05 * lively;

  // feet stay planted while the pelvis shifts over them
  const swayShift = sway * 0.016 * shift;
  const lz = -0.012;
  const rz = 0.018;
  const sl = solve2Bone(RIG.ankleHeight - out.hipsY, lz - swayShift, RIG.thigh, RIG.shin, { minBend: 0.03 });
  const sr = solve2Bone(RIG.ankleHeight - out.hipsY, rz - swayShift, RIG.thigh, RIG.shin, { minBend: 0.03 });
  out.legL = -sl.root;
  out.kneeL = sl.bend;
  out.footL = 0;
  out.legR = -sr.root;
  out.kneeR = sr.bend;
  out.footR = 0;

  // arms hang by the hips with softly bent elbows and a breath of movement
  const armBend = 0.24 + breathe * 0.025;
  const armY = -(RIG.upperArm * 0.97 + RIG.forearm * Math.cos(armBend) * 0.985);
  const al = solveArmTarget(-0.035 - sway * 0.008, armY, 0.04, { minBend: 0.08, keep: armBend });
  const ar = solveArmTarget(0.035 - sway * 0.008, armY, 0.04, { minBend: 0.08, keep: armBend });
  out.armL = -al.root + breathe * 0.01;
  out.armR = -ar.root + breathe * 0.01;
  out.elbowL = -Math.max(armBend, al.bend);
  out.elbowR = -Math.max(armBend, ar.bend);
  out.armRollL = al.roll;
  out.armRollR = ar.roll;
  out.armYawL = 0;
  out.armYawR = 0;
  out.handL = 0.08;
  out.handR = 0.08;
  return out;
}

// ---------- jump / landing ----------

export interface JumpParams {
  /** vertical velocity in m/s (+ up) */
  vy: number;
  /** remaining landing-compression timer in seconds (0 = airborne or standing) */
  landT: number;
  /** total duration of the landing timer used to normalise `landT` */
  landDuration?: number;
  /** reference take-off speed used to normalise `vy` */
  jumpV?: number;
}

/** Airborne tuck and landing compression.  Planted feet on landing are solved with real IK. */
export function buildJumpPose(p: JumpParams, out: Pose = makePose()): Pose {
  const jumpV = p.jumpV ?? 6.2;
  out.hipsZ = 0;
  if (p.landT > 0) {
    const dur = p.landDuration ?? 0.26;
    const k = smooth01(clamp(p.landT / dur, 0, 1));
    // squash into the hips, let the knees absorb it, keep the feet planted
    const pelvisPitch = 0.1 * k;
    out.hipsY = mix(RIG.standing.hipsY, 0.79, k);
    out.pelvisPitch = pelvisPitch;
    out.pelvisRoll = 0;
    out.pelvisYaw = 0;
    out.waistPitch = 0.12 * k;
    out.waistRoll = 0;
    out.waistYaw = 0;
    out.chestPitch = 0.2 * k;
    out.chestRoll = 0;
    out.chestYaw = 0;
    out.neckPitch = -0.1 * k;
    out.neckRoll = 0;
    out.neckYaw = 0;
    out.headPitch = -0.2 * k;
    out.headRoll = 0;
    out.headYaw = 0;
    const sl = solve2Bone(RIG.ankleHeight - out.hipsY, 0.02, RIG.thigh, RIG.shin, { minBend: 0.04 });
    const sr = solve2Bone(RIG.ankleHeight - out.hipsY, -0.015, RIG.thigh, RIG.shin, { minBend: 0.04 });
    out.legL = -sl.root;
    out.kneeL = sl.bend;
    out.footL = 0;
    out.legR = -sr.root;
    out.kneeR = sr.bend;
    out.footR = 0;
    // arms float out and slightly forward to catch balance
    out.armL = -0.25 - 0.35 * k;
    out.armR = -0.2 - 0.3 * k;
    out.armRollL = -0.3 - 0.45 * k;
    out.armRollR = 0.3 + 0.45 * k;
    out.armYawL = 0;
    out.armYawR = 0;
    out.elbowL = -0.35 - 0.2 * k;
    out.elbowR = -0.35 - 0.2 * k;
    out.handL = 0.05;
    out.handR = 0.05;
    return out;
  }

  // airborne: climbing tucks one knee, descending opens the legs to meet the ground
  const up = clamp(p.vy / jumpV, -1, 1);
  const climb = smooth01((up + 1) * 0.5);
  out.hipsY = 0.9;
  out.pelvisPitch = 0.06 + 0.06 * climb;
  out.pelvisRoll = 0;
  out.pelvisYaw = 0;
  out.waistPitch = 0.05 + 0.06 * climb;
  out.waistRoll = 0;
  out.waistYaw = 0;
  out.chestPitch = 0.08 + 0.08 * climb;
  out.chestRoll = 0;
  out.chestYaw = 0;
  out.neckPitch = -0.06 * climb;
  out.neckRoll = 0;
  out.neckYaw = 0;
  out.headPitch = -0.08 * climb;
  out.headRoll = 0;
  out.headYaw = 0;
  // leading leg tucks high, trailing leg trails behind
  out.legL = -0.32 - 0.22 * climb;
  out.kneeL = 0.6 + 0.55 * climb;
  out.footL = 0.28 - 0.12 * climb;
  out.legR = 0.18 + 0.2 * climb - 0.25 * (1 - climb);
  out.kneeR = 0.55 + 0.25 * climb - 0.15 * (1 - climb);
  out.footR = 0.18 + 0.08 * (1 - climb);
  // arms lift on take-off, spread wide and ready on descent
  out.armL = -1.05 - 0.28 * climb;
  out.armR = -0.85 - 0.2 * climb;
  out.armRollL = -0.3 - 0.25 * (1 - climb);
  out.armRollR = 0.3 + 0.25 * (1 - climb);
  out.armYawL = 0;
  out.armYawR = 0;
  out.elbowL = -0.45 - 0.25 * climb;
  out.elbowR = -0.55 - 0.2 * climb;
  out.handL = 0.05;
  out.handR = 0.05;
  return out;
}
