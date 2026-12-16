import { Mat4, Quat, Transform, Vec3, type Mesh } from 'ogl';
import { WORLD, type WorldData } from './layout';
import {
  GeoBuilder,
  boxGeo,
  instancedMesh,
  makeInstanced,
  setLitMaterial,
  sphereGeo,
  torusGeo,
  trs,
  tubeGeo,
  xformGeo,
  type Gfx,
  type InstancedData,
  type RawGeo,
} from './render';

export interface Ambient {
  update(dt: number, camX: number, camZ: number): void;
}

const JACKETS = [0xef6a3a, 0x2f80ed, 0x9b51e0, 0x27ae60, 0xe2b93b, 0xe5e7eb, 0xd9534f, 0x16a085, 0xf2994a, 0x5dade2];
const PANTS = [0x27324a, 0x3b4252, 0x4a4e69, 0x5c4033, 0x2d3748, 0x1e293b];
const SKINS = [0xf2c79b, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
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

function moved(g: RawGeo, x: number, y: number, z: number): RawGeo {
  return xformGeo(g, trs(x, y, z));
}

function rotatedX(g: RawGeo, rx: number): RawGeo {
  return xformGeo(g, trs(0, 0, 0, 0, 1, rx));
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

  const torsoRaw = new GeoBuilder().add(boxGeo(0.42, 0.6, 0.26), trs(0, 1.16, 0)).build();
  const headRaw = new GeoBuilder().add(sphereGeo(0.19, 8, 6), trs(0, 1.66, 0)).build();
  const legRaw = new GeoBuilder()
    .add(boxGeo(0.17, 0.7, 0.2), trs(0, -0.35, 0))
    .add(boxGeo(0.18, 0.12, 0.32), trs(0, -0.72, 0.05))
    .build();
  const armRaw = new GeoBuilder().add(boxGeo(0.13, 0.54, 0.15), trs(0, -0.27, 0)).build();

  const torsoD = makeInstanced(gl, torsoRaw, NP, true);
  const headD = makeInstanced(gl, headRaw, NP, true);
  const legLD = makeInstanced(gl, legRaw, NP, true);
  const legRD = makeInstanced(gl, legRaw, NP, true);
  const armLD = makeInstanced(gl, armRaw, NP, true);
  const armRD = makeInstanced(gl, armRaw, NP, true);
  const pedData = [torsoD, headD, legLD, legRD, armLD, armRD];
  for (const d of pedData) {
    const mesh: Mesh = instancedMesh(gfx, d, gfx.litInstColor, true);
    setLitMaterial(mesh, gfx.litInstColor, [1, 1, 1]);
    scene.addChild(mesh);
  }

  peds.forEach((_, i) => {
    const jacket = pickHex(JACKETS);
    const pants = pickHex(PANTS);
    const skin = pickHex(SKINS);
    torsoD.setColor(i, jacket);
    armLD.setColor(i, jacket);
    armRD.setColor(i, jacket);
    legLD.setColor(i, pants);
    legRD.setColor(i, pants);
    headD.setColor(i, skin);
  });

  // ---------- cyclists on the boulevard bike lanes ----------
  const wheelGeo = new GeoBuilder()
    .add(torusGeo(0.33, 0.045, 6, 16), trs(0, 0.34, -0.56, Math.PI / 2))
    .add(torusGeo(0.33, 0.045, 6, 16), trs(0, 0.34, 0.56, Math.PI / 2))
    .build();
  const frameGeo = new GeoBuilder()
    .add(tubeGeo([0, 0.34, -0.56], [0, 0.36, -0.08], 0.035, 6))
    .add(tubeGeo([0, 0.36, -0.08], [0, 0.93, -0.28], 0.035, 6))
    .add(tubeGeo([0, 0.36, -0.08], [0, 0.98, 0.42], 0.04, 6))
    .add(tubeGeo([0, 0.88, -0.26], [0, 0.95, 0.4], 0.035, 6))
    .add(tubeGeo([0, 0.34, 0.56], [0, 0.86, 0.62], 0.035, 6))
    .add(tubeGeo([0, 0.86, 0.62], [0, 1.02, 0.42], 0.035, 6))
    .add(boxGeo(0.52, 0.06, 0.07), trs(0, 1.04, 0.42))
    .add(boxGeo(0.17, 0.07, 0.3), trs(0, 0.97, -0.3))
    .add(boxGeo(0.32, 0.22, 0.24), trs(0, 0.86, 0.64))
    .build();

  const upperB = new GeoBuilder();
  upperB.add(boxGeo(0.4, 0.58, 0.28), trs(0, 1.28, 0.02, 0, 1, 0.22));
  const riderLegB = new GeoBuilder();
  for (const sx of [-1, 1]) {
    upperB.add(moved(rotatedX(moved(boxGeo(0.13, 0.52, 0.15), 0, -0.26, 0), -0.65), sx * 0.27, 1.52, 0.06));
    riderLegB.add(moved(rotatedX(moved(boxGeo(0.16, 0.62, 0.2), 0, -0.31, 0), -0.6), sx * 0.13, 1.02, 0));
  }
  const upperGeo = upperB.build();
  const riderLegGeo = riderLegB.build();
  const riderHeadGeo = new GeoBuilder().add(sphereGeo(0.2, 8, 6), trs(0, 1.8, 0.16)).build();

  const cyclists: Cyclist[] = [];
  for (let i = 0; i < CYCLISTS; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    cyclists.push({
      x: -BIKE_END + ((i + rng() * 0.8) / CYCLISTS) * BIKE_END * 2,
      z: dir > 0 ? 5.18 : -5.18,
      dir,
      speed: 5.2 + rng() * 2.2,
      hidden: false,
    });
  }
  const wheelD = makeInstanced(gl, wheelGeo, CYCLISTS, false);
  const frameD = makeInstanced(gl, frameGeo, CYCLISTS, true);
  const upperD = makeInstanced(gl, upperGeo, CYCLISTS, true);
  const riderLegD = makeInstanced(gl, riderLegGeo, CYCLISTS, true);
  const riderHeadD = makeInstanced(gl, riderHeadGeo, CYCLISTS, true);
  const bikeData = [wheelD, frameD, upperD, riderLegD, riderHeadD];

  const wheelMesh = instancedMesh(gfx, wheelD, gfx.litInst, true);
  setLitMaterial(wheelMesh, gfx.litInst, 0x1f2937);
  scene.addChild(wheelMesh);
  for (const d of [frameD, upperD, riderLegD, riderHeadD]) {
    const mesh: Mesh = instancedMesh(gfx, d, gfx.litInstColor, true);
    setLitMaterial(mesh, gfx.litInstColor, [1, 1, 1]);
    scene.addChild(mesh);
  }

  cyclists.forEach((_, i) => {
    frameD.setColor(i, pickHex(FRAMES));
    upperD.setColor(i, pickHex(JACKETS));
    riderLegD.setColor(i, pickHex(PANTS));
    riderHeadD.setColor(i, pickHex(SKINS));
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
  const one = new Vec3(1, 1, 1);

  const setSwing = (d: InstancedData, i: number, px: number, py: number, pz: number, rx: number) => {
    qLocal.fromAxisAngle(xAxis, rx);
    posL.set(px, py, pz);
    local.compose(qLocal, posL, one);
    local.multiply(root, local);
    d.setMatrix(i, local);
  };

  const updatePeds = (dt: number, camX: number, camZ: number) => {
    for (let i = 0; i < NP; i++) {
      const p = peds[i];
      p.s += p.dir * p.speed * dt;
      const pt = loopPoint(p.loop, p.s);
      if (Math.abs(pt.x - camX) > RANGE || Math.abs(pt.z - camZ) > RANGE) {
        if (!p.hidden) {
          p.hidden = true;
          for (const d of pedData) d.setMatrix(i, zero);
        }
        continue;
      }
      p.hidden = false;
      const targetYaw = Math.atan2(pt.dx * p.dir, pt.dz * p.dir);
      let d = targetYaw - p.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      p.yaw += d * (1 - Math.exp(-7 * dt));
      p.phase += dt * p.speed * 3.9;
      pos.set(pt.x, p.y, pt.z);
      quat.fromAxisAngle(up, p.yaw);
      root.compose(quat, pos, one);
      torsoD.setMatrix(i, root);
      headD.setMatrix(i, root);
      const swing = Math.sin(p.phase) * 0.55;
      setSwing(legLD, i, -0.11, 0.86, 0, swing);
      setSwing(legRD, i, 0.11, 0.86, 0, -swing);
      setSwing(armLD, i, -0.28, 1.4, 0, -swing * 0.7);
      setSwing(armRD, i, 0.28, 1.4, 0, swing * 0.7);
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
          for (const d of bikeData) d.setMatrix(i, zero);
        }
        continue;
      }
      c.hidden = false;
      const s = Math.min(1, Math.max(0, (BIKE_END - Math.abs(c.x)) / 14));
      pos.set(c.x, 0.03, c.z);
      quat.fromAxisAngle(up, c.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      scl.set(s, s, s);
      root.compose(quat, pos, scl);
      for (const d of bikeData) d.setMatrix(i, root);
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
