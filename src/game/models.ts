import * as THREE from 'three';
import type { LineDef, StopInfo } from './transit';
import type { DockDef, WarungDef } from './layout';

export const RIDE_FLOOR_Y = 0.86;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function setFittedFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  maxWidth: number,
  family: string,
): number {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && s > 10) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}

const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function makeSignTexture(text: string, bg: string, fg = '#ffffff', w = 512, h = 144): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = bg;
  roundRect(ctx, 5, 5, w - 10, h - 10, 24);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 6;
  roundRect(ctx, 11, 11, w - 22, h - 22, 18);
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFittedFont(ctx, text, 800, Math.round(h * 0.46), w - 56, FONT);
  ctx.fillText(text, w / 2, h / 2 + 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function makeLabelSprite(text: string, bg: string, fg: string, scale: number): THREE.Sprite {
  const w = 640;
  const h = 140;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = bg;
  roundRect(ctx, 4, 4, w - 8, h - 8, 34);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 5;
  roundRect(ctx, 9, 9, w - 18, h - 18, 28);
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFittedFont(ctx, text, 800, 72, w - 60, FONT);
  ctx.fillText(text, w / 2, h / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scale * (w / h), scale, 1);
  return sprite;
}

export interface CharacterModel {
  group: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  bike: THREE.Group;
}

function tube(a: [number, number, number], b: [number, number, number], r: number, mat: THREE.Material): THREE.Mesh {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const len = va.distanceTo(vb);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), mat);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  return mesh;
}

export function buildBikeMesh(): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.5, metalness: 0.15 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.85 });
  const wheelGeo = new THREE.TorusGeometry(0.33, 0.05, 8, 20);
  const rear = new THREE.Mesh(wheelGeo, dark);
  rear.position.set(0, 0.34, -0.56);
  rear.rotation.y = Math.PI / 2;
  const front = new THREE.Mesh(wheelGeo, dark);
  front.position.set(0, 0.34, 0.56);
  front.rotation.y = Math.PI / 2;
  g.add(rear, front);
  g.add(tube([0, 0.34, -0.56], [0, 0.36, -0.08], 0.035, frame));
  g.add(tube([0, 0.36, -0.08], [0, 0.93, -0.28], 0.035, frame));
  g.add(tube([0, 0.36, -0.08], [0, 0.98, 0.42], 0.04, frame));
  g.add(tube([0, 0.88, -0.26], [0, 0.95, 0.4], 0.035, frame));
  g.add(tube([0, 0.34, 0.56], [0, 0.86, 0.62], 0.035, frame));
  g.add(tube([0, 0.86, 0.62], [0, 1.02, 0.42], 0.035, frame));
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.07), dark);
  bar.position.set(0, 1.04, 0.42);
  g.add(bar);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.07, 0.3), dark);
  seat.position.set(0, 0.97, -0.3);
  g.add(seat);
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.26), frame);
  basket.position.set(0, 0.86, 0.66);
  g.add(basket);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}

export function buildCharacter(): CharacterModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const skin = new THREE.MeshStandardMaterial({ color: 0xf2c79b, roughness: 0.8 });
  const jacket = new THREE.MeshStandardMaterial({ color: 0xff7a2f, roughness: 0.7 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x27324a, roughness: 0.85 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x1f1f24, roughness: 0.9 });
  const pack = new THREE.MeshStandardMaterial({ color: 0x2b3a55, roughness: 0.8 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.7 });

  const mkLeg = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.16, 0.92, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.82, 0.28), pants);
    leg.position.y = -0.41;
    pivot.add(leg);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.4), shoe);
    foot.position.set(0, -0.84, 0.06);
    pivot.add(foot);
    body.add(pivot);
    return pivot;
  };
  const leftLeg = mkLeg(-1);
  const rightLeg = mkLeg(1);

  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.22, 0.33), pants);
  hips.position.set(0, 0.98, 0);
  body.add(hips);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.74, 0.36), jacket);
  torso.position.set(0, 1.32, 0);
  body.add(torso);

  const mkArm = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.41, 1.58, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 0.22), jacket);
    arm.position.y = -0.31;
    pivot.add(arm);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.16, 0.16), skin);
    hand.position.y = -0.69;
    pivot.add(hand);
    body.add(pivot);
    return pivot;
  };
  const leftArm = mkArm(-1);
  const rightArm = mkArm(1);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.12, 8), skin);
  neck.position.set(0, 1.72, 0);
  body.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), skin);
  head.position.set(0, 1.92, 0);
  body.add(head);

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.238, 16, 12), hair);
  hairCap.position.set(0, 1.975, -0.035);
  hairCap.scale.set(1.02, 0.92, 1.02);
  body.add(hairCap);

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.5, 0.2), pack);
  backpack.position.set(0, 1.34, -0.3);
  body.add(backpack);

  const bike = buildBikeMesh();
  bike.visible = false;
  group.add(bike);

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });

  return { group, body, leftLeg, rightLeg, leftArm, rightArm, bike };
}

export function buildVehicle(line: LineDef): THREE.Group {
  const group = new THREE.Group();
  const w = line.carW;
  const len = line.carLen;
  const h = line.carH;
  const bodyMat = new THREE.MeshStandardMaterial({ color: line.colorHex, roughness: 0.45, metalness: 0.15 });
  const roofColor = line.mode === 'tram' ? 0xf1e9d8 : line.mode === 'bus' ? 0xe5e7eb : 0xd5dde6;
  const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1c2027, roughness: 0.85 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.9 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbfe4ff,
    transparent: true,
    opacity: 0.22,
    roughness: 0.1,
    metalness: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xdbe3ec, roughness: 0.9, emissive: 0x8fa3b8, emissiveIntensity: 0.35 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff7d6, emissive: 0xffedb0, emissiveIntensity: 1.4 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xb91c1c, emissiveIntensity: 0.8 });

  const wallTop = 1.82;
  const roofBottom = h - 0.16;
  const pillarH = roofBottom - wallTop;
  const pillarY = wallTop + pillarH / 2;
  const pillarZ = [-len / 2 + 0.08, -len / 6, len / 6, len / 2 - 0.08];

  for (let k = 0; k < line.cars; k++) {
    const car = new THREE.Group();
    car.position.z = -(k * (len + line.carGap) + len / 2);

    const under = new THREE.Mesh(new THREE.BoxGeometry(w - 0.25, 0.3, len - 0.8), darkMat);
    under.position.y = 0.24;
    car.add(under);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(w, 0.52, len), bodyMat);
    skirt.position.y = 0.58;
    car.add(skirt);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.24, 0.05, len - 0.24), floorMat);
    floor.position.y = 0.86;
    car.add(floor);

    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, len), bodyMat);
      wall.position.set(sx * (w / 2 - 0.06), 1.32, 0);
      car.add(wall);
    }
    for (const sz of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.0, 0.12), bodyMat);
      wall.position.set(0, 1.32, sz * (len / 2 - 0.06));
      car.add(wall);
    }

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.13, len + 0.03), stripeMat);
    stripe.position.y = 1.52;
    car.add(stripe);

    for (const sx of [-1, 1]) {
      for (const pz of pillarZ) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.15, pillarH, 0.17), bodyMat);
        pillar.position.set(sx * (w / 2 - 0.09), pillarY, pz);
        car.add(pillar);
      }
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.05, pillarH - 0.06, len - 0.3), glassMat);
      glass.position.set(sx * (w / 2 - 0.07), pillarY, 0);
      car.add(glass);
    }
    for (const sz of [-1, 1]) {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(w - 0.26, pillarH - 0.06, 0.05), glassMat);
      glass.position.set(0, pillarY, sz * (len / 2 - 0.07));
      car.add(glass);
    }

    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.18, len + 0.06), roofMat);
    roof.position.y = h - 0.09;
    car.add(roof);

    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(w - 0.2, 0.03, len - 0.3), ceilingMat);
    ceiling.position.y = h - 0.19;
    car.add(ceiling);

    const roofUnit = new THREE.Mesh(new THREE.BoxGeometry(w * 0.46, 0.2, len * 0.3), roofMat);
    roofUnit.position.y = h + 0.09;
    car.add(roofUnit);

    for (const sx of [-1, 1]) {
      const light = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.07), headMat);
      light.position.set(sx * (w / 4), 0.62, len / 2 + 0.02);
      car.add(light);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.07), tailMat);
      tail.position.set(sx * (w / 4), 0.62, -len / 2 - 0.02);
      car.add(tail);
      for (const wz of [-1, 1]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.24, 12), darkMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(sx * (w / 2 - 0.1), 0.3, wz * (len / 2 - 1.9));
        car.add(wheel);
      }
    }

    car.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material !== glassMat) m.castShadow = true;
    });
    group.add(car);
  }
  return group;
}

export function buildStopProp(stop: StopInfo, groundY: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(stop.x, groundY, stop.z);
  const lineColor = new THREE.Color(stop.lineColor);
  const padMat = new THREE.MeshStandardMaterial({ color: 0xc7ced6, roughness: 0.9 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
  const accentMat = new THREE.MeshStandardMaterial({ color: lineColor, roughness: 0.55 });
  const roofMat = new THREE.MeshStandardMaterial({ color: lineColor.clone().multiplyScalar(0.92), roughness: 0.5 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x9a6b45, roughness: 0.8 });

  const yaw = Math.atan2(stop.tangentX, stop.tangentZ);
  const trackDX = stop.px - stop.x;
  const trackDZ = stop.pz - stop.z;
  // local +X after rotY(yaw) maps to world (tz, -tx)
  const sideSign = Math.sign(trackDX * stop.tangentZ - trackDZ * stop.tangentX) || 1;

  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(2.9, 0.1, stop.canopy ? 12.6 : 2.6),
    stop.canopy ? padMat : new THREE.MeshStandardMaterial({ color: lineColor.clone().multiplyScalar(0.5), roughness: 0.9 }),
  );
  pad.position.y = 0.05;
  pad.rotation.y = yaw;
  pad.receiveShadow = true;
  g.add(pad);

  if (stop.canopy) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.13, 12.6), accentMat);
    edge.position.set(sideSign * 1.15, 0.065, 0);
    edge.rotation.y = yaw;
    g.add(edge);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.16, 12.8), roofMat);
    roof.position.y = 3.38;
    roof.rotation.y = yaw;
    roof.castShadow = true;
    g.add(roof);

    const fascia = new THREE.Mesh(new THREE.BoxGeometry(3.56, 0.3, 12.86), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }));
    fascia.position.y = 3.22;
    fascia.rotation.y = yaw;
    g.add(fascia);

    for (const pz of [-5.6, 0, 5.6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.3, 0.14), darkMat);
      post.position.set(-sideSign * 1.25, 1.65, pz);
      post.rotation.y = yaw;
      g.add(post);
    }

    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 2.2), benchMat);
    bench.position.set(-sideSign * 1.0, 0.58, 1.5);
    bench.rotation.y = yaw;
    g.add(bench);
  } else {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 0.42), benchMat);
    bench.position.set(0, 0.56, 0.75);
    bench.rotation.y = yaw;
    g.add(bench);
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.36), darkMat);
    leg1.position.set(-0.5, 0.33, 0.75);
    const leg2 = leg1.clone();
    leg2.position.x = 0.5;
    g.add(leg1, leg2);
  }

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.0, 8), darkMat);
  pole.position.set(0, 1.5, 0);
  pole.castShadow = true;
  g.add(pole);

  const signTex = makeSignTexture(`${stop.lineCode} · ${stop.name}`, stop.lineColor);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 0.7),
    new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide, transparent: true, toneMapped: false }),
  );
  sign.position.set(0, 3.25, 0);
  sign.rotation.y = stop.facing;
  g.add(sign);

  return g;
}

export function buildDockProp(dock: DockDef, groundY: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(dock.x, groundY, dock.z);
  g.rotation.y = dock.rot;

  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(4.6, 0.1, 2.8),
    new THREE.MeshStandardMaterial({ color: 0x2f855a, roughness: 0.85 }),
  );
  pad.position.y = 0.05;
  pad.receiveShadow = true;
  g.add(pad);

  const bikeSpots: [number, number, number][] = [
    [-1.25, -0.35, 1.68],
    [0.05, 0.25, 1.5],
    [1.25, -0.2, 1.62],
  ];
  for (const [bx, bz, rot] of bikeSpots) {
    const bike = buildBikeMesh();
    bike.position.set(bx, 0.08, bz);
    bike.rotation.y = rot;
    g.add(bike);
  }

  const dark = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.9, 8), dark);
  pole.position.set(-1.95, 1.45, -1.0);
  g.add(pole);
  const tex = makeSignTexture('SEPEDA', '#059669');
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 0.56),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true, toneMapped: false }),
  );
  sign.position.set(-1.95, 3.05, -1.0);
  g.add(sign);

  return g;
}

export function buildWarungProp(warung: WarungDef, groundY: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(warung.x, groundY, warung.z);
  g.rotation.y = warung.rot;

  const wood = new THREE.MeshStandardMaterial({ color: 0x8b5e3c, roughness: 0.85 });
  const woodLight = new THREE.MeshStandardMaterial({ color: 0xdcb98a, roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4b3524, roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xd9532b, roughness: 0.7 });

  const counter = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.95, 0.85), wood);
  counter.position.set(0, 0.58, 0);
  counter.castShadow = true;
  g.add(counter);
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.08, 1.05), woodLight);
  top.position.set(0, 1.1, 0);
  g.add(top);
  for (const sx of [-1.1, 1.1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6), dark);
    p.position.set(sx, 1.25, -0.5);
    g.add(p);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.1, 1.9), roofMat);
  roof.position.set(0, 2.38, -0.05);
  roof.rotation.x = 0.1;
  roof.castShadow = true;
  g.add(roof);
  const tex = makeSignTexture('KOPI', '#78350f', '#fde68a');
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 0.48),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true, toneMapped: false }),
  );
  sign.position.set(0, 2.78, 0.1);
  g.add(sign);
  return g;
}
