import { Mat4, Quat, Transform, Vec3, type Mesh } from 'ogl';
import { WORLD, type WorldData } from './layout';
import { instancedMesh, makeInstanced, setLitMaterial, type Gfx, type InstancedData, type RawGeo } from './render';
import { buildCyclistGeometry, buildPedArm, buildPedHead, buildPedLeg, buildPedTorso, type PedPart } from './npc';

export interface Ambient {
  update(dt: number, camX: number, camZ: number): void;
}

const JACKETS = [0xef6a3a, 0x2f80ed, 0x9b51e0, 0x27ae60, 0xe2b93b, 0xe5e7eb, 0xd9534f, 0x16a085, 0xf2994a, 0x5dade2];
const PANTS = [0x27324a, 0x3b4252, 0x4a4e69, 0x5c4033, 0x2d3748, 0x1e293b];
const HAIR_KINDS = [0, 1, 2, 3, 4, 5];
const HAIR_COLORS = [0x1f1f24, 0x3b2a20, 0x5a3b22, 0x111111, 0x6b4d32];
const FRAMES = [0x22c55e, 0x0ea5e9, 0xf59e0b, 0xef4444, 0x64748b, 0x14b8a6];

const PED_INSET = 1.7;
// pull paths off the boulevard / MRT-corridor edges so walkers clear the street-tree rows at ±8.1
const TRUNK_INSET = 4.4;
const OUTER_PEDS = 3;
const INNER_PEDS = 1;
const CYCLISTS = 14;
const BIKE_END = 446;
// walkers and riders beyond this range collapse to a point: invisible, and skipped by the CPU loop
const RANGE = 230;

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
  t -= loop.w;
  return { x: loop.x0, z: loop.z1 - t, dx: 0, dz: -1 };
}

interface Ped {
  loop: PedLoop;
  s: number;
  speed: number;
  dir: number;
  phase: number;
  yaw: number;
  y: number;
  hidden: boolean;
}

interface Cyclist {
  x: number;
  z: number;
  dir: number;
  speed: number;
  phase: number;
  hidden: boolean;
}

export function buildAmbient(gfx: Gfx, scene: Transform, world: WorldData): Ambient {
  const gl = gfx.gl;
  const rng = mulberry32(20261216);
  const pickHex = (palette: number[]) => palette[Math.floor(rng() * palette.length) % palette.length];
  const zero = new Mat4();
  zero[0] = 0;
  zero[5] = 0;
  zero[10] = 0;

  // ---------- pedestrians on block sidewalks ----------
  const pedLoops: PedLoop[] = [];
  const makeLoop = (x0: number, z0: number, x1: number, z1: number): PedLoop => {
    const w = x1 - x0;
    const h = z1 - z0;
    const loop = { x0, z0, x1, z1, w, h, perim: 2 * (w + h) };
    pedLoops.push(loop);
    return loop;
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
  const NP = peds.length;

  // Pedestrians: every body region is split into a tinted layer (jacket / trousers / sleeve /
  // hair, multiplied by the per-person instance colour) and a baked layer (skin, face, shoes,
  // shirt trim, hat colours) so fixed colours survive the crowd tint. Six head variants vary
  // hair and headwear while all 135 walkers share the same core geometry.
  const torsoPart = buildPedTorso();
  const legPart = buildPedLeg();
  const armPart = buildPedArm();
  const headParts = HAIR_KINDS.map((v) => buildPedHead(v));

  const white = (d: InstancedData, count: number) => {
    for (let i = 0; i < count; i++) d.setColor(i, 0xffffff);
  };
  const addLayer = (raw: RawGeo, count: number, baked: boolean): InstancedData => {
    const d = makeInstanced(gl, raw, count, true);
    if (baked) white(d, count);
    const mesh: Mesh = instancedMesh(gfx, d, gfx.litInstColor, false);
    setLitMaterial(mesh, gfx.litInstColor, [1, 1, 1]);
    scene.addChild(mesh);
    return d;
  };
  interface PedLayers {
    tint: InstancedData;
    fixed: InstancedData;
  }
  const addPart = (part: PedPart, count: number): PedLayers => ({
    tint: addLayer(part.tint, count, false),
    fixed: addLayer(part.fixed, count, true),
  });

  const torsoD = addPart(torsoPart, NP);
  const legLD = addPart(legPart, NP);
  const legRD = addPart(legPart, NP);
  const armLD = addPart(armPart, NP);
  const armRD = addPart(armPart, NP);
  const pedHead = new Array<number>(NP).fill(0);
  const pedHeadSlot = new Array<number>(NP).fill(0);
  const pedHeadCounts = HAIR_KINDS.map(() => 0);
  peds.forEach((_, i) => {
    const variant = i % HAIR_KINDS.length;
    pedHead[i] = variant;
    pedHeadSlot[i] = pedHeadCounts[variant]++;
  });
  const headDs = headParts.map((p, v) => addPart(p, pedHeadCounts[v]));
  const pedBodyData: InstancedData[] = [
    torsoD.tint, torsoD.fixed,
    legLD.tint, legLD.fixed, legRD.tint, legRD.fixed,
    armLD.tint, armLD.fixed, armRD.tint, armRD.fixed,
  ];
  const pedData: InstancedData[] = [...pedBodyData, ...headDs.flatMap((p) => [p.tint, p.fixed])];

  peds.forEach((_, i) => {
    const jacket = pickHex(JACKETS);
    const pants = pickHex(PANTS);
    const variant = pedHead[i];
    const hair = HAIR_COLORS[i % HAIR_COLORS.length];
    torsoD.tint.setColor(i, jacket);
    armLD.tint.setColor(i, jacket);
    armRD.tint.setColor(i, jacket);
    legLD.tint.setColor(i, pants);
    legRD.tint.setColor(i, pants);
    headDs[variant].tint.setColor(pedHeadSlot[i], hair);
  });

  // ---------- cyclists on the boulevard bike lanes ----------
  const cycGeo = buildCyclistGeometry();
  const wheelD = addLayer(cycGeo.wheel, CYCLISTS, true);
  const frameD = addPart(cycGeo.frame, CYCLISTS);
  const upperD = addPart(cycGeo.torso, CYCLISTS);
  const riderLegD = addPart(cycGeo.legs, CYCLISTS);
  const riderArmD = addPart(cycGeo.arms, CYCLISTS);
  const cycHeadCounts = HAIR_KINDS.map(() => 0);
  for (let i = 0; i < CYCLISTS; i++) cycHeadCounts[(i + 2) % HAIR_KINDS.length]++;
  const riderHeadDs = HAIR_KINDS.map((v) => addPart(buildPedHead(v), cycHeadCounts[v]));
  const bikeBodyData: InstancedData[] = [
    wheelD,
    frameD.tint, frameD.fixed,
    upperD.tint, upperD.fixed,
    riderLegD.tint, riderLegD.fixed,
    riderArmD.tint, riderArmD.fixed,
  ];
  const bikeData: InstancedData[] = [...bikeBodyData, ...riderHeadDs.flatMap((p) => [p.tint, p.fixed])];

  const cyclists: Cyclist[] = [];
  for (let i = 0; i < CYCLISTS; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    cyclists.push({
      x: -BIKE_END + ((i + rng() * 0.8) / CYCLISTS) * BIKE_END * 2,
      z: dir > 0 ? 5.18 : -5.18,
      dir,
      speed: 5.2 + rng() * 2.2,
      phase: rng() * Math.PI * 2,
      hidden: false,
    });
  }
  const cycHead = new Array<number>(CYCLISTS).fill(0);
  const cycHeadSlot = new Array<number>(CYCLISTS).fill(0);
  const cycSlotCounters = HAIR_KINDS.map(() => 0);
  cyclists.forEach((_, i) => {
    const variant = (i + 2) % HAIR_KINDS.length;
    cycHead[i] = variant;
    cycHeadSlot[i] = cycSlotCounters[variant]++;
    frameD.tint.setColor(i, pickHex(FRAMES));
    upperD.tint.setColor(i, pickHex(JACKETS));
    riderLegD.tint.setColor(i, pickHex(PANTS));
    riderArmD.tint.setColor(i, pickHex(JACKETS));
    riderHeadDs[variant].tint.setColor(cycHeadSlot[i], pickHex(HAIR_COLORS));
  });

  // ---------- per-frame transforms ----------
  const root = new Mat4();
  const local = new Mat4();
  const pos = new Vec3();
  const quat = new Quat();
  const qLocal = new Quat();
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
  const setSwingPart = (layers: PedLayers, i: number, px: number, py: number, pz: number, rx: number) => {
    setSwing(layers.tint, i, px, py, pz, rx);
    layers.fixed.setMatrix(i, local);
  };

  const torsoLocal = new Mat4();
  const headLocal = new Mat4();
  const bodyLocal = new Mat4();
  const setPart = (layers: PedLayers, i: number, m: Mat4) => {
    layers.tint.setMatrix(i, m);
    layers.fixed.setMatrix(i, m);
  };

  const updatePeds = (dt: number, camX: number, camZ: number) => {
    for (let i = 0; i < NP; i++) {
      const p = peds[i];
      p.s += p.dir * p.speed * dt;
      const pt = loopPoint(p.loop, p.s);
      if (Math.abs(pt.x - camX) > RANGE || Math.abs(pt.z - camZ) > RANGE) {
        if (!p.hidden) {
          p.hidden = true;
          for (const d of pedBodyData) d.setMatrix(i, zero);
          const hl = headDs[pedHead[i]];
          hl.tint.setMatrix(pedHeadSlot[i], zero);
          hl.fixed.setMatrix(pedHeadSlot[i], zero);
        }
        continue;
      }
      p.hidden = false;
      const targetYaw = Math.atan2(pt.dx * p.dir, pt.dz * p.dir);
      let d = targetYaw - p.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      p.yaw += d * (1 - Math.exp(-7 * dt));
      p.phase += dt * p.speed * 4.1;
      pos.set(pt.x, p.y, pt.z);
      quat.fromAxisAngle(up, p.yaw);
      root.compose(quat, pos, one);
      const bob = Math.abs(Math.sin(p.phase)) * 0.018;

      // torso sits from waist (0.76) to collar, bobbing with the stride
      qLocal.identity();
      posL.set(0, 0.76 + bob, 0);
      torsoLocal.compose(qLocal, posL, one);
      torsoLocal.multiply(root, torsoLocal);
      setPart(torsoD, i, torsoLocal);

      // head carries the same bob plus a subtle stride sway
      qLocal.fromAxisAngle(xAxis, Math.sin(p.phase * 2) * 0.012);
      posL.set(0, bob, 0);
      headLocal.compose(qLocal, posL, one);
      headLocal.multiply(root, headLocal);
      const head = headDs[pedHead[i]];
      head.tint.setMatrix(pedHeadSlot[i], headLocal);
      head.fixed.setMatrix(pedHeadSlot[i], headLocal);

      const swing = Math.sin(p.phase) * 0.62;
      const armSwing = swing * 0.72;
      qLocal.identity();
      setSwingPart(legLD, i, -0.105, 0.78, 0, swing);
      setSwingPart(legRD, i, 0.105, 0.78, 0, -swing);
      setSwingPart(armLD, i, -0.265, 1.38 + bob, 0, -armSwing);
      setSwingPart(armRD, i, 0.265, 1.38 + bob, 0, armSwing);
    }
    for (const d of pedData) d.flush();
  };

  const updateCyclists = (dt: number, camX: number, camZ: number) => {
    for (let i = 0; i < CYCLISTS; i++) {
      const c = cyclists[i];
      c.x += c.dir * c.speed * dt;
      if (c.x > BIKE_END) c.x -= BIKE_END * 2;
      if (c.x < -BIKE_END) c.x += BIKE_END * 2;
      if (Math.abs(c.x - camX) > RANGE || Math.abs(c.z - camZ) > RANGE) {
        if (!c.hidden) {
          c.hidden = true;
          for (const d of bikeBodyData) d.setMatrix(i, zero);
          const hl = riderHeadDs[cycHead[i]];
          hl.tint.setMatrix(cycHeadSlot[i], zero);
          hl.fixed.setMatrix(cycHeadSlot[i], zero);
        }
        continue;
      }
      c.hidden = false;
      const s = Math.min(1, Math.max(0, (BIKE_END - Math.abs(c.x)) / 14));
      c.phase += dt * c.speed * 2.2;
      pos.set(c.x, 0.03, c.z);
      quat.fromAxisAngle(up, c.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      scl.set(s, s, s);
      root.compose(quat, pos, scl);
      // whole-rider sway (bike + body) around the contact patch
      const lean = Math.sin(c.phase) * 0.012;
      qLocal.fromAxisAngle(zAxis, lean);
      posL.set(0, 0, 0);
      bodyLocal.compose(qLocal, posL, one);
      bodyLocal.multiply(root, bodyLocal);
      wheelD.setMatrix(i, bodyLocal);
      setPart(frameD, i, bodyLocal);
      setPart(riderLegD, i, bodyLocal);
      setPart(riderArmD, i, bodyLocal);
      // torso + head share a tiny pedal bob
      const cycBob = Math.sin(c.phase * 2) * 0.012;
      torsoLocal.copy(bodyLocal);
      qLocal.identity();
      posL.set(0, cycBob, 0);
      const off = local.compose(qLocal, posL, one);
      torsoLocal.multiply(bodyLocal, off);
      setPart(upperD, i, torsoLocal);
      qLocal.fromAxisAngle(xAxis, -0.04 + Math.sin(c.phase) * 0.015);
      posL.set(0, -0.06 + cycBob, 0.03);
      headLocal.compose(qLocal, posL, one);
      headLocal.multiply(bodyLocal, headLocal);
      const head = riderHeadDs[cycHead[i]];
      head.tint.setMatrix(cycHeadSlot[i], headLocal);
      head.fixed.setMatrix(cycHeadSlot[i], headLocal);
    }
    for (const d of bikeData) d.flush();
  };

  updatePeds(0, 0, 0);
  updateCyclists(0, 0, 0);

  return {
    update(dt, camX, camZ) {
      if (dt <= 0) return;
      updatePeds(dt, camX, camZ);
      updateCyclists(dt, camX, camZ);
    },
  };
}
