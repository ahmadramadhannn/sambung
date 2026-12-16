import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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

const ROADS = WORLD.roads as readonly number[];

export interface CityVisuals {
  update(camPos: THREE.Vector3, focusX: number, focusZ: number): void;
}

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

function flatMat(color: number, offset: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.92,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -offset,
    polygonOffsetUnits: -offset,
  });
}

function rectGeo(x0: number, x1: number, z0: number, z1: number, y: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return g;
}

function makeBuildingMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSbWorld;\nvarying vec3 vSbNormal;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 sbW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sbW = instanceMatrix * sbW;
        #endif
        sbW = modelMatrix * sbW;
        vSbWorld = sbW.xyz;
        vec3 sbN = normal;
        #ifdef USE_INSTANCING
          sbN = mat3(instanceMatrix) * sbN;
        #endif
        vSbNormal = normalize(mat3(modelMatrix) * sbN);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSbWorld;\nvarying vec3 vSbNormal;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 sbBase = diffuseColor.rgb;
          vec3 sbN = normalize(vSbNormal);
          float sbWall = 1.0 - step(0.5, abs(sbN.y));
          float sbSideX = step(0.5, abs(sbN.x));
          float sbU = mix(vSbWorld.x, vSbWorld.z, sbSideX);
          float sbV = vSbWorld.y;
          vec2 sbG = vec2(sbU / 3.0, sbV / 3.3);
          vec2 sbCell = floor(sbG);
          vec2 sbF = fract(sbG);
          float sbWin = step(0.18, sbF.x) * step(sbF.x, 0.82) * step(0.22, sbF.y) * step(sbF.y, 0.8);
          sbWin *= step(1.4, sbV) * sbWall;
          float sbRnd = fract(sin(dot(sbCell, vec2(12.9898, 78.233))) * 43758.5453);
          vec3 sbGlass = mix(vec3(0.13, 0.19, 0.26), vec3(0.40, 0.55, 0.66), sbF.y * 0.6 + sbRnd * 0.3);
          vec3 sbLit = vec3(1.0, 0.83, 0.52);
          vec3 sbWinCol = mix(sbGlass, sbLit, step(0.8, sbRnd) * 0.85);
          vec3 sbWallCol = sbBase * (0.9 + 0.1 * step(0.5, fract(sbV / 3.3)));
          sbWallCol *= mix(0.84, 1.0, step(3.3, sbV));
          vec3 sbRoof = sbBase * 0.7;
          vec3 sbCol = mix(sbWallCol, sbRoof, step(0.5, sbN.y));
          sbCol = mix(sbCol, sbWinCol, sbWin);
          diffuseColor.rgb = sbCol;
        }`,
      );
  };
  return mat;
}

export function buildCity(scene: THREE.Scene, world: WorldData, lines: LineDef[]): CityVisuals {
  scene.fog = new THREE.Fog(0xe9dfcd, 300, 1150);

  // sky dome
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3f7fce) },
      midColor: { value: new THREE.Color(0x8fc0ec) },
      horizonColor: { value: new THREE.Color(0xf3e3c8) },
    },
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 topColor; uniform vec3 midColor; uniform vec3 horizonColor; varying vec3 vDir;
      void main() {
        float h = clamp(normalize(vDir).y, -0.2, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.22, h));
        col = mix(col, topColor, smoothstep(0.18, 0.72, h));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 14), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);

  // lights
  const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x8a7f6a, 0.95);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.near = 10;
  sc.far = 720;
  sc.left = -135;
  sc.right = 135;
  sc.top = 135;
  sc.bottom = -135;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.5;
  scene.add(sun);
  scene.add(sun.target);
  const sunOffset = new THREE.Vector3(-200, 310, 115);

  // base ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(2800, 2800),
    new THREE.MeshStandardMaterial({ color: 0x84a35e, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // roads (merged, non overlapping)
  const roadGeos: THREE.BufferGeometry[] = [];
  for (const rx of ROADS) roadGeos.push(rectGeo(rx - 6, rx + 6, -454, 454, 0.02));
  for (const rz of ROADS) {
    roadGeos.push(rectGeo(-454, ROADS[0] - 6, rz - 6, rz + 6, 0.02));
    roadGeos.push(rectGeo(ROADS[6] + 6, 454, rz - 6, rz + 6, 0.02));
    for (let i = 0; i < ROADS.length - 1; i++) {
      roadGeos.push(rectGeo(ROADS[i] + 6, ROADS[i + 1] - 6, rz - 6, rz + 6, 0.02));
    }
  }
  const roadGeo = mergeGeometries(roadGeos, false)!;
  const roadMesh = new THREE.Mesh(roadGeo, flatMat(0x40454e, 1));
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // rail corridors
  const mrtRail = new THREE.Mesh(rectGeo(-2.5, 2.5, -366, 366, 0.022), flatMat(0x353a42, 2));
  mrtRail.receiveShadow = true;
  scene.add(mrtRail);
  for (const rx of [-1.1, 1.1]) {
    const rail = new THREE.Mesh(rectGeo(rx - 0.09, rx + 0.09, -366, 366, 0.03), flatMat(0xc3ccd6, 3));
    scene.add(rail);
  }
  const lrtRail = new THREE.Mesh(rectGeo(-366, 366, -2.5, 2.5, 0.024), flatMat(0x353a42, 2));
  lrtRail.receiveShadow = true;
  scene.add(lrtRail);
  for (const rz of [-1.1, 1.1]) {
    const rail = new THREE.Mesh(rectGeo(-366, 366, rz - 0.09, rz + 0.09, 0.032), flatMat(0xc3ccd6, 3));
    scene.add(rail);
  }

  // bike lanes on boulevard
  for (const rz of [[4.5, 5.86], [-5.86, -4.5]]) {
    const lane = new THREE.Mesh(rectGeo(-452, 452, rz[0], rz[1], 0.028), flatMat(0x2f9e63, 2));
    lane.receiveShadow = true;
    scene.add(lane);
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
  const dashMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.32, 2.4).rotateX(-Math.PI / 2),
    flatMat(0xe2e6ea, 4),
    dashList.length,
  );
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    dashList.forEach((d, i) => {
      q.setFromAxisAngle(up, d.rot);
      m.compose(new THREE.Vector3(d.x, 0.034, d.z), q, new THREE.Vector3(1, 1, 1));
      dashMesh.setMatrixAt(i, m);
    });
    dashMesh.instanceMatrix.needsUpdate = true;
  }
  scene.add(dashMesh);

  // block slabs
  const slabMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xb9b4a8, roughness: 0.95 }),
    world.blocks.length,
  );
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    world.blocks.forEach((b, i) => {
      m.compose(
        new THREE.Vector3((b.x0 + b.x1) / 2, WORLD.slabH / 2, (b.z0 + b.z1) / 2),
        q,
        new THREE.Vector3(b.x1 - b.x0, WORLD.slabH, b.z1 - b.z0),
      );
      slabMesh.setMatrixAt(i, m);
    });
    slabMesh.instanceMatrix.needsUpdate = true;
  }
  slabMesh.receiveShadow = true;
  scene.add(slabMesh);

  // inner block planes
  const innerMats = new Map<BlockKind, THREE.MeshStandardMaterial>();
  for (const b of world.blocks) {
    let mat = innerMats.get(b.kind);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: INNER_COLORS[b.kind], roughness: 0.95 });
      innerMats.set(b.kind, mat);
    }
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(b.ix1 - b.ix0, b.iz1 - b.iz0), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set((b.ix0 + b.ix1) / 2, WORLD.innerH, (b.iz0 + b.iz1) / 2);
    plane.receiveShadow = true;
    scene.add(plane);
  }

  // buildings
  const bMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), makeBuildingMaterial(), world.buildings.length);
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    world.buildings.forEach((b, i) => {
      m.compose(
        new THREE.Vector3(b.x, WORLD.innerH + b.h / 2, b.z),
        q,
        new THREE.Vector3(b.hw * 2, b.h, b.hd * 2),
      );
      bMesh.setMatrixAt(i, m);
      bMesh.setColorAt(i, col.setHex(b.color));
    });
    bMesh.instanceMatrix.needsUpdate = true;
    if (bMesh.instanceColor) bMesh.instanceColor.needsUpdate = true;
  }
  bMesh.castShadow = true;
  bMesh.receiveShadow = true;
  scene.add(bMesh);

  // trees
  {
    const n = world.trees.length;
    const trunkMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.2, 0.3, 2.8, 6),
      new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.95 }),
      n,
    );
    const crownMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }),
      n,
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    world.trees.forEach((t, i) => {
      const base = getGroundY(world, t.x, t.z);
      m.compose(new THREE.Vector3(t.x, base + 1.4 * t.s, t.z), q, new THREE.Vector3(t.s, t.s, t.s));
      trunkMesh.setMatrixAt(i, m);
      m.compose(
        new THREE.Vector3(t.x, base + 3.8 * t.s, t.z),
        q,
        new THREE.Vector3(2.25 * t.s, 2.5 * t.s, 2.25 * t.s),
      );
      crownMesh.setMatrixAt(i, m);
      crownMesh.setColorAt(i, col.setHex(t.tint));
    });
    trunkMesh.instanceMatrix.needsUpdate = true;
    crownMesh.instanceMatrix.needsUpdate = true;
    if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
    trunkMesh.castShadow = true;
    crownMesh.castShadow = true;
    scene.add(trunkMesh, crownMesh);
  }

  // lamps
  {
    const n = world.lamps.length;
    const poleMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.07, 0.1, 5.2, 6),
      new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.7 }),
      n,
    );
    const headMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.5, 0.16, 0.72),
      new THREE.MeshStandardMaterial({ color: 0xfff3c9, emissive: 0xffe6a3, emissiveIntensity: 0.65, roughness: 0.5 }),
      n,
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    world.lamps.forEach((l, i) => {
      const base = getGroundY(world, l.x, l.z);
      m.compose(new THREE.Vector3(l.x, base + 2.6, l.z), q, new THREE.Vector3(1, 1, 1));
      poleMesh.setMatrixAt(i, m);
      const dir = l.z < 0 ? 1 : -1;
      m.compose(new THREE.Vector3(l.x, base + 5.25, l.z + dir * 0.3), q, new THREE.Vector3(1, 1, 1));
      headMesh.setMatrixAt(i, m);
    });
    poleMesh.instanceMatrix.needsUpdate = true;
    headMesh.instanceMatrix.needsUpdate = true;
    poleMesh.castShadow = true;
    scene.add(poleMesh, headMesh);
  }

  // Menara Lestari
  {
    const g = new THREE.Group();
    g.position.set(TOWER_CENTER.x, WORLD.innerH, TOWER_CENTER.z);
    const add = (geo: THREE.BufferGeometry, color: number, y: number, opts: { emissive?: number; metal?: number; rough?: number } = {}) => {
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color,
          roughness: opts.rough ?? 0.6,
          metalness: opts.metal ?? 0.15,
          emissive: opts.emissive ?? 0x000000,
          emissiveIntensity: opts.emissive ? 1.2 : 0,
        }),
      );
      mesh.position.y = y;
      mesh.castShadow = true;
      g.add(mesh);
      return mesh;
    };
    add(new THREE.CylinderGeometry(23, 23, 0.12, 32), 0xc6ccd3, 0.06, { rough: 0.9 });
    add(new THREE.BoxGeometry(28, 14, 28), 0x8fa3b5, 7.1, { rough: 0.55 });
    add(new THREE.BoxGeometry(28.6, 0.8, 28.6), 0x38bdf8, 14.2, { emissive: 0x0ea5e9 });
    add(new THREE.BoxGeometry(19, 88, 19), 0x4f7d9c, 58.4, { rough: 0.35, metal: 0.3 });
    add(new THREE.BoxGeometry(13, 16, 13), 0x6f9bb8, 110.4, { rough: 0.4, metal: 0.25 });
    add(new THREE.CylinderGeometry(0.5, 0.95, 22, 8), 0xcfd8e0, 129.4);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0xff8a8a, emissive: 0xf87171, emissiveIntensity: 2.2 }),
    );
    beacon.position.y = 141.2;
    g.add(beacon);
    scene.add(g);
  }

  // fountains
  for (const f of world.fountains) {
    const g = new THREE.Group();
    g.position.set(f.x, WORLD.innerH, f.z);
    const r = f.r;
    const basin = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r * 0.94, 0.72, 20),
      new THREE.MeshStandardMaterial({ color: 0xb9b3a7, roughness: 0.85 }),
    );
    basin.position.y = 0.36;
    basin.castShadow = true;
    basin.receiveShadow = true;
    g.add(basin);
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.1, 20),
      new THREE.MeshStandardMaterial({ color: 0x4aa3d8, roughness: 0.15, metalness: 0.2 }),
    );
    water.position.y = 0.7;
    g.add(water);
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.65, 2.0, 10),
      new THREE.MeshStandardMaterial({ color: 0xcfc9bd, roughness: 0.8 }),
    );
    pillar.position.y = 1.6;
    g.add(pillar);
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 0.8, 0.32, 14),
      new THREE.MeshStandardMaterial({ color: 0xcfc9bd, roughness: 0.8 }),
    );
    bowl.position.y = 2.72;
    g.add(bowl);
    scene.add(g);
  }

  // landmark labels
  for (const lb of world.labels) {
    const [bg, fg] = TONES[lb.tone];
    const sprite = makeLabelSprite(lb.text, bg, fg, lb.scale);
    sprite.position.set(lb.x, lb.y, lb.z);
    scene.add(sprite);
  }

  // perimeter hedge
  {
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x4e7c39, roughness: 0.95 });
    for (const sz of [-450, 450]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(900, 1.1, 1.3), hedgeMat);
      h.position.set(0, 0.55, sz);
      scene.add(h);
    }
    for (const sx of [-450, 450]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.1, 900), hedgeMat);
      h.position.set(sx, 0.55, 0);
      scene.add(h);
    }
  }

  // station props
  for (const line of lines) {
    for (const stop of line.stops) {
      const gy = getGroundY(world, stop.x, stop.z);
      scene.add(buildStopProp(stop, gy));
    }
  }
  for (const dock of world.docks) {
    scene.add(buildDockProp(dock, getGroundY(world, dock.x, dock.z)));
  }
  for (const w of world.warungs) {
    scene.add(buildWarungProp(w, getGroundY(world, w.x, w.z)));
  }

  return {
    update(camPos, fx, fz) {
      sky.position.copy(camPos);
      sun.target.position.set(fx, 0, fz);
      sun.position.copy(sun.target.position).add(sunOffset);
      sun.target.updateMatrixWorld();
    },
  };
}
