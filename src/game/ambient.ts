import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD, getGroundY, type WorldData } from './layout';

export interface Ambient {
  update(dt: number): void;
}

const JACKETS = [0xef6a3a, 0x2f80ed, 0x9b51e0, 0x27ae60, 0xe2b93b, 0xe5e7eb, 0xd9534f, 0x16a085, 0xf2994a, 0x5dade2];
const PANTS = [0x27324a, 0x3b4252, 0x4a4e69, 0x5c4033, 0x2d3748, 0x1e293b];
const SKINS = [0xf2c79b, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const FRAMES = [0x22c55e, 0x0ea5e9, 0xf59e0b, 0xef4444, 0x64748b, 0x14b8a6];

const PED_INSET = 1.7;
// pull paths off the boulevard / MRT-corridor edges so walkers clear the street-tree rows at ±8.1
const TRUNK_INSET = 4.4;
const PEDS_PER_BLOCK = 2;
const CYCLISTS = 12;
const BIKE_END = 446;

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

function tube(r: number, a: [number, number, number], b: [number, number, number]): THREE.BufferGeometry {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const geo = new THREE.CylinderGeometry(r, r, va.distanceTo(vb), 6);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  geo.applyMatrix4(new THREE.Matrix4().compose(va.add(vb).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return geo;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0) geo.rotateX(rx);
  geo.translate(x, y, z);
  return geo;
}

interface Ped {
  loop: PedLoop;
  s: number;
  speed: number;
  dir: number;
  phase: number;
  yaw: number;
  x: number;
  y: number;
  z: number;
}

interface Cyclist {
  x: number;
  z: number;
  dir: number;
  speed: number;
}

export function buildAmbient(scene: THREE.Scene, world: WorldData): Ambient {
  const rng = mulberry32(20261216);
  const pickHex = (palette: number[]) => palette[Math.floor(rng() * palette.length) % palette.length];

  const paint = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });
  const color = new THREE.Color();

  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number) => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };

  // ---------- pedestrians on block sidewalks ----------
  const pedLoops: PedLoop[] = [];
  for (const b of world.blocks) {
    let x0 = b.x0 + PED_INSET;
    let x1 = b.x1 - PED_INSET;
    let z0 = b.z0 + PED_INSET;
    let z1 = b.z1 - PED_INSET;
    if (b.c === 2) x1 = b.x1 - TRUNK_INSET;
    if (b.c === 3) x0 = b.x0 + TRUNK_INSET;
    if (b.r === 2) z1 = b.z1 - TRUNK_INSET;
    if (b.r === 3) z0 = b.z0 + TRUNK_INSET;
    const w = x1 - x0;
    const h = z1 - z0;
    pedLoops.push({ x0, z0, x1, z1, w, h, perim: 2 * (w + h) });
  }

  const peds: Ped[] = [];
  for (const loop of pedLoops) {
    for (let k = 0; k < PEDS_PER_BLOCK; k++) {
      const s = rng() * loop.perim;
      const dir = rng() < 0.5 ? 1 : -1;
      const pt = loopPoint(loop, s);
      const yaw = Math.atan2(pt.dx * dir, pt.dz * dir);
      peds.push({
        loop,
        s,
        speed: 1.25 + rng() * 0.8,
        dir,
        phase: rng() * Math.PI * 2,
        yaw,
        x: pt.x,
        y: WORLD.slabH,
        z: pt.z,
      });
    }
  }
  const NP = peds.length;

  const torsoGeo = new THREE.BoxGeometry(0.42, 0.6, 0.26);
  torsoGeo.translate(0, 1.16, 0);
  const headGeo = new THREE.SphereGeometry(0.19, 10, 8);
  headGeo.translate(0, 1.66, 0);
  const legGeo = mergeGeometries(
    [
      new THREE.BoxGeometry(0.17, 0.7, 0.2).translate(0, -0.35, 0),
      new THREE.BoxGeometry(0.18, 0.12, 0.32).translate(0, -0.72, 0.05),
    ],
    false,
  )!;
  const armGeo = new THREE.BoxGeometry(0.13, 0.54, 0.15);
  armGeo.translate(0, -0.27, 0);

  const torsoM = instanced(torsoGeo, paint, NP);
  const headM = instanced(headGeo, paint, NP);
  const legLM = instanced(legGeo, paint, NP);
  const legRM = instanced(legGeo, paint, NP);
  const armLM = instanced(armGeo, paint, NP);
  const armRM = instanced(armGeo, paint, NP);
  const pedMeshes = [torsoM, headM, legLM, legRM, armLM, armRM];

  peds.forEach((_, i) => {
    const jacket = pickHex(JACKETS);
    const pants = pickHex(PANTS);
    const skin = pickHex(SKINS);
    torsoM.setColorAt(i, color.setHex(jacket));
    armLM.setColorAt(i, color);
    armRM.setColorAt(i, color);
    legLM.setColorAt(i, color.setHex(pants));
    legRM.setColorAt(i, color);
    headM.setColorAt(i, color.setHex(skin));
  });
  for (const m of pedMeshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;

  // ---------- cyclists on the boulevard bike lanes ----------
  const wheelGeo = mergeGeometries(
    [-0.56, 0.56].map((wz) => new THREE.TorusGeometry(0.33, 0.045, 6, 16).rotateY(Math.PI / 2).translate(0, 0.34, wz)),
    false,
  )!;
  const frameGeo = mergeGeometries(
    [
      tube(0.035, [0, 0.34, -0.56], [0, 0.36, -0.08]),
      tube(0.035, [0, 0.36, -0.08], [0, 0.93, -0.28]),
      tube(0.04, [0, 0.36, -0.08], [0, 0.98, 0.42]),
      tube(0.035, [0, 0.88, -0.26], [0, 0.95, 0.4]),
      tube(0.035, [0, 0.34, 0.56], [0, 0.86, 0.62]),
      tube(0.035, [0, 0.86, 0.62], [0, 1.02, 0.42]),
      box(0.52, 0.06, 0.07, 0, 1.04, 0.42),
      box(0.17, 0.07, 0.3, 0, 0.97, -0.3),
      box(0.32, 0.22, 0.24, 0, 0.86, 0.64),
    ],
    false,
  )!;
  const upperParts: THREE.BufferGeometry[] = [box(0.4, 0.58, 0.28, 0, 1.28, 0.02, 0.22)];
  const riderLegParts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.BoxGeometry(0.13, 0.52, 0.15);
    arm.translate(0, -0.26, 0);
    arm.rotateX(-0.65);
    arm.translate(sx * 0.27, 1.52, 0.06);
    upperParts.push(arm);
    const leg = new THREE.BoxGeometry(0.16, 0.62, 0.2);
    leg.translate(0, -0.31, 0);
    leg.rotateX(-0.6);
    leg.translate(sx * 0.13, 1.02, 0);
    riderLegParts.push(leg);
  }
  const upperGeo = mergeGeometries(upperParts, false)!;
  const riderLegGeo = mergeGeometries(riderLegParts, false)!;
  const riderHeadGeo = new THREE.SphereGeometry(0.2, 10, 8);
  riderHeadGeo.translate(0, 1.8, 0.16);

  const cyclists: Cyclist[] = [];
  for (let i = 0; i < CYCLISTS; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    cyclists.push({
      x: -BIKE_END + ((i + rng() * 0.8) / CYCLISTS) * BIKE_END * 2,
      z: dir > 0 ? 5.18 : -5.18,
      dir,
      speed: 5.2 + rng() * 2.2,
    });
  }
  const wheelM = instanced(wheelGeo, rubber, CYCLISTS);
  const frameM = instanced(frameGeo, paint, CYCLISTS);
  const upperM = instanced(upperGeo, paint, CYCLISTS);
  const riderLegM = instanced(riderLegGeo, paint, CYCLISTS);
  const riderHeadM = instanced(riderHeadGeo, paint, CYCLISTS);
  const bikeMeshes = [wheelM, frameM, upperM, riderLegM, riderHeadM];

  cyclists.forEach((_, i) => {
    frameM.setColorAt(i, color.setHex(pickHex(FRAMES)));
    upperM.setColorAt(i, color.setHex(pickHex(JACKETS)));
    riderLegM.setColorAt(i, color.setHex(pickHex(PANTS)));
    riderHeadM.setColorAt(i, color.setHex(pickHex(SKINS)));
  });
  for (const m of bikeMeshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;

  // ---------- per-frame transforms ----------
  const root = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const euler = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);

  const setSwing = (mesh: THREE.InstancedMesh, i: number, px: number, py: number, pz: number, rx: number) => {
    euler.set(rx, 0, 0);
    local.makeRotationFromEuler(euler);
    local.setPosition(px, py, pz);
    local.premultiply(root);
    mesh.setMatrixAt(i, local);
  };

  const updatePeds = (dt: number) => {
    for (let i = 0; i < NP; i++) {
      const p = peds[i];
      p.s += p.dir * p.speed * dt;
      const pt = loopPoint(p.loop, p.s);
      const targetYaw = Math.atan2(pt.dx * p.dir, pt.dz * p.dir);
      let d = targetYaw - p.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      p.yaw += d * (1 - Math.exp(-7 * dt));
      p.x = pt.x;
      p.z = pt.z;
      p.y = getGroundY(world, pt.x, pt.z);
      p.phase += dt * p.speed * 3.9;
      pos.set(p.x, p.y, p.z);
      quat.setFromAxisAngle(up, p.yaw);
      root.compose(pos, quat, one);
      torsoM.setMatrixAt(i, root);
      headM.setMatrixAt(i, root);
      const swing = Math.sin(p.phase) * 0.55;
      setSwing(legLM, i, -0.11, 0.86, 0, swing);
      setSwing(legRM, i, 0.11, 0.86, 0, -swing);
      setSwing(armLM, i, -0.28, 1.4, 0, -swing * 0.7);
      setSwing(armRM, i, 0.28, 1.4, 0, swing * 0.7);
    }
    for (const m of pedMeshes) m.instanceMatrix.needsUpdate = true;
  };

  const updateCyclists = (dt: number) => {
    for (let i = 0; i < CYCLISTS; i++) {
      const c = cyclists[i];
      c.x += c.dir * c.speed * dt;
      if (c.x > BIKE_END) c.x -= BIKE_END * 2;
      if (c.x < -BIKE_END) c.x += BIKE_END * 2;
      const s = Math.min(1, Math.max(0, (BIKE_END - Math.abs(c.x)) / 14));
      pos.set(c.x, 0.03, c.z);
      quat.setFromAxisAngle(up, c.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      scl.set(s, s, s);
      root.compose(pos, quat, scl);
      for (const m of bikeMeshes) m.setMatrixAt(i, root);
    }
    for (const m of bikeMeshes) m.instanceMatrix.needsUpdate = true;
  };

  updatePeds(0);
  updateCyclists(0);

  return {
    update(dt) {
      if (dt <= 0) return;
      updatePeds(dt);
      updateCyclists(dt);
    },
  };
}
