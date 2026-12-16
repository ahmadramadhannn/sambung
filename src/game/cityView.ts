import { Mesh, Transform, Vec3, type Camera } from 'ogl';
import {
  WORLD,
  getGroundY,
  TOWER_CENTER,
  type WorldData,
  type BlockKind,
  type LabelTone,
} from './layout';
import type { LineDef } from './transit';
import { buildStopProp, buildDockProp, buildWarungProp, makeLabelSprite } from './models';
import {
  GeoBuilder,
  boxGeo,
  cylGeo,
  icosaGeo,
  instancedMesh,
  makeGeometry,
  makeInstanced,
  planeXZ,
  setLitMaterial,
  solid,
  sphereGeo,
  trs,
  type Gfx,
  type RawGeo,
} from './render';

const ROADS = WORLD.roads as readonly number[];

export interface CityVisuals {
  update(camera: Camera, focusX: number, focusZ: number): void;
}

const Y_ROAD = 0.03;
const Y_CORRIDOR = 0.055;
const Y_BIKE = 0.08;
const Y_RAIL = 0.105;
const Y_DASH = 0.13;

const INNER_COLORS: Record<BlockKind, number> = {
  residential: 0xa9b598,
  commercial: 0xbdb7ab,
  downtown: 0xc4bfb5,
  campus: 0x98b277,
  market: 0xb9ad9d,
  warehouse: 0xaaa69d,
  park: 0x7cab5c,
  alun: 0x9dbf76,
  tower: 0xb7b2a8,
};

const TONES: Record<LabelTone, [string, string]> = {
  nature: ['rgba(21,94,52,0.92)', '#ecfdf5'],
  civic: ['rgba(30,64,175,0.92)', '#eff6ff'],
  market: ['rgba(154,52,18,0.92)', '#fff7ed'],
  tower: ['rgba(8,51,68,0.92)', '#ecfeff'],
  industrial: ['rgba(51,65,85,0.92)', '#f8fafc'],
};

function addRect(b: GeoBuilder, x0: number, x1: number, z0: number, z1: number, y: number) {
  b.add(planeXZ(x1 - x0, z1 - z0), trs((x0 + x1) / 2, y, (z0 + z1) / 2));
}

export function buildCity(gfx: Gfx, scene: Transform, world: WorldData, lines: LineDef[]): CityVisuals {
  const gl = gfx.gl;

  // Flat coplanar-ish layers: at long range 24-bit depth quantizes small height gaps
  // to ties, so draw order decides. renderOrder keeps ascending height order; with
  // LEQUAL the later (higher) layer always wins the tie regardless of mesh ids.
  // sky dome
  const sky = new Mesh(gl, {
    geometry: makeGeometry(gl, sphereGeo(900, 24, 14)),
    program: gfx.sky,
    frustumCulled: false,
    renderOrder: -10,
  });
  scene.addChild(sky);

  // base ground
  {
    const ground = solid(gfx, planeXZ(2800, 2800), 0x84a35e);
    ground.renderOrder = -5;
    scene.addChild(ground);
  }

  // roads (merged, non overlapping)
  const roads = new GeoBuilder();
  for (const rx of ROADS) addRect(roads, rx - 6, rx + 6, -454, 454, Y_ROAD);
  for (const rz of ROADS) {
    addRect(roads, -454, ROADS[0] - 6, rz - 6, rz + 6, Y_ROAD);
    addRect(roads, ROADS[6] + 6, 454, rz - 6, rz + 6, Y_ROAD);
    for (let i = 0; i < ROADS.length - 1; i++) {
      addRect(roads, ROADS[i] + 6, ROADS[i + 1] - 6, rz - 6, rz + 6, Y_ROAD);
    }
  }
  {
    const roadsMesh = solid(gfx, roads.build(), 0x40454e);
    roadsMesh.renderOrder = 1;
    scene.addChild(roadsMesh);
  }

  // rail corridors
  const corridors = new GeoBuilder();
  addRect(corridors, -2.5, 2.5, -366, 366, Y_CORRIDOR);
  addRect(corridors, -366, 366, -2.5, 2.5, Y_CORRIDOR);
  {
    const corridorsMesh = solid(gfx, corridors.build(), 0x353a42);
    corridorsMesh.renderOrder = 2;
    scene.addChild(corridorsMesh);
  }

  const rails = new GeoBuilder();
  for (const rx of [-1.1, 1.1]) addRect(rails, rx - 0.09, rx + 0.09, -366, 366, Y_RAIL);
  for (const rz of [-1.1, 1.1]) addRect(rails, -366, 366, rz - 0.09, rz + 0.09, Y_RAIL);
  {
    const railsMesh = solid(gfx, rails.build(), 0xc3ccd6);
    railsMesh.renderOrder = 4;
    scene.addChild(railsMesh);
  }

  // bike lanes on boulevard
  const bikeLanes = new GeoBuilder();
  for (const rz of [
    [4.5, 5.86],
    [-5.86, -4.5],
  ]) {
    addRect(bikeLanes, -452, 452, rz[0], rz[1], Y_BIKE);
  }
  {
    const bikeMesh = solid(gfx, bikeLanes.build(), 0x2f9e63);
    bikeMesh.renderOrder = 3;
    scene.addChild(bikeMesh);
  }

  // lane dashes
  const dashList: { x: number; z: number; rot: number }[] = [];
  for (const rz of ROADS) {
    if (rz === 0) continue;
    for (let x = -442; x <= 442; x += 9) {
      if (ROADS.some((rx) => Math.abs(x - rx) < 12)) continue;
      dashList.push({ x, z: rz, rot: 0 });
    }
  }
  for (const rx of ROADS) {
    if (rx === 0) continue;
    for (let z = -442; z <= 442; z += 9) {
      if (ROADS.some((rz) => Math.abs(z - rz) < 12)) continue;
      dashList.push({ x: rx, z, rot: Math.PI / 2 });
    }
  }
  {
    const data = makeInstanced(gl, planeXZ(0.32, 2.4), dashList.length, false);
    dashList.forEach((d, i) => data.setMatrix(i, trs(d.x, Y_DASH, d.z, d.rot)));
    data.flush();
    const mesh = instancedMesh(gfx, data, gfx.litInst, false);
    setLitMaterial(mesh, gfx.litInst, 0xe2e6ea);
    mesh.renderOrder = 5;
    scene.addChild(mesh);
  }

  // block slabs
  {
    const data = makeInstanced(gl, boxGeo(1, 1, 1), world.blocks.length, false);
    world.blocks.forEach((b, i) => {
      data.setMatrix(
        i,
        trs((b.x0 + b.x1) / 2, WORLD.slabH / 2, (b.z0 + b.z1) / 2, 0, [b.x1 - b.x0, WORLD.slabH, b.z1 - b.z0]),
      );
    });
    data.flush();
    const mesh = instancedMesh(gfx, data, gfx.litInst, false);
    setLitMaterial(mesh, gfx.litInst, 0xb9b4a8);
    mesh.renderOrder = 6;
    scene.addChild(mesh);
  }

  // inner block planes
  {
    const byKind = new Map<BlockKind, GeoBuilder>();
    for (const b of world.blocks) {
      let gb = byKind.get(b.kind);
      if (!gb) {
        gb = new GeoBuilder();
        byKind.set(b.kind, gb);
      }
      gb.add(planeXZ(b.ix1 - b.ix0, b.iz1 - b.iz0), trs((b.ix0 + b.ix1) / 2, WORLD.innerH, (b.iz0 + b.iz1) / 2));
    }
    for (const [kind, gb] of byKind) {
      const mesh = solid(gfx, gb.build(), INNER_COLORS[kind]);
      mesh.renderOrder = 7;
      scene.addChild(mesh);
    }
  }

  // buildings
  {
    const data = makeInstanced(gl, boxGeo(1, 1, 1), world.buildings.length, true);
    world.buildings.forEach((b, i) => {
      data.setMatrix(i, trs(b.x, WORLD.innerH + b.h / 2, b.z, 0, [b.hw * 2, b.h, b.hd * 2]));
      data.setColor(i, b.color);
    });
    data.flush();
    const mesh = instancedMesh(gfx, data, gfx.building, true);
    setLitMaterial(mesh, gfx.building, [1, 1, 1]);
    scene.addChild(mesh);
  }

  // trees
  {
    const n = world.trees.length;
    const trunkD = makeInstanced(gl, cylGeo(0.2, 0.3, 2.8, 6), n, false);
    const crownD = makeInstanced(gl, icosaGeo(1, 1), n, true);
    world.trees.forEach((t, i) => {
      const base = getGroundY(world, t.x, t.z);
      trunkD.setMatrix(i, trs(t.x, base + 1.4 * t.s, t.z, 0, t.s));
      crownD.setMatrix(i, trs(t.x, base + 3.8 * t.s, t.z, 0, [2.25 * t.s, 2.5 * t.s, 2.25 * t.s]));
      crownD.setColor(i, t.tint);
    });
    trunkD.flush();
    crownD.flush();
    const trunkMesh = instancedMesh(gfx, trunkD, gfx.litInst, true);
    setLitMaterial(trunkMesh, gfx.litInst, 0x6b4a2f);
    const crownMesh = instancedMesh(gfx, crownD, gfx.litInstColor, true);
    setLitMaterial(crownMesh, gfx.litInstColor, [1, 1, 1]);
    scene.addChild(trunkMesh);
    scene.addChild(crownMesh);
  }

  // lamps
  {
    const n = world.lamps.length;
    const poleD = makeInstanced(gl, cylGeo(0.07, 0.1, 5.2, 6), n, false);
    const headD = makeInstanced(gl, boxGeo(0.5, 0.16, 0.72), n, false);
    world.lamps.forEach((l, i) => {
      const base = getGroundY(world, l.x, l.z);
      poleD.setMatrix(i, trs(l.x, base + 2.6, l.z));
      const dir = l.z < 0 ? 1 : -1;
      headD.setMatrix(i, trs(l.x, base + 5.25, l.z + dir * 0.3));
    });
    poleD.flush();
    headD.flush();
    const poleMesh = instancedMesh(gfx, poleD, gfx.litInst, true);
    setLitMaterial(poleMesh, gfx.litInst, 0x3a4048);
    const headMesh = instancedMesh(gfx, headD, gfx.litInst, false);
    setLitMaterial(headMesh, gfx.litInst, 0xfff3c9, 0xffe6a3, 0.65);
    scene.addChild(poleMesh);
    scene.addChild(headMesh);
  }

  // Menara Lestari
  {
    const g = new Transform();
    g.position.set(TOWER_CENTER.x, WORLD.innerH, TOWER_CENTER.z);
    const addPart = (
      raw: RawGeo,
      color: number,
      y: number,
      opts: { emissive?: number; emissiveIntensity?: number; castShadow?: boolean } = {},
    ) => {
      const mesh = solid(gfx, raw, color, {
        emissive: opts.emissive,
        emissiveIntensity: opts.emissiveIntensity ?? 1.2,
        castShadow: opts.castShadow ?? true,
      });
      mesh.position.y = y;
      g.addChild(mesh);
    };
    addPart(cylGeo(23, 23, 0.12, 32), 0xc6ccd3, 0.06);
    addPart(boxGeo(28, 14, 28), 0x8fa3b5, 7.1);
    addPart(boxGeo(28.6, 0.8, 28.6), 0x38bdf8, 14.2, { emissive: 0x0ea5e9 });
    addPart(boxGeo(19, 88, 19), 0x4f7d9c, 58.4);
    addPart(boxGeo(13, 16, 13), 0x6f9bb8, 110.4);
    addPart(cylGeo(0.5, 0.95, 22, 8), 0xcfd8e0, 129.4);
    addPart(sphereGeo(1.1, 12, 8), 0xff8a8a, 141.2, { emissive: 0xf87171, emissiveIntensity: 2.2, castShadow: false });
    scene.addChild(g);
  }

  // fountains
  for (const f of world.fountains) {
    const g = new Transform();
    g.position.set(f.x, WORLD.innerH, f.z);
    const r = f.r;
    const add = (raw: RawGeo, color: number, y: number, castShadow = false) => {
      const mesh = solid(gfx, raw, color, { castShadow });
      mesh.position.y = y;
      g.addChild(mesh);
    };
    add(cylGeo(r, r * 0.94, 0.72, 20), 0xb9b3a7, 0.36, true);
    add(cylGeo(r * 0.86, r * 0.86, 0.1, 20), 0x4aa3d8, 0.7);
    add(cylGeo(0.45, 0.65, 2.0, 10), 0xcfc9bd, 1.6);
    add(cylGeo(1.35, 0.8, 0.32, 14), 0xcfc9bd, 2.72);
    scene.addChild(g);
  }

  // landmark labels
  const billboards: Mesh[] = [];
  for (const lb of world.labels) {
    const [bg, fg] = TONES[lb.tone];
    const sprite = makeLabelSprite(gfx, lb.text, bg, fg, lb.scale);
    sprite.position.set(lb.x, lb.y, lb.z);
    scene.addChild(sprite);
    billboards.push(sprite);
  }

  // perimeter hedge
  {
    const hedge = new GeoBuilder();
    for (const sz of [-450, 450]) hedge.add(boxGeo(900, 1.1, 1.3), trs(0, 0.55, sz));
    for (const sx of [-450, 450]) hedge.add(boxGeo(1.3, 1.1, 900), trs(sx, 0.55, 0));
    scene.addChild(solid(gfx, hedge.build(), 0x4e7c39));
  }

  // station props
  for (const line of lines) {
    for (const stop of line.stops) {
      scene.addChild(buildStopProp(gfx, stop, getGroundY(world, stop.x, stop.z)));
    }
  }
  for (const dock of world.docks) {
    scene.addChild(buildDockProp(gfx, dock, getGroundY(world, dock.x, dock.z)));
  }
  for (const w of world.warungs) {
    scene.addChild(buildWarungProp(gfx, w, getGroundY(world, w.x, w.z)));
  }

  const focus = new Vec3();
  const shadowCam = gfx.shadowCam;
  const sunOffset = gfx.sunOffset;
  return {
    update(camera, fx, fz) {
      sky.position.copy(camera.position);
      for (const b of billboards) b.quaternion.copy(camera.quaternion);
      shadowCam.position.set(fx + sunOffset[0], sunOffset[1], fz + sunOffset[2]);
      shadowCam.lookAt(focus.set(fx, 0, fz));
      shadowCam.updateMatrixWorld();
    },
  };
}
