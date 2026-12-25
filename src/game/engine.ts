import { Camera, Euler, Mesh, Quat, Renderer, Transform, Vec3 } from 'ogl';
import {
  WORLD,
  generateWorld,
  createCollision,
  getGroundY,
  getLocation,
  isInWater,
  resolveCircleObb,
  DOCK_DEFS,
  WARUNG_DEFS,
  FOUNTAIN_DEFS,
  TOWER_CENTER,
  type WorldData,
  type AvoidPoint,
  type DockDef,
  type WarungDef,
} from './layout';
import { VIEW } from './worldMeta';
import { PLACES, getPlaceById, placeColliders, type PlaceDef } from './places';
import {
  LINES,
  VehicleSim,
  atGradeRailTopY,
  buildK1AltTrack,
  buildM2AltTrack,
  elevatedRailY,
  isBoardable,
  stationHasFourTracks,
  stationTrackCount,
  stopVehicleDestination,
  type AltTrackDef,
  type StopInfo,
} from './transit';
import {
  clusterId,
  destinationOptions,
  formatDuration,
  formatEta,
  formatRupiah,
  planJourney,
  type JourneyOption,
  type JourneyPlan,
} from './journey';
import { buildCity, elevatedGroundExitPoint, elevatedLiftWorld, type CityVisuals } from './cityView';
import {
  comfortDeltaPerSec,
  createComfortSampler,
  surfaceSpeedMult,
  type ComfortSample,
  type ComfortSampler,
  type NetworkShadeStats,
} from './comfort';
import { createSlicer } from './schedule';
import { buildAmbient, type Ambient } from './ambient';
import {
  buildCharacter,
  buildVehicle,
  isRailCanopyStop,
  isRailMode,
  playerVehicleSeat,
  railStationLayout,
  stationColliders,
  stationHouseAnchor,
  stopFrame,
  stopLocal,
  worldToStopLocal,
  RIDE_FLOOR_Y,
  BIKE_RIG,
  type CharacterModel,
  type VehicleRig,
} from './models';
import {
  RIG,
  buildJumpPose,
  buildStandPose,
  buildStridePose,
  dampPose,
  makePose,
  solve2Bone,
  solveArmTarget,
  type Pose, TAU, strideCycleLength } from './rig';
import { boxGeo, createGfx, cylGeo, GeoBuilder, lin3, makeGeometry, ringGeo, scale3, trs, type GameMesh, type Gfx, type GL } from './render';
import { useGame, type FastTravelOffer, type PromptState, type RideState, type StopBoardEntry } from './store';
import { buildWayZones, wayZoneLevel, type WayFeature, type WayStopSeed, type WayZone } from './wayfinding';
import {
  activeCarTrafficRatio,
  activeFleetCount,
  computeLineDemand,
  DEFAULT_DISRUPTIONS,
  effectiveLineSpeed,
  expectedHeadwaySimMinutes,
  formatClock,
  getPersona,
  INFRA_META,
  isLineBlocked,
  isLineDisrupted,
  isLineInService,
  isRuralLine,
  lineInfraGrade,
  serviceHoursFor,
  SIM_MIN_PER_REAL_SEC,
} from './simulation';
import type { MapSource } from './minimap';
import {
  disposeAmbientAudio,
  playArrivalChime,
  playCrossingBell,
  playDoorCloseChime,
  playTapBeep,
  playTicketChime,
  playTrainBell,
  playVehicleHorn,
  updateAmbientAudio,
} from './audio';

const MOVE = {
  walk: 3.8,
  sprint: 5.6,
  bike: 7.2,
  bikeReverse: 2.8,
  radius: 0.45,
  bikeRadius: 0.55,
  jumpV: 6.2,
  gravity: 17,
};

const CAM = {
  eye: 1.62,
  thirdH: 1.55,
  dist: 6.2,
  minDist: 2.8,
  maxDist: 12,
  minPitch: -0.42,
  maxPitch: 1.12,
  sens: 0.0024,
};

const SPAWN = { x: 22, z: 110, yaw: Math.atan2(-22, 10) };

const INTERACT_R = { stop: 6.5, dock: 4.8, warung: 4.6, gate: 2.6, ticket: 2.5, place: 4.8 };

const MODE_WORD: Record<string, string> = { mrt: 'MRT', lrt: 'LRT', train: 'Kereta', tram: 'Trem', bus: 'bus', angkot: 'angkot' };
const MODE_LABEL: Record<string, string> = { mrt: 'MRT', lrt: 'LRT', train: 'Kereta Komuter', tram: 'Trem', bus: 'TransKota', angkot: 'Angkot Desa' };

type Target =
  | { kind: 'stop'; stop: StopInfo }
  | { kind: 'lift'; stop: StopInfo; goingUp: boolean; gy: number; topY: number; padX: number; padZ: number }
  | { kind: 'gate'; stop: StopInfo; role: 'in' | 'out' }
  | { kind: 'ticket'; stop: StopInfo }
  | { kind: 'dock'; dock: DockDef }
  | { kind: 'warung'; warung: WarungDef }
  | { kind: 'place'; place: PlaceDef };

interface StopView {
  stop: StopInfo;
  ring: Mesh;
}

interface TicketView {
  stop: StopInfo;
  ring: Mesh;
  elevatedOnly?: boolean;
}

interface GateView {
  stop: StopInfo;
  ring: Mesh;
  role: 'in' | 'out';
  elevatedOnly?: boolean;
}

interface LiftView {
  stop: StopInfo;
  padX: number;
  padZ: number;
  gy: number;
  topY: number;
  ring: Mesh;
}

interface RingView {
  x: number;
  z: number;
  ring: Mesh;
}

function damp(cur: number, target: number, lambda: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

function dampAngle(cur: number, target: number, lambda: number, dt: number): number {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * (1 - Math.exp(-lambda * dt));
}

function approach(cur: number, target: number, maxDelta: number): number {
  if (Math.abs(target - cur) <= maxDelta) return target;
  return cur + Math.sign(target - cur) * maxDelta;
}

function chainVisible(node: Transform): boolean {
  if (!node.visible) return false;
  let n = node.parent;
  while (n) {
    if (!n.visible) return false;
    n = n.parent;
  }
  return true;
}

export class GameEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: Renderer;
  private readonly gl: GL;
  private gfx!: Gfx;
  private readonly scene: Transform;
  private readonly camera: Camera;
  private world!: WorldData;
  private collision!: ReturnType<typeof createCollision>;
  private visuals!: CityVisuals;
  private ambient!: Ambient;
  private comfortSampler: ComfortSampler | null = null;
  private readonly vehicles: { sim: VehicleSim; rig: VehicleRig; slotIndex: number }[] = [];
  private readonly vehicleSims: VehicleSim[] = [];
  private readonly shadowCasters: GameMesh[] = [];
  private charModel!: CharacterModel;
  private readonly stopViews: StopView[] = [];
  private readonly altStopViews: { stop: StopInfo; x: number; z: number; ring: Mesh }[] = [];
  private readonly altTracks: AltTrackDef[] = [];
  private readonly gateViews: GateView[] = [];
  private readonly liftViews: LiftView[] = [];
  private readonly ticketViews: TicketView[] = [];
  private readonly fareBarriers: { stop: StopInfo; lz: number; minLx: number; maxLx: number; cos: number; sin: number }[] = [];
  private readonly dockViews: RingView[] = [];
  private readonly warungViews: RingView[] = [];
  private readonly placeViews: { place: PlaceDef; ring: Mesh }[] = [];
  private vdWalkAcc = 0;
  private vdWaitAcc = 0;
  private vdFlushTimer = 0.5;
  // in-world waypoint: a light column and bobbing arrow over the platform to walk to next
  private readonly guideGroup = new Transform();
  private readonly guideColor = [0.22, 0.74, 0.97];
  private guideArrow!: Mesh;
  private guideStopId: string | null = null;
  // in-world 3D mission beacon above target pickup/dropoff stop
  private readonly missionBeaconGroup = new Transform();
  private readonly missionBeaconColor = [0.98, 0.75, 0.14];
  private missionBeaconGem!: Mesh;
  private missionBeaconKey = '';
  private stopBoardTimer = 0;
  private lastStopBoardKey = '';
  private wayZones: WayZone[] = [];
  private wayfindingTimer = 0;
  private lastWayfindingKey = '';
  private readonly flowGroup = new Transform();
  private readonly flowChevrons: { mesh: Mesh; color: [number, number, number]; opacity: number }[] = [];
  private readonly levelArrows: { mesh: Mesh; color: [number, number, number]; opacity: number }[] = [];
  private interiorNavTarget: { x: number; y: number; z: number; color: number } | null = null;
  private interiorVerticals: { x: number; y: number; z: number; dir: 1 | -1; color: number }[] = [];
  private readonly keys = new Set<string>();
  private readonly lookVec = new Vec3();
  private lastFrame = 0;
  private resizeObs: ResizeObserver | null = null;
  private dprScale = 1;
  private frameMs = 16;
  private dprTimer = 3;
  private readonly fixedRes = new URLSearchParams(window.location.search).has('fixedres');

  private player = { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw, footY: 0, yOff: 0, vy: 0, air: false };
  private camYaw = SPAWN.yaw;
  private camYawTarget = SPAWN.yaw;
  private camPitch = 0.24;
  private camPitchTarget = 0.24;
  private camDist = CAM.dist;
  private camDistTarget = CAM.dist;
  private readonly camPosSmooth = new Vec3(SPAWN.x, 4, SPAWN.z + 6);
  private readonly camLookSmooth = new Vec3(SPAWN.x, 1.5, SPAWN.z);
  private camSmoothInit = false;
  private rideLookYaw = 0;

  private riding: { vehicleIdx: number } | null = null;
  private activeJourney: { plan: JourneyPlan; legIndex: number } | null = null;
  private journeyStartClock = 0;
  private journeyNormalMin = 0;
  private journeyPaidRp = 0;
  private rideAlign = false;
  private announcedApproachStopKey = '';
  private announcedArriveStopKey = '';
  private announcedNextStopKey = '';
  private announcedDoorCloseKey = '';
  private dragActive = false;
  private dragMoved = false;
  private dragPointerId = -1;
  private lastDragX = 0;
  private lastDragY = 0;
  private suppressNextClick = false;
  private waitingStop: StopInfo | null = null;
  private fastWait = false;
  private crowdingSkippedOnce = false;
  private bumpedVehicleIdx = -1;
  private onBike = false;
  private bikeSpeed = 0;
  private lastSafe = { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw };
  private saveTimer = 0;
  private weatherTimer = 110;
  private messyEventTimer = 65;

  private targetNow: Target | null = null;
  private promptNow: PromptState | null = null;
  private fastTravelNow: FastTravelOffer | null = null;
  private fastTravelCooldown = 0;
  private lastGateBumpAt = -99;

  private lastPromptKey = '';
  private lastFastTravelKey = '';
  private lastRideKey = '';
  private lastJourneyKey = '';
  private lastWaitingKey = '';
  private lastLocKey = '';
  private lastBike: boolean | null = null;
  private locTimer = 0;
  private taskTimer = 0;
  private comfortSyncTimer = 0;
  private comfort = 100;
  private lastComfortBoostNonce = 0;
  private lastResetNonce = 0;
  private lastComfortKey = '';
  private lastComfortWarnAt = -99;
  private lastComfortSample: ComfortSample | null = null;
  private crossingBellTimer = 0;
  private globalHornTimer = 1.8;
  private ambientHornTimer = 3.2;
  private readonly vehicleHornTimers: number[] = [];
  private animPhase = 0;
  private gaitSpeed = 0;
  private bikeWheelAngle = 0;
  private bikeCrankAngle = 0;
  private landTimer = 0;
  private landKick = 0;
  private rideMotion = 0;
  private rigPose: Pose = makePose();
  private time = 0;
  private raf = 0;
  private disposed = false;
  private readonly modesTried = new Set<string>();

  constructor(mount: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'game-canvas';
    mount.appendChild(this.canvas);

    this.renderer = new Renderer({
      canvas: this.canvas,
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: Math.min(window.devicePixelRatio || 1, 1.5),
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.gl = this.renderer.gl;
    this.scene = new Transform();
    this.camera = new Camera(this.gl, {
      fov: 56,
      aspect: window.innerWidth / window.innerHeight,
      near: 0.3,
      far: VIEW.far,
    });
  }

  async init(): Promise<void> {
    const co = createSlicer();
    await co.wait();
    this.gfx = await createGfx(this.gl);
    if (this.disposed) return;
    const avoid: AvoidPoint[] = [];
    for (const line of LINES) {
      for (const st of line.stops) {
        avoid.push({ x: st.x, z: st.z, r: line.mode === 'train' ? 14 : 4.5 });
        const layout = railStationLayout(st, 0);
        if (layout) {
          avoid.push({ x: layout.gateX, z: layout.gateZ, r: line.mode === 'train' ? 8.5 : 5.5 });
          avoid.push({ x: layout.gateOutX, z: layout.gateOutZ, r: line.mode === 'train' ? 7.5 : 4.8 });
        }
        if (isRailCanopyStop(st)) {
          const house = stationHouseAnchor(st);
          avoid.push({ x: house.x, z: house.z, r: 10.5 });
        } else if (line.mode === 'train') {
          const house = stationHouseAnchor(st);
          avoid.push({ x: house.x, z: house.z, r: 12 });
          const forecourt = stopLocal(st, -stopFrame(st).sideSign * 4.85, 11.5);
          avoid.push({ x: forecourt.x, z: forecourt.z, r: 7.5 });
        }
        if (line.mode === 'train') {
          const opp = stopLocal(st, stopFrame(st).sideSign * (stationHasFourTracks(st) ? 20 : 12), 0);
          avoid.push({ x: opp.x, z: opp.z, r: 9.5 });
        } else if (st.lineId === 'm2' && isRailCanopyStop(st)) {
          const opp = stopLocal(st, stopFrame(st).sideSign * (stationHasFourTracks(st) ? 16 : 10.5), 0);
          avoid.push({ x: opp.x, z: opp.z, r: 6.5 });
        }
        if (st.lineId === 'mrt' || st.lineId === 'lrt' || st.lineId === 'm2') {
          const liftTop = elevatedRailY(st.lineId) + RIDE_FLOOR_Y;
          const useEnd = (st.lineId === 'mrt' || st.lineId === 'lrt') && stationHasFourTracks(st);
          const stairFoot = elevatedGroundExitPoint(st, 0, liftTop, useEnd);
          avoid.push({ x: stairFoot.x, z: stairFoot.z, r: 4.0 });
          const lw = elevatedLiftWorld(st, 0, liftTop, useEnd);
          avoid.push({ x: lw.padX, z: lw.padZ, r: 3.2 });
          avoid.push({ x: lw.towerX, z: lw.towerZ, r: 2.4 });
          if (useEnd) {
            const sideFoot = elevatedGroundExitPoint(st, 0, liftTop, false);
            avoid.push({ x: sideFoot.x, z: sideFoot.z, r: 3.5 });
          }
        }
      }
    }
    for (const d of DOCK_DEFS) avoid.push({ x: d.x, z: d.z, r: 5 });
    for (const w of WARUNG_DEFS) avoid.push({ x: w.x, z: w.z, r: 4.5 });
    for (const f of FOUNTAIN_DEFS) avoid.push({ x: f.x, z: f.z, r: f.r + 2 });
    for (const pl of PLACES) {
      avoid.push({ x: pl.x, z: pl.z, r: Math.max(pl.hw, pl.hd) + 4.5 });
      avoid.push({ x: pl.doorX, z: pl.doorZ, r: 4.5 });
    }
    avoid.push({ x: TOWER_CENTER.x, z: TOWER_CENTER.z, r: 22 });
    this.world = generateWorld(avoid);
    this.comfortSampler = createComfortSampler(this.world, LINES);
    if (co.due()) await co.wait();
    if (this.disposed) return;
    const stCol = stationColliders(LINES.flatMap((line) => line.stops));
    this.collision = createCollision(
      [...this.world.colliders, ...stCol.boxes, ...placeColliders()],
      [...this.world.circles, ...stCol.circles],
    );
    for (const stop of LINES.flatMap((line) => line.stops)) {
      const layout = railStationLayout(stop, 0);
      if (!layout) continue;
      const { yaw } = stopFrame(stop);
      this.fareBarriers.push({
        stop,
        lz: layout.barrierLz,
        minLx: layout.barrierMinLx,
        maxLx: layout.barrierMaxLx,
        cos: Math.cos(yaw),
        sin: Math.sin(yaw),
      });
    }
    if (co.due()) await co.wait();
    if (this.disposed) return;
    this.visuals = await buildCity(this.gfx, this.scene, this.world, LINES);
    if (this.disposed) return;

    const initPolicies = useGame.getState().policies;
    for (const line of LINES) {
      for (let i = 0; i < line.vehicleCount; i++) {
        if (co.due()) await co.wait();
        if (this.disposed) return;
        const sim = new VehicleSim(line, line.phases[i % line.phases.length]);
        sim.active = i < activeFleetCount(line, initPolicies);
        const rig = buildVehicle(this.gfx, line);
        rig.root.visible = sim.active;
        this.scene.addChild(rig.root);
        this.vehicles.push({ sim, rig, slotIndex: i });
        this.vehicleSims.push(sim);
        this.vehicleHornTimers.push(2 + i * 1.3);
      }
      if (line.id === 'k1' || line.id === 'm2') {
        const alt = line.id === 'k1' ? buildK1AltTrack(line) : buildM2AltTrack(line);
        this.altTracks.push(alt);
        for (let i = 0; i < alt.phases.length; i++) {
          if (co.due()) await co.wait();
          if (this.disposed) return;
          const sim = new VehicleSim(line, alt.phases[i], alt);
          sim.active = i < activeFleetCount(line, initPolicies);
          const rig = buildVehicle(this.gfx, line);
          rig.root.visible = sim.active;
          this.scene.addChild(rig.root);
          this.vehicles.push({ sim, rig, slotIndex: i });
          this.vehicleSims.push(sim);
          this.vehicleHornTimers.push(3.5 + i * 1.4);
        }
      }
    }

    if (co.due()) await co.wait();
    if (this.disposed) return;
    this.ambient = buildAmbient(this.gfx, this.scene, this.world, this.vehicleSims);
    if (co.due()) await co.wait();
    if (this.disposed) return;

    const savedPlayer = useGame.getState().savedPlayer;
    if (savedPlayer) {
      this.player.x = savedPlayer.x;
      this.player.z = savedPlayer.z;
      this.player.yaw = savedPlayer.yaw;
      this.camYaw = savedPlayer.yaw;
      this.camYawTarget = savedPlayer.yaw;
      this.lastSafe = { ...savedPlayer };
    }

    this.charModel = buildCharacter(this.gfx);
    this.charModel.group.position.set(this.player.x, 0, this.player.z);
    this.scene.addChild(this.charModel.group);
    this.player.footY = this.visuals.resolveInfraGround(
      this.player.x,
      this.player.z,
      getGroundY(this.world, this.player.x, this.player.z),
      useGame.getState().infra,
    );

    this.buildRings();
    this.buildWayfinding();
    this.buildInteriorIndicators();
    this.buildGuideMarker();
    this.buildMissionBeacon();
    this.collectShadowCasters();
    this.bindEvents();
    this.onResize();

    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private buildRings() {
    const geo = makeGeometry(this.gl, ringGeo(1.25, 1.62, 30), { tint: false });
    const smallGeo = makeGeometry(this.gl, ringGeo(0.74, 1.0, 24), { tint: false });
    const makeRing = (x: number, z: number, color: number, small = false, yOff = 0.07) => {
      const gy = getGroundY(this.world, x, z);
      const ring = new Mesh(this.gl, { geometry: small ? smallGeo : geo, program: this.gfx.unlit, renderOrder: 2 });
      const col = lin3(color);
      ring.onBeforeRender(() => {
        this.gfx.unlit.uniforms.uColor.value = col;
        this.gfx.unlit.uniforms.uOpacity.value = 0.85;
      });
      ring.position.set(x, gy + yOff, z);
      ring.visible = false;
      this.scene.addChild(ring);
      return ring;
    };
    for (const line of LINES) {
      for (const stop of line.stops) {
        this.stopViews.push({ stop, ring: makeRing(stop.x, stop.z, line.colorHex) });
        const gy = getGroundY(this.world, stop.x, stop.z);
        const layout = railStationLayout(stop, gy);
        if (layout) {
          this.gateViews.push({
            stop,
            role: 'in',
            ring: makeRing(layout.gateX, layout.gateZ, 0x10b981, true, 0.14),
          });
          this.gateViews.push({
            stop,
            role: 'out',
            ring: makeRing(layout.gateOutX, layout.gateOutZ, 0x0ea5e9, true, 0.14),
          });
          if ((stop.lineId === 'mrt' || stop.lineId === 'lrt') && stationHasFourTracks(stop)) {
            const top = elevatedRailY(stop.lineId) + RIDE_FLOOR_Y;
            const endPos = elevatedGroundExitPoint(stop, gy, top, true);
            this.gateViews.push({
              stop,
              role: 'in',
              elevatedOnly: true,
              ring: makeRing(endPos.x, endPos.z, 0x10b981, true, 0.14),
            });
            const frame = stopFrame(stop);
            const tOff = frame.sideSign * 1.9;
            const tkPos = {
              x: endPos.x + Math.cos(frame.yaw) * tOff,
              z: endPos.z - Math.sin(frame.yaw) * tOff,
            };
            this.ticketViews.push({
              stop,
              elevatedOnly: true,
              ring: makeRing(tkPos.x, tkPos.z, 0x0ea5e9, true, 0.14),
            });
          }
          this.ticketViews.push({ stop, ring: makeRing(layout.ticketX, layout.ticketZ, 0x0ea5e9, true, 0.14) });
        }
        if (stop.lineId === 'mrt' || stop.lineId === 'lrt' || stop.lineId === 'm2') {
          const liftTop = elevatedRailY(stop.lineId) + RIDE_FLOOR_Y;
          const useEnd = (stop.lineId === 'mrt' || stop.lineId === 'lrt') && stationHasFourTracks(stop);
          const lw = elevatedLiftWorld(stop, gy, liftTop, useEnd);
          this.liftViews.push({
            stop,
            padX: lw.padX,
            padZ: lw.padZ,
            gy: lw.gy,
            topY: lw.topY,
            ring: makeRing(lw.padX, lw.padZ, 0x38bdf8, true, 0.14),
          });
        }
      }
    }
    for (const alt of this.altTracks) {
      const lineColor = LINES.find((l) => l.id === alt.lineId)?.colorHex ?? 0x38bdf8;
      for (const ast of alt.stops) {
        this.altStopViews.push({
          stop: ast.stop,
          x: ast.platX,
          z: ast.platZ,
          ring: makeRing(ast.platX, ast.platZ, lineColor),
        });
      }
    }
    for (const dock of this.world.docks) {
      this.dockViews.push({ x: dock.x, z: dock.z, ring: makeRing(dock.x, dock.z, 0x22c55e) });
    }
    for (const w of this.world.warungs) {
      this.warungViews.push({ x: w.x, z: w.z, ring: makeRing(w.x, w.z, 0xf59e0b) });
    }
    for (const pl of PLACES) {
      this.placeViews.push({ place: pl, ring: makeRing(pl.doorX, pl.doorZ, pl.accentHex, false, 0.14) });
    }
  }

  private buildGuideMarker() {
    const gl = this.gl;
    const pillar = new Mesh(gl, { geometry: makeGeometry(gl, cylGeo(0.12, 0.12, 9, 10), { tint: false }), program: this.gfx.unlit, renderOrder: 3 });
    pillar.position.y = 4.5;
    pillar.onBeforeRender(() => {
      this.gfx.unlit.uniforms.uColor.value = this.guideColor;
      this.gfx.unlit.uniforms.uOpacity.value = 0.28;
    });
    const arrow = new Mesh(gl, { geometry: makeGeometry(gl, cylGeo(0.85, 0, 1.5, 4), { tint: false }), program: this.gfx.unlit, renderOrder: 4 });
    arrow.onBeforeRender(() => {
      this.gfx.unlit.uniforms.uColor.value = this.guideColor;
      this.gfx.unlit.uniforms.uOpacity.value = 0.95;
    });
    this.guideArrow = arrow;
    this.guideGroup.addChild(pillar);
    this.guideGroup.addChild(arrow);
    this.guideGroup.visible = false;
    this.scene.addChild(this.guideGroup);
  }

  private buildInteriorIndicators() {
    const gl = this.gl;
    // Double-bar floor chevron pointing toward +Z
    const chevGeoB = new GeoBuilder();
    chevGeoB.add(boxGeo(0.54, 0.04, 0.14), trs(-0.16, 0, -0.02, -0.62));
    chevGeoB.add(boxGeo(0.54, 0.04, 0.14), trs(0.16, 0, -0.02, 0.62));
    const chevGeo = makeGeometry(gl, chevGeoB.build(), { tint: false });
    for (let i = 0; i < 8; i++) {
      const slot = { mesh: null as unknown as Mesh, color: [0.22, 0.74, 0.97] as [number, number, number], opacity: 0.8 };
      const mesh = new Mesh(gl, { geometry: chevGeo, program: this.gfx.unlit, renderOrder: 3 });
      mesh.onBeforeRender(() => {
        this.gfx.unlit.uniforms.uColor.value = slot.color;
        this.gfx.unlit.uniforms.uOpacity.value = slot.opacity;
      });
      mesh.visible = false;
      slot.mesh = mesh;
      this.flowGroup.addChild(mesh);
      this.flowChevrons.push(slot);
    }

    // Floating 3D vertical level arrow pointing UP (+Y) when rx=0, DOWN (-Y) when rx=PI
    const arrowGeoB = new GeoBuilder();
    arrowGeoB.add(boxGeo(0.18, 0.52, 0.18), trs(0, -0.2, 0));
    arrowGeoB.add(cylGeo(0.01, 0.44, 0.54, 4), trs(0, 0.32, 0));
    const arrowGeo = makeGeometry(gl, arrowGeoB.build(), { tint: false });
    for (let i = 0; i < 6; i++) {
      const slot = { mesh: null as unknown as Mesh, color: [0.22, 0.74, 0.97] as [number, number, number], opacity: 0.9 };
      const mesh = new Mesh(gl, { geometry: arrowGeo, program: this.gfx.unlit, renderOrder: 4 });
      mesh.onBeforeRender(() => {
        this.gfx.unlit.uniforms.uColor.value = slot.color;
        this.gfx.unlit.uniforms.uOpacity.value = slot.opacity;
      });
      mesh.visible = false;
      slot.mesh = mesh;
      this.flowGroup.addChild(mesh);
      this.levelArrows.push(slot);
    }
    this.scene.addChild(this.flowGroup);
  }

  private updateInteriorIndicators() {
    const st = useGame.getState();
    const active = st.phase === 'playing' && !this.riding && !st.showMap && !st.showHelp && !st.showMissions && !st.showScorecard && !st.journeyPicker;
    const nav = active ? this.interiorNavTarget : null;
    if (!nav) {
      for (const c of this.flowChevrons) c.mesh.visible = false;
    } else {
      const px = this.player.x;
      const pz = this.player.z;
      const dx = nav.x - px;
      const dz = nav.z - pz;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.8) {
        for (const c of this.flowChevrons) c.mesh.visible = false;
      } else {
        const ux = dx / dist;
        const uz = dz / dist;
        const yaw = Math.atan2(ux, uz);
        const col = lin3(nav.color);
        const startD = 1.65;
        const maxD = Math.min(dist - 1.1, 22);
        const span = Math.max(0, maxD - startD);
        const count = Math.min(this.flowChevrons.length, Math.max(2, Math.floor(span / 2.2) + 1));
        const glide = (this.time * 1.45) % 1;
        for (let i = 0; i < this.flowChevrons.length; i++) {
          const slot = this.flowChevrons[i];
          if (i >= count || span < 1.2) {
            slot.mesh.visible = false;
            continue;
          }
          const t = (i + glide) / count;
          const dAlong = startD + span * t;
          const cx = px + ux * dAlong;
          const cz = pz + uz * dAlong;
          const baseGy = getGroundY(this.world, cx, cz);
          const cy = Math.abs(nav.y - this.player.footY) < 2.2
            ? Math.max(baseGy, this.player.footY) + 0.1
            : this.player.footY + 0.1;
          const wave = 0.5 + 0.5 * Math.sin(this.time * 5.2 - i * 0.72);
          const edgeFade = Math.min(1, t * 4) * Math.min(1, (1 - t) * 4);
          slot.color[0] = col[0];
          slot.color[1] = col[1];
          slot.color[2] = col[2];
          slot.opacity = Math.max(0.18, (0.4 + 0.55 * wave) * edgeFade);
          slot.mesh.position.set(cx, cy, cz);
          slot.mesh.rotation.set(0, yaw, 0);
          const s = 0.88 + 0.22 * wave;
          slot.mesh.scale.set(s, 1, s);
          slot.mesh.visible = true;
        }
      }
    }

    const verts = active ? this.interiorVerticals : [];
    for (let i = 0; i < this.levelArrows.length; i++) {
      const slot = this.levelArrows[i];
      const v = verts[i];
      if (!v) {
        slot.mesh.visible = false;
        continue;
      }
      const col = lin3(v.color);
      slot.color[0] = col[0];
      slot.color[1] = col[1];
      slot.color[2] = col[2];
      const pulse = 0.72 + 0.28 * Math.sin(this.time * 4.4 + i);
      slot.opacity = pulse;
      const bob = Math.sin(this.time * 3.8 + i * 0.9) * 0.18 * v.dir;
      slot.mesh.position.set(v.x, v.y + 0.85 + bob, v.z);
      slot.mesh.rotation.set(v.dir > 0 ? 0 : Math.PI, this.time * 1.6 + i * 0.5, 0);
      const s = 0.92 + 0.14 * Math.sin(this.time * 4.4 + i);
      slot.mesh.scale.set(s, s, s);
      slot.mesh.visible = true;
    }
  }

  private updateGuideMarker() {
    const leg = this.activeJourney && !this.riding && !this.waitingStop ? this.activeJourney.plan.legs[this.activeJourney.legIndex] : null;
    const stop = leg?.fromStop ?? null;
    if (!stop) {
      if (this.guideGroup.visible) this.guideGroup.visible = false;
      this.guideStopId = null;
      return;
    }
    if (this.guideStopId !== stop.id) {
      this.guideStopId = stop.id;
      const c = lin3(parseInt(stop.lineColor.slice(1), 16));
      this.guideColor[0] = c[0];
      this.guideColor[1] = c[1];
      this.guideColor[2] = c[2];
    }
    const baseGy = getGroundY(this.world, stop.x, stop.z);
    const curInfra = useGame.getState().infra;
    const isElev = lineInfraGrade({ id: stop.lineId, mode: stop.mode }, curInfra, useGame.getState().policies) === 'elevated';
    const gy = this.visuals.resolveInfraGround(stop.x, stop.z, baseGy, curInfra, isElev ? undefined : baseGy + 0.5);
    this.guideGroup.position.set(stop.x, gy, stop.z);
    this.guideGroup.visible = true;
    this.guideArrow.position.y = 9.9 + Math.sin(this.time * 2.6) * 0.35;
    this.guideArrow.rotation.y = this.time * 1.5;
  }

  private buildMissionBeacon() {
    const gl = this.gl;
    const pillar = new Mesh(gl, { geometry: makeGeometry(gl, cylGeo(0.16, 0.22, 15, 10), { tint: false }), program: this.gfx.unlit, renderOrder: 3 });
    pillar.position.y = 7.5;
    pillar.onBeforeRender(() => {
      this.gfx.unlit.uniforms.uColor.value = this.missionBeaconColor;
      this.gfx.unlit.uniforms.uOpacity.value = 0.22;
    });

    const gemGeo = new GeoBuilder();
    gemGeo.add(cylGeo(0.02, 0.95, 1.05, 4), trs(0, 0.525, 0));
    gemGeo.add(cylGeo(0.95, 0.02, 1.05, 4), trs(0, -0.525, 0));
    const gem = new Mesh(gl, { geometry: makeGeometry(gl, gemGeo.build(), { tint: false }), program: this.gfx.unlit, renderOrder: 4 });
    gem.onBeforeRender(() => {
      this.gfx.unlit.uniforms.uColor.value = this.missionBeaconColor;
      this.gfx.unlit.uniforms.uOpacity.value = 0.92;
    });
    this.missionBeaconGem = gem;
    this.missionBeaconGroup.addChild(pillar);
    this.missionBeaconGroup.addChild(gem);
    this.missionBeaconGroup.visible = false;
    this.scene.addChild(this.missionBeaconGroup);
  }

  private updateMissionBeacon() {
    const st = useGame.getState();
    const m = st.activeMission;
    const vd = st.villageDay;

    let targetX: number | null = null;
    let targetZ: number | null = null;
    let targetKey = '';
    let colHex = 0x10b981;

    if (m) {
      if (m.def.id === 'clinic-cikaret' && m.stage === 'to-dropoff') {
        const clinic = getPlaceById('clinic');
        targetX = clinic.doorX;
        targetZ = clinic.doorZ;
        targetKey = `mission-clinic-door`;
        colHex = 0x10b981;
      } else {
        const targetName = m.stage === 'to-pickup' ? m.def.originStopName : m.def.destinationStopName;
        targetKey = `${m.def.id}|${m.stage}|${targetName}`;
        let best: StopInfo | null = null;
        let bestDist = Number.POSITIVE_INFINITY;
        for (const sv of this.stopViews) {
          if (sv.stop.name.toLowerCase() !== targetName.toLowerCase()) continue;
          const d = Math.hypot(this.player.x - sv.stop.x, this.player.z - sv.stop.z);
          if (d < bestDist) {
            bestDist = d;
            best = sv.stop;
          }
        }
        if (best) {
          targetX = best.x;
          targetZ = best.z;
          colHex = m.stage === 'to-pickup' ? 0xf59e0b : 0x10b981;
        }
      }
    } else if (vd.stage === 'to-school' || vd.stage === 'to-market' || vd.stage === 'to-home') {
      const placeId = vd.stage === 'to-school' ? 'school' : vd.stage === 'to-market' ? 'market' : 'home';
      const pl = getPlaceById(placeId);
      targetX = pl.doorX;
      targetZ = pl.doorZ;
      targetKey = `vday|${vd.stage}`;
      colHex = pl.accentHex;
    }

    if (targetX === null || targetZ === null) {
      if (this.missionBeaconGroup.visible) this.missionBeaconGroup.visible = false;
      this.missionBeaconKey = '';
      return;
    }

    if (this.missionBeaconKey !== targetKey) {
      this.missionBeaconKey = targetKey;
      this.missionBeaconGroup.position.set(targetX, getGroundY(this.world, targetX, targetZ), targetZ);
      const col = lin3(colHex);
      this.missionBeaconColor[0] = col[0];
      this.missionBeaconColor[1] = col[1];
      this.missionBeaconColor[2] = col[2];
    }
    this.missionBeaconGroup.visible = true;
    this.missionBeaconGem.position.y = 15.8 + Math.sin(this.time * 3.1) * 0.48;
    this.missionBeaconGem.rotation.y = this.time * 1.9;
  }

  private collectShadowCasters() {
    this.shadowCasters.length = 0;
    this.scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const mesh = node as GameMesh;
      if (mesh.castShadow) this.shadowCasters.push(mesh);
    });
  }

  // ---------- public API ----------

  getWorld(): WorldData {
    return this.world;
  }

  startGame() {
    const st = useGame.getState();
    st.start();
    const hasProgress = Object.values(st.tasks).some(Boolean);
    const en = st.lang === 'en';
    st.pushToast(
      hasProgress
        ? en
          ? 'Welcome back! Your progress and position were saved.'
          : 'Selamat datang kembali! Progres dan posisi tersimpan.'
        : en
          ? 'Welcome to Sambung! Walk up to a stop to choose your destination.'
          : 'Selamat datang di Sambung! Dekati halte, lalu pilih tujuan perjalananmu.',
      'info',
    );
    if (!useGame.getState().showHelp) this.requestLock();
  }

  private etaToStop(lineId: string, stop: StopInfo): number {
    const st = useGame.getState();
    let best = Number.POSITIVE_INFINITY;
    for (const { sim } of this.vehicles) {
      if (sim.line.id !== lineId || !sim.active || sim.offDuty) continue;
      if (sim.atStop?.id === stop.id) return 0;
      const altStop = sim.altTrack?.stops.find((a) => a.stop.id === stop.id);
      const trackLen = sim.altTrack ? sim.altTrack.path.length : sim.line.length;
      const targetS = altStop ? altStop.s : stop.s;
      const distance = (targetS - sim.s + trackLen) % trackLen;
      let dwellTime = 0;
      const candidates = sim.altTrack ? sim.altTrack.stops : sim.line.stops;
      for (const candidate of candidates) {
        const ahead = (candidate.s - sim.s + trackLen) % trackLen;
        if (ahead > 0.1 && ahead < distance) dwellTime += sim.line.dwell;
      }
      const speed = effectiveLineSpeed(sim.line, st.policies, st.disruptions, st.infra, st.weather);
      best = Math.min(best, distance / speed + dwellTime);
    }
    return best;
  }

  private planOptions() {
    const st = useGame.getState();
    return {
      integratedFare: st.policies.integratedFare,
      urbanPriority: st.policies.urbanPriority,
      disruptions: st.disruptions,
      personaId: st.persona,
      infra: st.infra,
      weather: st.weather,
    };
  }

  getJourneyOptions(stopId: string): JourneyOption[] {
    const opts = this.planOptions();
    return destinationOptions(stopId, opts).flatMap((destination) => {
      const plan = planJourney(stopId, destination.id, opts);
      if (!plan) return [];
      return [{ destinationId: destination.id, destinationName: destination.name, plan, eta: this.etaToStop(plan.legs[0].lineId, plan.legs[0].fromStop) }];
    });
  }

  selectJourney(stopId: string, destinationId: string) {
    const opts = this.planOptions();
    const plan = planJourney(stopId, destinationId, opts);
    // the first leg may leave from another platform of the same station (e.g. T1 stop -> M1 platform),
    // so only reject plans that do not exist at all
    if (!plan) return;
    const state = useGame.getState();
    const normalPlan =
      planJourney(stopId, destinationId, {
        ...opts,
        disruptions: DEFAULT_DISRUPTIONS,
        weather: 'clear',
      }) ?? plan;
    const normalWaitMin = normalPlan.legs.reduce((sum, leg) => {
      const line = LINES.find((c) => c.id === leg.lineId)!;
      return sum + expectedHeadwaySimMinutes(line, state.policies, DEFAULT_DISRUPTIONS, state.infra, 'clear') * 0.5;
    }, 0);

    this.activeJourney = { plan, legIndex: 0 };
    this.journeyStartClock = state.clockMinutes;
    this.journeyNormalMin = Math.max(1, Math.round(normalPlan.totalDuration * SIM_MIN_PER_REAL_SEC + normalWaitMin));
    this.journeyPaidRp = 0;
    this.waitingStop = null;
    this.fastWait = false;
    this.crowdingSkippedOnce = false;
    this.bumpedVehicleIdx = -1;
    state.closeOverlays();
    const en = state.lang === 'en';
    const firstLeg = plan.legs[0];
    if (isLineBlocked({ id: firstLeg.lineId }, state.disruptions)) {
      state.pushToast(
        en
          ? `${firstLeg.code} is temporarily suspended due to Cisambung flooding!`
          : `${firstLeg.code} dihentikan sementara karena Banjir Cisambung!`,
        'warn',
      );
    } else if (isRuralLine(firstLeg) && !isLineInService({ id: firstLeg.lineId, mode: firstLeg.mode }, state.clockMinutes, state.policies, state.disruptions)) {
      const closeLabel = formatClock(serviceHoursFor({ mode: 'angkot' }, state.policies).close);
      state.pushToast(
        en
          ? `Note: ${firstLeg.code} closes after ${closeLabel}! Enable extended rural service in Scorecard or take a bike.`
          : `Perhatian: ${firstLeg.code} tidak melayani setelah pkl ${closeLabel}! Aktifkan jam malam desa di Evaluasi atau gunakan sepeda.`,
        'warn',
      );
    } else {
      const fareLabel = state.dayPassActive
        ? en
          ? 'Free (Daily Pass)'
          : 'Gratis (Tiket Terusan)'
        : formatRupiah(plan.totalFare, state.lang);
      state.pushToast(
        en
          ? `Destination: ${plan.destinationName} · ${fareLabel} · ${formatDuration(plan.totalDuration, state.lang)}`
          : `Tujuan: ${plan.destinationName} · ${fareLabel} · ${formatDuration(plan.totalDuration, state.lang)}`,
        'info',
      );
    }
    this.requestLock();
  }

  planFromNearestStop(destinationId: string) {
    const en = useGame.getState().lang === 'en';
    if (this.riding) {
      useGame.getState().pushToast(
        en ? 'Finish your current ride first.' : 'Selesaikan perjalanan yang sedang berlangsung dulu.',
        'warn',
      );
      return;
    }
    let nearest: StopInfo | null = null;
    let distance = Number.POSITIVE_INFINITY;
    for (const line of LINES) {
      for (const stop of line.stops) {
        const d = Math.hypot(stop.x - this.player.x, stop.z - this.player.z);
        if (d < distance) {
          distance = d;
          nearest = stop;
        }
      }
    }
    if (!nearest) return;
    const plan = planJourney(nearest.id, destinationId, this.planOptions());
    if (!plan) {
      useGame.getState().pushToast(
        en ? 'That station is already in the same area.' : 'Stasiun itu sudah berada di area yang sama.',
        'info',
      );
      return;
    }
    this.selectJourney(nearest.id, destinationId);
    useGame.getState().pushToast(
      en
        ? `Route from ${nearest.name} to ${plan.destinationName} ready.`
        : `Rute dari ${nearest.name} ke ${plan.destinationName} siap.`,
      'info',
    );
  }

  cancelJourney(silent = false) {
    if (!this.activeJourney) return;
    this.activeJourney = null;
    const en = useGame.getState().lang === 'en';
    if (!silent) {
      useGame.getState().pushToast(
        en ? 'Journey plan cancelled.' : 'Rencana perjalanan dibatalkan.',
        'info',
      );
    }
  }

  requestLock() {
    if (document.pointerLockElement !== this.canvas) {
      try {
        const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        /* pointer lock unavailable (e.g. headless) */
      }
    }
  }

  getMapSource = (): MapSource => {
    const vehicles = this.vehicles
      .filter(({ sim }) => sim.active && !sim.offDuty)
      .map(({ sim }) => {
        const p = sim.carPose(0);
        return { x: p.x, z: p.z, color: sim.line.colorHex };
      });
    const route = this.activeJourney
      ? this.activeJourney.plan.legs.flatMap((leg) => [
          { x: leg.fromStop.x, z: leg.fromStop.z, color: parseInt(leg.color.slice(1), 16) },
          { x: leg.toStop.x, z: leg.toStop.z, color: parseInt(leg.color.slice(1), 16) },
        ])
      : [];
    return { x: this.player.x, z: this.player.z, yaw: this.player.yaw, vehicles, route };
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    disposeAmbientAudio();
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('click', this.onCanvasClick);
    this.canvas.removeEventListener('wheel', this.onWheel);
    useGame.getState().savePlayer(this.lastSafe);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  // ---------- events ----------

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('mousemove', this.onMouseMove);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('click', this.onCanvasClick);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.resizeObs = new ResizeObserver(() => this.onResize());
    this.resizeObs.observe(document.documentElement);
  }

  private onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w < 2 || h < 2) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.dpr = Math.min(window.devicePixelRatio || 1, 1.5) * this.dprScale;
    this.renderer.setSize(w, h);
    // world size of one device pixel at unit distance, used by the shaders to fade detail before it aliases
    this.gfx.env.pixelAngle.value = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / (h * this.renderer.dpr);
  };

  /** Trades resolution for frame rate on slow GPUs; `?fixedres` pins full resolution. */
  private adaptResolution(rawDt: number) {
    this.frameMs += (Math.min(rawDt, 0.25) * 1000 - this.frameMs) * 0.06;
    this.dprTimer -= rawDt;
    if (this.fixedRes || this.dprTimer > 0) return;
    let next = this.dprScale;
    if (this.frameMs > 24 && this.dprScale > 0.6) next = Math.max(0.6, this.dprScale - 0.1);
    else if (this.frameMs < 13 && this.dprScale < 1) next = Math.min(1, this.dprScale + 0.05);
    if (next === this.dprScale) return;
    this.dprScale = next;
    this.dprTimer = 2.5;
    this.onResize();
  }

  private onBlur = () => {
    this.keys.clear();
  };

  private onLockChange = () => {
    useGame.getState().setLocked(document.pointerLockElement === this.canvas);
  };

  private onCanvasClick = () => {
    if (this.suppressNextClick) {
      this.suppressNextClick = false;
      return;
    }
    const st = useGame.getState();
    if (st.phase === 'playing' && !st.showMap && !st.showHelp && !st.showMissions && !st.showScorecard && !st.journeyPicker) {
      this.requestLock();
    }
  };

  private applyLookDelta(dx: number, dy: number) {
    this.camYawTarget -= dx * CAM.sens;
    this.camPitchTarget = Math.max(CAM.minPitch, Math.min(CAM.maxPitch, this.camPitchTarget + dy * CAM.sens));
    if (this.riding) {
      this.rideLookYaw = Math.max(-2.15, Math.min(2.15, this.rideLookYaw - dx * CAM.sens * 0.95));
    }
    if (dx !== 0 || dy !== 0) this.rideAlign = false;
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    if (document.pointerLockElement === this.canvas) return;
    const st = useGame.getState();
    if (st.phase !== 'playing' || st.showMap || st.showHelp || st.showMissions || st.showScorecard || st.journeyPicker) {
      return;
    }
    this.dragActive = true;
    this.dragMoved = false;
    this.dragPointerId = e.pointerId;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragActive || e.pointerId !== this.dragPointerId) return;
    if (document.pointerLockElement === this.canvas) {
      this.dragActive = false;
      return;
    }
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    if (!this.dragMoved && Math.hypot(dx, dy) < 2) return;
    if (!this.dragMoved) this.dragMoved = true;
    this.applyLookDelta(dx * 1.15, dy * 1.15);
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.dragActive || e.pointerId !== this.dragPointerId) return;
    if (this.dragMoved) this.suppressNextClick = true;
    this.dragActive = false;
    this.dragMoved = false;
    this.dragPointerId = -1;
  };

  private onMouseMove = (e: MouseEvent) => {
    const st = useGame.getState();
    if (
      document.pointerLockElement !== this.canvas ||
      st.phase !== 'playing' ||
      st.showMap ||
      st.showHelp ||
      st.showMissions ||
      st.showScorecard ||
      st.journeyPicker
    ) {
      return;
    }
    this.applyLookDelta(e.movementX, e.movementY);
  };

  private onWheel = (e: WheelEvent) => {
    if (useGame.getState().phase !== 'playing') return;
    e.preventDefault();
    this.camDistTarget = Math.max(CAM.minDist, Math.min(CAM.maxDist, this.camDistTarget + e.deltaY * 0.004));
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const st = useGame.getState();
    if (st.phase === 'playing' && (e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault();
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyV' && st.phase === 'playing') {
      st.togglePerspective();
      return;
    }
    if (st.phase !== 'playing') return;
    if (e.code === 'KeyM') {
      const opening = !st.showMap;
      st.toggleMap();
      if (opening && document.pointerLockElement === this.canvas) document.exitPointerLock();
      return;
    }
    if (e.code === 'KeyH') {
      const opening = !st.showHelp;
      st.toggleHelp();
      if (opening && document.pointerLockElement === this.canvas) document.exitPointerLock();
      return;
    }
    if (e.code === 'KeyJ') {
      const opening = !st.showMissions;
      st.toggleMissions();
      if (opening && document.pointerLockElement === this.canvas) document.exitPointerLock();
      return;
    }
    if (e.code === 'KeyK') {
      const opening = !st.showScorecard;
      st.toggleScorecard();
      if (opening && document.pointerLockElement === this.canvas) document.exitPointerLock();
      return;
    }
    if (e.code === 'KeyN') {
      st.toggleAmbientMute();
      return;
    }
    if (e.code === 'Escape') {
      st.closeOverlays();
      return;
    }
    if (st.showMap || st.showHelp || st.showMissions || st.showScorecard || st.journeyPicker) return;
    if (e.code === 'KeyT' && this.waitingStop) {
      this.fastWait = !this.fastWait;
      const en = st.lang === 'en';
      st.pushToast(
        this.fastWait
          ? en ? 'Fast-forward waiting (×5) enabled.' : 'Percepat waktu tunggu (×5) aktif.'
          : en ? 'Waiting speed back to normal.' : 'Kecepatan waktu tunggu normal.',
        'info',
      );
      return;
    }
    if (e.code === 'KeyX') {
      if (this.waitingStop) this.cancelWaiting();
      else if (this.activeJourney && !this.riding) this.cancelJourney();
      return;
    }
    if (e.code === 'KeyF') {
      if (this.fastTravelNow) this.triggerFastTravel();
      return;
    }
    if (e.code === 'KeyE') this.onInteract();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  // ---------- game actions ----------

  private findVehicleAtStop(stop: StopInfo): number {
    let fallback = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.vehicles.length; i++) {
      const sim = this.vehicles[i].sim;
      if (sim.line.id !== stop.lineId || !isBoardable(sim, stop.id)) continue;
      const px = sim.atAltStop ? sim.atAltStop.platX : stop.x;
      const pz = sim.atAltStop ? sim.atAltStop.platZ : stop.z;
      const d = Math.hypot(this.player.x - px, this.player.z - pz);
      if (d < bestD) {
        bestD = d;
        fallback = i;
      }
    }
    return fallback;
  }

  private board(vi: number) {
    const sim = this.vehicles[vi].sim;
    const stop = sim.atStop;
    const journey = this.activeJourney;
    const leg = journey?.plan.legs[journey.legIndex];
    if (!journey || !leg || !stop || leg.fromStop.id !== stop.id) return;
    if (this.bumpedVehicleIdx === vi) return;
    const state = useGame.getState();
    const en = state.lang === 'en';
    if (isRailMode(stop.mode) && !state.tappedIn) {
      playTapBeep(false);
      state.pushToast(
        en
          ? 'Tap-In at the station Ticket Gate first!'
          : 'Tap-In di Gerbang Tiket (TAP KARTU) stasiun terlebih dahulu!',
        'warn',
      );
      return;
    }

    // Peak-hour overcrowding (#3 & #1): first packed unit skips once when loadRatio > 1.02
    const demand = computeLineDemand(sim.line, state.policies, state.disruptions, state.clockMinutes, state.infra, state.weather);
    if (demand.crowded && !this.crowdingSkippedOnce && (state.messyMode || demand.loadRatio > 1.12)) {
      this.crowdingSkippedOnce = true;
      this.bumpedVehicleIdx = vi;
      this.waitingStop = stop;
      this.fastWait = false;
      state.pushToast(
        en
          ? `${leg.code} is full (${Math.round(demand.loadRatio * 100)}% capacity)! Waiting for the next one… (T to speed up)`
          : `${leg.code} penuh sesak (${Math.round(demand.loadRatio * 100)}% kapasitas)! Menunggu armada berikutnya… (T percepat)`,
        'warn',
      );
      return;
    }

    if (!state.spend(leg.fare, true)) return;
    if (!state.dayPassActive) this.journeyPaidRp += leg.fare;

    if (isRailMode(stop.mode)) playTrainBell();
    this.riding = { vehicleIdx: vi };
    this.rideAlign = true;
    this.rideLookYaw = 0;
    this.announcedApproachStopKey = '';
    this.announcedArriveStopKey = '';
    this.announcedNextStopKey = '';
    this.announcedDoorCloseKey = '';
    this.waitingStop = null;
    this.fastWait = false;
    this.crowdingSkippedOnce = false;
    this.bumpedVehicleIdx = -1;
    this.onBike = false;
    this.bikeSpeed = 0;
    this.player.air = false;
    this.player.yOff = 0;
    this.player.vy = 0;
    this.landTimer = 0;
    this.rideMotion = 0;
    const paidText = state.dayPassActive
      ? en ? 'Daily Pass' : 'Tiket Terusan'
      : `−${formatRupiah(leg.fare, state.lang)}`;
    state.pushToast(
      en
        ? `Boarded ${leg.code} toward ${leg.toStop.name} · ${paidText}`
        : `Naik ${leg.code} menuju ${leg.toStop.name} · ${paidText}`,
      'info',
    );
  }

  private alight() {
    if (!this.riding) return;
    const sim = this.vehicles[this.riding.vehicleIdx].sim;
    const stop = sim.atStop;
    if (!stop) return;
    const journey = this.activeJourney;
    const leg = journey?.plan.legs[journey.legIndex];
    const altStop = sim.atAltStop;
    const dropX = altStop ? altStop.platX : stop.x;
    const dropZ = altStop ? altStop.platZ : stop.z;
    const lookX = altStop ? altStop.trackX : stop.px;
    const lookZ = altStop ? altStop.trackZ : stop.pz;
    this.riding = null;
    const [safeX, safeZ] = this.collision.resolve(dropX, dropZ, this.onBike ? MOVE.bikeRadius : MOVE.radius);
    this.player.x = safeX;
    this.player.z = safeZ;
    this.player.air = false;
    this.player.yOff = 0;
    this.player.vy = 0;
    const dropBaseGy = getGroundY(this.world, safeX, safeZ);
    const dropState = useGame.getState();
    const dropElev = lineInfraGrade(sim.line, dropState.infra, dropState.policies) === 'elevated';
    this.player.footY = this.visuals.resolveInfraGround(
      safeX,
      safeZ,
      dropBaseGy,
      dropState.infra,
      dropElev ? undefined : dropBaseGy + 0.5,
    );
    this.player.yaw = Math.atan2(dropX - lookX, dropZ - lookZ);
    this.camYaw = this.player.yaw;
    this.camYawTarget = this.player.yaw;
    this.rideLookYaw = 0;
    this.announcedApproachStopKey = '';
    this.announcedArriveStopKey = '';
    this.announcedNextStopKey = '';
    this.announcedDoorCloseKey = '';
    this.lastSafe = { x: this.player.x, z: this.player.z, yaw: this.player.yaw };
    this.promptNow = null;
    this.targetNow = null;

    if (!journey || !leg || stop.id !== leg.toStop.id) {
      const en = useGame.getState().lang === 'en';
      this.cancelJourney(true);
      useGame.getState().pushToast(
        en ? 'Alighted early. Journey plan cancelled.' : 'Turun lebih awal. Rencana perjalanan dibatalkan.',
        'info',
      );
      return;
    }

    const state = useGame.getState();
    const en = state.lang === 'en';
    state.completeTask(
      leg.mode === 'mrt'
        ? leg.lineId === 'm2'
          ? 'ring'
          : 'mrt'
        : leg.mode === 'lrt'
          ? 'lrt'
          : leg.mode === 'train'
            ? 'train'
            : leg.mode === 'tram'
              ? 'tram'
              : leg.mode === 'angkot'
                ? 'angkot'
                : 'bus',
    );
    this.modesTried.add(leg.mode);
    if (this.modesTried.size >= 3) state.completeTask('moda3');

    if (journey.legIndex === journey.plan.legs.length - 1) {
      const elapsedMin = Math.max(1, state.clockMinutes - this.journeyStartClock);
      state.completeJourney(journey.plan, elapsedMin, this.journeyPaidRp, this.journeyNormalMin);
      this.activeJourney = null;
    } else {
      journey.legIndex++;
      this.crowdingSkippedOnce = false;
      this.bumpedVehicleIdx = -1;
      const next = journey.plan.legs[journey.legIndex];
      state.pushToast(
        en
          ? `Transfer at ${stop.name}: continue on ${next.code} from ${next.fromStop.name}.`
          : `Transfer di ${stop.name}: lanjut ${next.code} dari ${next.fromStop.name}.`,
        'info',
      );
    }
    this.checkMissionProgress();
  }

  private startWaiting(stop: StopInfo) {
    const st = useGame.getState();
    const en = st.lang === 'en';
    if (isLineBlocked({ id: stop.lineId }, st.disruptions)) {
      st.pushToast(
        en
          ? `${stop.lineCode} is cut by Cisambung flooding! Try an alternative like K1 Commuter Rail.`
          : `${stop.lineCode} terputus Banjir Cisambung! Cari rute alternatif seperti Kereta K1.`,
        'warn',
      );
      return;
    }
    if (isRuralLine(stop) && !isLineInService({ id: stop.lineId, mode: stop.mode }, st.clockMinutes, st.policies, st.disruptions)) {
      const closeLabel = formatClock(serviceHoursFor({ mode: 'angkot' }, st.policies).close);
      st.pushToast(
        en
          ? `${stop.lineCode} closes after ${closeLabel}! You are stranded at ${stop.name} unless night service is enabled.`
          : `${stop.lineCode} tutup setelah pkl ${closeLabel}! Kamu terdampar di ${stop.name} kecuali layanan malam diaktifkan.`,
        'warn',
      );
      return;
    }
    this.waitingStop = stop;
    this.fastWait = false;
    st.pushToast(
      en
        ? `Waiting for ${stop.lineCode} at ${stop.name}… (press T to speed up time)`
        : `Menunggu ${MODE_WORD[stop.mode]} ${stop.lineCode} di ${stop.name}… (tekan T untuk percepat waktu)`,
      'info',
    );
  }

  private cancelWaiting(silent = false) {
    if (!this.waitingStop) return;
    this.waitingStop = null;
    this.fastWait = false;
    const en = useGame.getState().lang === 'en';
    if (!silent) {
      useGame.getState().pushToast(en ? 'Stopped waiting.' : 'Batal menunggu.', 'info');
    }
  }

  private rentBike() {
    if (this.onBike) return;
    const g = useGame.getState();
    const en = g.lang === 'en';
    const persona = getPersona(g.persona);
    if (!persona.canBike) {
      g.pushToast(
        en
          ? `${persona.name} profile cannot ride shared bikes.`
          : `Profil ${persona.name} tidak dapat menggunakan sepeda bersama.`,
        'warn',
      );
      return;
    }
    if (g.activeMission?.def.heavyCargo && g.activeMission.stage === 'to-dropoff') {
      g.pushToast(
        en
          ? `Cannot bike while carrying ${g.activeMission.def.cargoLabel}! Use transit instead.`
          : `Tidak bisa bersepeda sambil membawa ${g.activeMission.def.cargoLabel}! Naik transit saja.`,
        'warn',
      );
      return;
    }
    if (g.villageDay.carryingGoods) {
      g.pushToast(
        en
          ? 'Cannot ride a bike while carrying market groceries! Walk or ride transit.'
          : 'Tidak bisa bersepeda sambil membawa belanjaan pasar! Jalan kaki atau naik transit.',
        'warn',
      );
      return;
    }
    this.onBike = true;
    this.bikeSpeed = 0;
    g.completeTask('sepeda');
    g.pushToast(
      en ? 'Shared bike rented — W/S pedal, A/D steer.' : 'Pinjam sepeda bersama — W/S kayuh, A/D belok.',
      'info',
    );
  }

  private returnBike() {
    if (!this.onBike) return;
    this.onBike = false;
    this.bikeSpeed = 0;
    const en = useGame.getState().lang === 'en';
    useGame.getState().pushToast(
      en ? 'Bike returned. Thanks for cycling!' : 'Sepeda dikembalikan. Terima kasih sudah bersepeda!',
      'success',
    );
  }

  private buyCoffee(warung: WarungDef) {
    useGame.getState().buyCoffeeAtWarung(warung.name);
  }

  private openJourneyPicker(stop: StopInfo, fromKiosk = false) {
    const state = useGame.getState();
    if (fromKiosk) {
      playTicketChime();
      state.completeTask('ticket');
    }
    state.openJourneyPicker({
      stopId: stop.id,
      stopName: stop.name,
      lineCode: stop.lineCode,
      fromKiosk,
      options: this.getJourneyOptions(stop.id),
    });
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  private onInteract() {
    const st = useGame.getState();
    if (st.showMap || st.showHelp || st.showMissions || st.showScorecard || st.journeyPicker) return;
    const en = st.lang === 'en';
    if (this.riding) {
      const sim = this.vehicles[this.riding.vehicleIdx].sim;
      if (sim.atStop) this.alight();
      else st.pushToast(en ? 'Wait for the vehicle to stop first.' : 'Tunggu kendaraan berhenti dulu.', 'warn');
      return;
    }
    if (this.waitingStop) {
      this.cancelWaiting();
      return;
    }
    const target = this.targetNow;
    if (!target) {
      if (this.onBike) this.returnBike();
      return;
    }
    if (target.kind === 'ticket') {
      this.openJourneyPicker(target.stop, true);
    } else if (target.kind === 'lift') {
      if (target.goingUp) {
        if (!st.tappedIn) {
          playTapBeep(false);
          st.pushToast(
            en
              ? `Tap-In at the ${target.stop.name} entry gate before taking the lift!`
              : `Tap-In kartu dulu di gerbang ${target.stop.name} sebelum naik lift!`,
            'warn',
          );
          return;
        }
        this.player.x = target.padX;
        this.player.z = target.padZ;
        this.player.footY = target.topY;
        playTapBeep(true);
        st.pushToast(
          en ? `Lift up to ${target.stop.name} platform.` : `Lift naik ke peron ${target.stop.name}.`,
          'info',
        );
      } else {
        this.player.x = target.padX;
        this.player.z = target.padZ;
        this.player.footY = target.gy;
        if (st.tappedIn) {
          playTapBeep(true);
          st.tapOut();
        }
        st.pushToast(
          en ? `Lift down to street level at ${target.stop.name}.` : `Lift turun ke jalan ${target.stop.name}.`,
          'info',
        );
      }
      this.player.yOff = 0;
      this.player.vy = 0;
      this.player.air = false;
      this.camSmoothInit = false;
      this.lastSafe = { x: this.player.x, z: this.player.z, yaw: this.player.yaw };
      this.targetNow = null;
    } else if (target.kind === 'gate') {
      if (st.tappedIn) {
        playTapBeep(true);
        st.tapOut();
      } else if (target.role === 'out') {
        playTapBeep(false);
        st.pushToast(
          en
            ? `${target.stop.name} Exit Gate is exit-only — Tap-In at the Entry Gate.`
            : `Pintu Keluar ${target.stop.name} khusus penumpang keluar — Tap-In di Pintu Masuk.`,
          'warn',
        );
      } else {
        playTapBeep(true);
        st.tapIn(target.stop.name);
      }
    } else if (target.kind === 'stop') {
      const journey = this.activeJourney;
      const leg = journey?.plan.legs[journey.legIndex];
      if (!leg || leg.fromStop.id !== target.stop.id) {
        this.openJourneyPicker(target.stop);
        return;
      }
      if (isRailMode(target.stop.mode) && !st.tappedIn) {
        playTapBeep(false);
        st.pushToast(
          en
            ? `Tap-In your card at the ${target.stop.name} gate first!`
            : `Tap-In kartu dulu di gerbang ${target.stop.name}!`,
          'warn',
        );
        return;
      }
      const vi = this.findVehicleAtStop(target.stop);
      if (vi >= 0) this.board(vi);
      else this.startWaiting(target.stop);
    } else if (target.kind === 'dock') {
      if (this.onBike) this.returnBike();
      else this.rentBike();
    } else if (target.kind === 'place') {
      const res = st.visitPlace(target.place.id);
      if (res.droppedBike && this.onBike) this.returnBike();
      if (res.comfortBoost) this.comfort = 100;
    } else {
      this.buyCoffee(target.warung);
    }
  }

  private computeFastTravelOffer(): FastTravelOffer | null {
    const st = useGame.getState();
    if (st.phase !== 'playing' || this.riding || this.waitingStop || this.fastTravelCooldown > 0) return null;
    if (st.showMap || st.showHelp || st.showMissions || st.showScorecard || st.journeyPicker) return null;
    // Heavy cargo missions test transit carriage rather than foot shortcuts
    if (st.activeMission?.def.heavyCargo && st.activeMission.stage === 'to-dropoff') return null;

    const px = this.player.x;
    const pz = this.player.z;

    let nearestAny: { stop: StopInfo; dist: number } | null = null;
    let nearestActive: { stop: StopInfo; dist: number } | null = null;

    for (const sv of this.stopViews) {
      const d = Math.hypot(px - sv.stop.x, pz - sv.stop.z);
      if (!nearestAny || d < nearestAny.dist) nearestAny = { stop: sv.stop, dist: d };
      const lineRef = { id: sv.stop.lineId, mode: sv.stop.mode };
      const blocked = isLineBlocked(lineRef, st.disruptions);
      const inSvc = isLineInService(lineRef, st.clockMinutes, st.policies, st.disruptions);
      if (!blocked && inSvc && (!nearestActive || d < nearestActive.dist)) {
        nearestActive = { stop: sv.stop, dist: d };
      }
    }

    const en = st.lang === 'en';
    const toOffer = (
      reason: FastTravelOffer['reason'],
      stop: StopInfo,
      dist: number,
      headline: string,
      question: string,
      prefixDetail?: string,
    ): FastTravelOffer => {
      const distanceM = Math.max(50, Math.round((dist * WORLD.metersPerUnit) / 10) * 10);
      const estMinutes = Math.max(2, Math.min(8, Math.round((dist * WORLD.metersPerUnit) / 250)));
      const distLabel = distanceM >= 1000 ? `${(distanceM / 1000).toFixed(1)} km` : `${distanceM} m`;
      const minUnit = en ? 'min' : 'mnt';
      const core = `${stop.name} (${stop.lineCode}) · ${distLabel} · +${estMinutes} ${minUnit}`;
      return {
        reason,
        stopId: stop.id,
        stopName: stop.name,
        lineCode: stop.lineCode,
        lineColor: stop.lineColor,
        headline,
        question,
        detail: prefixDetail ? `${prefixDetail} · ${core}` : core,
        distanceM,
        estMinutes,
      };
    };

    const stopKindQuestion = (stop: StopInfo) => {
      if (stop.mode === 'bus') return en ? 'Fast travel to nearest bus stop?' : 'Fast travel ke halte bus terdekat?';
      if (stop.mode === 'angkot') return en ? 'Fast travel to nearest minibus stop?' : 'Fast travel ke pangkalan angkot terdekat?';
      if (stop.mode === 'tram') return en ? 'Fast travel to nearest tram stop?' : 'Fast travel ke halte trem terdekat?';
      return en ? 'Fast travel to nearest station entrance?' : 'Fast travel ke pintu masuk stasiun terdekat?';
    };

    // 1. Stuck near deep river water or world boundary
    const onLowWater = isInWater(px, pz) && getGroundY(this.world, px, pz) < 0.25;
    const nearEdge = Math.abs(px) > 840 || Math.abs(pz) > 840;
    if ((onLowWater || nearEdge) && nearestActive && nearestActive.dist >= 35) {
      return toOffer(
        'stuck-terrain',
        nearestActive.stop,
        nearestActive.dist,
        onLowWater
          ? en ? 'Stuck near the river' : 'Terjebak di area perairan'
          : en ? 'At the province edge' : 'Di pinggir batas provinsi',
        stopKindQuestion(nearestActive.stop),
      );
    }

    // 2. Stranded at a stop that is currently flooded or closed for the night
    if (nearestAny && nearestAny.dist < 24 && nearestActive && nearestActive.dist >= 50) {
      const ref = { id: nearestAny.stop.lineId, mode: nearestAny.stop.mode };
      const blocked = isLineBlocked(ref, st.disruptions);
      const closed = !isLineInService(ref, st.clockMinutes, st.policies, st.disruptions);
      if (blocked) {
        return toOffer(
          'stranded-flood',
          nearestActive.stop,
          nearestActive.dist,
          en ? `${nearestAny.stop.lineCode} cut by Cisambung flooding` : `${nearestAny.stop.lineCode} putus banjir Cisambung`,
          en ? 'Fast travel to nearest active transit?' : 'Fast travel ke transit aktif terdekat?',
        );
      }
      if (closed) {
        const closeTime = formatClock(serviceHoursFor({ mode: nearestAny.stop.mode }, st.policies).close);
        return toOffer(
          'stranded-closed',
          nearestActive.stop,
          nearestActive.dist,
          en ? `${nearestAny.stop.lineCode} closed after ${closeTime}` : `${nearestAny.stop.lineCode} tutup setelah pkl ${closeTime}`,
          en ? 'Fast travel to nearest active transit?' : 'Fast travel ke transit aktif terdekat?',
        );
      }
    }

    // 3. Far away from the boarding stop of an active journey plan
    if (this.activeJourney) {
      const leg = this.activeJourney.plan.legs[this.activeJourney.legIndex];
      const legRef = { id: leg.lineId, mode: leg.mode };
      const legDist = Math.hypot(px - leg.fromStop.x, pz - leg.fromStop.z);
      if (
        legDist >= 135 &&
        !isLineBlocked(legRef, st.disruptions) &&
        isLineInService(legRef, st.clockMinutes, st.policies, st.disruptions)
      ) {
        return toOffer(
          'far-from-route',
          leg.fromStop,
          legDist,
          en ? 'Far from your planned boarding stop' : 'Terlalu jauh dari halte rencana rute',
          en ? `Fast travel to ${leg.fromStop.name}?` : `Fast travel ke ${leg.fromStop.name}?`,
          en ? `Line ${leg.code}` : `Platform ${leg.code}`,
        );
      }
    }

    // 4. Way too far from any operating transit stop (higher threshold while riding shared bike)
    if (nearestActive) {
      const baseThreshold = st.activeMission ? 85 : 115;
      const threshold = this.onBike ? baseThreshold + 30 : baseThreshold;
      if (nearestActive.dist >= threshold) {
        return toOffer(
          'far-from-transit',
          nearestActive.stop,
          nearestActive.dist,
          st.activeMission
            ? en ? 'Far from transit during a mission' : 'Jauh dari transit saat mengejar misi'
            : en ? 'Far from the transit network' : 'Terlalu jauh dari jaringan angkutan',
          stopKindQuestion(nearestActive.stop),
        );
      }
    }

    return null;
  }

  triggerFastTravel() {
    const st = useGame.getState();
    const en = st.lang === 'en';
    const offer = this.fastTravelNow ?? this.computeFastTravelOffer();
    if (!offer || this.riding || this.waitingStop || this.fastTravelCooldown > 0) return;
    if (st.phase !== 'playing' || st.showMap || st.showHelp || st.showMissions || st.showScorecard || st.journeyPicker) return;

    const sv = this.stopViews.find((v) => v.stop.id === offer.stopId);
    if (!sv) return;

    const stop = sv.stop;
    const stopGy = getGroundY(this.world, stop.x, stop.z);
    const isRail = isRailMode(stop.mode);
    const ftElev = lineInfraGrade({ id: stop.lineId, mode: stop.mode }, st.infra, st.policies) === 'elevated';

    // Always drop rail players at the ground-level public entry outside the fare gate
    // so they are never stranded inside a paid or elevated zone without Tap-In.
    let targetX = stop.x;
    let targetZ = stop.z;
    let lookTargetX = stop.px;
    let lookTargetZ = stop.pz;
    if (isRail) {
      const isFourTrackElev = ftElev && (stop.lineId === 'mrt' || stop.lineId === 'lrt') && stationHasFourTracks(stop);
      if (isFourTrackElev) {
        const liftTop = elevatedRailY(stop.lineId) + RIDE_FLOOR_Y;
        const groundEntry = elevatedGroundExitPoint(stop, stopGy, liftTop, true);
        const lw = elevatedLiftWorld(stop, stopGy, liftTop, true);
        targetX = groundEntry.x;
        targetZ = groundEntry.z;
        lookTargetX = lw.padX;
        lookTargetZ = lw.padZ;
      } else {
        const layout = railStationLayout(stop, stopGy);
        if (layout) {
          const outDx = layout.gateX - stop.x;
          const outDz = layout.gateZ - stop.z;
          const outLen = Math.hypot(outDx, outDz) || 1;
          targetX = layout.gateX + (outDx / outLen) * 2.2;
          targetZ = layout.gateZ + (outDz / outLen) * 2.2;
          lookTargetX = layout.gateX;
          lookTargetZ = layout.gateZ;
        } else if (ftElev) {
          const liftTop = elevatedRailY(stop.lineId) + RIDE_FLOOR_Y;
          const useEnd = (stop.lineId === 'mrt' || stop.lineId === 'lrt') && stationHasFourTracks(stop);
          const groundEntry = elevatedGroundExitPoint(stop, stopGy, liftTop, useEnd);
          targetX = groundEntry.x;
          targetZ = groundEntry.z;
          lookTargetX = stop.x;
          lookTargetZ = stop.z;
        }
      }
    }

    let [safeX, safeZ] = this.collision.resolve(targetX, targetZ, MOVE.radius);
    [safeX, safeZ] = this.resolveVehicleCollisions(safeX, safeZ, MOVE.radius);
    [safeX, safeZ] = this.collision.resolve(safeX, safeZ, MOVE.radius);

    const dx = lookTargetX - safeX;
    const dz = lookTargetZ - safeZ;
    const faceYaw = Math.hypot(dx, dz) > 0.2 ? Math.atan2(dx, dz) : stop.facing;

    this.player.x = safeX;
    this.player.z = safeZ;
    const ftBaseGy = getGroundY(this.world, safeX, safeZ);
    // For rail fast-travel, pin strictly to street/ground level outside the gates
    this.player.footY = isRail
      ? ftBaseGy
      : this.visuals.resolveInfraGround(
          safeX,
          safeZ,
          ftBaseGy,
          st.infra,
          ftElev ? undefined : ftBaseGy + 0.5,
        );
    this.player.yOff = 0;
    this.player.vy = 0;
    this.player.air = false;
    this.player.yaw = faceYaw;
    this.camYaw = faceYaw;
    this.camYawTarget = faceYaw;
    this.camSmoothInit = false;

    if (this.onBike) {
      this.onBike = false;
      this.bikeSpeed = 0;
    }
    this.waitingStop = null;
    this.fastWait = false;
    this.fastTravelCooldown = 10;
    this.fastTravelNow = null;
    this.lastSafe = { x: safeX, z: safeZ, yaw: faceYaw };

    st.advanceClock(offer.estMinutes);
    st.savePlayer(this.lastSafe);
    this.syncLocation();
    this.checkLocationTasks();
    this.checkMissionProgress();
    playTicketChime();
    st.pushToast(
      en
        ? isRail
          ? `Fast traveled to ${offer.stopName} (${offer.lineCode}) entrance · +${offer.estMinutes} min. Tap-In at the green gate to enter.`
          : `Fast traveled to ${offer.stopName} (${offer.lineCode}) · +${offer.estMinutes} min.`
        : isRail
          ? `Fast travel ke pintu masuk ${offer.stopName} (${offer.lineCode}) · +${offer.estMinutes} mnt. Tap-In di gerbang hijau untuk masuk.`
          : `Fast travel ke ${offer.stopName} (${offer.lineCode}) · +${offer.estMinutes} menit perjalanan.`,
      'success',
    );
  }

  // ---------- main loop ----------

  private tick = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    if (document.hidden) {
      this.lastFrame = performance.now();
      return;
    }
    const now = performance.now();
    const rawDt = (now - this.lastFrame) / 1000;
    const dt = Math.min(rawDt, 0.05);
    this.lastFrame = now;
    this.time += dt;
    this.gfx.env.time.value = this.time;
    this.adaptResolution(rawDt);
    this.update(dt);
    this.renderFrame();
  };

  private renderFrame() {
    const gl = this.gl;
    const gfx = this.gfx;
    this.scene.updateMatrixWorld();

    this.renderer.bindFramebuffer(gfx.shadowTarget);
    this.renderer.setViewport(gfx.shadowSize, gfx.shadowSize);
    this.renderer.enable(gl.DEPTH_TEST);
    this.renderer.setDepthMask(true);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const mesh of this.shadowCasters) {
      if (!chainVisible(mesh)) continue;
      if (mesh.frustumCulled && !gfx.shadowCam.frustumIntersectsMesh(mesh)) continue;
      const orig = mesh.program;
      mesh.program = (mesh.geometry.attributes as Record<string, unknown>).instanceMatrix ? gfx.depthInst : gfx.depthPlain;
      mesh.draw({ camera: gfx.shadowCam });
      mesh.program = orig;
    }

    this.renderer.bindFramebuffer();
    gl.clearColor(0.86, 0.85, 0.82, 1);
    this.renderer.render({ scene: this.scene, camera: this.camera, update: false });
  }

  private updateAtmosphere(clockMinutes: number, rain: boolean) {
    const env = this.gfx.env;
    const m = ((clockMinutes % 1440) + 1440) % 1440;
    const hour = m / 60;

    // Day/dusk/night blend: 1 = bright day (08:30-16:30), 0 = night (20:00-05:00)
    let daylight = 1;
    let dusk = 0;
    if (hour < 5.5) daylight = 0.14;
    else if (hour < 7.5) {
      const t = (hour - 5.5) / 2;
      daylight = 0.14 + t * 0.86;
      dusk = Math.sin(t * Math.PI) * 0.65;
    } else if (hour < 16.5) {
      daylight = 1;
    } else if (hour < 19.5) {
      const t = (hour - 16.5) / 3;
      daylight = 1 - t * 0.86;
      dusk = Math.sin(t * Math.PI);
    } else {
      daylight = 0.14;
    }

    const rainDim = rain ? 0.64 : 1;
    const sunMix = daylight * rainDim;

    const lerp3 = (a: number[], b: number[], t: number) => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];

    const daySkyTop = rain ? lin3(0x4a5d75) : lin3(0x2f6fc4);
    const daySkyMid = rain ? lin3(0x708398) : lin3(0x7fb4e8);
    const dayHorizon = rain ? lin3(0x9aa6b2) : lin3(0xe8dccb);
    const duskHorizon = lin3(0xf29f67);
    const nightSkyTop = lin3(0x0b162b);
    const nightSkyMid = lin3(0x162947);
    const nightHorizon = lin3(0x22385c);

    const curTop = lerp3(nightSkyTop, daySkyTop, daylight);
    const curMid = lerp3(nightSkyMid, daySkyMid, daylight);
    const baseHor = lerp3(nightHorizon, dayHorizon, daylight);
    const curHor = lerp3(baseHor, duskHorizon, dusk * (rain ? 0.35 : 0.7));

    env.skyTop.value = curTop;
    env.skyMid.value = curMid;
    env.skyHorizon.value = curHor;
    env.fogColor.value = lerp3(curHor, lin3(0x8896a6), rain ? 0.45 : 0.1);
    env.fogDensity.value = rain ? 0.00235 : 0.00135 + (1 - daylight) * 0.00045;
    env.exposure.value = (0.72 + daylight * 0.28) * (rain ? 0.92 : 1);

    const sunDay = scale3(lin3(0xffe2b4), (2.85 / Math.PI) * sunMix);
    const sunDuskCol = scale3(lin3(0xffa463), (2.5 / Math.PI) * sunMix);
    env.sunColor.value = lerp3(sunDay, sunDuskCol, dusk);
    env.hemiSky.value = scale3(lerp3(lin3(0x3a527a), rain ? lin3(0xaab8c7) : lin3(0xc4dcff), daylight), (1.85 / Math.PI) * (rain ? 0.85 : 1));
    env.hemiGround.value = scale3(lerp3(lin3(0x252b38), lin3(0x9c8a70), daylight), 1.3 / Math.PI);
  }

  private update(dt: number) {
    const st = useGame.getState();
    const en = st.lang === 'en';
    if (st.resetNonce !== this.lastResetNonce) {
      this.lastResetNonce = st.resetNonce;
      this.player.x = SPAWN.x;
      this.player.z = SPAWN.z;
      this.player.yaw = SPAWN.yaw;
      this.player.footY = getGroundY(this.world, SPAWN.x, SPAWN.z);
      this.player.yOff = 0;
      this.player.vy = 0;
      this.player.air = false;
      this.camYaw = SPAWN.yaw;
      this.camYawTarget = SPAWN.yaw;
      this.camSmoothInit = false;
      this.lastSafe = { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw };
      this.riding = null;
      this.activeJourney = null;
      this.waitingStop = null;
      this.fastWait = false;
      this.onBike = false;
      this.bikeSpeed = 0;
      this.comfort = 100;
      this.lastWayfindingKey = '';
      this.fastTravelNow = null;
      st.savePlayer(this.lastSafe);
    }
    const playing = st.phase === 'playing';
    const uiBlocked =
      st.showMap ||
      st.showHelp ||
      st.showMissions ||
      st.showScorecard ||
      !!st.journeyPicker ||
      st.villageDay.summaryOpen;

    const simDt = playing && !uiBlocked && this.waitingStop && this.fastWait ? dt * 5 : dt;
    if (playing && !uiBlocked) {
      if (this.fastTravelCooldown > 0) this.fastTravelCooldown = Math.max(0, this.fastTravelCooldown - dt);
      st.advanceClock(simDt * SIM_MIN_PER_REAL_SEC);
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        this.weatherTimer = st.messyMode ? 75 + Math.random() * 65 : 115 + Math.random() * 85;
        if (st.weather === 'clear' && Math.random() < (st.messyMode ? 0.55 : 0.35)) {
          st.setWeather('rain');
          st.pushToast(
            en
              ? 'Light rain started — covered stops and transit keep you dry.'
              : 'Gerimis mulai turun — halte beratap & angkutan umum melindungi dari hujan.',
            'info',
          );
        } else if (st.weather === 'rain') {
          st.setWeather('clear');
          st.pushToast(
            en ? 'Rain cleared — skies are sunny again.' : 'Hujan reda — langit kembali cerah.',
            'info',
          );
        }
      }

      if (st.messyMode) {
        this.messyEventTimer -= dt;
        if (this.messyEventTimer <= 0) {
          this.messyEventTimer = 55 + Math.random() * 40;
          const active: (keyof typeof st.disruptions)[] = [];
          if (st.disruptions.floodCisambung) active.push('floodCisambung');
          if (st.disruptions.lrtSignalFault) active.push('lrtSignalFault');
          if (st.disruptions.rushHourGridlock) active.push('rushHourGridlock');
          if (active.length > 0 && Math.random() < 0.6) {
            const pick = active[Math.floor(Math.random() * active.length)];
            st.setDisruption(pick, false);
          } else {
            const pool: (keyof typeof st.disruptions)[] = ['lrtSignalFault', 'rushHourGridlock'];
            if (st.weather === 'rain' || Math.random() < 0.35) pool.push('floodCisambung');
            const candidates = pool.filter((k) => !st.disruptions[k]);
            if (candidates.length) {
              const pick = candidates[Math.floor(Math.random() * candidates.length)];
              st.setDisruption(pick, true);
            }
          }
        }
      }
    }

    const latestSt = useGame.getState();
    const persona = getPersona(latestSt.persona);
    if (latestSt.comfortBoostNonce !== this.lastComfortBoostNonce) {
      this.lastComfortBoostNonce = latestSt.comfortBoostNonce;
      this.comfort = Math.min(100, this.comfort + 45);
    }
    if (this.riding) {
      // Air-conditioned transit restores walking comfort steadily
      this.comfort = Math.min(100, this.comfort + 9.5 * dt);
    }
    if (this.onBike && !persona.canBike) {
      this.onBike = false;
      this.bikeSpeed = 0;
      latestSt.pushToast(
        latestSt.lang === 'en'
          ? `${persona.name} cannot ride bikes — bike returned automatically.`
          : `Profil ${persona.name} tidak bisa bersepeda — sepeda dikembalikan otomatis.`,
        'info',
      );
    }

    this.updateAtmosphere(latestSt.clockMinutes, latestSt.weather === 'rain');

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const activeSlot = v.slotIndex < activeFleetCount(v.sim.line, latestSt.policies);
      const inService = isLineInService(v.sim.line, latestSt.clockMinutes, latestSt.policies, latestSt.disruptions);
      const grade = lineInfraGrade(v.sim.line, latestSt.infra, latestSt.policies);
      let speedMult = effectiveLineSpeed(v.sim.line, latestSt.policies, latestSt.disruptions, latestSt.infra, latestSt.weather) / v.sim.line.speed;
      if (latestSt.messyMode && grade === 'at-grade' && (v.sim.line.mode === 'bus' || v.sim.line.mode === 'tram' || v.sim.line.mode === 'angkot')) {
        speedMult *= 0.88 + 0.14 * Math.sin(this.time * 0.45 + i);
      }
      v.sim.active = activeSlot;
      v.sim.update(simDt, speedMult, inService);
      if (this.bumpedVehicleIdx === i && !v.sim.atStop) {
        this.bumpedVehicleIdx = -1;
      }
      const ridingThis = this.riding?.vehicleIdx === i;
      let nearestD2 = Infinity;
      for (let k = 0; k < v.rig.cars.length; k++) {
        const cp = v.sim.carRigPose(k);
        const ddx = cp.x - this.camera.position.x;
        const ddz = cp.z - this.camera.position.z;
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 < nearestD2) nearestD2 = d2;
      }
      const nearEnough = nearestD2 < VIEW.vehicleFar * VIEW.vehicleFar;
      const visible = (v.sim.active && !v.sim.offDuty && nearEnough) || ridingThis;
      v.rig.root.visible = visible;
      if (!visible) continue;

      const nextStop = v.sim.altTrack ? v.sim.altTrack.stops[v.sim.nextIdx]?.stop : v.sim.line.stops[v.sim.nextIdx];
      v.rig.setDest(stopVehicleDestination(nextStop, v.sim.line));

      const clockMin = latestSt.clockMinutes;
      const night = clockMin < 6 * 60 || clockMin >= 18.5 * 60 || latestSt.weather === 'rain';
      const peak = (clockMin >= 6 * 60 && clockMin < 9 * 60) || (clockMin >= 16 * 60 && clockMin < 19.5 * 60);
      const lateNight = clockMin < 4.5 * 60 || clockMin > 23 * 60;
      const doorsOpenNow = v.sim.atStop !== null && v.sim.dwell > 0 && !v.sim.offDuty;
      const braking = doorsOpenNow || v.sim.accelNow < -0.5;

      const isRoad = v.sim.line.mode === 'bus' || v.sim.line.mode === 'angkot';
      const railY = grade === 'elevated' ? elevatedRailY(v.sim.line.id) : atGradeRailTopY(v.sim.line.mode);

      for (let k = 0; k < v.rig.cars.length; k++) {
        const car = v.rig.cars[k];
        const pose = v.sim.carRigPose(k);
        let gy = railY;
        let rx = pose.pitch;
        if (isRoad) {
          const gyF = getGroundY(this.world, pose.fx, pose.fz);
          const gyR = getGroundY(this.world, pose.rx, pose.rz);
          gy = (gyF + gyR) * 0.5;
          const span = Math.hypot(pose.fx - pose.rx, pose.fz - pose.rz) || 1;
          rx += Math.atan2(gyR - gyF, span);
        }
        car.group.position.set(pose.x, gy, pose.z);
        car.group.rotation.x = rx;
        car.group.rotation.y = pose.yaw;
        car.group.rotation.z = pose.roll;
        // the sky-reflecting glass shell turns the inside view milky, so hide it while riding along
        car.glass.visible = !ridingThis;
        car.doorsClosed.visible = !doorsOpenNow;
        car.doorsOpen.visible = doorsOpenNow;
        car.ridersDay.visible = !peak && !lateNight;
        car.ridersPeak.visible = peak && !lateNight;
        if (car.head) car.head.visible = night;
        if (car.brake) car.brake.visible = braking;
      }
    }

    if (this.waitingStop) {
      const anyRunning = this.vehicles.some(({ sim }) => sim.line.id === this.waitingStop!.lineId && sim.active && !sim.offDuty);
      if (!anyRunning) {
        const stopName = this.waitingStop.name;
        const code = this.waitingStop.lineCode;
        const blocked = isLineBlocked({ id: this.waitingStop.lineId }, latestSt.disruptions);
        this.cancelWaiting(true);
        const enWait = latestSt.lang === 'en';
        const closeStr = formatClock(serviceHoursFor({ mode: 'angkot' }, latestSt.policies).close);
        latestSt.pushToast(
          blocked
            ? enWait
              ? `${code} suspended due to Cisambung flooding! Look for another route at ${stopName}.`
              : `Layanan ${code} dihentikan karena Banjir Cisambung! Cari rute alternatif di ${stopName}.`
            : enWait
              ? `${code} service ended at ${closeStr}! You are stranded at ${stopName}.`
              : `Layanan ${code} berakhir pkl ${closeStr}! Kamu terdampar di ${stopName}.`,
          'warn',
        );
      }
    }

    this.ambient.update(
      dt,
      this.camera.position.x,
      this.camera.position.z,
      latestSt.infra,
      latestSt.policies,
      this.visuals.getAnimTime(),
    );

    if (playing && !uiBlocked) {
      this.updatePlayer(dt);
      if (!this.riding) this.lastSafe = { x: this.player.x, z: this.player.z, yaw: this.player.yaw };
    } else {
      if (this.riding) this.followVehicle();
      this.promptNow = null;
      this.fastTravelNow = null;
      this.targetNow = null;
      if (playing) {
        for (const sv of this.stopViews) sv.ring.visible = false;
        for (const gv of this.gateViews) gv.ring.visible = false;
        for (const lv of this.liftViews) lv.ring.visible = false;
        for (const tv of this.ticketViews) tv.ring.visible = false;
        for (const dv of this.dockViews) dv.ring.visible = false;
        for (const wv of this.warungViews) wv.ring.visible = false;
      }
    }

    if (playing && !uiBlocked && !this.riding) this.updateInteractions();
    else if (playing && !uiBlocked && this.riding) this.updateRidingInteraction();

    if (!playing || uiBlocked || this.riding) this.clearWayfinding();

    this.updateGuideMarker();
    this.updateMissionBeacon();
    this.updateInteriorIndicators();
    this.updateModel(dt, latestSt.perspective === 'first');
    this.updateCamera(dt, playing);
    const ambientActive = playing && !latestSt.ambientMuted;
    const crossStatus = this.visuals.update(
      this.camera,
      this.player.x,
      this.player.z,
      this.camYaw,
      dt,
      this.vehicleSims,
      !!latestSt.tappedIn,
      {
        urbanPriority: latestSt.policies.urbanPriority,
        rain: latestSt.weather === 'rain',
        carRatio: activeCarTrafficRatio(latestSt.policies, latestSt.disruptions, latestSt.infra),
        gridlock: latestSt.disruptions.rushHourGridlock,
        infra: latestSt.infra,
        playerX: this.riding ? undefined : this.player.x,
        playerZ: this.riding ? undefined : this.player.z,
        onElevated: this.player.footY > getGroundY(this.world, this.player.x, this.player.z) + 0.8,
      },
    );
    if (this.crossingBellTimer > 0) this.crossingBellTimer -= dt;
    if (ambientActive && !this.riding && crossStatus.anyActiveNearPlayer && this.crossingBellTimer <= 0) {
      const vol = Math.max(0.015, 0.075 * (1 - crossStatus.nearestActiveDist / 58));
      playCrossingBell(vol);
      this.crossingBellTimer = 0.68;
    }
    this.updateSceneAudio(dt, ambientActive);

    if (playing) {
      this.saveTimer -= dt;
      if (this.saveTimer <= 0) {
        this.saveTimer = 5;
        latestSt.savePlayer(this.lastSafe);
      }
      this.taskTimer -= dt;
      if (this.taskTimer <= 0) {
        this.taskTimer = 0.2;
        this.checkLocationTasks();
        this.checkMissionProgress();
      }
      this.stopBoardTimer -= dt;
      if (this.stopBoardTimer <= 0) {
        this.stopBoardTimer = 0.28;
        this.syncStopBoard();
      }
      this.wayfindingTimer -= dt;
      if (this.wayfindingTimer <= 0) {
        this.wayfindingTimer = 0.08;
        this.syncWayfinding();
      }
      this.locTimer -= dt;
      if (this.locTimer <= 0) {
        this.locTimer = 0.18;
        this.syncLocation();
      }
      this.comfortSyncTimer -= dt;
      if (this.comfortSyncTimer <= 0) {
        this.comfortSyncTimer = 0.25;
        this.syncComfort();
      }
      const vd = latestSt.villageDay;
      if (vd.stage !== 'idle' && vd.stage !== 'done') {
        if (this.waitingStop) this.vdWaitAcc += dt;
        else if (!this.riding && !this.onBike && (this.keys.has('KeyW') || this.keys.has('KeyA') || this.keys.has('KeyS') || this.keys.has('KeyD') || this.keys.has('ArrowUp') || this.keys.has('ArrowDown') || this.keys.has('ArrowLeft') || this.keys.has('ArrowRight'))) {
          this.vdWalkAcc += dt;
        }
        this.vdFlushTimer -= dt;
        if (this.vdFlushTimer <= 0) {
          this.vdFlushTimer = 0.5;
          if (this.vdWalkAcc > 0 || this.vdWaitAcc > 0) {
            latestSt.tickVillageDay(this.vdWalkAcc, this.vdWaitAcc);
            this.vdWalkAcc = 0;
            this.vdWaitAcc = 0;
          }
        }
      }
    }
    this.syncUi();
  }

  private updateSceneAudio(dt: number, playing: boolean) {
    if (!playing) {
      updateAmbientAudio({ active: false, dt, tramHum: 0, wheelRumble: 0, motorPitch: 1, dieselPurr: 0, stationChatter: 0 });
      return;
    }

    const lx = this.player.x;
    const lz = this.player.z;
    if (this.globalHornTimer > 0) this.globalHornTimer -= dt;
    if (this.ambientHornTimer > 0) this.ambientHornTimer -= dt;

    let tramHum = 0;
    let wheelRumble = 0;
    let dieselPurr = 0;
    let motorPitch = 0.92;

    let bestHornIdx = -1;
    let bestHornDist = Number.POSITIVE_INFINITY;
    let bestHornMax = 55;

    for (let i = 0; i < this.vehicles.length; i++) {
      if (this.vehicleHornTimers[i] > 0) this.vehicleHornTimers[i] -= dt;
      const sim = this.vehicles[i].sim;
      if (!sim.active || sim.offDuty) continue;
      const line = sim.line;
      const isRidingThis = this.riding?.vehicleIdx === i;
      const totalLen = line.cars * line.carLen + (line.cars - 1) * line.carGap;
      const nose = sim.nosePose();
      const sin = Math.sin(nose.yaw);
      const cos = Math.cos(nose.yaw);
      const rx = nose.x - sin * totalLen;
      const rz = nose.z - cos * totalLen;
      const vx = sin * totalLen;
      const vz = cos * totalLen;
      const t = isRidingThis ? 1 : Math.max(0, Math.min(1, ((lx - rx) * vx + (lz - rz) * vz) / (totalLen * totalLen || 1)));
      const d = isRidingThis ? 0 : Math.hypot(lx - (rx + vx * t), lz - (rz + vz * t));
      const moving = sim.dwell <= 0;
      const speedFactor = moving ? 1.0 : 0.25;

      if (line.mode === 'tram') {
        const c = Math.max(0, 1 - d / 56);
        tramHum = Math.max(tramHum, c * (0.28 + 0.72 * speedFactor));
        wheelRumble = Math.max(wheelRumble, c * speedFactor);
        if (c > 0.15) motorPitch = Math.max(motorPitch, moving ? 1.15 : 0.85);
      } else if (line.mode === 'mrt' || line.mode === 'lrt' || line.mode === 'train') {
        const maxD = line.mode === 'train' ? 78 : 54;
        const c = Math.max(0, 1 - d / maxD);
        tramHum = Math.max(tramHum, c * 0.62 * speedFactor);
        wheelRumble = Math.max(wheelRumble, c * speedFactor * (line.mode === 'train' ? 1.0 : 0.72));
        if (c > 0.25) motorPitch = Math.max(motorPitch, moving ? 1.08 : 0.84);
      } else {
        const c = Math.max(0, 1 - d / 40);
        dieselPurr = Math.max(dieselPurr, c * (0.34 + 0.66 * speedFactor));
        wheelRumble = Math.max(wheelRumble, c * 0.45 * speedFactor);
      }

      // Yield horn if player stands directly in front of an approaching vehicle
      if (!this.riding && moving && this.globalHornTimer <= 0 && this.vehicleHornTimers[i] <= 0) {
        const dx = lx - nose.x;
        const dz = lz - nose.z;
        const ahead = dx * sin + dz * cos;
        const lat = Math.abs(dx * cos - dz * sin);
        if (ahead > 1.5 && ahead < 18 && lat < line.carW / 2 + 2.2) {
          playVehicleHorn(line.mode, line.mode === 'train' ? 0.085 : 0.065, true);
          this.vehicleHornTimers[i] = 6.5;
          this.globalHornTimer = 2.4;
        }
      }

      const maxHornD = line.mode === 'train' ? 105 : 54;
      if (moving && d < maxHornD && d > 3 && this.vehicleHornTimers[i] <= 0 && d < bestHornDist) {
        bestHornDist = d;
        bestHornIdx = i;
        bestHornMax = maxHornD;
      }
    }

    if (this.ambientHornTimer <= 0 && this.globalHornTimer <= 0 && bestHornIdx >= 0) {
      const sim = this.vehicles[bestHornIdx].sim;
      const vol = (1 - bestHornDist / bestHornMax) * (sim.line.mode === 'train' ? 0.072 : 0.044);
      const dbl = sim.line.mode === 'angkot' || (sim.line.mode === 'bus' && Math.random() < 0.45);
      playVehicleHorn(sim.line.mode, vol, dbl);
      this.vehicleHornTimers[bestHornIdx] = 10 + Math.random() * 6;
      this.globalHornTimer = 2.8;
      this.ambientHornTimer = 4.2 + Math.random() * 5.2;
    }

    const people = this.ambient.nearbyPeople(lx, lz, 26);
    const nearStation = this.stopViews.some((sv) => Math.hypot(lx - sv.stop.x, lz - sv.stop.z) < 22);
    const rawChatter = Math.min(1, people.intensity + (nearStation && people.commuters > 0 ? 0.16 : 0));
    const stationChatter = this.riding ? rawChatter * 0.25 : rawChatter;

    updateAmbientAudio({
      active: true,
      dt,
      tramHum,
      wheelRumble,
      motorPitch,
      dieselPurr,
      stationChatter,
    });
  }

  private followVehicle() {
    if (!this.riding) return;
    const sim = this.vehicles[this.riding.vehicleIdx].sim;
    const st = useGame.getState();
    const grade = lineInfraGrade(sim.line, st.infra, st.policies);
    const pose = sim.carRigPose(0);
    const isRoad = sim.line.mode === 'bus' || sim.line.mode === 'angkot';
    const gy = isRoad
      ? (getGroundY(this.world, pose.fx, pose.fz) + getGroundY(this.world, pose.rx, pose.rz)) * 0.5
      : grade === 'elevated'
        ? elevatedRailY(sim.line.id)
        : atGradeRailTopY(sim.line.mode);
    const span = Math.hypot(pose.fx - pose.rx, pose.fz - pose.rz) || 1;
    const pitch = pose.pitch + (isRoad ? Math.atan2(getGroundY(this.world, pose.rx, pose.rz) - getGroundY(this.world, pose.fx, pose.fz), span) : 0);
    const roll = pose.roll;
    // sit on a real seat of the lead car instead of hovering in the middle of the aisle
    const seat = playerVehicleSeat(sim.line.mode, sim.line.carLen, sim.line.carW);
    const ly = RIDE_FLOOR_Y;
    const x1 = seat.x * Math.cos(roll) - ly * Math.sin(roll);
    const y1 = seat.x * Math.sin(roll) + ly * Math.cos(roll);
    const y2 = y1 * Math.cos(pitch) - seat.z * Math.sin(pitch);
    const z2 = y1 * Math.sin(pitch) + seat.z * Math.cos(pitch);
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    this.player.x = pose.x + x1 * cos + z2 * sin;
    this.player.z = pose.z - x1 * sin + z2 * cos;
    this.player.yaw = pose.yaw;
    this.player.footY = gy + y2;
    this.player.yOff = 0;
    this.player.air = false;
  }

  /** Fare gates are physical barriers: entering the paid area requires an active Tap-In; crossing out auto Tap-Outs. */
  private resolveFareGates(
    prevX: number,
    prevZ: number,
    nx: number,
    nz: number,
    r: number,
    tappedIn: boolean,
  ): { x: number; z: number; blocked: boolean; exited: boolean } {
    let x = nx;
    let z = nz;
    let blocked = false;
    let exited = false;
    for (const b of this.fareBarriers) {
      const prev = worldToStopLocal(b.stop, prevX, prevZ);
      const next = worldToStopLocal(b.stop, x, z);
      const withinLaneSpan = next.lx >= b.minLx - r && next.lx <= b.maxLx + r;
      if (!withinLaneSpan) continue;
      if (prev.lz > b.lz && next.lz <= b.lz) {
        if (!tappedIn) {
          const clampedLz = b.lz + r + 0.02;
          x = b.stop.x + next.lx * b.cos + clampedLz * b.sin;
          z = b.stop.z - next.lx * b.sin + clampedLz * b.cos;
          blocked = true;
        }
      } else if (prev.lz < b.lz && next.lz >= b.lz) {
        if (tappedIn) exited = true;
      }
    }
    return { x, z, blocked, exited };
  }

  private resolveVehicleCollisions(px: number, pz: number, r: number): [number, number] {
    let x = px;
    let z = pz;
    const st = useGame.getState();
    for (const { sim } of this.vehicles) {
      if (!sim.active || sim.offDuty) continue;
      const grade = lineInfraGrade(sim.line, st.infra, st.policies);
      if (isRailMode(sim.line.mode) && (grade === 'elevated' || grade === 'underground')) continue;
      const line = sim.line;
      const hw = line.carW / 2;
      const hd = line.carLen / 2;
      for (let k = 0; k < line.cars; k++) {
        const p = sim.carRigPose(k);
        const sin = Math.sin(p.yaw);
        const cos = Math.cos(p.yaw);
        const ex = Math.abs(cos) * hw + Math.abs(sin) * hd;
        const ez = Math.abs(sin) * hw + Math.abs(cos) * hd;
        if (Math.abs(x - p.x) >= ex + r || Math.abs(z - p.z) >= ez + r) continue;
        [x, z] = resolveCircleObb(x, z, r, p.x, p.z, hw, hd, cos, sin);
      }
    }
    return [x, z];
  }

  private updatePlayer(dt: number) {
    const k = this.keys;
    const st = useGame.getState();
    const iz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const ix = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);

    if (this.riding) {
      this.followVehicle();
      return;
    }

    if (this.waitingStop && (iz !== 0 || ix !== 0)) this.cancelWaiting(true);

    const prevX = this.player.x;
    const prevZ = this.player.z;
    const prevBaseGyForComfort = getGroundY(this.world, prevX, prevZ);
    const prevElevForComfort = this.visuals.resolveInfraGround(prevX, prevZ, prevBaseGyForComfort, st.infra, this.player.footY);
    const onElevForComfort = prevElevForComfort > prevBaseGyForComfort + 0.8;
    const persona = getPersona(st.persona);
    const carryingHeavy =
      (!!st.activeMission?.def.heavyCargo && st.activeMission.stage === 'to-dropoff') ||
      st.villageDay.carryingGoods;

    const cSample = this.comfortSampler?.sample(
      prevX,
      prevZ,
      st.clockMinutes,
      st.weather,
      st.infra,
      st.policies,
      onElevForComfort,
    );
    if (cSample) this.lastComfortSample = cSample;

    // Rain slowdown now respects overhead shelter (canopy / warung / viaduct) and persona sensitivity
    const rainExposure = cSample ? cSample.rainExposure : st.weather === 'rain' ? 1 : 0;
    const rainPenalty =
      st.weather === 'rain'
        ? Math.max(0.68, 1 - (0.06 + 0.16 * rainExposure) * (0.7 + 0.3 * persona.rainSensitivity))
        : 1;
    const footingMult = cSample ? surfaceSpeedMult(cSample.surface, persona) : 1;
    const fatigued = this.comfort < 25;
    const warmTire = this.comfort < 55;
    const fatigueMult = fatigued
      ? Math.max(0.7, 1 - 0.16 * persona.heatSensitivity)
      : warmTire
        ? Math.max(0.84, 1 - 0.06 * persona.heatSensitivity)
        : 1;

    const moving = iz !== 0 || ix !== 0;
    let sprinting = false;

    if (this.onBike) {
      const throttle = iz;
      const bikeMax = MOVE.bike * rainPenalty * footingMult * (fatigued ? 0.86 : 1);
      const targetSpeed = throttle > 0 ? bikeMax : throttle < 0 ? -MOVE.bikeReverse * rainPenalty : 0;
      this.bikeSpeed = approach(this.bikeSpeed, targetSpeed, (throttle !== 0 ? 9 : 5.5) * dt);
      const steerFactor = 0.35 + 0.65 * Math.min(1, Math.abs(this.bikeSpeed) / 6);
      const reverse = this.bikeSpeed < -0.25 ? -1 : 1;
      this.player.yaw += -ix * 2.0 * steerFactor * reverse * dt;
      const fx = Math.sin(this.player.yaw);
      const fz = Math.cos(this.player.yaw);
      this.player.x += fx * this.bikeSpeed * dt;
      this.player.z += fz * this.bikeSpeed * dt;
    } else {
      sprinting = persona.canSprint && !carryingHeavy && !fatigued && (k.has('ShiftLeft') || k.has('ShiftRight'));
      const baseSpeed = sprinting && iz >= 0 ? MOVE.sprint : MOVE.walk * persona.walkMult;
      const speed = baseSpeed * rainPenalty * footingMult * fatigueMult * (carryingHeavy ? 0.85 : 1);
      let wx = 0;
      let wz = 0;
      if (moving) {
        const fxx = Math.sin(this.camYaw);
        const fzz = Math.cos(this.camYaw);
        const rxx = -Math.cos(this.camYaw);
        const rzz = Math.sin(this.camYaw);
        wx = fxx * iz + rxx * ix;
        wz = fzz * iz + rzz * ix;
        const len = Math.hypot(wx, wz) || 1;
        wx /= len;
        wz /= len;
        const targetYaw = Math.atan2(wx, wz);
        this.player.yaw = dampAngle(this.player.yaw, targetYaw, 14, dt);
        this.player.x += wx * speed * dt;
        this.player.z += wz * speed * dt;
        // stride cadence is tied to movement speed so the plant foot travels with the ground
        this.gaitSpeed = speed;
        this.animPhase += (dt * TAU * speed) / strideCycleLength(speed);
      }
      if (k.has('Space') && !this.player.air) {
        this.player.vy = MOVE.jumpV;
        this.player.air = true;
        this.landTimer = 0;
      }
      this.landKick += ((this.landTimer > 0 ? this.landTimer / 0.26 : 0) - this.landKick) * Math.min(1, dt * 24);
    }

    if (cSample) {
      const prevComfort = this.comfort;
      const delta = comfortDeltaPerSec(cSample, persona, moving, sprinting, carryingHeavy);
      this.comfort = Math.max(0, Math.min(100, this.comfort + delta * dt));
      if (prevComfort >= 25 && this.comfort < 25 && this.time - this.lastComfortWarnAt > 25) {
        this.lastComfortWarnAt = this.time;
        const en = st.lang === 'en';
        const reason =
          cSample.rainExposure > 0.2
            ? en ? 'caught in rain without shelter' : 'Kehujanan tanpa atap'
            : en
              ? `${Math.round(cSample.feelsLikeC)}°C on open ${cSample.surfaceLabel.toLowerCase()}`
              : `${Math.round(cSample.feelsLikeC)}°C di ${cSample.surfaceLabel.toLowerCase()} terbuka`;
        st.pushToast(
          en
            ? `${persona.name} is getting tired (${reason}) — seek shade trees, canopies, viaducts, or a coffee stall!`
            : `${persona.name} kelelahan (${reason}) — cari pohon teduh, kanopi halte, bawah layang, atau warung kopi!`,
          'warn',
        );
      }
    }

    if (this.onBike) {
      // wheels roll with ground speed; the crank turns at a relaxed city-bike gear ratio
      this.bikeWheelAngle += (this.bikeSpeed / BIKE_RIG.wheelR) * dt;
      if (this.bikeSpeed < 0.35) {
        // coasting to a stop: let the cranks and pedals settle level
        const rest = Math.round((this.bikeCrankAngle - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
        this.bikeCrankAngle += (rest - this.bikeCrankAngle) * Math.min(1, dt * 6);
      } else {
        // pedalling cadence follows road speed and effort
        const effort = k.has('ShiftLeft') || k.has('ShiftRight') ? 1.2 : k.has('KeyS') ? 0.4 : 0.85;
        this.bikeCrankAngle += (0.6 + this.bikeSpeed * 0.26 * effort) * dt;
      }
    }

    const r = this.onBike ? MOVE.bikeRadius : MOVE.radius;
    const prevBaseGy = getGroundY(this.world, prevX, prevZ);
    const prevElev = this.visuals.resolveInfraGround(prevX, prevZ, prevBaseGy, st.infra, this.player.footY);
    const onElevatedSurface = prevElev > prevBaseGy + 0.8;
    let nx = this.player.x;
    let nz = this.player.z;
    if (!onElevatedSurface) {
      [nx, nz] = this.collision.resolve(nx, nz, r);
      [nx, nz] = this.resolveVehicleCollisions(nx, nz, r);
      [nx, nz] = this.ambient.resolveCollisions(nx, nz, r);
      [nx, nz] = this.visuals.resolveCarCollisions(nx, nz, r);
      [nx, nz] = this.visuals.resolveInfraCollisions(nx, nz, r, st.infra, prevElev);
      [nx, nz] = this.collision.resolve(nx, nz, r);
    } else {
      [nx, nz] = this.visuals.resolveInfraCollisions(nx, nz, r, st.infra, prevElev);
    }
    nx = Math.max(-WORLD.playHalf, Math.min(WORLD.playHalf, nx));
    nz = Math.max(-WORLD.playHalf, Math.min(WORLD.playHalf, nz));
    if (!onElevatedSurface && isInWater(nx, nz) && getGroundY(this.world, nx, nz) < 0.2) {
      if (!isInWater(nx, prevZ) || getGroundY(this.world, nx, prevZ) >= 0.2) nz = prevZ;
      else if (!isInWater(prevX, nz) || getGroundY(this.world, prevX, nz) >= 0.2) nx = prevX;
      else {
        nx = prevX;
        nz = prevZ;
      }
    }
    // Fare gates block walking into the paid platform area without a valid Tap-In.
    if (!onElevatedSurface) {
      const gateRes = this.resolveFareGates(prevX, prevZ, nx, nz, r, !!st.tappedIn);
      nx = gateRes.x;
      nz = gateRes.z;
      const infraGate = this.visuals.resolveInfraFareBarriers(prevX, prevZ, nx, nz, r, !!st.tappedIn, st.infra, prevElev);
      nx = infraGate.x;
      nz = infraGate.z;
      if ((gateRes.blocked || infraGate.blocked)) {
        const activeLegCode = this.activeJourney?.plan.legs[this.activeJourney.legIndex]?.code ?? null;
        let bestGate: GateView | null = null;
        let bestScore = Infinity;
        let bestDist = 0;
        for (const gv of this.gateViews) {
          if (gv.role !== 'in' || gv.elevatedOnly) continue;
          const d = Math.hypot(gv.ring.position.x - nx, gv.ring.position.z - nz);
          const lineBonus = activeLegCode && gv.stop.lineCode === activeLegCode ? -18 : 0;
          const score = d + lineBonus;
          if (score < bestScore) {
            bestScore = score;
            bestGate = gv;
            bestDist = d;
          }
        }
        // Gently slide players along the locked barrier tangent toward the nearest Entry Gate
        if (bestGate && bestDist > 0.6 && bestDist < 12) {
          const gdx = bestGate.ring.position.x - nx;
          const gdz = bestGate.ring.position.z - nz;
          const step = Math.min(bestDist * 0.35, dt * 1.35);
          const sdx = (gdx / bestDist) * step;
          const sdz = (gdz / bestDist) * step;
          const [sx, sz] = this.collision.resolve(nx + sdx, nz + sdz, r);
          const slideCheck = this.resolveFareGates(prevX, prevZ, sx, sz, r, !!st.tappedIn);
          if (!slideCheck.blocked) {
            nx = sx;
            nz = sz;
          }
        }
        if (this.time - this.lastGateBumpAt > 2.5) {
          this.lastGateBumpAt = this.time;
          const en = st.lang === 'en';
          if (bestGate) {
            const gdx = bestGate.ring.position.x - nx;
            const gdz = bestGate.ring.position.z - nz;
            const camFwdX = Math.sin(this.camYaw);
            const camFwdZ = Math.cos(this.camYaw);
            const camRightX = -Math.cos(this.camYaw);
            const camRightZ = Math.sin(this.camYaw);
            const fwdDot = gdx * camFwdX + gdz * camFwdZ;
            const rightDot = gdx * camRightX + gdz * camRightZ;
            const distM = Math.max(1, Math.round(bestDist * WORLD.metersPerUnit));
            let rel: string;
            if (Math.abs(fwdDot) >= Math.abs(rightDot)) {
              rel = fwdDot >= 0 ? (en ? 'ahead ↑' : 'di depan ↑') : (en ? 'behind you ↓' : 'di belakang ↓');
            } else {
              rel = rightDot >= 0 ? (en ? 'to your right →' : 'di kanan →') : (en ? 'to your left ←' : 'di kiri ←');
            }
            st.pushToast(
              en
                ? `Gate locked — Tap-In at the ${bestGate.stop.lineCode} Entry Gate (${distM} m ${rel}).`
                : `Gerbang terkunci — Tap-In di Pintu Masuk ${bestGate.stop.lineCode} (${distM} m ${rel}).`,
              'warn',
            );
          } else {
            st.pushToast(
              en
                ? 'Gate locked — Tap-In your Sambung Card at the Entry Gate (E).'
                : 'Gerbang terkunci — Tap-In Kartu Sambung di Pintu Masuk (E).',
              'warn',
            );
          }
        }
      }
      if (gateRes.exited || infraGate.exited) st.tapOut();
    }
    // Elevated platforms/stairs are walkable, but block stepping through their floor/edges:
    // only the stair steps (≈0.29 m rise each) bridge ground and platform height.
    const nextElev = this.visuals.resolveInfraGround(nx, nz, getGroundY(this.world, nx, nz), st.infra, prevElev);
    if (Math.abs(nextElev - prevElev) > 0.8) {
      nx = prevX;
      nz = prevZ;
    }
    this.player.x = nx;
    this.player.z = nz;

    const wasAir = this.player.air;
    if (this.player.air) {
      this.player.vy -= MOVE.gravity * dt;
      this.player.yOff += this.player.vy * dt;
      if (this.player.yOff <= 0) {
        this.player.yOff = 0;
        this.player.vy = 0;
        this.player.air = false;
        this.landTimer = 0.26;
      }
    }
    if (this.landTimer > 0) this.landTimer = Math.max(0, this.landTimer - dt);
    void wasAir;
    const baseGy = getGroundY(this.world, this.player.x, this.player.z);
    const gy = this.visuals.resolveInfraGround(this.player.x, this.player.z, baseGy, st.infra, prevElev);
    this.player.footY = damp(this.player.footY, gy, 18, dt);
  }

  private updateInteractions() {
    if (this.waitingStop) {
      const stop = this.waitingStop;
      for (let i = 0; i < this.vehicles.length; i++) {
        const sim = this.vehicles[i].sim;
        if (sim.line.id === stop.lineId && isBoardable(sim, stop.id)) {
          this.board(i);
          break;
        }
      }
    }

    const px = this.player.x;
    const pz = this.player.z;
    const st = useGame.getState();

    // auto-clear paid-zone Tap-In if player walks away (>48 m) from all rail stations without riding
    if (st.tappedIn) {
      const nearAnyRail = this.stopViews.some((sv) => isRailMode(sv.stop.mode) && Math.hypot(px - sv.stop.x, pz - sv.stop.z) < 48);
      if (!nearAnyRail) st.tapOut(true);
    }

    let bestD = Number.POSITIVE_INFINITY;
    let target: Target | null = null;
    let targetRing: Mesh | null = null;

    for (const sv of this.stopViews) {
      const d = Math.hypot(px - sv.stop.x, pz - sv.stop.z);
      if (d < INTERACT_R.stop && d < bestD) {
        bestD = d;
        target = { kind: 'stop', stop: sv.stop };
        targetRing = sv.ring;
      }
    }
    for (const asv of this.altStopViews) {
      const d = Math.hypot(px - asv.x, pz - asv.z);
      if (d < INTERACT_R.stop && d < bestD) {
        bestD = d;
        target = { kind: 'stop', stop: asv.stop };
        targetRing = asv.ring;
      }
    }
    for (let i = 0; i < this.dockViews.length; i++) {
      const dv = this.dockViews[i];
      const d = Math.hypot(px - dv.x, pz - dv.z);
      if (d < INTERACT_R.dock && d < bestD) {
        bestD = d;
        target = { kind: 'dock', dock: this.world.docks[i] };
        targetRing = dv.ring;
      }
    }
    for (let i = 0; i < this.warungViews.length; i++) {
      const wv = this.warungViews[i];
      const d = Math.hypot(px - wv.x, pz - wv.z);
      if (d < INTERACT_R.warung && d < bestD) {
        bestD = d;
        target = { kind: 'warung', warung: this.world.warungs[i] };
        targetRing = wv.ring;
      }
    }
    for (const pv of this.placeViews) {
      const d = Math.hypot(px - pv.place.doorX, pz - pv.place.doorZ);
      if (d < INTERACT_R.place && d < bestD) {
        bestD = d;
        target = { kind: 'place', place: pv.place };
        targetRing = pv.ring;
      }
    }

    if (this.activeJourney) {
      const leg = this.activeJourney.plan.legs[this.activeJourney.legIndex];
      const distance = Math.hypot(px - leg.fromStop.x, pz - leg.fromStop.z);
      if (distance < INTERACT_R.stop + 2) {
        target = { kind: 'stop', stop: leg.fromStop };
        targetRing = this.stopViews.find((view) => view.stop.id === leg.fromStop.id)?.ring ?? null;
      }
    }

    // Prioritize station Mesin Tiket and Gerbang Tiket when standing directly in front of them
    let bestKioskD = Number.POSITIVE_INFINITY;
    for (const tv of this.ticketViews) {
      if (tv.elevatedOnly && lineInfraGrade({ id: tv.stop.lineId, mode: tv.stop.mode }, st.infra, st.policies) !== 'elevated') {
        continue;
      }
      const d = Math.hypot(px - tv.ring.position.x, pz - tv.ring.position.z);
      if (d < INTERACT_R.ticket && d < bestKioskD) {
        bestKioskD = d;
        target = { kind: 'ticket', stop: tv.stop };
        targetRing = tv.ring;
      }
    }
    const kioskPicked = target?.kind === 'ticket';
    let bestLiftD = Number.POSITIVE_INFINITY;
    if (!kioskPicked) {
      for (const lv of this.liftViews) {
        if (lineInfraGrade({ id: lv.stop.lineId, mode: lv.stop.mode }, st.infra, st.policies) !== 'elevated') continue;
        const d = Math.hypot(px - lv.padX, pz - lv.padZ);
        if (d >= INTERACT_R.gate || d >= bestLiftD) continue;
        const midY = (lv.gy + lv.topY) * 0.5;
        const atTop = this.player.footY > midY;
        const onLevel = atTop ? Math.abs(this.player.footY - lv.topY) < 1.4 : Math.abs(this.player.footY - lv.gy) < 1.4;
        if (!onLevel) continue;
        bestLiftD = d;
        target = { kind: 'lift', stop: lv.stop, goingUp: !atTop, gy: lv.gy, topY: lv.topY, padX: lv.padX, padZ: lv.padZ };
        targetRing = lv.ring;
      }
    }
    if (!kioskPicked && target?.kind !== 'lift') {
      const legStopId = this.activeJourney?.plan.legs[this.activeJourney.legIndex]?.fromStop.id;
      let bestGateD = Number.POSITIVE_INFINITY;
      for (const gv of this.gateViews) {
        if (gv.elevatedOnly && lineInfraGrade({ id: gv.stop.lineId, mode: gv.stop.mode }, st.infra, st.policies) !== 'elevated') {
          continue;
        }
        const d = Math.hypot(px - gv.ring.position.x, pz - gv.ring.position.z);
        const allowTapOut = st.tappedIn && (gv.role === 'out' || legStopId !== gv.stop.id || d < 1.5);
        const allowUnpaid = !st.tappedIn;
        if (d < INTERACT_R.gate && d < bestGateD && (allowUnpaid || allowTapOut)) {
          bestGateD = d;
          target = { kind: 'gate', stop: gv.stop, role: gv.role };
          targetRing = gv.ring;
        }
      }
    }

    // pulse rings near the player; the boarding platform of the active journey stays marked from further away
    const pulse = 1 + 0.07 * Math.sin(this.time * 4.2);
    const setRing = (ring: Mesh, s: number) => ring.scale.set(s, s, s);
    const guideStopId = this.activeJourney ? this.activeJourney.plan.legs[this.activeJourney.legIndex]?.fromStop.id : null;
    for (const sv of this.stopViews) {
      const d = Math.hypot(px - sv.stop.x, pz - sv.stop.z);
      const guide = sv.stop.id === guideStopId && d < 110;
      const near = d < 9 || guide;
      sv.ring.visible = near;
      if (near) {
        const ringBase = getGroundY(this.world, sv.stop.x, sv.stop.z);
        const ringElev = lineInfraGrade({ id: sv.stop.lineId, mode: sv.stop.mode }, st.infra, st.policies) === 'elevated';
        const ringGy = this.visuals.resolveInfraGround(
          sv.stop.x,
          sv.stop.z,
          ringBase,
          st.infra,
          ringElev ? undefined : ringBase + 0.5,
        );
        sv.ring.position.y = ringGy + 0.07;
        setRing(sv.ring, sv.ring === targetRing ? pulse * 1.08 : guide && d >= 9 ? pulse * 1.3 : pulse);
      }
    }
    for (const asv of this.altStopViews) {
      const d = Math.hypot(px - asv.x, pz - asv.z);
      const near = d < 9;
      asv.ring.visible = near;
      if (near) {
        const ringBase = getGroundY(this.world, asv.x, asv.z);
        const ringElev = lineInfraGrade({ id: asv.stop.lineId, mode: asv.stop.mode }, st.infra, st.policies) === 'elevated';
        const ringGy = this.visuals.resolveInfraGround(
          asv.x,
          asv.z,
          ringBase,
          st.infra,
          ringElev ? undefined : ringBase + 0.5,
        );
        asv.ring.position.y = ringGy + 0.07;
        setRing(asv.ring, asv.ring === targetRing ? pulse * 1.08 : pulse);
      }
    }
    for (const gv of this.gateViews) {
      if (gv.elevatedOnly && lineInfraGrade({ id: gv.stop.lineId, mode: gv.stop.mode }, st.infra, st.policies) !== 'elevated') {
        gv.ring.visible = false;
        continue;
      }
      const near = Math.hypot(px - gv.ring.position.x, pz - gv.ring.position.z) < 8;
      gv.ring.visible = near;
      if (near) setRing(gv.ring, gv.ring === targetRing ? pulse * 1.08 : pulse);
    }
    for (const lv of this.liftViews) {
      if (lineInfraGrade({ id: lv.stop.lineId, mode: lv.stop.mode }, st.infra, st.policies) !== 'elevated') {
        lv.ring.visible = false;
        continue;
      }
      const near = Math.hypot(px - lv.padX, pz - lv.padZ) < 8;
      lv.ring.visible = near;
      if (near) {
        const atTop = this.player.footY > (lv.gy + lv.topY) * 0.5;
        lv.ring.position.y = (atTop ? lv.topY : lv.gy) + 0.14;
        setRing(lv.ring, lv.ring === targetRing ? pulse * 1.08 : pulse);
      }
    }
    for (const tv of this.ticketViews) {
      const active =
        !tv.elevatedOnly || lineInfraGrade({ id: tv.stop.lineId, mode: tv.stop.mode }, st.infra, st.policies) === 'elevated';
      const near = active && Math.hypot(px - tv.ring.position.x, pz - tv.ring.position.z) < 8;
      tv.ring.visible = near;
      if (near) setRing(tv.ring, tv.ring === targetRing ? pulse * 1.08 : pulse);
    }
    for (const dv of this.dockViews) {
      const near = Math.hypot(px - dv.x, pz - dv.z) < 8;
      dv.ring.visible = near;
      if (near) setRing(dv.ring, dv.ring === targetRing ? pulse * 1.08 : pulse);
    }
    for (const wv of this.warungViews) {
      const near = Math.hypot(px - wv.x, pz - wv.z) < 8;
      wv.ring.visible = near;
      if (near) setRing(wv.ring, wv.ring === targetRing ? pulse * 1.08 : pulse);
    }
    for (const pv of this.placeViews) {
      const vd = st.villageDay;
      const isActivePlace =
        (vd.stage === 'to-school' && pv.place.id === 'school') ||
        (vd.stage === 'to-market' && pv.place.id === 'market') ||
        (vd.stage === 'to-home' && pv.place.id === 'home') ||
        (st.activeMission?.def.id === 'clinic-cikaret' && st.activeMission.stage === 'to-dropoff' && pv.place.id === 'clinic');
      const d = Math.hypot(px - pv.place.doorX, pz - pv.place.doorZ);
      const near = d < (isActivePlace ? 45 : 14);
      pv.ring.visible = near;
      if (near) setRing(pv.ring, pv.ring === targetRing ? pulse * 1.12 : isActivePlace && d >= 10 ? pulse * 1.3 : pulse);
    }

    const en = st.lang === 'en';
    this.targetNow = target;
    let prompt: PromptState | null = null;
    if (this.waitingStop) {
      const eta = this.etaToStop(this.waitingStop.lineId, this.waitingStop);
      const speedTag = this.fastWait
        ? en ? ' · Fast ×5' : ' · Cepat ×5'
        : en ? ' · T speed up' : ' · T percepat';
      prompt = {
        tone: 'cancel',
        text: en ? 'Stop waiting' : 'Batalkan menunggu',
        sub: `${MODE_WORD[this.waitingStop.mode]} ${this.waitingStop.lineCode} · ${eta < 1 ? (en ? 'arriving' : 'tiba di halte') : formatEta(eta, st.lang)}${speedTag}`,
      };
    } else if (target?.kind === 'ticket') {
      prompt = {
        tone: 'ticket',
        text: en ? 'Ticket Machine & Sambung Card' : 'Mesin Tiket & Kartu Sambung',
        sub: en
          ? `${target.stop.name} · Check routes, top up, or buy a Daily Pass`
          : `${target.stop.name} · Cek jadwal, isi saldo, & Tiket Terusan Harian`,
      };
    } else if (target?.kind === 'lift') {
      if (target.goingUp && !st.tappedIn) {
        prompt = {
          tone: 'warn',
          text: en ? 'Tap-In first to use the lift' : 'Tap-In dulu untuk naik lift',
          sub: en
            ? `${target.stop.name} · Tap your card at the gate, then take the lift up`
            : `${target.stop.name} · Sentuhkan kartu di gerbang lalu naik lift ke peron`,
          noKey: true,
        };
      } else {
        prompt = {
          tone: 'gate',
          text: target.goingUp
            ? en ? `Take lift up to ${target.stop.lineCode} platform` : `Naik Lift ke Peron ${MODE_WORD[target.stop.mode]} ${target.stop.lineCode}`
            : en ? 'Take lift down to street' : 'Turun Lift ke Jalan',
          sub: target.goingUp
            ? en ? `${target.stop.name} · Direct lift to elevated platform` : `${target.stop.name} · Lift langsung ke peron layang`
            : en ? `${target.stop.name} · Exit station via lift` : `${target.stop.name} · Keluar stasiun lewat lift`,
        };
      }
    } else if (target?.kind === 'gate') {
      if (st.tappedIn) {
        prompt = {
          tone: 'gate',
          text: target.role === 'out'
            ? en ? 'Tap-Out at Exit Gate' : 'Tap-Out di Pintu Keluar'
            : en ? 'Tap-Out at Ticket Gate' : 'Tap-Out di Gerbang Tiket',
          sub: en
            ? `Exit station · entered at ${st.tappedIn}`
            : `Keluar stasiun · masuk dari ${st.tappedIn}`,
        };
      } else if (target.role === 'out') {
        prompt = {
          tone: 'gate',
          text: en ? 'Exit Only' : 'Khusus Pintu Keluar',
          sub: en
            ? `${target.stop.name} · Enter through the green Entry Gate next door to Tap-In`
            : `${target.stop.name} · Masuk lewat Pintu Masuk di sebelah untuk Tap-In`,
          noKey: true,
        };
      } else {
        prompt = {
          tone: 'gate',
          text: en ? 'Tap-In at Entry Gate' : 'Tap-In Kartu di Pintu Masuk',
          sub: en
            ? `${target.stop.name} · Unlock the barrier before boarding ${target.stop.lineCode}`
            : `${target.stop.name} · Buka palang sebelum naik ${MODE_WORD[target.stop.mode]}`,
        };
      }
    } else if (target?.kind === 'stop') {
      const stop = target.stop;
      const journey = this.activeJourney;
      const leg = journey?.plan.legs[journey.legIndex];
      if (!leg || leg.fromStop.id !== stop.id) {
        const transfer = leg && clusterId(stop) === clusterId(leg.fromStop);
        prompt = transfer
          ? {
              tone: 'plan',
              text: en ? `Walk to ${leg.code} platform` : `Jalan ke platform ${leg.code}`,
              sub: `${leg.fromStop.name} → ${leg.toStop.name}`,
              noKey: true,
            }
          : {
              tone: 'plan',
              text: en ? 'Choose trip destination' : 'Pilih tujuan perjalanan',
              sub: `${stop.name} · ${MODE_WORD[stop.mode]} ${stop.lineCode}`,
            };
      } else if (isRailMode(stop.mode) && !st.tappedIn) {
        prompt = {
          tone: 'warn',
          text: en ? 'Tap-In at the Entry Gate first' : 'Tap-In di Gerbang Tiket dulu',
          sub: en
            ? `${stop.name} · Tap your Sambung Card at the green turnstile`
            : `${stop.name} · Sentuhkan Kartu Sambung di turnstile TAP KARTU`,
        };
      } else if (isLineBlocked({ id: stop.lineId }, st.disruptions)) {
        prompt = {
          tone: 'warn',
          text: en ? `${stop.lineCode} cut by Cisambung flooding` : `${stop.lineCode} terputus banjir Cisambung`,
          sub: en
            ? 'Take K1 Commuter Rail or another route — check Scorecard (K)'
            : 'Gunakan Kereta Komuter K1 atau rute alternatif — cek Evaluasi (K)',
          noKey: true,
        };
      } else if (isRuralLine(stop) && !isLineInService({ id: stop.lineId, mode: stop.mode }, st.clockMinutes, st.policies, st.disruptions)) {
        const closeTime = formatClock(serviceHoursFor({ mode: stop.mode }, st.policies).close);
        prompt = {
          tone: 'warn',
          text: en ? `${stop.lineCode} closed after ${closeTime}` : `${stop.lineCode} tutup setelah pkl ${closeTime}`,
          sub: en
            ? 'Night rural service is off — check Scorecard & Policies (K)'
            : 'Layanan pedesaan malam belum aktif — cek Evaluasi & Kebijakan (K)',
          noKey: true,
        };
      } else {
        const vi = this.findVehicleAtStop(stop);
        const eta = this.etaToStop(stop.lineId, stop);
        const fareStr = st.dayPassActive
          ? en ? 'Free (Daily Pass)' : 'Gratis (Tiket Terusan)'
          : formatRupiah(leg.fare, st.lang);
        const sub = `${stop.name} → ${leg.toStop.name} · ${fareStr}`;
        prompt = vi >= 0
          ? { tone: 'board', text: en ? `Board ${stop.lineCode}` : `Naik ${MODE_WORD[stop.mode]} ${stop.lineCode}`, sub }
          : { tone: 'wait', text: en ? `Wait for ${stop.lineCode}` : `Tunggu ${MODE_WORD[stop.mode]} ${stop.lineCode}`, sub: `${sub} · ${formatEta(eta, st.lang)}` };
      }
    } else if (target?.kind === 'dock') {
      const canBike = getPersona(st.persona).canBike;
      prompt = this.onBike
        ? { tone: 'dock', text: en ? 'Return bike' : 'Kembalikan sepeda', sub: target.dock.name }
        : canBike
          ? { tone: 'dock', text: en ? 'Borrow shared bike' : 'Pinjam sepeda bersama', sub: target.dock.name }
          : {
              tone: 'warn',
              text: en ? 'Bikes unavailable for this profile' : 'Sepeda tidak tersedia untuk profil ini',
              sub: en
                ? `${getPersona(st.persona).name} travels by foot / transit only`
                : `${getPersona(st.persona).name} hanya berjalan kaki / naik transit`,
              noKey: true,
            };
    } else if (target?.kind === 'warung') {
      prompt = { tone: 'coffee', text: en ? 'Buy coffee (Rp5,000)' : 'Beli kopi (Rp5.000)', sub: target.warung.name };
    } else if (target?.kind === 'place') {
      const pl = target.place;
      prompt = {
        tone: 'place',
        text: pl.name[st.lang],
        sub: `${pl.actionHint[st.lang]} · ${en ? `${pl.stopToDoorDistM} m from ${pl.nearestLineCode} ${pl.nearestStopName}` : `${pl.stopToDoorDistM} m dari ${pl.nearestLineCode} ${pl.nearestStopName}`}`,
      };
    } else if (this.onBike) {
      prompt = {
        tone: 'dock',
        text: en ? 'Get off bike' : 'Turun dari sepeda',
        sub: en ? 'Bike returns automatically' : 'Sepeda dikembalikan otomatis',
      };
    }
    this.promptNow = prompt;
    this.fastTravelNow = this.computeFastTravelOffer();
  }

  private updateRidingInteraction() {
    for (const sv of this.stopViews) sv.ring.visible = false;
    for (const asv of this.altStopViews) asv.ring.visible = false;
    for (const gv of this.gateViews) gv.ring.visible = false;
    for (const lv of this.liftViews) lv.ring.visible = false;
    for (const tv of this.ticketViews) tv.ring.visible = false;
    for (const dv of this.dockViews) dv.ring.visible = false;
    for (const wv of this.warungViews) wv.ring.visible = false;
    for (const pv of this.placeViews) pv.ring.visible = false;
    this.targetNow = null;
    this.fastTravelNow = null;
    if (!this.riding) {
      this.promptNow = null;
      return;
    }
    const en = useGame.getState().lang === 'en';
    const sim = this.vehicles[this.riding.vehicleIdx].sim;
    const journey = this.activeJourney;
    const leg = journey?.plan.legs[journey.legIndex];
    if (sim.atStop) {
      const atDestination = leg?.toStop.id === sim.atStop.id;
      this.promptNow = {
        tone: 'alight',
        text: atDestination
          ? en ? `Get off at ${sim.atStop.name}` : `Turun di tujuan ${sim.atStop.name}`
          : en ? `Get off at ${sim.atStop.name}` : `Turun di ${sim.atStop.name}`,
        sub: atDestination
          ? en ? `${sim.line.code} · destination reached` : `${sim.line.code} · perjalanan selesai`
          : en ? `${sim.line.code} · getting off here cancels the rest of your trip` : `${sim.line.code} · turun di sini akan membatalkan sisa perjalanan`,
      };
    } else {
      this.promptNow = null;
    }
  }

  // ---------- character animation ----------

  private toBodyLocal(px: number, py: number, pz: number, pose: Pose): [number, number, number] {
    const v = new Vec3(px, py - pose.hipsY, pz - pose.hipsZ);
    const q = new Quat().fromEuler(new Euler(pose.pelvisPitch, pose.pelvisYaw, pose.pelvisRoll, 'YXZ')).inverse();
    v.applyQuaternion(q);
    return [v.x, v.y, v.z];
  }

  private toUpperLocal(px: number, py: number, pz: number, pose: Pose): [number, number, number] {
    const v = new Vec3(px, py - pose.hipsY, pz - pose.hipsZ);
    const bq = new Quat().fromEuler(new Euler(pose.pelvisPitch, pose.pelvisYaw, pose.pelvisRoll, 'YXZ')).inverse();
    v.applyQuaternion(bq);
    const uq = new Quat()
      .fromEuler(
        new Euler(
          pose.waistPitch + pose.chestPitch,
          pose.waistYaw + pose.chestYaw,
          pose.waistRoll + pose.chestRoll,
          'YXZ',
        ),
      )
      .inverse();
    v.applyQuaternion(uq);
    return [v.x, v.y, v.z];
  }

  /** Solves a leg so its ankle lands on a point expressed in character/root space. */
  private solveLegTarget(
    pose: Pose,
    side: number,
    tx: number,
    ty: number,
    tz: number,
  ): { rx: number; knee: number } {
    const [lx, ly, lz] = this.toBodyLocal(tx, ty, tz, pose);
    const dx = lx - side * RIG.hipX;
    void dx;
    const s = solve2Bone(ly, lz, RIG.thigh, RIG.shin, { minBend: 0.03 });
    return { rx: -s.root, knee: s.bend };
  }

  /** Solves an arm so the middle of the hand lands on a point in character/root space. */
  private solveArmWorld(pose: Pose, side: number, tx: number, ty: number, tz: number): { rx: number; roll: number; elbow: number } {
    const [lx, ly, lz] = this.toUpperLocal(tx, ty, tz, pose);
    const dx = lx - side * RIG.armX;
    const dy = ly - (RIG.armY - RIG.hipHeight);
    const dz = lz;
    const s = solveArmTarget(dx, dy, dz, { minBend: 0.08 });
    return { rx: -s.root, roll: s.roll, elbow: -s.bend };
  }

  private buildBikePose(): Pose {
    const k = this.keys;
    const ix = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const crank = this.bikeCrankAngle;
    const speedFactor = Math.min(1, Math.abs(this.bikeSpeed) / MOVE.bike);
    const lean = -ix * 0.15 * speedFactor;
    const p = makePose();
    const pedalBob = Math.sin(crank * 2);
    p.hipsY = 1.01 + pedalBob * 0.006 * speedFactor;
    p.hipsZ = -0.24;
    p.pelvisPitch = 0.04;
    p.pelvisRoll = lean;
    p.pelvisYaw = 0;
    // lean the torso out over the bars; the waist still rocks a little with every pedal stroke
    p.waistPitch = 0.3 + Math.sin(crank) * 0.012 * speedFactor;
    p.waistRoll = -lean * 0.2;
    p.waistYaw = -Math.sin(crank) * 0.015 * speedFactor;
    p.chestPitch = 0.3 + Math.cos(crank * 2) * 0.008 * speedFactor;
    p.chestRoll = -lean * 0.15;
    p.chestYaw = Math.sin(crank) * 0.03 * speedFactor;
    const totalPitch = p.pelvisPitch + p.waistPitch + p.chestPitch;
    const totalYaw = p.pelvisYaw + p.waistYaw + p.chestYaw;
    p.neckPitch = -totalPitch * 0.26;
    p.neckRoll = -p.pelvisRoll * 0.15;
    p.neckYaw = -totalYaw * 0.4;
    p.headPitch = -totalPitch * 0.48 + 0.03;
    p.headRoll = -p.pelvisRoll * 0.28;
    p.headYaw = -totalYaw * 0.5 + ix * 0.12 * speedFactor;
    p.neckPitch += 0;
    p.neckRoll += 0;

    // target helper: points expressed in bike-local space lean with the bike around its contact line
    const c = Math.cos(lean);
    const sn = Math.sin(lean);
    const leanPt = (x: number, y: number, z: number): [number, number, number] => [x * c - y * sn, x * sn + y * c, z];

    // feet follow the actual crank circle and stay planted on the pedal cages
    for (const side of [-1, 1] as const) {
      const phase = side < 0 ? crank : crank + Math.PI;
      const pedalY = BIKE_RIG.bracketY + BIKE_RIG.crankR * Math.cos(phase);
      const pedalZ = BIKE_RIG.bracketZ + BIKE_RIG.crankR * Math.sin(phase);
      const [tx, ty, tz] = leanPt(side * BIKE_RIG.pedalX, pedalY + 0.125, pedalZ - 0.06);
      const leg = this.solveLegTarget(p, side, tx, ty, tz);
      const pitch = 0.08 + 0.08 * Math.sin(phase + 0.6);
      if (side < 0) {
        p.legL = leg.rx;
        p.kneeL = leg.knee;
        p.footL = pitch;
      } else {
        p.legR = leg.rx;
        p.kneeR = leg.knee;
        p.footR = pitch;
      }
    }

    // hands wrap the handlebar grips
    for (const side of [-1, 1] as const) {
      const [tx, ty, tz] = leanPt(side * BIKE_RIG.gripX, BIKE_RIG.gripY, BIKE_RIG.gripZ);
      const arm = this.solveArmWorld(p, side, tx, ty, tz);
      if (side < 0) {
        p.armL = arm.rx;
        p.armRollL = arm.roll;
        p.elbowL = arm.elbow;
      } else {
        p.armR = arm.rx;
        p.armRollR = arm.roll;
        p.elbowR = arm.elbow;
      }
    }
    p.armYawL = 0;
    p.armYawR = 0;
    p.handL = 0.1;
    p.handR = 0.1;
    return p;
  }

  private buildRidePose(sim: VehicleSim): Pose {
    const mode = sim.line.mode;
    const moving = this.rideMotion;
    const stopped = sim.dwell > 0 || sim.atStop !== null;
    // seed each vehicle's sway phase differently so the network doesn't move in lockstep
    const seed = (sim.line.id.charCodeAt(0) * 0.7 + sim.line.code.length) % 7;
    const t = this.time + seed;
    const railMode = mode === 'tram' || isRailMode(mode);
    const p = makePose();
    const seatH = mode === 'angkot' ? 0.565 : mode === 'bus' ? 0.595 : 0.6;
    const footZ = mode === 'angkot' ? 0.29 : mode === 'bus' ? 0.34 : 0.39;

    let rollAmp = 0.011;
    let rollFreq = 1.6;
    let vibAmp = 0.0022;
    let vibFreq = 8.5;
    let bounceAmp = 0.002;
    if (mode === 'tram') {
      rollAmp = 0.013;
      rollFreq = 2.0;
      vibAmp = 0.003;
      vibFreq = 7.6;
      bounceAmp = 0.0022;
    } else if (isRailMode(mode)) {
      rollAmp = 0.01;
      rollFreq = 1.5;
      vibAmp = 0.0025;
      vibFreq = 9.2;
      bounceAmp = 0.0018;
    } else if (mode === 'bus') {
      rollAmp = 0.017;
      rollFreq = 1.55;
      vibAmp = 0.0046;
      vibFreq = 10.5;
      bounceAmp = 0.0036;
    } else {
      rollAmp = 0.021;
      rollFreq = 2.2;
      vibAmp = 0.006;
      vibFreq = 12.2;
      bounceAmp = 0.005;
    }
    const roll = (Math.sin(t * rollFreq) * rollAmp + Math.sin(t * rollFreq * 2.63 + 1.1) * rollAmp * 0.24) * moving;
    const jostle = Math.sin(t * vibFreq) * vibAmp * moving + Math.sin(t * vibFreq * 2.3 + 0.4) * vibAmp * 0.28 * moving;
    const breathe = Math.sin(t * 1.7) * 0.008;

    p.hipsY = seatH + bounceAmp * Math.sin(t * vibFreq * 0.9) * moving + Math.sin(t * 1.7) * 0.0012;
    p.hipsZ = 0.015;
    p.pelvisPitch = mode === 'tram' || isRailMode(mode) ? -0.03 : mode === 'bus' ? 0.005 : 0.02;
    p.pelvisRoll = roll + jostle * 0.35;
    p.pelvisYaw = mode === 'angkot' ? Math.sin(t * 0.8) * 0.022 * moving : 0;
    p.waistPitch = (railMode ? -0.015 : mode === 'bus' ? 0.025 : 0.04) + breathe * 0.8;
    p.waistRoll = -roll * 0.38 - jostle * 0.2;
    p.waistYaw = 0;
    p.chestPitch = (mode === 'tram' || isRailMode(mode) ? 0.005 : mode === 'bus' ? 0.04 : 0.06) + breathe;
    p.chestRoll = -roll * 0.16;
    p.chestYaw = mode === 'angkot' ? Math.sin(t * 0.62) * 0.026 * moving : Math.sin(t * 0.3) * 0.012 * moving;

    // seated passengers glance out of the window and around the cabin; head lags the body sway
    const scan = Math.sin(t * 0.31 + 0.7);
    const lookYaw = 0.12 + scan * (stopped ? 0.34 : 0.24);
    const totalYaw = p.pelvisYaw + p.waistYaw + p.chestYaw;
    p.neckPitch = -breathe * 0.3;
    p.neckRoll = -roll * 0.22;
    p.neckYaw = (lookYaw - totalYaw) * 0.38;
    p.headPitch =
      0.025 +
      Math.sin(t * 1.05) * 0.02 +
      (stopped ? Math.sin(t * 0.34) * 0.045 : 0.015) +
      jostle * 0.4;
    p.headRoll = -roll * 0.25 - jostle * 0.35 + Math.sin(t * 0.43) * 0.018;
    p.headYaw = (lookYaw - totalYaw) * 0.62 + (mode === 'angkot' ? Math.sin(t * 0.9) * 0.08 * moving : 0);

    // feet stay flat on the floor while the body sways above them
    for (const side of [-1, 1] as const) {
      const leg = this.solveLegTarget(p, side, side * 0.115, RIG.ankleHeight, footZ);
      if (side < 0) {
        p.legL = leg.rx;
        p.kneeL = leg.knee;
        p.footL = 0;
      } else {
        p.legR = leg.rx;
        p.kneeR = leg.knee;
        p.footR = 0;
      }
    }

    // hands rest on the lap / thighs and ride the small jostle
    for (const side of [-1, 1] as const) {
      const hx = side * 0.12;
      const hy = p.hipsY + 0.03 + Math.sin(t * 2.1) * 0.002;
      const hz = footZ * 0.46 + jostle * 0.2;
      const arm = this.solveArmWorld(p, side, hx, hy, hz);
      if (side < 0) {
        p.armL = arm.rx;
        p.armRollL = arm.roll;
        p.elbowL = arm.elbow;
      } else {
        p.armR = arm.rx;
        p.armRollR = arm.roll;
        p.elbowR = arm.elbow;
      }
    }
    p.armYawL = 0;
    p.armYawR = 0;
    p.handL = 0.06;
    p.handR = 0.06;
    return p;
  }

  private applyRigPose(m: CharacterModel): void {
    const p = this.rigPose;
    m.body.position.set(0, p.hipsY, p.hipsZ);
    m.body.rotation.set(p.pelvisPitch, p.pelvisYaw, p.pelvisRoll);
    m.upper.rotation.set(
      p.waistPitch + p.chestPitch,
      p.waistYaw + p.chestYaw,
      p.waistRoll + p.chestRoll,
    );
    m.head.rotation.set(p.neckPitch + p.headPitch, p.neckYaw + p.headYaw, p.neckRoll + p.headRoll);

    m.leftLeg.rotation.set(p.legL, 0, 0);
    m.rightLeg.rotation.set(p.legR, 0, 0);
    m.leftKnee.rotation.set(p.kneeL, 0, 0);
    m.rightKnee.rotation.set(p.kneeR, 0, 0);
    // ankle cancels parent pitch so the stored foot angle is a true toe pitch in character space
    m.leftFoot.rotation.set(p.footL - (p.pelvisPitch + p.legL + p.kneeL), 0, 0);
    m.rightFoot.rotation.set(p.footR - (p.pelvisPitch + p.legR + p.kneeR), 0, 0);

    m.leftArm.rotation.set(p.armL, p.armYawL, p.armRollL);
    m.rightArm.rotation.set(p.armR, p.armYawR, p.armRollR);
    m.leftForearm.rotation.set(p.elbowL, 0, 0);
    m.rightForearm.rotation.set(p.elbowR, 0, 0);

    if (m.bike.group.visible) {
      m.bike.group.rotation.z = p.pelvisRoll;
      for (const w of m.bike.wheels) w.rotation.x = this.bikeWheelAngle;
      m.bike.crank.rotation.x = this.bikeCrankAngle;
      m.bike.pedalL.rotation.x = -this.bikeCrankAngle;
      m.bike.pedalR.rotation.x = -this.bikeCrankAngle;
    } else {
      m.bike.group.rotation.z = 0;
    }
  }

  private updateModel(dt: number, firstPerson: boolean) {
    const m = this.charModel;
    m.group.position.set(this.player.x, this.player.footY + this.player.yOff, this.player.z);
    m.group.rotation.y = this.player.yaw;
    m.group.visible = !firstPerson;
    const biking = this.onBike && !this.riding;
    m.bike.group.visible = biking;

    const k = this.keys;
    const iz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const ix = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const moving = !this.riding && !this.onBike && (iz !== 0 || ix !== 0);
    const persona = getPersona(useGame.getState().persona);
    const carryingHeavy = !!useGame.getState().activeMission?.def.heavyCargo && useGame.getState().activeMission?.stage === 'to-dropoff';
    const sprinting = persona.canSprint && !carryingHeavy && (k.has('ShiftLeft') || k.has('ShiftRight'));
    const air = this.player.air && !this.riding && !this.onBike;

    let target: Pose;
    let rate = 14;
    if (this.riding) {
      const sim = this.vehicles[this.riding.vehicleIdx].sim;
      const targetMotion = sim.dwell > 0 ? 0 : 1;
      this.rideMotion = damp(this.rideMotion, targetMotion, targetMotion > this.rideMotion ? 1.7 : 3.2, dt);
      target = this.buildRidePose(sim);
      rate = 10;
    } else {
      this.rideMotion = damp(this.rideMotion, 0, 4, dt);
      if (biking) {
        target = this.buildBikePose();
        rate = 12;
      } else if (air) {
        target = buildJumpPose({ vy: this.player.vy, landT: 0, jumpV: MOVE.jumpV });
        rate = 22;
      } else if (this.landTimer > 0) {
        target = buildJumpPose({ vy: 0, landT: this.landTimer, landDuration: 0.26, jumpV: MOVE.jumpV });
        rate = 26;
      } else if (moving) {
        const sprintNow = sprinting && iz >= 0;
        target = buildStridePose({
          phase: this.animPhase,
          effort: sprintNow ? 1 : 0,
          speed: this.gaitSpeed,
          matchSpeed: true,
        });
        rate = 30;
      } else {
        target = buildStandPose({ time: this.time, lively: 1 });
        rate = 10;
      }
    }
    dampPose(this.rigPose, target, rate, dt);
    this.applyRigPose(m);
  }

  private updateCamera(dt: number, playing: boolean) {
    const px = this.player.x;
    const pz = this.player.z;
    const py = this.player.footY + this.player.yOff;
    const st = useGame.getState();
    const first = st.perspective === 'first' && playing;

    if (!playing && st.phase === 'title') {
      this.camYawTarget += dt * 0.07;
      if (this.camPitchTarget < 0.34) this.camPitchTarget = damp(this.camPitchTarget, 0.34, 1.5, dt);
    }

    if (this.riding && this.rideAlign) {
      this.camYawTarget = dampAngle(this.camYawTarget, this.player.yaw, 5, dt);
      this.rideLookYaw = damp(this.rideLookYaw, 0, 5, dt);
      if (Math.abs(Math.atan2(Math.sin(this.player.yaw - this.camYawTarget), Math.cos(this.player.yaw - this.camYawTarget))) < 0.03) {
        this.rideAlign = false;
      }
    }

    this.camYaw = dampAngle(this.camYaw, this.camYawTarget, 26, dt);
    this.camPitch = damp(this.camPitch, this.camPitchTarget, 26, dt);

    const lookX = Math.sin(this.camYaw) * Math.cos(this.camPitch);
    const lookY = -Math.sin(this.camPitch);
    const lookZ = Math.cos(this.camYaw) * Math.cos(this.camPitch);

    if (first) {
      // seated eye height is lower than standing height
      const ey = py + (this.riding ? 1.3 : CAM.eye);
      this.camera.position.set(px, ey, pz);
      this.camera.lookAt(this.lookVec.set(px + lookX, ey + lookY, pz + lookZ));
      this.camPosSmooth.set(px, ey, pz);
      this.camLookSmooth.set(px + lookX, ey + lookY, pz + lookZ);
      this.camSmoothInit = true;
      return;
    }

    if (this.riding) {
      // interior chase camera: allows subtle window look-around with mouse while keeping cabin centered
      const sim = this.vehicles[this.riding.vehicleIdx].sim;
      const line = sim.line;
      const fx = Math.sin(this.player.yaw);
      const fz = Math.cos(this.player.yaw);
      const cx = Math.cos(this.player.yaw);
      const cz = -Math.sin(this.player.yaw);
      const seat = playerVehicleSeat(line.mode, line.carLen, line.carW);
      const isAngkot = line.mode === 'angkot';
      const aisle = -seat.x * (isAngkot ? 0.98 : 0.85);
      const eyeOff = isAngkot
        ? Math.min(1.02, line.carH - 0.62 - RIDE_FLOOR_Y)
        : Math.min(1.38, line.carH - 0.72 - RIDE_FLOOR_Y);
      const maxBack = Math.max(0.6, seat.z + line.carLen * 0.42);
      const pullBack = Math.min(isAngkot ? 2.15 : 3.55, maxBack);
      const viewYaw = this.player.yaw + this.rideLookYaw;
      const vx = Math.sin(viewYaw);
      const vz = Math.cos(viewYaw);
      // gentle speed-scaled rolling sway for a lively cabin feel
      const swayAmt = sim.atStop ? 0 : Math.min(1, this.rideMotion * 0.85);
      const swayLat = Math.sin(this.time * 2.7) * 0.018 * swayAmt;
      const swayY = Math.sin(this.time * 5.4) * 0.012 * swayAmt;
      const targetPosX = px + cx * (aisle + swayLat) - fx * pullBack;
      const targetPosY = py + eyeOff + swayY + Math.max(-0.2, Math.min(0.26, (this.camPitch - 0.18) * 0.55));
      const targetPosZ = pz + cz * (aisle + swayLat) - fz * pullBack;
      const targetLookX = px + cx * (aisle * 0.85) + vx * 7;
      const targetLookY = py + (isAngkot ? 0.98 : 1.18) + swayY * 0.6 - Math.sin(this.camPitch - 0.18) * 2.2;
      const targetLookZ = pz + cz * (aisle * 0.85) + vz * 7;

      if (!this.camSmoothInit) {
        this.camPosSmooth.set(targetPosX, targetPosY, targetPosZ);
        this.camLookSmooth.set(targetLookX, targetLookY, targetLookZ);
        this.camSmoothInit = true;
      } else {
        this.camPosSmooth.x = damp(this.camPosSmooth.x, targetPosX, 20, dt);
        this.camPosSmooth.y = damp(this.camPosSmooth.y, targetPosY, 20, dt);
        this.camPosSmooth.z = damp(this.camPosSmooth.z, targetPosZ, 20, dt);
        this.camLookSmooth.x = damp(this.camLookSmooth.x, targetLookX, 22, dt);
        this.camLookSmooth.y = damp(this.camLookSmooth.y, targetLookY, 22, dt);
        this.camLookSmooth.z = damp(this.camLookSmooth.z, targetLookZ, 22, dt);
      }
      this.camera.position.copy(this.camPosSmooth);
      this.camera.lookAt(this.camLookSmooth);
      return;
    }

    this.camDist = damp(this.camDist, this.camDistTarget, 10, dt);
    const kick = this.landKick;
    const tx = px;
    const ty = py + CAM.thirdH - kick * 0.07;
    const tz = pz;

    // Collision-aware camera pullback: avoid clipping inside city buildings or underground terrain
    let safeDist = this.camDist;
    const raySamples = 6;
    for (let s = 1; s <= raySamples; s++) {
      const f = s / raySamples;
      const dCheck = this.camDist * f;
      const sx = tx - lookX * dCheck;
      const sy = ty - lookY * dCheck;
      const sz = tz - lookZ * dCheck;
      let hit = false;
      for (const b of this.world.buildings) {
        if (sy <= WORLD.innerH + b.h + 0.35 && Math.abs(sx - b.x) < b.hw + 0.45 && Math.abs(sz - b.z) < b.hd + 0.45) {
          hit = true;
          break;
        }
      }
      if (hit) {
        safeDist = Math.max(1.35, dCheck - 0.5);
        break;
      }
    }

    let targetCamX = tx - lookX * safeDist;
    let targetCamY = ty - lookY * safeDist;
    let targetCamZ = tz - lookZ * safeDist;
    const minY = getGroundY(this.world, targetCamX, targetCamZ) + 0.45;
    if (targetCamY < minY) targetCamY = minY;

    if (!this.camSmoothInit) {
      this.camPosSmooth.set(targetCamX, targetCamY, targetCamZ);
      this.camLookSmooth.set(tx, ty, tz);
      this.camSmoothInit = true;
    } else {
      this.camPosSmooth.x = damp(this.camPosSmooth.x, targetCamX, 24, dt);
      this.camPosSmooth.y = damp(this.camPosSmooth.y, targetCamY, 20, dt);
      this.camPosSmooth.z = damp(this.camPosSmooth.z, targetCamZ, 24, dt);
      this.camLookSmooth.x = damp(this.camLookSmooth.x, tx, 28, dt);
      this.camLookSmooth.y = damp(this.camLookSmooth.y, ty, 24, dt);
      this.camLookSmooth.z = damp(this.camLookSmooth.z, tz, 28, dt);
    }

    this.camera.position.copy(this.camPosSmooth);
    this.camera.lookAt(this.camLookSmooth);
  }

  private checkMissionProgress() {
    const st = useGame.getState();
    const m = st.activeMission;
    if (!m) return;

    const en = st.lang === 'en';
    if (st.clockMinutes >= m.deadlineClock) {
      st.failActiveMission(
        en
          ? 'Time ran out before you reached the destination. Press J to retry.'
          : 'Waktu habis sebelum tiba di tujuan! Tekan J untuk mencoba lagi.',
      );
      return;
    }

    const px = this.player.x;
    const pz = this.player.z;
    // Extend clinic-cikaret mission drop-off all the way to the Klinik Desa Cikaret front door!
    if (m.def.id === 'clinic-cikaret' && m.stage === 'to-dropoff') {
      const clinic = getPlaceById('clinic');
      const dDoor = Math.hypot(px - clinic.doorX, pz - clinic.doorZ);
      if (dDoor < 5.5 && !this.riding) {
        st.completeActiveMission();
      }
      return;
    }
    const targetName = m.stage === 'to-pickup' ? m.def.originStopName : m.def.destinationStopName;
    const nearStop = this.stopViews.some(
      (sv) => sv.stop.name.toLowerCase() === targetName.toLowerCase() && Math.hypot(px - sv.stop.x, pz - sv.stop.z) < 22,
    );
    if (!nearStop) return;

    if (m.stage === 'to-pickup') {
      if (m.def.heavyCargo && this.onBike) {
        this.onBike = false;
        this.bikeSpeed = 0;
        st.pushToast(
          en
            ? 'Bike returned automatically — cargo is too heavy for cycling.'
            : 'Sepeda dikembalikan otomatis karena muatan terlalu berat untuk bersepeda.',
          'info',
        );
      }
      st.advanceMissionStage();
    } else if (!this.riding) {
      st.completeActiveMission();
    }
  }

  private checkLocationTasks() {
    const st = useGame.getState();
    const t = st.tasks;
    const px = this.player.x;
    const pz = this.player.z;
    if (!t.taman && px >= 10 && px <= 110 && pz >= 130 && pz <= 230) st.completeTask('taman');
    if (!t.alun && Math.hypot(px - 60, pz + 180) < 46) st.completeTask('alun');
    if (!t.kampus && Math.hypot(px + 180, pz + 60) < 48) st.completeTask('kampus');
    if (!t.gudang && Math.hypot(px - 300, pz + 180) < 52) st.completeTask('gudang');
    if (!t.desa || !t.terpencil || !t.sawah) {
      for (const z of this.world.zones) {
        if (px < z.x0 || px > z.x1 || pz < z.z0 || pz > z.z1) continue;
        if (!t.desa && z.kind === 'village') st.completeTask('desa');
        if (!t.terpencil && (z.kind === 'remote' || z.kind === 'plantation' || z.kind === 'forest' || z.kind === 'lake')) {
          st.completeTask('terpencil');
        }
        if (!t.sawah && z.kind === 'sawah') st.completeTask('sawah');
      }
    }
  }

  private buildWayfinding() {
    const dynamic: WayFeature[] = [];
    const seeds: WayStopSeed[] = [];
    for (const sv of this.stopViews) {
      const s = sv.stop;
      const key = s.name.toLowerCase();
      const rail = isRailMode(s.mode);
      const gy = getGroundY(this.world, s.x, s.z);
      seeds.push({ key, name: s.name, x: s.x, z: s.z, rail });
      if (rail) {
        dynamic.push({
          id: `stop-${s.id}`,
          zoneKey: key,
          kind: 'platform',
          x: s.x,
          y: gy + 1.9,
          z: s.z,
          label: { id: `Peron ${s.lineCode}`, en: `${s.lineCode} Platform` },
          sub: { id: `Naik ke arah ${s.toward}`, en: `Board toward ${s.toward}` },
          color: s.lineColor,
          priority: 7,
          lineCode: s.lineCode,
          rail: true,
        });
      } else {
        const label =
          s.mode === 'tram'
            ? { id: `Peron Tram ${s.lineCode}`, en: `${s.lineCode} Tram Platform` }
            : s.mode === 'bus'
              ? { id: `Halte Bus ${s.lineCode}`, en: `${s.lineCode} Bus Stop` }
              : { id: `Halte Angkot ${s.lineCode}`, en: `${s.lineCode} Angkot Stop` };
        dynamic.push({
          id: `stop-${s.id}`,
          zoneKey: key,
          kind: s.mode === 'tram' ? 'platform' : 'stop',
          x: s.x,
          y: gy + 1.7,
          z: s.z,
          label,
          sub: {
            id: `Naik ke arah ${s.toward} · tanpa Tap-In`,
            en: `Board toward ${s.toward} · no Tap-In`,
          },
          color: s.lineColor,
          priority: 7,
          lineCode: s.lineCode,
          rail: false,
        });
      }
    }
    for (let i = 0; i < this.altStopViews.length; i++) {
      const asv = this.altStopViews[i];
      const s = asv.stop;
      const key = s.name.toLowerCase();
      const gy = getGroundY(this.world, asv.x, asv.z);
      dynamic.push({
        id: `alt-${i}-${s.id}`,
        zoneKey: key,
        kind: 'platform',
        x: asv.x,
        y: gy + 1.9,
        z: asv.z,
        label: { id: `Peron ${s.lineCode} · Jalur 2`, en: `${s.lineCode} Platform · Track 2` },
        sub: { id: `Naik ke arah ${s.toward}`, en: `Board toward ${s.toward}` },
        color: s.lineColor,
        priority: 6,
        lineCode: s.lineCode,
        rail: isRailMode(s.mode),
      });
    }
    for (const gv of this.gateViews) {
      const s = gv.stop;
      const key = s.name.toLowerCase();
      const x = gv.ring.position.x;
      const y = gv.ring.position.y + 1.1;
      const z = gv.ring.position.z;
      if (gv.role === 'in') {
        dynamic.push({
          id: `gate-in-${s.id}${gv.elevatedOnly ? '-elev' : ''}`,
          zoneKey: key,
          kind: 'entry',
          x,
          y,
          z,
          label: gv.elevatedOnly
            ? { id: `Gerbang Masuk Layang ${s.lineCode}`, en: `${s.lineCode} Elevated Entry Gate` }
            : { id: `Gerbang Masuk ${s.lineCode}`, en: `${s.lineCode} Entry Gate` },
          sub: gv.elevatedOnly
            ? { id: 'Tap-In langsung di peron layang', en: 'Tap-In directly at the elevated platform' }
            : { id: 'Tap-In di sini sebelum ke peron', en: 'Tap-In here before heading to platforms' },
          color: '#22c55e',
          priority: 9,
          lineCode: s.lineCode,
          rail: true,
        });
      } else {
        dynamic.push({
          id: `gate-out-${s.id}`,
          zoneKey: key,
          kind: 'exit',
          x,
          y,
          z,
          label: { id: `Gerbang Keluar ${s.lineCode}`, en: `${s.lineCode} Exit Gate` },
          sub: { id: 'Tap-Out saat keluar stasiun', en: 'Tap-Out when leaving the station' },
          color: '#0ea5e9',
          priority: 8,
          lineCode: s.lineCode,
          rail: true,
        });
      }
    }
    for (const tv of this.ticketViews) {
      const s = tv.stop;
      const key = s.name.toLowerCase();
      dynamic.push({
        id: `ticket-${s.id}${tv.elevatedOnly ? '-elev' : ''}`,
        zoneKey: key,
        kind: 'ticket',
        x: tv.ring.position.x,
        y: tv.ring.position.y + 1.0,
        z: tv.ring.position.z,
        label: tv.elevatedOnly
          ? { id: `Mesin Tiket ${s.lineCode} (Tangga Layang)`, en: `${s.lineCode} Ticket Machine (Stair Foot)` }
          : { id: `Mesin Tiket ${s.lineCode}`, en: `${s.lineCode} Ticket Machine` },
        sub: { id: 'Beli tiket / isi kartu sebelum Tap-In', en: 'Buy ticket / top up card before Tap-In' },
        color: '#f59e0b',
        priority: tv.elevatedOnly ? 6 : 7,
        lineCode: s.lineCode,
        rail: true,
      });
    }
    this.wayZones = buildWayZones(this.world, seeds, dynamic);
  }

  private clearWayfinding() {
    this.interiorNavTarget = null;
    if (this.interiorVerticals.length > 0) this.interiorVerticals = [];
    if (this.lastWayfindingKey === '') return;
    this.lastWayfindingKey = '';
    useGame.setState({ wayfinding: null });
  }

  private syncWayfinding() {
    const st = useGame.getState();
    if (this.riding || st.showMap || st.showHelp || st.showMissions || st.showScorecard || st.journeyPicker) {
      this.clearWayfinding();
      return;
    }
    const px = this.player.x;
    const pz = this.player.z;
    let zone: WayZone | null = null;
    let bestZone = Infinity;
    for (const z of this.wayZones) {
      const d = Math.hypot(px - z.center.x, pz - z.center.z);
      if (d > z.radius) continue;
      const score = d / z.radius;
      if (score < bestZone) {
        bestZone = score;
        zone = z;
      }
    }
    if (!zone) {
      this.clearWayfinding();
      return;
    }

    const en = st.lang === 'en';
    const tapped = !!st.tappedIn;
    const journey = this.activeJourney;
    const leg = journey ? journey.plan.legs[journey.legIndex] : null;
    const legHere = leg && (leg.fromStop.name.toLowerCase() === zone.key || leg.toStop.name.toLowerCase() === zone.key);
    const wantLine = legHere ? leg.code : null;
    const wantMode = legHere ? leg.mode : null;
    const py = this.player.footY + 1.2;
    const isVertical = (kind: WayFeature['kind']) => kind === 'stairs' || kind === 'escalator' || kind === 'lift';
    const vertRange = zone.radius + 16;
    const allWithDist = zone.features.map((f) => {
      const dx = f.x - px;
      const dz = f.z - pz;
      const dy = (f.y - py) * 0.7;
      const distU = Math.hypot(dx, dz, dy);
      let rank = distU - f.priority * 1.6;
      if (wantLine && f.lineCode === wantLine) rank -= 10;
      else if (wantLine && f.lineCode && f.lineCode !== wantLine) rank += 6;
      if (f.rail === true) {
        if (!tapped) {
          if (f.kind === 'entry') rank -= 4.5;
          else if (f.kind === 'ticket') rank -= 2.5;
          else if (f.kind === 'exit') rank += 2;
        } else if (f.kind === 'exit') rank -= 4;
        else if (f.kind === 'platform') rank -= 1.5;
        else if (f.kind === 'entry' || f.kind === 'ticket') rank += 2.5;
      } else if (f.rail === false && (f.kind === 'platform' || f.kind === 'stop')) {
        rank -= 1.8;
      }
      return { f, rank, distU };
    });
    allWithDist.sort((a, b) => a.rank - b.rank);
    const candidates = allWithDist.filter((c) => c.distU <= (zone.hub ? 52 : 24));
    const verticalPool = allWithDist.filter((c) => isVertical(c.f.kind) && c.distU <= vertRange);
    const limit = zone.hub ? 5 : 4;
    const picked: typeof candidates = [];
    const kindCounts = new Map<string, number>();
    const capFor = (kind: WayFeature['kind']) =>
      kind === 'entry' || kind === 'exit' || kind === 'ticket' ? 1 : kind === 'platform' || kind === 'stop' ? 2 : 2;
    const add = (c: (typeof candidates)[number] | undefined) => {
      if (!c || picked.length >= limit || picked.includes(c)) return false;
      const count = kindCounts.get(c.f.kind) ?? 0;
      if (count >= capFor(c.f.kind)) return false;
      picked.push(c);
      kindCounts.set(c.f.kind, count + 1);
      return true;
    };
    const nonRailLeg = !!wantLine && !!wantMode && !isRailMode(wantMode);
    const gateRange = zone.hub ? 48 : 24;
    let levelMismatch = false;
    let activeRefLine: string | undefined = wantLine ?? undefined;
    if (zone.rail && !nonRailLeg) {
      const pickForLine = (list: typeof candidates, preferredLine?: string) =>
        (preferredLine ? list.find((c) => c.f.lineCode === preferredLine) : undefined) ?? list[0];
      const entry = pickForLine(candidates.filter((c) => c.f.kind === 'entry' && c.distU <= gateRange), wantLine ?? undefined);
      activeRefLine = wantLine ?? entry?.f.lineCode;
      const exit = pickForLine(candidates.filter((c) => c.f.kind === 'exit' && c.distU <= gateRange), activeRefLine);
      const ticket = pickForLine(candidates.filter((c) => c.f.kind === 'ticket' && c.distU <= gateRange), activeRefLine);
      const platform = pickForLine(candidates.filter((c) => (c.f.kind === 'platform' || c.f.kind === 'stop') && c.distU <= gateRange), activeRefLine);
      const vertical = pickForLine(verticalPool, activeRefLine);
      const targetFeature = tapped ? platform : entry;
      if (targetFeature && Math.abs(targetFeature.f.y - this.player.footY) > 2.6 && vertical) {
        levelMismatch = true;
      }
      // Whenever the player is on a different floor than their target gate/platform,
      // always pin vertical transport (lift / escalator / stairs) first so it never gets evicted.
      if (levelMismatch) {
        add(vertical);
        if (!tapped) {
          add(entry);
          add(ticket);
          add(exit);
        } else {
          add(platform);
          add(exit);
        }
      } else if (!tapped) {
        add(entry);
        add(vertical);
        add(ticket);
        add(exit);
      } else {
        add(platform);
        add(vertical);
        add(exit);
      }
    } else if (verticalPool.length > 0 && wantLine) {
      const wantPlat = allWithDist.find((c) => (c.f.kind === 'platform' || c.f.kind === 'stop') && c.f.lineCode === wantLine);
      if (wantPlat && Math.abs(wantPlat.f.y - this.player.footY) > 2.6) {
        levelMismatch = true;
        add(verticalPool.find((c) => c.f.lineCode === wantLine) ?? verticalPool[0]);
      }
    }
    for (const c of candidates) {
      if (picked.length >= limit) break;
      add(c);
    }

    // Feed live 3D interior directional chevrons & vertical level-transition arrows
    let navFeature: WayFeature | null = picked[0]?.f ?? null;
    if (levelMismatch) {
      navFeature = picked.find((p) => isVertical(p.f.kind))?.f ?? navFeature;
    } else if (zone.rail && !nonRailLeg) {
      navFeature = tapped
        ? picked.find((p) => p.f.kind === 'platform' || p.f.kind === 'stop')?.f ??
          picked.find((p) => p.f.kind === 'exit')?.f ??
          navFeature
        : picked.find((p) => p.f.kind === 'entry')?.f ?? navFeature;
    } else if (wantLine) {
      navFeature = picked.find((p) => (p.f.kind === 'platform' || p.f.kind === 'stop') && p.f.lineCode === wantLine)?.f ?? navFeature;
    }
    this.interiorNavTarget = navFeature
      ? {
          x: navFeature.x,
          y: navFeature.y,
          z: navFeature.z,
          color: parseInt(navFeature.color.replace('#', ''), 16) || 0x38bdf8,
        }
      : null;

    const targetElevY =
      picked.find((p) => (tapped || !zone.rail || nonRailLeg ? p.f.kind === 'platform' || p.f.kind === 'stop' : p.f.kind === 'entry'))?.f.y ??
      this.player.footY;
    const defaultDir: 1 | -1 = targetElevY > this.player.footY + 1.8 ? 1 : targetElevY < this.player.footY - 1.8 ? -1 : this.player.footY > 2.8 ? -1 : 1;
    this.interiorVerticals = verticalPool.slice(0, 6).map(({ f }) => {
      const hex = parseInt(f.color.replace('#', ''), 16) || 0x38bdf8;
      return {
        x: f.x,
        y: Math.abs(f.y - this.player.footY) < 4.5 ? f.y : this.player.footY + 1.5,
        z: f.z,
        dir: defaultDir,
        color: levelMismatch ? 0xfbbf24 : hex,
      };
    });

    this.camera.updateMatrixWorld();
    const m = this.camera.projectionViewMatrix;
    const camM = this.camera.worldMatrix;
    const rightX = camM[0];
    const rightZ = camM[2];
    const fwdX = -camM[8];
    const fwdZ = -camM[10];
    const items = picked.map(({ f, distU }) => {
      const fdx = f.x - px;
      const fdz = f.z - pz;
      const dir = Math.atan2(fdx * rightX + fdz * rightZ, fdx * fwdX + fdz * fwdZ);
      let screenX: number | undefined;
      let screenY: number | undefined;
      const cx = m[0] * f.x + m[4] * f.y + m[8] * f.z + m[12];
      const cy = m[1] * f.x + m[5] * f.y + m[9] * f.z + m[13];
      const cw = m[3] * f.x + m[7] * f.y + m[11] * f.z + m[15];
      if (cw > 0.05) {
        const ndcX = cx / cw;
        const ndcY = cy / cw;
        if (ndcX > -0.86 && ndcX < 0.86 && ndcY > -0.82 && ndcY < 0.76) {
          screenX = Math.round((ndcX * 0.5 + 0.5) * 1000) / 1000;
          screenY = Math.round((1 - (ndcY * 0.5 + 0.5)) * 1000) / 1000;
        }
      }
      const isDim = !!wantLine && !!f.lineCode && f.lineCode !== wantLine && !isVertical(f.kind);
      return {
        id: f.id,
        kind: f.kind,
        label: f.label[st.lang],
        sub: f.sub?.[st.lang],
        color: f.color,
        distM: Math.max(1, Math.round(distU * WORLD.metersPerUnit)),
        dir: Math.round(dir * 100) / 100,
        ...(screenX !== undefined ? { screenX, screenY } : {}),
        ...(f.lineCode ? { lineCode: f.lineCode } : {}),
        ...(isDim ? { dim: true } : {}),
      };
    });

    let hint: string;
    const railLeg = wantMode ? isRailMode(wantMode) : false;
    if (leg && wantLine) {
      if (railLeg) {
        if (levelMismatch) {
          hint = tapped
            ? en
              ? `Your route: ${wantLine} — take the highlighted lift, escalator, or stairs to the ${wantLine} platform.`
              : `Rute Anda: ${wantLine} — gunakan lift, eskalator, atau tangga menuju peron ${wantLine}.`
            : en
              ? `Your route: ${wantLine} — go down via lift/escalator/stairs first, then Tap-In at the ${wantLine} Entry Gate.`
              : `Rute Anda: ${wantLine} — turun lewat lift/eskalator/tangga dulu, lalu Tap-In di Pintu Masuk ${wantLine}.`;
        } else {
          hint = tapped
            ? en
              ? `Your route: ${wantLine} — Tap-In done. Follow ${wantLine} platform signs to board.`
              : `Rute Anda: ${wantLine} — sudah Tap-In. Ikuti penanda peron ${wantLine} untuk naik.`
            : en
              ? `Your route: ${wantLine} — use the ${wantLine} Entry Gate (green) to Tap-In first.`
              : `Rute Anda: ${wantLine} — Tap-In dulu di Gerbang Masuk hijau ${wantLine}.`;
        }
      } else {
        hint = en
          ? `Your route: ${wantLine} — no Tap-In needed. Follow signs to the ${wantLine} boarding point.`
          : `Rute Anda: ${wantLine} — tanpa Tap-In. Ikuti penanda ke titik naik ${wantLine}.`;
      }
    } else if (levelMismatch) {
      hint = tapped
        ? en
          ? 'Different floor from the platform — follow the first lift/escalator/stairs marker.'
          : 'Beda lantai dengan peron — ikuti penanda lift/eskalator/tangga pertama.'
        : en
          ? 'Different floor from the entry gate — take the lift/escalator/stairs down to Tap-In.'
          : 'Beda lantai dengan pintu masuk — turun lewat lift/eskalator/tangga untuk Tap-In.';
    } else if (zone.key === 'persatuan') {
      hint = en
        ? '3-level hub: lift & escalators link Ground, M1 Skydeck (L1) and L1 Mezzanine (L2).'
        : 'Hub 3 level: lift & eskalator menghubungkan Lantai Dasar, Skydeck M1 (L1), dan Mezzanine L1 (L2).';
    } else if (zone.key === 'stasiun selatan') {
      hint = en
        ? 'Level 1 Walking Hall links M1, M2 & T1 (Platforms 1–5) — match your line gate bank.'
        : 'Walking Hall Level 1 menghubungkan M1, M2 & T1 (Peron 1–5) — sesuaikan gerbang dengan lin tujuan.';
    } else if (zone.key === 'stasiun utara') {
      hint = en
        ? '2-level hub: stairs go up to M1 Platforms 3–4; follow the yellow link ±400 m to K1 Commuter.'
        : 'Hub 2 level: tangga naik ke M1 Peron 3–4; ikuti jalur kuning ±400 m ke K1 Komuter.';
    } else if (zone.key === 'harapan barat') {
      hint = en
        ? 'Transfer hub linking K1 Commuter, D3 minibus & L1 LRT via shaded corridors.'
        : 'Hub transfer penghubung K1 Komuter, angkot D3 & LRT L1 lewat koridor teduh.';
    } else if (zone.hub) {
      hint = zone.rail
        ? tapped
          ? en
            ? 'Transfer hub · Tap-In active. Follow your line badge or use the blue Exit Gate.'
            : 'Hub transfer · sudah Tap-In. Ikuti label kode lin atau keluar di Gerbang Keluar biru.'
          : en
            ? 'Transfer hub · match the line badge. Rail lines require Tap-In at a green Entry Gate.'
            : 'Hub transfer · sesuaikan label kode lin. Jalur rel wajib Tap-In di Gerbang Masuk hijau.'
        : en
          ? 'Surface transfer hub · no Tap-In needed. Follow the line badge to board.'
          : 'Hub transfer jalanan · tanpa Tap-In. Ikuti label kode lin untuk naik.';
    } else if (zone.rail) {
      hint = tapped
        ? en
          ? 'Already Tap-In. Follow platform signs to board, or the blue Exit Gate to Tap-Out.'
          : 'Sudah Tap-In. Ikuti penanda peron untuk naik, atau Gerbang Keluar biru untuk Tap-Out.'
        : en
          ? 'Tap-In required here. Find the green Entry Gate & amber Ticket Machine first.'
          : 'Stasiun ini wajib Tap-In. Cari Gerbang Masuk hijau & Mesin Tiket kuning dulu.';
    } else {
      hint = en
        ? 'No Tap-In needed. Press E at the boarding point to choose a destination — fare is paid on boarding.'
        : 'Tanpa Tap-In. Tekan E di titik naik untuk pilih tujuan — tarif dibayar saat naik.';
    }

    const level = wayZoneLevel(zone, this.player.footY, st.lang);
    const next = { zoneKey: zone.key, zoneName: zone.name, level, hint, hub: zone.hub, items };
    const key = JSON.stringify(next);
    if (key === this.lastWayfindingKey) return;
    this.lastWayfindingKey = key;
    useGame.setState({ wayfinding: next });
  }

  private syncStopBoard() {
    const st = useGame.getState();
    if (this.riding) {
      if (this.lastStopBoardKey !== '') {
        this.lastStopBoardKey = '';
        st.setStopBoard(null);
      }
      return;
    }

    let nearest: StopInfo | null = null;
    let bestDist = 11.5;
    for (const sv of this.stopViews) {
      const d = Math.hypot(this.player.x - sv.stop.x, this.player.z - sv.stop.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = sv.stop;
      }
    }
    for (const asv of this.altStopViews) {
      const d = Math.hypot(this.player.x - asv.x, this.player.z - asv.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = asv.stop;
      }
    }

    if (!nearest) {
      if (this.lastStopBoardKey !== '') {
        this.lastStopBoardKey = '';
        st.setStopBoard(null);
      }
      return;
    }

    const stationKey = nearest.name.toLowerCase();
    const seenCodes = new Set<string>();
    const entries: StopBoardEntry[] = [];
    for (const sv of this.stopViews) {
      const s = sv.stop;
      if (s.name.toLowerCase() !== stationKey || seenCodes.has(s.lineCode)) continue;
      seenCodes.add(s.lineCode);
      const lineDef = LINES.find((l) => l.id === s.lineId);
      const lineRef = { id: s.lineId, mode: s.mode };
      const blocked = isLineBlocked(lineRef, st.disruptions);
      const inSvc = isLineInService(lineRef, st.clockMinutes, st.policies, st.disruptions);
      const etaSec = blocked || !inSvc ? Number.POSITIVE_INFINITY : this.etaToStop(s.lineId, s);
      const grade = lineInfraGrade(lineRef, st.infra, st.policies);
      const disruptText = isLineDisrupted(lineRef, st.disruptions, st.infra, st.policies);
      const demand = lineDef ? computeLineDemand(lineDef, st.policies, st.disruptions, st.clockMinutes, st.infra, st.weather) : null;
      const crowded = Boolean(demand?.crowded && !blocked && inSvc);

      let status: StopBoardEntry['status'] = 'normal';
      let statusText = etaSec < 1 ? 'Di Halte' : etaSec < 12 ? 'Segera Tiba' : formatEta(etaSec);
      if (blocked) {
        status = 'blocked';
        statusText = 'Putus Banjir';
      } else if (!inSvc) {
        status = 'closed';
        statusText = `Tutup ${formatClock(serviceHoursFor({ mode: lineRef.mode }, st.policies).close)}`;
      } else if (disruptText) {
        status = 'delayed';
        statusText = `${etaSec < 1 ? 'Di Halte' : formatEta(etaSec)} · ${disruptText}`;
      } else if (crowded) {
        status = 'delayed';
        statusText = `${etaSec < 1 ? 'Di Halte' : formatEta(etaSec)} · Padat`;
      }

      const lineName = lineDef?.name ?? s.lineCode;
      const infraTag = grade !== 'at-grade' ? INFRA_META[grade].short : undefined;
      const tracks = isRailMode(s.mode) ? stationTrackCount(s.name) : undefined;
      entries.push({
        stopId: s.id,
        lineCode: s.lineCode,
        lineName,
        lineColor: s.lineColor,
        mode: s.mode,
        etaSec,
        status,
        statusText,
        infraTag,
        tracks,
        crowded,
      });
    }

    entries.sort((a, b) => a.lineCode.localeCompare(b.lineCode));
    const key = `${nearest.name}|${entries.map((e) => `${e.lineCode}:${e.status}:${e.statusText}:${e.infraTag ?? ''}:${e.tracks ?? ''}`).join(',')}`;
    if (key !== this.lastStopBoardKey) {
      this.lastStopBoardKey = key;
      st.setStopBoard({ stationName: nearest.name, entries });
    }
  }

  private syncLocation() {
    const loc = getLocation(this.world, this.player.x, this.player.z);
    const key = `${loc.city}|${loc.area}`;
    if (key !== this.lastLocKey) {
      this.lastLocKey = key;
      useGame.setState({ city: loc.city, area: loc.area });
      useGame.getState().discover(loc.area);
    }
  }

  getNetworkShadeStats(): NetworkShadeStats | null {
    if (!this.comfortSampler) return null;
    const st = useGame.getState();
    return this.comfortSampler.networkShadeStats(st.clockMinutes, st.infra, st.policies);
  }

  private syncComfort() {
    const st = useGame.getState();
    const s =
      this.lastComfortSample ??
      this.comfortSampler?.sample(this.player.x, this.player.z, st.clockMinutes, st.weather, st.infra, st.policies, false);
    if (!s) return;
    const level = Math.round(this.comfort);
    const feelsLikeC = Math.round(this.riding ? Math.min(s.ambientC, 25) : s.feelsLikeC);
    const coverLabel = this.riding ? 'AC Transit' : s.coverLabel;
    const shaded = !!this.riding || s.shade >= 0.45;
    const tone: 'cool' | 'warm' | 'hot' | 'rain' = this.riding ? 'cool' : s.tone;
    const fatigued = !this.riding && this.comfort < 25;
    const key = `${level}|${feelsLikeC}|${s.surfaceLabel}|${coverLabel}|${tone}|${fatigued ? 1 : 0}`;
    if (key === this.lastComfortKey) return;
    this.lastComfortKey = key;
    useGame.setState({
      comfort: {
        level,
        feelsLikeC,
        surfaceLabel: this.riding ? 'Dalam Armada' : s.surfaceLabel,
        coverLabel,
        shaded,
        tone,
        fatigued,
      },
    });
  }

  private syncUi() {
    const prompt = this.promptNow;
    const pKey = prompt ? `${prompt.tone}|${prompt.text}|${prompt.sub ?? ''}|${prompt.noKey ? '1' : '0'}` : '';
    if (pKey !== this.lastPromptKey) {
      this.lastPromptKey = pKey;
      useGame.setState({ prompt });
    }

    const ft = this.fastTravelNow;
    const ftKey = ft ? `${ft.reason}|${ft.stopId}|${ft.distanceM}|${ft.estMinutes}` : '';
    if (ftKey !== this.lastFastTravelKey) {
      this.lastFastTravelKey = ftKey;
      useGame.setState({ fastTravelOffer: ft });
    }

    let ride: RideState | null = null;
    const journey = this.activeJourney;
    const journeyLeg = journey?.plan.legs[journey.legIndex];
    const stNow = useGame.getState();
    if (this.riding) {
      const sim = this.vehicles[this.riding.vehicleIdx].sim;
      const stops = sim.altTrack ? sim.altTrack.stops.map((item) => item.stop) : sim.line.stops;
      const stopS = sim.altTrack ? sim.altTrack.stops.map((item) => item.s) : sim.line.stops.map((s) => s.s);
      const trackLen = sim.altTrack ? sim.altTrack.path.length : sim.line.length;
      const nextIdx = sim.atStop ? (sim.nextIdx + 1) % stops.length : sim.nextIdx;
      const prevIdx = sim.atStop ? sim.nextIdx % stops.length : (nextIdx - 1 + stops.length) % stops.length;
      const prev = stops[prevIdx];
      const next = stops[nextIdx];
      const prevS = stopS[prevIdx];
      const nextS = stopS[nextIdx];
      const spd = effectiveLineSpeed(sim.line, stNow.policies, stNow.disruptions, stNow.infra, stNow.weather);
      const distToNext = sim.atStop ? 0 : (((nextS - sim.s) % trackLen) + trackLen) % trackLen;
      const segLen = Math.max(1, (((nextS - prevS) % trackLen) + trackLen) % trackLen);
      const segmentProgress = sim.atStop ? 1 : Math.max(0, Math.min(1, 1 - distToNext / segLen));
      const speedKmh = sim.atStop ? 0 : Math.max(4, Math.round(spd * 3.6 * 1.45));
      const etaSec = sim.atStop ? Math.max(0, Math.ceil(sim.dwell)) : Math.max(1, Math.round(distToNext / Math.max(1, spd)));

      const isFinalLeg = journey ? journey.legIndex === journey.plan.legs.length - 1 : true;
      const targetStopId = journeyLeg?.toStop.id;
      const focusStopId = sim.atStop ? sim.atStop.id : next.id;
      const isTarget = !!targetStopId && focusStopId === targetStopId;
      const isTransferStop = isTarget && !isFinalLeg;
      const atDestination = !!sim.atStop && isTarget && isFinalLeg;
      const nextLegCode = !isFinalLeg && journey ? journey.plan.legs[journey.legIndex + 1]?.code : undefined;
      const transferToCode = isTransferStop ? nextLegCode : undefined;
      const approaching = !sim.atStop && etaSec <= 7;
      const doorsClosing = !!sim.atStop && sim.dwell > 0.15 && sim.dwell <= 2.1;

      let stopsLeft: number | null = null;
      if (targetStopId) {
        for (let k = 0; k < stops.length; k++) {
          if (stops[(nextIdx + k) % stops.length].id === targetStopId) {
            stopsLeft = sim.atStop && isTarget ? 0 : k + 1;
            break;
          }
        }
      }

      const upcomingStops = [];
      for (let k = 0; k < Math.min(5, stops.length); k++) {
        const sObj = stops[(nextIdx + k) % stops.length];
        const isGoalHere = !!targetStopId && sObj.id === targetStopId && isFinalLeg;
        const isXferHere = !!targetStopId && sObj.id === targetStopId && !isFinalLeg;
        upcomingStops.push({
          id: sObj.id,
          name: sObj.name,
          isDestination: isGoalHere,
          isTransfer: isXferHere,
          ...(isXferHere && nextLegCode ? { transferToCode: nextLegCode } : {}),
        });
      }

      if (stNow.phase === 'playing') {
        const enAnn = stNow.lang === 'en';
        // Soft 2-note chime when starting a segment toward an intermediate stop
        if (!sim.atStop && !isTarget && segmentProgress > 0.04 && segmentProgress < 0.35) {
          const nextKey = `${journey?.legIndex ?? 0}|${next.id}`;
          if (nextKey !== this.announcedNextStopKey) {
            this.announcedNextStopKey = nextKey;
            if (!stNow.ambientMuted) playArrivalChime('next');
          }
        }
        // Classic 3-beep door warning right before departing any stop
        if (doorsClosing && !atDestination) {
          const dcKey = `${journey?.legIndex ?? 0}|${sim.atStop!.id}`;
          if (dcKey !== this.announcedDoorCloseKey) {
            this.announcedDoorCloseKey = dcKey;
            if (!stNow.ambientMuted) playDoorCloseChime();
          }
        }
        if (approaching && isTarget) {
          const appKey = `${journey?.legIndex ?? 0}|${next.id}`;
          if (appKey !== this.announcedApproachStopKey) {
            this.announcedApproachStopKey = appKey;
            if (!stNow.ambientMuted) playArrivalChime(isTransferStop ? 'transfer' : 'approach');
            stNow.pushToast(
              isTransferStop
                ? enAnn
                  ? `Approaching ${next.name} — prepare to transfer to ${transferToCode}`
                  : `Segera tiba di ${next.name} — siapkan pindah ke ${transferToCode}`
                : enAnn
                  ? `Approaching destination ${next.name} — get ready to alight`
                  : `Segera tiba di tujuan ${next.name} — bersiap turun`,
              'info',
            );
          }
        }
        if (sim.atStop && isTarget) {
          const arrKey = `${journey?.legIndex ?? 0}|${sim.atStop.id}`;
          if (arrKey !== this.announcedArriveStopKey) {
            this.announcedArriveStopKey = arrKey;
            if (!stNow.ambientMuted) playArrivalChime(isTransferStop ? 'transfer' : 'arrive');
            stNow.pushToast(
              isTransferStop
                ? enAnn
                  ? `Arrived at ${sim.atStop.name} · Press E to get off & transfer to ${transferToCode}`
                  : `Tiba di ${sim.atStop.name} · Tekan E untuk turun & transit ke ${transferToCode}`
                : enAnn
                  ? `Arrived at ${sim.atStop.name} · Press E to get off`
                  : `Tiba di tujuan ${sim.atStop.name} · Tekan E untuk turun`,
              'success',
            );
          }
        }
      }

      ride = {
        code: sim.line.code,
        name: sim.line.name,
        color: sim.line.color,
        modeLabel: MODE_LABEL[sim.line.mode],
        prevStop: prev?.name ?? null,
        nextStop: next.name,
        atStop: sim.atStop ? sim.atStop.name : null,
        etaSec,
        segmentProgress: Math.round(segmentProgress * 100) / 100,
        speedKmh,
        stopsLeft,
        doorsClosing,
        approaching,
        atDestination,
        isTransferStop,
        transferToCode,
        upcomingStops,
        destinationName: journey?.plan.destinationName ?? next.name,
        legIndex: journey?.legIndex ?? 0,
        legCount: journey?.plan.legs.length ?? 1,
      };
    }
    const rKey = ride
      ? `${ride.code}|${ride.nextStop}|${ride.atStop ?? ''}|${ride.etaSec}|${Math.round(ride.segmentProgress * 20)}|${ride.speedKmh}|${ride.doorsClosing ? 1 : 0}|${ride.approaching ? 1 : 0}|${ride.atDestination ? 1 : 0}|${ride.destinationName}|${ride.legIndex}`
      : '';
    if (rKey !== this.lastRideKey) {
      this.lastRideKey = rKey;
      useGame.setState({ riding: ride });
    }

    const activeJourney = journey && journeyLeg
      ? {
          destinationName: journey.plan.destinationName,
          boardStop: journeyLeg.fromStop.name,
          legIndex: journey.legIndex,
          legCount: journey.plan.legs.length,
          nextStop: journeyLeg.toStop.name,
          lineCode: journeyLeg.code,
          color: journeyLeg.color,
        }
      : null;
    const jKey = activeJourney
      ? `${activeJourney.destinationName}|${activeJourney.boardStop}|${activeJourney.legIndex}|${activeJourney.nextStop}|${activeJourney.lineCode}`
      : '';
    if (jKey !== this.lastJourneyKey) {
      this.lastJourneyKey = jKey;
      useGame.setState({ activeJourney });
    }

    const wKey = this.waitingStop ? `${this.waitingStop.lineCode}|${this.waitingStop.name}|${this.fastWait ? 'fast' : 'norm'}` : '';
    if (wKey !== this.lastWaitingKey) {
      this.lastWaitingKey = wKey;
      useGame.setState({
        waiting: this.waitingStop
          ? `Menunggu ${MODE_WORD[this.waitingStop.mode]} ${this.waitingStop.lineCode} di ${this.waitingStop.name}${this.fastWait ? ' (Cepat ×5)' : ''}`
          : null,
      });
    }

    if (this.lastBike !== this.onBike) {
      this.lastBike = this.onBike;
      useGame.setState({ onBike: this.onBike });
    }
  }
}
