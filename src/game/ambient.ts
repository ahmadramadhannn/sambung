import { Euler, Mat4, Quat, Transform, Vec3, type Mesh } from 'ogl';
import { WORLD, getGroundY, resolveCircleObb, resolveCirclePoint, type WorldData } from './layout';
import { LINES, elevatedRailY, type VehicleSim } from './transit';
import { RIDE_FLOOR_Y, stopPeopleSpots } from './models';
import { lineInfraGrade, type InfraConfig, type PolicyState } from './simulation';
import { instancedMesh, lin3, makeInstanced, setLitMaterial, type Gfx, type InstancedData, type RawGeo } from './render';
import { buildCyclistParts, buildPedArm, buildPedHead, buildPedLeg, buildPedTorso, NPC_CYC_RIG } from './npc';
import { solve2Bone, solveArmTarget } from './rig';
import { SIGNAL_INTERSECTIONS, getSignalPhase } from './signals';
import { BIKE_LANE, VIEW } from './worldMeta';

export interface Ambient {
  update(dt: number, camX: number, camZ: number, infra?: InfraConfig, policies?: PolicyState, signalTime?: number): void;
  resolveCollisions(x: number, z: number, r: number): [number, number];
  nearbyPeople(x: number, z: number, maxDist?: number): { commuters: number; peds: number; intensity: number };
}

const JACKETS = [0xef6a3a, 0x2f80ed, 0x9b51e0, 0x27ae60, 0xe2b93b, 0xe5e7eb, 0xd9534f, 0x16a085, 0xf2994a, 0x5dade2];
const PANTS = [0x27324a, 0x3b4252, 0x4a4e69, 0x5c4033, 0x2d3748, 0x1e293b];
const HAIR_KINDS = [0, 1, 2, 3, 4, 5];
const HAIR_COLORS = [0x1f1f24, 0x3b2a20, 0x5a3b22, 0x111111, 0x6b4d32];
const FRAMES = [0x22c55e, 0x0ea5e9, 0xf59e0b, 0xef4444, 0x64748b, 0x14b8a6];

type RGB = [number, number, number];
const rgbOf = (hex: number): RGB => lin3(hex).slice(0, 3) as RGB;

const PED_INSET = 1.7;
// pull paths off the boulevard / MRT-corridor edges so walkers clear the street-tree rows at ±8.1
const TRUNK_INSET = 4.4;
const OUTER_PEDS = 3;
const INNER_PEDS = 1;
const CYCLISTS = 20;
const BIKE_FADE = 9;
// the lit shader discards fragments past VIEW.fadeEnd, so entities beyond a slightly smaller
// radius are already invisible and can be skipped entirely (CPU loop and GPU instance draw)
const RANGE = VIEW.fadeEnd - 4;
const inRange = (x: number, z: number, camX: number, camZ: number) => {
  const dx = x - camX;
  const dz = z - camZ;
  return dx * dx + dz * dz <= RANGE * RANGE;
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PedLoop {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  w: number;
  h: number;
  perim: number;
}

interface LoopPoint {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

function loopPoint(loop: PedLoop, s: number): LoopPoint {
  let t = ((s % loop.perim) + loop.perim) % loop.perim;
  if (t < loop.w) return { x: loop.x0 + t, z: loop.z0, dx: 1, dz: 0 };
  t -= loop.w;
  if (t < loop.h) return { x: loop.x1, z: loop.z0 + t, dx: 0, dz: 1 };
  t -= loop.h;
  if (t < loop.w) return { x: loop.x1 - t, z: loop.z1, dx: -1, dz: 0 };
  t -= loop.h;
  return { x: loop.x0, z: loop.z1 - t, dx: 0, dz: -1 };
}

interface Ped {
  loop: PedLoop;
  s: number;
  x: number;
  z: number;
  speed: number;
  dir: number;
  phase: number;
  yaw: number;
  y: number;
  hidden: boolean;
}

interface Cyclist {
  segIdx: number;
  x: number;
  z: number;
  dir: number;
  speed: number;
  phase: number;
  wheelAngle: number;
  hidden: boolean;
}

type CommuterState = 'wait' | 'board' | 'arrive' | 'alight' | 'inside' | 'gone';

interface Commuter {
  stopId: string;
  kind: 'waiter' | 'alighter';
  state: CommuterState;
  y: number;
  homeX: number;
  homeZ: number;
  homeYaw: number;
  exitX: number;
  exitZ: number;
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  speed: number;
  phase: number;
  timer: number;
  zeroed: boolean;
}

interface StopCrowd {
  waiters: number[];
  alighter: number;
  prevAt: boolean;
  doorX: number;
  doorZ: number;
  exitX: number;
  exitZ: number;
}

interface CrosswalkPed {
  ix: number;
  iz: number;
  axis: 'ew' | 'ns';
  ax: number;
  az: number;
  bx: number;
  bz: number;
  span: number;
  t: number;
  dir: 1 | -1;
  crossing: boolean;
  dwell: number;
  speed: number;
  phase: number;
  x: number;
  z: number;
  yaw: number;
  y: number;
  hidden: boolean;
}

export function buildAmbient(gfx: Gfx, scene: Transform, world: WorldData, sims: VehicleSim[] = []): Ambient {
  const gl = gfx.gl;
  const rng = mulberry32(20261216);
  const pickHex = (palette: number[]) => palette[Math.floor(rng() * palette.length) % palette.length];

  // ---------- pedestrians on block sidewalks ----------
  const makeLoop = (x0: number, z0: number, x1: number, z1: number): PedLoop => {
    const w = x1 - x0;
    const h = z1 - z0;
    return { x0, z0, x1, z1, w, h, perim: 2 * (w + h) };
  };

  const peds: Ped[] = [];
  const spawn = (loop: PedLoop, y: number, count: number) => {
    for (let k = 0; k < count; k++) {
      const s = rng() * loop.perim;
      const dir = rng() < 0.5 ? 1 : -1;
      const pt = loopPoint(loop, s);
      peds.push({
        loop,
        s,
        x: pt.x,
        z: pt.z,
        speed: 1.2 + rng() * 0.85,
        dir,
        phase: rng() * Math.PI * 2,
        yaw: Math.atan2(pt.dx * dir, pt.dz * dir),
        y,
        hidden: false,
      });
    }
  };
  for (const b of world.blocks) {
    let x0 = b.x0 + PED_INSET;
    let x1 = b.x1 - PED_INSET;
    let z0 = b.z0 + PED_INSET;
    let z1 = b.z1 - PED_INSET;
    if (b.c === 2) x1 = b.x1 - TRUNK_INSET;
    if (b.c === 3) x0 = b.x0 + TRUNK_INSET;
    if (b.r === 2) z1 = b.z1 - TRUNK_INSET;
    if (b.r === 3) z0 = b.z0 + TRUNK_INSET;
    spawn(makeLoop(x0, z0, x1, z1), WORLD.slabH, OUTER_PEDS);

    // the alley between the four lots of a built-up block stays clear of buildings
    if (b.kind === 'residential' || b.kind === 'commercial' || b.kind === 'downtown' || b.kind === 'market') {
      const cx = (b.x0 + b.x1) / 2;
      const cz = (b.z0 + b.z1) / 2;
      spawn(makeLoop(cx - 4.5, cz - 4.5, cx + 4.5, cz + 4.5), WORLD.innerH, INNER_PEDS);
    }
  }
  // park & plaza strollers walking inner park paths
  for (const b of world.blocks) {
    if (b.kind === 'park' || b.kind === 'alun') {
      const cx = (b.ix0 + b.ix1) / 2;
      const cz = (b.iz0 + b.iz1) / 2;
      spawn(makeLoop(cx - 12, cz - 12, cx + 12, cz + 12), WORLD.innerH, 3);
    }
  }
  // village pedestrians strolling along village lanes
  const villageWalks: [number, number, number, number, number][] = [
    [-65, -635, 65, -550, 5],
    [195, -640, 320, -555, 3],
    [-625, -455, -495, -378, 3],
    [-630, -130, -500, 130, 5],
    [-115, 625, 110, 710, 5],
    [680, -145, 765, 145, 4],
    [455, 632, 520, 702, 3],
  ];
  for (const [x0, z0, x1, z1, count] of villageWalks) {
    spawn(makeLoop(x0, z0, x1, z1), 0, count);
  }
  const NP = peds.length;

  // ---------- signal-synced crosswalk pedestrians ----------
  const crossWalkers: CrosswalkPed[] = [];
  for (let si = 0; si < SIGNAL_INTERSECTIONS.length; si++) {
    const sig = SIGNAL_INTERSECTIONS[si];
    const isVillageHub =
      sig.kind === 'urban' ||
      (Math.abs(sig.x) === 600 && Math.abs(sig.z) <= 600) ||
      (sig.x === 0 && Math.abs(sig.z) === 600) ||
      (sig.x === 660 && (sig.z === 0 || Math.abs(sig.z) === 600));
    if (!isVillageHub) continue;
    const crossOff = sig.kind === 'urban' ? 8.3 : 7.05;
    const spanHalf = sig.roadHalf + 1.5;
    const baseY = sig.kind === 'urban' ? WORLD.slabH : 0;

    if (sig.crossEw) {
      const side = (si % 2 === 0 ? 1 : -1) as -1 | 1;
      const cx = sig.x + side * crossOff;
      const az = sig.z - spanHalf;
      const bz = sig.z + spanHalf;
      const startAtB = rng() < 0.5;
      const dir: 1 | -1 = startAtB ? -1 : 1;
      const t = startAtB ? 1 : 0;
      const z = az + (bz - az) * t;
      crossWalkers.push({
        ix: sig.x,
        iz: sig.z,
        axis: 'ew',
        ax: cx,
        az,
        bx: cx,
        bz,
        span: bz - az,
        t,
        dir,
        crossing: false,
        dwell: rng() * 2.5,
        speed: 1.55 + rng() * 0.45,
        phase: rng() * Math.PI * 2,
        x: cx,
        z,
        yaw: dir > 0 ? 0 : Math.PI,
        y: baseY,
        hidden: false,
      });
    }
    if (sig.crossNs) {
      const side = (si % 2 === 0 ? -1 : 1) as -1 | 1;
      const cz = sig.z + side * crossOff;
      const ax = sig.x - spanHalf;
      const bx = sig.x + spanHalf;
      const startAtB = rng() < 0.5;
      const dir: 1 | -1 = startAtB ? -1 : 1;
      const t = startAtB ? 1 : 0;
      const x = ax + (bx - ax) * t;
      crossWalkers.push({
        ix: sig.x,
        iz: sig.z,
        axis: 'ns',
        ax,
        az: cz,
        bx,
        bz: cz,
        span: bx - ax,
        t,
        dir,
        crossing: false,
        dwell: rng() * 2.5,
        speed: 1.55 + rng() * 0.45,
        phase: rng() * Math.PI * 2,
        x,
        z: cz,
        yaw: dir > 0 ? Math.PI / 2 : -Math.PI / 2,
        y: baseY,
        hidden: false,
      });
    }
  }
  const NW = crossWalkers.length;

  // ---------- commuters waiting on platforms and stepping on / off vehicles ----------
  const commuters: Commuter[] = [];
  const crowds = new Map<string, StopCrowd>();
  const stopMeta = new Map<string, { stop: (typeof LINES)[number]['stops'][number]; line: (typeof LINES)[number] }>();
  for (const line of LINES) {
    for (const stop of line.stops) {
      stopMeta.set(stop.id, { stop, line });
      const spots = stopPeopleSpots(stop);
      const y = getGroundY(world, stop.x, stop.z) + 0.12;
      const waiters: number[] = [];
      for (const spot of spots.wait) {
        commuters.push({
          stopId: stop.id,
          kind: 'waiter',
          state: 'wait',
          y,
          homeX: spot.x,
          homeZ: spot.z,
          homeYaw: spot.yaw,
          exitX: spots.exit.x,
          exitZ: spots.exit.z,
          x: spot.x,
          z: spot.z,
          yaw: spot.yaw,
          tx: spot.x,
          tz: spot.z,
          speed: 1.85 + rng() * 0.4,
          phase: rng() * Math.PI * 2,
          timer: 0,
          zeroed: false,
        });
        waiters.push(commuters.length - 1);
      }
      commuters.push({
        stopId: stop.id,
        kind: 'alighter',
        state: 'gone',
        y,
        homeX: spots.exit.x,
        homeZ: spots.exit.z,
        homeYaw: spots.wait[0].yaw,
        exitX: spots.exit.x,
        exitZ: spots.exit.z,
        x: spots.exit.x,
        z: spots.exit.z,
        yaw: 0,
        tx: spots.exit.x,
        tz: spots.exit.z,
        speed: 1.7 + rng() * 0.3,
        phase: rng() * Math.PI * 2,
        timer: 0,
        zeroed: true,
      });
      crowds.set(stop.id, {
        waiters,
        alighter: commuters.length - 1,
        prevAt: false,
        doorX: spots.door.x,
        doorZ: spots.door.z,
        exitX: spots.exit.x,
        exitZ: spots.exit.z,
      });
    }
  }
  const NC = commuters.length;
  const TOTAL = NP + NC + NW;

  // Pedestrians: every body region is one merged geometry per part. Tinted vertices take the
  // per-person instance colour (jacket / trousers / sleeve / hair) while baked vertices keep
  // their own colours (skin, face, shoes, trim, hats) via aTint.a = 1. Six head variants vary
  // hair and headwear while all walkers share the same core geometry.
  const torsoPart = buildPedTorso();
  const legPart = buildPedLeg();
  const armPart = buildPedArm();
  const headParts = HAIR_KINDS.map((v) => buildPedHead(v));

  const addLayer = (raw: RawGeo, count: number): InstancedData => {
    const d = makeInstanced(gl, raw, count, true);
    const mesh: Mesh = instancedMesh(gfx, d, gfx.litInstColor, false);
    setLitMaterial(mesh, gfx.litInstColor, [1, 1, 1]);
    scene.addChild(mesh);
    return d;
  };

  const torsoD = addLayer(torsoPart, TOTAL);
  const legLD = addLayer(legPart, TOTAL);
  const legRD = addLayer(legPart, TOTAL);
  const armLD = addLayer(armPart, TOTAL);
  const armRD = addLayer(armPart, TOTAL);
  const pedHead = new Array<number>(TOTAL).fill(0);
  for (let i = 0; i < TOTAL; i++) pedHead[i] = i % HAIR_KINDS.length;
  // every head variant layer is sized for the whole crowd so active people can be packed
  // densely into the front of each instance buffer, independent of their hair variant
  const headDs = headParts.map((p) => addLayer(p, TOTAL));
  const pedBodyData: InstancedData[] = [torsoD, legLD, legRD, armLD, armRD];
  const outfits: { jacket: RGB; pants: RGB; hair: RGB }[] = [];
  for (let i = 0; i < TOTAL; i++) {
    outfits.push({
      jacket: rgbOf(pickHex(JACKETS)),
      pants: rgbOf(pickHex(PANTS)),
      hair: rgbOf(HAIR_COLORS[i % HAIR_COLORS.length]),
    });
  }

  // ---------- cyclists on the boulevard bike lanes ----------
  const cycGeo = buildCyclistParts();
  const frameD = addLayer(cycGeo.frame, CYCLISTS);
  const wheelD = addLayer(cycGeo.wheel, CYCLISTS * 2);
  const crankD = addLayer(cycGeo.crank, CYCLISTS);
  const pedalD = addLayer(cycGeo.pedal, CYCLISTS * 2);
  const upperD = addLayer(cycGeo.torso, CYCLISTS);
  const thighD = addLayer(cycGeo.thigh, CYCLISTS * 2);
  const shinD = addLayer(cycGeo.shin, CYCLISTS * 2);
  const footD = addLayer(cycGeo.foot, CYCLISTS * 2);
  const upperArmD = addLayer(cycGeo.upperArm, CYCLISTS * 2);
  const forearmD = addLayer(cycGeo.forearm, CYCLISTS * 2);
  const riderHeadDs = HAIR_KINDS.map((v) => addLayer(buildPedHead(v), CYCLISTS));
  const bikeSingleData: InstancedData[] = [frameD, crankD, upperD];
  const bikePairedData: InstancedData[] = [wheelD, pedalD, thighD, shinD, footD, upperArmD, forearmD];

  const cyclists: Cyclist[] = [];
  for (let i = 0; i < CYCLISTS; i++) {
    const segIdx = i % BIKE_LANE.segments.length;
    const [x0, x1] = BIKE_LANE.segments[segIdx];
    const dir = Math.floor(i / BIKE_LANE.segments.length) % 2 === 0 ? 1 : -1;
    const span = x1 - x0;
    cyclists.push({
      segIdx,
      x: x0 + ((i * 0.37 + rng() * 0.63) % 1) * span,
      z: dir > 0 ? BIKE_LANE.rideZ : -BIKE_LANE.rideZ,
      dir,
      speed: 5.0 + rng() * 2.1,
      phase: rng() * Math.PI * 2,
      wheelAngle: rng() * Math.PI * 2,
      hidden: false,
    });
  }
  const cycHead = new Array<number>(CYCLISTS).fill(0);
  const cycOutfits: { frame: RGB; jacket: RGB; pants: RGB; hair: RGB }[] = [];
  cyclists.forEach((_, i) => {
    cycHead[i] = (i + 2) % HAIR_KINDS.length;
    const jacket = pickHex(JACKETS);
    const pants = pickHex(PANTS);
    const frame = pickHex(FRAMES);
    const hair = pickHex(HAIR_COLORS);
    cycOutfits.push({ frame: rgbOf(frame), jacket: rgbOf(jacket), pants: rgbOf(pants), hair: rgbOf(hair) });
  });

  // ---------- per-frame transforms ----------
  const root = new Mat4();
  const local = new Mat4();
  const pos = new Vec3();
  const quat = new Quat();
  const qLocal = new Quat();
  const qTilt = new Quat();
  const scl = new Vec3();
  const posL = new Vec3();
  const up = new Vec3(0, 1, 0);
  const xAxis = new Vec3(1, 0, 0);
  const zAxis = new Vec3(0, 0, 1);
  const one = new Vec3(1, 1, 1);

  const setSwing = (d: InstancedData, i: number, px: number, py: number, pz: number, rx: number) => {
    qLocal.fromAxisAngle(xAxis, rx);
    posL.set(px, py, pz);
    local.compose(qLocal, posL, one);
    local.multiply(root, local);
    d.setMatrix(i, local);
  };

  const torsoLocal = new Mat4();
  const headLocal = new Mat4();
  const bodyLocal = new Mat4();

  // Instance slots are compacted per frame: only entities inside RANGE get a slot, so the GPU
  // never transforms hundreds of off-screen crowd matrices. Outfit colours travel with the slot.
  let bodyCount = 0;
  const headCounts = HAIR_KINDS.map(() => 0);
  const allocPed = (idx: number) => {
    const slot = bodyCount++;
    const variant = pedHead[idx];
    const hslot = headCounts[variant]++;
    const o = outfits[idx];
    torsoD.setColorRGB(slot, o.jacket[0], o.jacket[1], o.jacket[2]);
    armLD.setColorRGB(slot, o.jacket[0], o.jacket[1], o.jacket[2]);
    armRD.setColorRGB(slot, o.jacket[0], o.jacket[1], o.jacket[2]);
    legLD.setColorRGB(slot, o.pants[0], o.pants[1], o.pants[2]);
    legRD.setColorRGB(slot, o.pants[0], o.pants[1], o.pants[2]);
    headDs[variant].setColorRGB(hslot, o.hair[0], o.hair[1], o.hair[2]);
    return { slot, variant, hslot };
  };

  const updatePeds = (dt: number, camX: number, camZ: number) => {
    for (let i = 0; i < NP; i++) {
      const p = peds[i];
      p.s += p.dir * p.speed * dt;
      const pt = loopPoint(p.loop, p.s);
      p.x = pt.x;
      p.z = pt.z;
      if (!inRange(pt.x, pt.z, camX, camZ)) {
        p.hidden = true;
        continue;
      }
      p.hidden = false;
      const { slot, variant, hslot } = allocPed(i);
      const targetYaw = Math.atan2(pt.dx * p.dir, pt.dz * p.dir);
      let d = targetYaw - p.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      p.yaw += d * (1 - Math.exp(-7 * dt));
      p.phase += dt * p.speed * 4.1;
      const py = p.y === 0 ? getGroundY(world, pt.x, pt.z) : p.y;
      pos.set(pt.x, py, pt.z);
      quat.fromAxisAngle(up, p.yaw);
      root.compose(quat, pos, one);
      const bob = Math.abs(Math.sin(p.phase)) * 0.018;

      // torso sits from waist (0.76) to collar, bobbing with the stride
      qLocal.identity();
      posL.set(0, 0.76 + bob, 0);
      torsoLocal.compose(qLocal, posL, one);
      torsoLocal.multiply(root, torsoLocal);
      torsoD.setMatrix(slot, torsoLocal);

      // head carries the same bob plus a subtle stride sway
      qLocal.fromAxisAngle(xAxis, Math.sin(p.phase * 2) * 0.012);
      posL.set(0, bob, 0);
      headLocal.compose(qLocal, posL, one);
      headLocal.multiply(root, headLocal);
      headDs[variant].setMatrix(hslot, headLocal);

      const swing = Math.sin(p.phase) * 0.62;
      const armSwing = swing * 0.72;
      qLocal.identity();
      setSwing(legLD, slot, -0.105, 0.78, 0, swing);
      setSwing(legRD, slot, 0.105, 0.78, 0, -swing);
      setSwing(armLD, slot, -0.265, 1.38 + bob, 0, -armSwing);
      setSwing(armRD, slot, 0.265, 1.38 + bob, 0, armSwing);
    }
  };

  const cycEuler = new Euler(0, 0, 0, 'YXZ');
  const qTorso = new Quat();
  const qTorsoInv = new Quat();
  const gripVec = new Vec3();
  const partMat = new Mat4();
  const partMat2 = new Mat4();

  const updateCyclists = (dt: number, camX: number, camZ: number) => {
    let cycCount = 0;
    const headCount = HAIR_KINDS.map(() => 0);
    for (let i = 0; i < CYCLISTS; i++) {
      const c = cyclists[i];
      const [x0, x1] = BIKE_LANE.segments[c.segIdx];
      c.x += c.dir * c.speed * dt;
      if (c.x > x1) c.x = x0 + ((c.x - x1) % (x1 - x0));
      if (c.x < x0) c.x = x1 - ((x0 - c.x) % (x1 - x0));
      if (!inRange(c.x, c.z, camX, camZ)) {
        c.hidden = true;
        continue;
      }
      c.hidden = false;
      const slot = cycCount++;
      const variant = cycHead[i];
      const hslot = headCount[variant]++;
      const o = cycOutfits[i];
      frameD.setColorRGB(slot, o.frame[0], o.frame[1], o.frame[2]);
      crankD.setColorRGB(slot, 1, 1, 1);
      upperD.setColorRGB(slot, o.jacket[0], o.jacket[1], o.jacket[2]);
      riderHeadDs[variant].setColorRGB(hslot, o.hair[0], o.hair[1], o.hair[2]);
      for (let s = 0; s < 2; s++) {
        const pslot = slot * 2 + s;
        wheelD.setColorRGB(pslot, 1, 1, 1);
        pedalD.setColorRGB(pslot, 1, 1, 1);
        footD.setColorRGB(pslot, 1, 1, 1);
        thighD.setColorRGB(pslot, o.pants[0], o.pants[1], o.pants[2]);
        shinD.setColorRGB(pslot, o.pants[0], o.pants[1], o.pants[2]);
        upperArmD.setColorRGB(pslot, o.jacket[0], o.jacket[1], o.jacket[2]);
        forearmD.setColorRGB(pslot, o.jacket[0], o.jacket[1], o.jacket[2]);
      }
      const [segX0, segX1] = BIKE_LANE.segments[c.segIdx];
      const edgeDist = Math.min(c.x - segX0, segX1 - c.x);
      const s = Math.min(1, Math.max(0, edgeDist / BIKE_FADE));
      c.phase += dt * c.speed * 1.15;
      c.wheelAngle += dt * (c.speed / NPC_CYC_RIG.wheelR);

      const groundY = Math.max(0.08, getGroundY(world, c.x, c.z));
      pos.set(c.x, groundY, c.z);
      quat.fromAxisAngle(up, c.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      scl.set(s, s, s);
      root.compose(quat, pos, scl);

      // subtle pedaling bike sway around tire contact line
      const lean = Math.sin(c.phase) * 0.032;
      qLocal.fromAxisAngle(zAxis, lean);
      posL.set(0, 0, 0);
      bodyLocal.compose(qLocal, posL, one);
      bodyLocal.multiply(root, bodyLocal);
      frameD.setMatrix(slot, bodyLocal);

      // spinning upright wheels
      qLocal.fromAxisAngle(xAxis, c.wheelAngle);
      posL.set(0, NPC_CYC_RIG.wheelR, -NPC_CYC_RIG.wheelZ);
      local.compose(qLocal, posL, one);
      local.multiply(bodyLocal, local);
      wheelD.setMatrix(slot * 2, local);
      posL.set(0, NPC_CYC_RIG.wheelR, NPC_CYC_RIG.wheelZ);
      local.compose(qLocal, posL, one);
      local.multiply(bodyLocal, local);
      wheelD.setMatrix(slot * 2 + 1, local);

      // crankset rotating around bottom bracket
      qLocal.fromAxisAngle(xAxis, c.phase);
      posL.set(0, NPC_CYC_RIG.bracketY, NPC_CYC_RIG.bracketZ);
      local.compose(qLocal, posL, one);
      local.multiply(bodyLocal, local);
      crankD.setMatrix(slot, local);

      // rider pelvis/torso leaning forward over handlebars
      const bob = Math.sin(c.phase * 2) * 0.008;
      const hipsY = NPC_CYC_RIG.hipsY + bob;
      const hipsZ = NPC_CYC_RIG.hipsZ;
      const torsoPitch = 0.62 + Math.sin(c.phase) * 0.014;
      const torsoYaw = Math.sin(c.phase) * 0.03;
      const torsoRoll = -lean * 0.25;
      cycEuler.set(torsoPitch, torsoYaw, torsoRoll);
      qTorso.fromEuler(cycEuler);
      posL.set(0, hipsY, hipsZ);
      local.compose(qTorso, posL, one);
      torsoLocal.multiply(bodyLocal, local);
      upperD.setMatrix(slot, torsoLocal);

      // head pivots cleanly at torso collar so neck connects seamlessly without drifting
      const headPitch = -torsoPitch * 0.72 + 0.04;
      const headYaw = -torsoYaw * 0.5 + Math.sin(clock * 0.75 + i * 1.3) * 0.08;
      const headRoll = -torsoRoll * 0.4;
      cycEuler.set(headPitch, headYaw, headRoll);
      qLocal.fromEuler(cycEuler);
      posL.set(0, NPC_CYC_RIG.neckY, NPC_CYC_RIG.neckZ);
      local.compose(qLocal, posL, one);
      headLocal.multiply(torsoLocal, local);
      qLocal.identity();
      posL.set(0, -NPC_CYC_RIG.headOriginY, 0);
      local.compose(qLocal, posL, one);
      headLocal.multiply(headLocal, local);
      riderHeadDs[variant].setMatrix(hslot, headLocal);

      qTorsoInv.copy(qTorso).inverse();
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const side = sideIdx === 0 ? -1 : 1;
        const pslot = slot * 2 + sideIdx;
        const pPhase = side < 0 ? c.phase : c.phase + Math.PI;
        const pedalY = NPC_CYC_RIG.bracketY + NPC_CYC_RIG.crankR * Math.cos(pPhase);
        const pedalZ = NPC_CYC_RIG.bracketZ + NPC_CYC_RIG.crankR * Math.sin(pPhase);

        // pedal stays level on crank pin
        qLocal.identity();
        posL.set(side * NPC_CYC_RIG.pedalX, pedalY, pedalZ);
        local.compose(qLocal, posL, one);
        local.multiply(bodyLocal, local);
        pedalD.setMatrix(pslot, local);

        // 2-bone leg IK from saddle hip to pedal surface
        const leg = solve2Bone(
          pedalY + NPC_CYC_RIG.ankleOffset + 0.015 - hipsY,
          pedalZ - 0.045 - hipsZ,
          NPC_CYC_RIG.thigh,
          NPC_CYC_RIG.shin,
          { minBend: 0.05 },
        );
        const hipRx = -leg.root;
        qLocal.fromAxisAngle(xAxis, hipRx);
        posL.set(side * NPC_CYC_RIG.hipX, hipsY, hipsZ);
        local.compose(qLocal, posL, one);
        partMat.multiply(bodyLocal, local);
        thighD.setMatrix(pslot, partMat);

        qLocal.fromAxisAngle(xAxis, leg.bend);
        posL.set(0, -NPC_CYC_RIG.thigh, 0);
        local.compose(qLocal, posL, one);
        partMat2.multiply(partMat, local);
        shinD.setMatrix(pslot, partMat2);

        const footPitch = 0.06 + 0.07 * Math.sin(pPhase + 0.6);
        qLocal.fromAxisAngle(xAxis, footPitch - (hipRx + leg.bend));
        posL.set(0, -NPC_CYC_RIG.shin, 0);
        local.compose(qLocal, posL, one);
        partMat.multiply(partMat2, local);
        footD.setMatrix(pslot, partMat);

        // 2-bone arm IK from torso shoulder to handlebar grip
        gripVec.set(side * NPC_CYC_RIG.gripX, NPC_CYC_RIG.gripY - hipsY, NPC_CYC_RIG.gripZ - hipsZ);
        gripVec.applyQuaternion(qTorsoInv);
        const arm = solveArmTarget(
          gripVec.x - side * NPC_CYC_RIG.armX,
          gripVec.y - NPC_CYC_RIG.shoulderY,
          gripVec.z,
          { minBend: 0.1 },
        );
        cycEuler.set(-arm.root, 0, arm.roll);
        qLocal.fromEuler(cycEuler);
        posL.set(side * NPC_CYC_RIG.armX, NPC_CYC_RIG.shoulderY, 0);
        local.compose(qLocal, posL, one);
        partMat.multiply(torsoLocal, local);
        upperArmD.setMatrix(pslot, partMat);

        qLocal.fromAxisAngle(xAxis, -arm.bend);
        posL.set(0, -NPC_CYC_RIG.upperArm, 0);
        local.compose(qLocal, posL, one);
        partMat2.multiply(partMat, local);
        forearmD.setMatrix(pslot, partMat2);
      }
    }
    for (const d of bikeSingleData) {
      d.geometry.setInstancedCount(cycCount);
      d.flush();
    }
    for (const d of bikePairedData) {
      d.geometry.setInstancedCount(cycCount * 2);
      d.flush();
    }
    riderHeadDs.forEach((d, v) => {
      d.geometry.setInstancedCount(headCount[v]);
      d.flush();
    });
  };

  const arrivedStops = new Set<string>();
  let clock = 0;

  const updateCommuters = (dt: number, camX: number, camZ: number, infra?: InfraConfig, policies?: PolicyState) => {
    // rising edge: a vehicle just pulled in at this stop
    for (const sim of sims) {
      if (sim.atStop) arrivedStops.add(sim.atStop.id);
    }
    for (const [stopId, grp] of crowds) {
      const at = arrivedStops.has(stopId);
      if (at && !grp.prevAt) {
        const waiting = grp.waiters.filter((w) => commuters[w].state === 'wait');
        const want = grp.waiters.length >= 3 ? 2 : rng() < 0.55 ? 2 : 1;
        const take = Math.min(waiting.length, want);
        for (let k = 0; k < take; k++) {
          const pick = waiting.splice(Math.floor(rng() * waiting.length), 1)[0];
          const c = commuters[pick];
          c.state = 'board';
          c.tx = grp.doorX;
          c.tz = grp.doorZ;
        }
        const a = commuters[grp.alighter];
        if (a.state === 'gone') {
          a.state = 'alight';
          a.x = grp.doorX;
          a.z = grp.doorZ;
          a.tx = grp.exitX;
          a.tz = grp.exitZ;
          a.yaw = Math.atan2(grp.exitX - grp.doorX, grp.exitZ - grp.doorZ);
        }
      }
      grp.prevAt = at;
    }
    arrivedStops.clear();

    for (let j = 0; j < NC; j++) {
      const c = commuters[j];
      const idx = NP + j;
      let visible = true;
      if (c.state === 'board' || c.state === 'arrive' || c.state === 'alight') {
        const dx = c.tx - c.x;
        const dz = c.tz - c.z;
        const dist = Math.hypot(dx, dz);
        const step = c.speed * dt;
        if (dist <= step + 1e-4) {
          c.x = c.tx;
          c.z = c.tz;
          if (c.state === 'board') {
            c.state = 'inside';
            c.timer = 13 + rng() * 19;
            visible = false;
          } else if (c.state === 'arrive') {
            c.state = 'wait';
            c.yaw = c.homeYaw;
          } else {
            c.state = 'gone';
            visible = false;
          }
        } else {
          c.x += (dx / dist) * step;
          c.z += (dz / dist) * step;
          const ty = Math.atan2(dx, dz);
          let d = ty - c.yaw;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          c.yaw += d * (1 - Math.exp(-8 * dt));
          c.phase += dt * c.speed * 4.1;
        }
      } else if (c.state === 'inside') {
        c.timer -= dt;
        if (c.timer <= 0) {
          c.state = 'arrive';
          c.x = c.exitX;
          c.z = c.exitZ;
          c.tx = c.homeX;
          c.tz = c.homeZ;
          c.yaw = Math.atan2(c.homeX - c.exitX, c.homeZ - c.exitZ);
        } else {
          visible = false;
        }
      } else if (c.state === 'gone') {
        visible = false;
      }

      const meta = stopMeta.get(c.stopId);
      if (meta) {
        const grade = lineInfraGrade({ id: meta.line.id, mode: meta.line.mode }, infra, policies);
        c.y =
          grade === 'elevated'
            ? elevatedRailY(meta.line.id) + RIDE_FLOOR_Y
            : getGroundY(world, meta.stop.x, meta.stop.z) + 0.12;
      } else {
        c.y = getGroundY(world, c.x, c.z) + 0.12;
      }
      const show = visible && inRange(c.x, c.z, camX, camZ);
      if (!show) {
        c.zeroed = true;
        continue;
      }
      c.zeroed = false;
      const { slot, variant, hslot } = allocPed(idx);

      const walking = c.state === 'board' || c.state === 'arrive' || c.state === 'alight';
      let swing = 0;
      let armSwing = 0;
      let bob = 0;
      let headYaw = 0;
      let headTilt = 0;
      if (walking) {
        swing = Math.sin(c.phase) * 0.62;
        armSwing = swing * 0.72;
        bob = Math.abs(Math.sin(c.phase)) * 0.018;
      } else {
        const t = clock + c.phase;
        bob = Math.sin(t * 1.4) * 0.005;
        armSwing = Math.sin(t * 0.8) * 0.05;
        headYaw = Math.sin(t * 0.55) * 0.36;
        headTilt = Math.sin(t * 0.9) * 0.03;
      }

      pos.set(c.x, c.y, c.z);
      quat.fromAxisAngle(up, c.yaw);
      root.compose(quat, pos, one);

      qLocal.identity();
      posL.set(0, 0.76 + bob, 0);
      torsoLocal.compose(qLocal, posL, one);
      torsoLocal.multiply(root, torsoLocal);
      torsoD.setMatrix(slot, torsoLocal);

      qLocal.fromAxisAngle(up, headYaw);
      qTilt.fromAxisAngle(xAxis, headTilt);
      qLocal.multiply(qLocal, qTilt);
      posL.set(0, bob, 0);
      headLocal.compose(qLocal, posL, one);
      headLocal.multiply(root, headLocal);
      headDs[variant].setMatrix(hslot, headLocal);

      setSwing(legLD, slot, -0.105, 0.78, 0, swing);
      setSwing(legRD, slot, 0.105, 0.78, 0, -swing);
      setSwing(armLD, slot, -0.265, 1.38 + bob, 0, -armSwing);
      setSwing(armRD, slot, 0.265, 1.38 + bob, 0, armSwing);
    }
  };

  const updateCrossWalkers = (dt: number, camX: number, camZ: number, signalTime: number) => {
    for (let k = 0; k < NW; k++) {
      const idx = NP + NC + k;
      const w = crossWalkers[k];
      if (dt > 0) {
        if (w.crossing) {
          w.t += (w.dir * w.speed * dt) / w.span;
          w.phase += dt * w.speed * 4.2;
          if ((w.dir > 0 && w.t >= 1) || (w.dir < 0 && w.t <= 0)) {
            w.t = w.dir > 0 ? 1 : 0;
            w.crossing = false;
            w.dir = (w.dir === 1 ? -1 : 1) as 1 | -1;
            w.dwell = 2.0 + rng() * 3.2;
          }
        } else {
          if (w.dwell > 0) w.dwell -= dt;
          const phase = getSignalPhase(signalTime, w.ix, w.iz);
          const green = w.axis === 'ew' ? phase.pedWalkAcrossEw : phase.pedWalkAcrossNs;
          if (w.dwell <= 0 && green && phase.remaining > 2.2) {
            w.crossing = true;
          }
        }
        w.x = w.ax + (w.bx - w.ax) * w.t;
        w.z = w.az + (w.bz - w.az) * w.t;
        const targetYaw =
          w.axis === 'ew'
            ? w.dir > 0
              ? 0
              : Math.PI
            : w.dir > 0
              ? Math.PI / 2
              : -Math.PI / 2;
        let d = targetYaw - w.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        w.yaw += d * (1 - Math.exp(-8 * dt));
      }

      if (!inRange(w.x, w.z, camX, camZ)) {
        w.hidden = true;
        continue;
      }
      w.hidden = false;
      const { slot, variant, hslot } = allocPed(idx);

      const py = w.y === 0 || w.crossing ? getGroundY(world, w.x, w.z) : w.y;
      pos.set(w.x, py, w.z);
      quat.fromAxisAngle(up, w.yaw);
      root.compose(quat, pos, one);

      let swing = 0;
      let armSwing = 0;
      let bob = 0;
      let headYaw = 0;
      if (w.crossing) {
        swing = Math.sin(w.phase) * 0.64;
        armSwing = swing * 0.72;
        bob = Math.abs(Math.sin(w.phase)) * 0.018;
      } else {
        const idleT = clock + w.phase;
        bob = Math.sin(idleT * 1.4) * 0.005;
        armSwing = Math.sin(idleT * 0.8) * 0.04;
        headYaw = Math.sin(idleT * 0.85) * 0.38;
      }

      qLocal.identity();
      posL.set(0, 0.76 + bob, 0);
      torsoLocal.compose(qLocal, posL, one);
      torsoLocal.multiply(root, torsoLocal);
      torsoD.setMatrix(slot, torsoLocal);

      qLocal.fromAxisAngle(up, headYaw);
      posL.set(0, bob, 0);
      headLocal.compose(qLocal, posL, one);
      headLocal.multiply(root, headLocal);
      headDs[variant].setMatrix(hslot, headLocal);

      setSwing(legLD, slot, -0.105, 0.78, 0, swing);
      setSwing(legRD, slot, 0.105, 0.78, 0, -swing);
      setSwing(armLD, slot, -0.265, 1.38 + bob, 0, -armSwing);
      setSwing(armRD, slot, 0.265, 1.38 + bob, 0, armSwing);
    }
  };

  const updateWalkers = (
    dt: number,
    camX: number,
    camZ: number,
    infra?: InfraConfig,
    policies?: PolicyState,
    signalTime = 0,
  ) => {
    bodyCount = 0;
    for (let v = 0; v < HAIR_KINDS.length; v++) headCounts[v] = 0;
    updatePeds(dt, camX, camZ);
    updateCommuters(dt, camX, camZ, infra, policies);
    updateCrossWalkers(dt, camX, camZ, signalTime);
    for (const d of pedBodyData) {
      d.geometry.setInstancedCount(bodyCount);
      d.flush();
    }
    headDs.forEach((d, v) => {
      d.geometry.setInstancedCount(headCounts[v]);
      d.flush();
    });
  };

  updateWalkers(0, 0, 0);
  updateCyclists(0, 0, 0);

  return {
    update(dt, camX, camZ, infra, policies, signalTime = clock) {
      if (dt <= 0) return;
      clock += dt;
      updateWalkers(dt, camX, camZ, infra, policies, signalTime);
      updateCyclists(dt, camX, camZ);
    },
    resolveCollisions(px, pz, r) {
      let x = px;
      let z = pz;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < NP; i++) {
          const p = peds[i];
          if (p.hidden) continue;
          if (Math.abs(x - p.x) > 1.5 || Math.abs(z - p.z) > 1.5) continue;
          [x, z] = resolveCirclePoint(x, z, r, p.x, p.z, 0.28);
        }
        for (let j = 0; j < NC; j++) {
          const c = commuters[j];
          if (c.zeroed || c.state === 'inside' || c.state === 'gone') continue;
          if (Math.abs(x - c.x) > 1.5 || Math.abs(z - c.z) > 1.5) continue;
          [x, z] = resolveCirclePoint(x, z, r, c.x, c.z, 0.26);
        }
        for (let k = 0; k < NW; k++) {
          const w = crossWalkers[k];
          if (w.hidden) continue;
          if (Math.abs(x - w.x) > 1.5 || Math.abs(z - w.z) > 1.5) continue;
          [x, z] = resolveCirclePoint(x, z, r, w.x, w.z, 0.28);
        }
        for (let i = 0; i < CYCLISTS; i++) {
          const c = cyclists[i];
          const [segX0, segX1] = BIKE_LANE.segments[c.segIdx];
          if (c.hidden || c.x < segX0 + 2 || c.x > segX1 - 2) continue;
          if (Math.abs(x - c.x) > 2.2 || Math.abs(z - c.z) > 1.5) continue;
          [x, z] = resolveCircleObb(x, z, r, c.x, c.z, 0.85, 0.34);
        }
      }
      return [x, z];
    },
    nearbyPeople(px, pz, maxDist = 26) {
      let commCount = 0;
      let pedCount = 0;
      let weight = 0;
      const maxD2 = maxDist * maxDist;
      for (let j = 0; j < NC; j++) {
        const c = commuters[j];
        if (c.zeroed || c.state === 'inside' || c.state === 'gone') continue;
        const dx = c.x - px;
        const dz = c.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= maxD2) continue;
        commCount++;
        weight += (1 - Math.sqrt(d2) / maxDist) * 0.42;
      }
      for (let i = 0; i < NP; i++) {
        const p = peds[i];
        if (p.hidden) continue;
        const dx = p.x - px;
        const dz = p.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= maxD2) continue;
        pedCount++;
        weight += (1 - Math.sqrt(d2) / maxDist) * 0.24;
      }
      for (let k = 0; k < NW; k++) {
        const w = crossWalkers[k];
        if (w.hidden) continue;
        const dx = w.x - px;
        const dz = w.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= maxD2) continue;
        pedCount++;
        weight += (1 - Math.sqrt(d2) / maxDist) * 0.24;
      }
      return { commuters: commCount, peds: pedCount, intensity: Math.min(1, weight) };
    },
  };
}
