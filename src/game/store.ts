import { create } from 'zustand';
import { TASKS } from './tasks';
import type { WayKind } from './wayfinding';
import type { JourneyOption, JourneyPlan } from './journey';
import { INITIAL_VILLAGE_DAY, type PlaceId, type VillageDayState } from './places';
import {
  computeGhostCarComparison,
  DAILY_MISSIONS,
  DEFAULT_DISRUPTIONS,
  DEFAULT_INFRA,
  DEFAULT_POLICIES,
  getPersona,
  INFRA_META,
  type ActiveMissionState,
  type DisruptionState,
  type GhostCarComparison,
  type InfraConfig,
  type InfraGrade,
  type PersonaId,
  type PolicyState,
  type WeatherKind,
} from './simulation';

import {
  DEFAULT_LANG,
  infraText,
  isLang,
  localeFor,
  missionText,
  personaText,
  syncDocumentLang,
  taskText,
  type Lang,
} from './i18n';

export { TASKS };
export type { Lang };


export type ToastKind = 'info' | 'success' | 'warn';

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

export type PromptTone = 'board' | 'wait' | 'dock' | 'coffee' | 'alight' | 'cancel' | 'plan' | 'gate' | 'ticket' | 'warn' | 'place';

export interface PromptState {
  text: string;
  sub?: string;
  tone: PromptTone;
  /** pure guidance (e.g. walk to another platform) that is not triggered by pressing E */
  noKey?: boolean;
}

export type FastTravelReason =
  | 'far-from-transit'
  | 'far-from-route'
  | 'stranded-closed'
  | 'stranded-flood'
  | 'stuck-terrain';

export interface FastTravelOffer {
  reason: FastTravelReason;
  stopId: string;
  stopName: string;
  lineCode: string;
  lineColor: string;
  headline: string;
  question: string;
  detail: string;
  distanceM: number;
  estMinutes: number;
}

export interface UpcomingStopItem {
  id: string;
  name: string;
  isDestination: boolean;
  isTransfer: boolean;
  transferToCode?: string;
}

export interface RideState {
  code: string;
  name: string;
  color: string;
  modeLabel: string;
  prevStop: string | null;
  nextStop: string;
  atStop: string | null;
  etaSec: number;
  segmentProgress: number;
  speedKmh: number;
  stopsLeft: number | null;
  doorsClosing: boolean;
  approaching: boolean;
  atDestination: boolean;
  isTransferStop: boolean;
  transferToCode?: string;
  upcomingStops: UpcomingStopItem[];
  destinationName: string;
  legIndex: number;
  legCount: number;
}

export interface ActiveJourneyHud {
  destinationName: string;
  /** platform the current leg departs from */
  boardStop: string;
  legIndex: number;
  legCount: number;
  nextStop: string;
  lineCode: string;
  color: string;
}

export interface JourneyPickerState {
  stopId: string;
  stopName: string;
  lineCode: string;
  fromKiosk?: boolean;
  options: JourneyOption[];
}

export interface PlayerSnapshot {
  x: number;
  z: number;
  yaw: number;
}

export interface StopBoardEntry {
  stopId: string;
  lineCode: string;
  lineName: string;
  lineColor: string;
  mode: string;
  etaSec: number;
  status: 'normal' | 'closed' | 'blocked' | 'delayed';
  statusText: string;
  infraTag?: string;
  tracks?: 2 | 4;
  crowded?: boolean;
}

export interface StopBoardState {
  stationName: string;
  entries: StopBoardEntry[];
}

export interface WayfindingItem {
  id: string;
  kind: WayKind;
  label: string;
  sub?: string;
  color: string;
  distM: number;
  /** screen-space arrow angle in radians, 0 = straight ahead */
  dir: number;
  screenX?: number;
  screenY?: number;
  lineCode?: string;
  dim?: boolean;
  verticalDir?: 'up' | 'down' | null;
  primary?: boolean;
}

export interface WayfindingState {
  zoneKey: string;
  zoneName: string;
  level: string;
  hint: string;
  hub: boolean;
  items: WayfindingItem[];
}

export interface GhostCarTotals {
  trips: number;
  savedRp: number;
  savedCo2Kg: number;
  carCostRp: number;
  transitCostRp: number;
}

export interface ComfortHudState {
  level: number;
  feelsLikeC: number;
  surfaceLabel: string;
  coverLabel: string;
  shaded: boolean;
  tone: 'cool' | 'warm' | 'hot' | 'rain';
  fatigued: boolean;
}

interface GameState {
  phase: 'title' | 'playing';
  perspective: 'third' | 'first';
  city: string;
  area: string;
  prompt: PromptState | null;
  fastTravelOffer: FastTravelOffer | null;
  waiting: string | null;
  riding: RideState | null;
  activeJourney: ActiveJourneyHud | null;
  journeyPicker: JourneyPickerState | null;
  onBike: boolean;
  tappedIn: string | null;
  toasts: Toast[];
  tasks: Record<string, boolean>;
  points: number;
  wallet: number;
  journeyCount: number;
  distanceKm: number;
  discovered: string[];
  savedPlayer: PlayerSnapshot | null;
  showMap: boolean;
  showHelp: boolean;
  showMissions: boolean;
  showScorecard: boolean;
  guideSeen: boolean;
  locked: boolean;
  ambientMuted: boolean;
  lang: Lang;
  clockMinutes: number;
  weather: WeatherKind;
  policies: PolicyState;
  disruptions: DisruptionState;
  infra: InfraConfig;
  messyMode: boolean;
  persona: PersonaId;
  stopBoard: StopBoardState | null;
  wayfinding: WayfindingState | null;
  dayPassActive: boolean;
  activeMission: ActiveMissionState | null;
  missionsCompleted: number;
  missionsFailed: number;
  ghostCarLast: GhostCarComparison | null;
  ghostCarTotals: GhostCarTotals;
  comfort: ComfortHudState;
  comfortBoostNonce: number;
  resetNonce: number;
  villageDay: VillageDayState;
  start: () => void;
  startVillageDay: () => void;
  resetVillageDay: () => void;
  setVillageDaySummaryOpen: (open: boolean) => void;
  tickVillageDay: (walkDt: number, waitDt: number) => void;
  visitPlace: (placeId: PlaceId) => { droppedBike?: boolean; comfortBoost?: boolean };
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  toggleMap: () => void;
  toggleHelp: () => void;
  toggleMissions: () => void;
  toggleScorecard: () => void;
  toggleAmbientMute: () => void;
  closeOverlays: () => void;
  setLocked: (v: boolean) => void;
  togglePerspective: () => void;
  completeTask: (id: string) => void;
  addPoints: (amount: number) => void;
  spend: (amount: number, transitFare?: boolean) => boolean;
  topUp: (amount?: number) => void;
  buyDayPass: () => boolean;
  buyCoffeeAtWarung: (warungName: string) => void;
  tapIn: (stationName: string) => void;
  tapOut: (silent?: boolean) => void;
  completeJourney: (plan: JourneyPlan, actualTransitMin: number, paidFareRp: number, expectedNormalMin?: number) => void;
  dismissGhostCar: () => void;
  advanceClock: (simMinutes: number) => void;
  jumpToMorning: () => void;
  jumpToMidday: () => void;
  jumpToEvening: () => void;
  setWeather: (weather: WeatherKind) => void;
  toggleWeather: () => void;
  setPolicy: <K extends keyof PolicyState>(key: K, value: PolicyState[K]) => void;
  setDisruption: <K extends keyof DisruptionState>(key: K, value: DisruptionState[K]) => void;
  setInfra: (lineId: string, grade: InfraGrade) => void;
  setMessyMode: (enabled: boolean) => void;
  toggleBadDay: () => void;
  setPersona: (persona: PersonaId) => void;
  setStopBoard: (board: StopBoardState | null) => void;
  startMission: (missionId: string) => void;
  advanceMissionStage: () => void;
  completeActiveMission: () => void;
  failActiveMission: (reason: string) => void;
  cancelMission: () => void;
  discover: (area: string) => void;
  savePlayer: (player: PlayerSnapshot) => void;
  openJourneyPicker: (picker: JourneyPickerState) => void;
  closeJourneyPicker: () => void;
  markGuideSeen: () => void;
  resetProgress: () => void;
  pushToast: (text: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
}

const PROGRESS_KEY = 'sambung-progress-v2';
const OLD_PROGRESS_KEY = 'sambung-progress-v1';
const START_CLOCK_MIN = 7 * 60 + 30;
export const DAY_PASS_PRICE = 18000;
export const COFFEE_PRICE = 5000;

function emptyTasks(): Record<string, boolean> {
  return Object.fromEntries(TASKS.map((task) => [task.id, false]));
}

interface SavedProgress {
  tasks: Record<string, boolean>;
  points: number;
  wallet: number;
  journeyCount: number;
  distanceKm: number;
  discovered: string[];
  player: PlayerSnapshot | null;
  ambientMuted?: boolean;
  lang?: Lang;
  clockMinutes?: number;
  policies?: Partial<PolicyState>;
  infra?: InfraConfig;
  messyMode?: boolean;
  persona?: PersonaId;
  dayPassActive?: boolean;
  missionsCompleted?: number;
  missionsFailed?: number;
  ghostCarTotals?: GhostCarTotals;
  guideSeen?: boolean;
}

const VALID_PERSONAS: PersonaId[] = ['umum', 'lansia', 'shift-malam', 'pedagang'];

function loadProgress(): SavedProgress {
  const empty: SavedProgress = {
    tasks: emptyTasks(),
    points: 0,
    wallet: 50000,
    journeyCount: 0,
    distanceKm: 0,
    discovered: [],
    player: null,
    ambientMuted: false,
    lang: DEFAULT_LANG,
    clockMinutes: START_CLOCK_MIN,
    policies: { ...DEFAULT_POLICIES },
    infra: { ...DEFAULT_INFRA },
    messyMode: false,
    persona: 'umum',
    dayPassActive: false,
    missionsCompleted: 0,
    missionsFailed: 0,
    ghostCarTotals: { trips: 0, savedRp: 0, savedCo2Kg: 0, carCostRp: 0, transitCostRp: 0 },
    guideSeen: false,
  };
  try {
    const raw = localStorage.getItem(PROGRESS_KEY) ?? localStorage.getItem(OLD_PROGRESS_KEY);
    if (!raw) return empty;
    const data = JSON.parse(raw) as Partial<SavedProgress> | null;
    if (!data || typeof data !== 'object') return empty;
    const tasks = emptyTasks();
    let points = 0;
    for (const task of TASKS) {
      if (data.tasks?.[task.id]) {
        tasks[task.id] = true;
        points += task.points;
      }
    }
    const persona: PersonaId = VALID_PERSONAS.includes(data.persona as PersonaId) ? (data.persona as PersonaId) : 'umum';
    return {
      tasks,
      points,
      wallet: typeof data.wallet === 'number' ? data.wallet : 50000,
      journeyCount: typeof data.journeyCount === 'number' ? data.journeyCount : 0,
      distanceKm: typeof data.distanceKm === 'number' ? data.distanceKm : 0,
      discovered: Array.isArray(data.discovered) ? data.discovered.filter((v): v is string => typeof v === 'string') : [],
      player:
        data.player && Number.isFinite(data.player.x) && Number.isFinite(data.player.z) && Number.isFinite(data.player.yaw)
          ? data.player
          : null,
      ambientMuted: Boolean(data.ambientMuted),
      lang: isLang(data.lang) ? data.lang : DEFAULT_LANG,
      clockMinutes: typeof data.clockMinutes === 'number' && Number.isFinite(data.clockMinutes) ? data.clockMinutes : START_CLOCK_MIN,
      policies: {
        ...DEFAULT_POLICIES,
        ...(data.policies ?? {}),
      },
      infra: {
        ...DEFAULT_INFRA,
        ...(data.infra ?? {}),
      },
      messyMode: Boolean(data.messyMode),
      persona,
      dayPassActive: Boolean(data.dayPassActive),
      missionsCompleted: typeof data.missionsCompleted === 'number' ? data.missionsCompleted : 0,
      missionsFailed: typeof data.missionsFailed === 'number' ? data.missionsFailed : 0,
      ghostCarTotals:
        data.ghostCarTotals && typeof data.ghostCarTotals.trips === 'number'
          ? data.ghostCarTotals
          : { trips: 0, savedRp: 0, savedCo2Kg: 0, carCostRp: 0, transitCostRp: 0 },
      guideSeen: Boolean(data.guideSeen),
    };
  } catch {
    return empty;
  }
}

let toastSeq = 1;
const initial = loadProgress();
syncDocumentLang(initial.lang ?? DEFAULT_LANG);

export const useGame = create<GameState>((set, get) => {
  const persist = () => {
    const state = get();
    try {
      localStorage.setItem(
        PROGRESS_KEY,
        JSON.stringify({
          tasks: state.tasks,
          points: state.points,
          wallet: state.wallet,
          journeyCount: state.journeyCount,
          distanceKm: state.distanceKm,
          discovered: state.discovered,
          player: state.savedPlayer,
          ambientMuted: state.ambientMuted,
          lang: state.lang,
          clockMinutes: state.clockMinutes,
          policies: state.policies,
          infra: state.infra,
          messyMode: state.messyMode,
          persona: state.persona,
          dayPassActive: state.dayPassActive,
          missionsCompleted: state.missionsCompleted,
          missionsFailed: state.missionsFailed,
          ghostCarTotals: state.ghostCarTotals,
          guideSeen: state.guideSeen,
        } satisfies SavedProgress),
      );
    } catch {
      /* storage unavailable */
    }
  };

  return {
    phase: 'title',
    perspective: 'third',
    city: 'Provinsi Banten',
    area: 'Kota Selatan',
    prompt: null,
    fastTravelOffer: null,
    waiting: null,
    riding: null,
    activeJourney: null,
    journeyPicker: null,
    onBike: false,
    tappedIn: null,
    toasts: [],
    tasks: initial.tasks,
    points: initial.points,
    wallet: initial.wallet,
    journeyCount: initial.journeyCount,
    distanceKm: initial.distanceKm,
    discovered: initial.discovered,
    savedPlayer: initial.player,
    showMap: false,
    showHelp: false,
    showMissions: false,
    showScorecard: false,
    guideSeen: Boolean(initial.guideSeen),
    locked: false,
    ambientMuted: Boolean(initial.ambientMuted),
    lang: initial.lang ?? DEFAULT_LANG,
    clockMinutes: initial.clockMinutes ?? START_CLOCK_MIN,
    weather: 'clear',
    policies: { ...DEFAULT_POLICIES, ...(initial.policies ?? {}) },
    disruptions: { ...DEFAULT_DISRUPTIONS },
    infra: { ...DEFAULT_INFRA, ...(initial.infra ?? {}) },
    messyMode: Boolean(initial.messyMode),
    persona: initial.persona ?? 'umum',
    stopBoard: null,
    wayfinding: null,
    dayPassActive: Boolean(initial.dayPassActive),
    activeMission: null,
    missionsCompleted: initial.missionsCompleted ?? 0,
    missionsFailed: initial.missionsFailed ?? 0,
    ghostCarLast: null,
    ghostCarTotals: initial.ghostCarTotals ?? { trips: 0, savedRp: 0, savedCo2Kg: 0, carCostRp: 0, transitCostRp: 0 },
    villageDay: { ...INITIAL_VILLAGE_DAY },
    comfort: {
      level: 100,
      feelsLikeC: 30,
      surfaceLabel: 'Trotoar',
      coverLabel: 'Terbuka',
      shaded: false,
      tone: 'cool',
      fatigued: false,
    },
    comfortBoostNonce: 0,
    resetNonce: 0,

    start: () =>
      set((state) => ({
        phase: 'playing',
        showHelp: state.guideSeen ? state.showHelp : true,
        showMap: false,
        showMissions: false,
        showScorecard: false,
        journeyPicker: null,
      })),
    setLang: (lang) => {
      if (get().lang === lang) return;
      set({ lang });
      syncDocumentLang(lang);
      persist();
      get().pushToast(
        lang === 'en' ? 'Language switched to English.' : 'Bahasa diganti ke Bahasa Indonesia.',
        'info',
      );
    },
    toggleLang: () => {
      get().setLang(get().lang === 'id' ? 'en' : 'id');
    },
    toggleMap: () =>
      set((state) => ({ showMap: !state.showMap, showHelp: false, journeyPicker: null, showMissions: false, showScorecard: false })),
    toggleHelp: () =>
      set((state) => ({ showHelp: !state.showHelp, showMap: false, journeyPicker: null, showMissions: false, showScorecard: false })),
    toggleMissions: () =>
      set((state) => ({ showMissions: !state.showMissions, showMap: false, showHelp: false, journeyPicker: null, showScorecard: false })),
    toggleScorecard: () =>
      set((state) => ({ showScorecard: !state.showScorecard, showMap: false, showHelp: false, journeyPicker: null, showMissions: false })),
    toggleAmbientMute: () => {
      const next = !get().ambientMuted;
      const en = get().lang === 'en';
      set({ ambientMuted: next });
      persist();
      get().pushToast(
        next
          ? (en ? 'Ambient & vehicle audio muted.' : 'Suara ambient & kendaraan dimatikan.')
          : (en ? 'Ambient & vehicle audio enabled.' : 'Suara ambient & kendaraan dinyalakan.'),
        'info',
      );
    },
    closeOverlays: () => set({ showMap: false, showHelp: false, journeyPicker: null, showMissions: false, showScorecard: false }),
    setLocked: (locked) => set({ locked }),
    togglePerspective: () => set((state) => ({ perspective: state.perspective === 'third' ? 'first' : 'third' })),

    completeTask: (id) => {
      const state = get();
      if (state.tasks[id]) return;
      const def = TASKS.find((task) => task.id === id);
      if (!def) return;
      set({
        tasks: { ...state.tasks, [id]: true },
        points: state.points + def.points,
        wallet: state.wallet + def.reward,
      });
      persist();
      const lang = get().lang;
      const loc = localeFor(lang);
      const reward = def.reward ? ` · +Rp${def.reward.toLocaleString(loc)}` : '';
      const tTitle = taskText(def.id, lang).title;
      get().pushToast(
        lang === 'en'
          ? `Task complete: ${tTitle} (+${def.points} pts${reward})`
          : `Tugas selesai: ${tTitle} (+${def.points} poin${reward})`,
        'success',
      );
      if (TASKS.every((task) => get().tasks[task.id])) {
        window.setTimeout(
          () =>
            get().pushToast(
              get().lang === 'en'
                ? 'All explorer tasks done — continue with Daily Missions & Scorecard!'
                : 'Semua tugas eksplorasi selesai — lanjutkan Misi Harian & Evaluasi!',
              'success',
            ),
          700,
        );
      }
    },

    addPoints: (amount) => {
      if (amount <= 0) return;
      set((state) => ({ points: state.points + amount }));
      persist();
    },

    spend: (amount, transitFare = true) => {
      const state = get();
      if (transitFare && state.dayPassActive) return true;
      if (state.wallet < amount) {
        const loc = localeFor(state.lang);
        state.pushToast(
          state.lang === 'en'
            ? `Insufficient balance. Need Rp${amount.toLocaleString(loc)}. Top up at a Ticket Machine or run Daily Missions.`
            : `Saldo kurang. Butuh Rp${amount.toLocaleString(loc)}. Isi saldo di Mesin Tiket atau selesaikan Misi Harian.`,
          'warn',
        );
        return false;
      }
      set((cur) => ({
        wallet: cur.wallet - amount,
        villageDay:
          transitFare && cur.villageDay.stage !== 'idle' && cur.villageDay.stage !== 'done'
            ? { ...cur.villageDay, fareRp: cur.villageDay.fareRp + amount }
            : cur.villageDay,
      }));
      persist();
      return true;
    },

    topUp: (amount = 25000) => {
      if (amount <= 0) return;
      set((state) => ({ wallet: state.wallet + amount }));
      persist();
      get().completeTask('ticket');
      const lang = get().lang;
      const amtStr = amount.toLocaleString(localeFor(lang));
      get().pushToast(
        lang === 'en'
          ? `Sambung Card topped up +Rp${amtStr}!`
          : `Saldo Kartu Sambung +Rp${amtStr} berhasil diisi!`,
        'success',
      );
    },

    buyDayPass: () => {
      const state = get();
      if (state.dayPassActive) {
        state.pushToast(
          state.lang === 'en'
            ? 'Daily Pass is already active for today.'
            : 'Tiket Terusan Harian sudah aktif untuk hari ini.',
          'info',
        );
        return true;
      }
      if (!state.spend(DAY_PASS_PRICE, false)) return false;
      set({ dayPassActive: true });
      persist();
      state.completeTask('ticket');
      const priceStr = DAY_PASS_PRICE.toLocaleString(localeFor(state.lang));
      state.pushToast(
        state.lang === 'en'
          ? `Daily Pass active (−Rp${priceStr}) — all transit rides are free today!`
          : `Tiket Terusan Harian aktif (−Rp${priceStr}) — semua naik transit gratis hari ini!`,
        'success',
      );
      return true;
    },

    buyCoffeeAtWarung: (warungName) => {
      const state = get();
      if (!state.spend(COFFEE_PRICE, false)) return;
      set((s) => ({ comfortBoostNonce: s.comfortBoostNonce + 1 }));
      const priceStr = COFFEE_PRICE.toLocaleString(localeFor(state.lang));
      state.pushToast(
        state.lang === 'en'
          ? `Iced drink/coffee from ${warungName} (−Rp${priceStr}). Refreshing (+45 comfort)!`
          : `Es/kopi dari ${warungName} (−Rp${priceStr}). Segar & sejuk (+45 kenyamanan)!`,
        'info',
      );
      state.completeTask('kopi');
    },

    tapIn: (stationName) => {
      set({ tappedIn: stationName });
      get().completeTask('gate');
      get().pushToast(
        get().lang === 'en'
          ? `Tapped-In at ${stationName}. Gate opened!`
          : `Tap-In berhasil di ${stationName}. Gerbang terbuka!`,
        'success',
      );
    },

    tapOut: (silent = false) => {
      const prev = get().tappedIn;
      if (!prev) return;
      set({ tappedIn: null });
      if (!silent) {
        get().pushToast(
          get().lang === 'en'
            ? `Tapped-Out complete (entered at ${prev}). Thank you!`
            : `Tap-Out selesai (masuk dari ${prev}). Terima kasih!`,
          'info',
        );
      }
    },

    completeJourney: (plan, actualTransitMin, paidFareRp, expectedNormalMin) => {
      const state = get();
      const journeys = state.journeyCount + 1;
      const distanceKm = state.distanceKm + (plan.totalDistance * 5) / 1000;
      const comparison = computeGhostCarComparison(
        plan,
        actualTransitMin,
        paidFareRp,
        state.policies,
        state.dayPassActive,
        state.disruptions,
        state.infra,
        expectedNormalMin,
      );
      const prevTotals = state.ghostCarTotals;
      set({
        journeyCount: journeys,
        distanceKm,
        points: state.points + 20,
        ghostCarLast: comparison,
        ghostCarTotals: {
          trips: prevTotals.trips + 1,
          savedRp: prevTotals.savedRp + comparison.savedRp,
          savedCo2Kg: Number((prevTotals.savedCo2Kg + comparison.savedCo2Kg).toFixed(2)),
          carCostRp: prevTotals.carCostRp + comparison.carCostRp,
          transitCostRp: prevTotals.transitCostRp + paidFareRp,
        },
      });
      persist();
      if (journeys === 1) get().completeTask('first-ride');
      if (plan.transfers > 0) get().completeTask('transfer');
      if (journeys >= 10) get().completeTask('regular');
      get().pushToast(
        get().lang === 'en'
          ? `Arrived at ${plan.destinationName}. +20 journey pts!`
          : `Tiba di ${plan.destinationName}. +20 poin perjalanan!`,
        'success',
      );
    },

    dismissGhostCar: () => set({ ghostCarLast: null }),

    advanceClock: (simMinutes) => {
      if (simMinutes <= 0) return;
      const prev = get().clockMinutes;
      const next = prev + simMinutes;
      // Reset daily pass when crossing 04:30 AM into a new service day
      const prevDay = Math.floor((prev - 270) / 1440);
      const nextDay = Math.floor((next - 270) / 1440);
      if (nextDay > prevDay && get().dayPassActive) {
        set({ clockMinutes: next, dayPassActive: false });
        get().pushToast(
          get().lang === 'en'
            ? "New day started (04:30) — yesterday's Daily Pass expired."
            : 'Hari baru dimulai (04:30) — Tiket Terusan Harian kemarin berakhir.',
          'info',
        );
      } else {
        set({ clockMinutes: next });
      }
    },

    jumpToMorning: () => {
      const cur = get().clockMinutes;
      const mDay = ((cur % 1440) + 1440) % 1440;
      const targetM = 6 * 60 + 30;
      const delta = mDay < targetM ? targetM - mDay : 1440 - mDay + targetM;
      get().advanceClock(delta);
      get().pushToast(
        get().lang === 'en'
          ? 'Time skipped to 06:30 morning — a fresh start for the day!'
          : 'Waktu dilompatkan ke pagi 06:30 — awal hari yang segar!',
        'warn',
      );
    },

    jumpToMidday: () => {
      const cur = get().clockMinutes;
      const mDay = ((cur % 1440) + 1440) % 1440;
      const targetM = 12 * 60 + 30;
      const delta = mDay < targetM ? targetM - mDay : 1440 - mDay + targetM;
      set({ weather: 'clear' });
      get().advanceClock(delta);
      get().pushToast(
        get().lang === 'en'
          ? 'Time jumped to 12:30 (clear midday sun) — test heat, tree shade & sidewalks!'
          : 'Waktu melompat ke pkl 12:30 (cerah terik) — uji panas siang, bayangan pohon & trotoar!',
        'warn',
      );
    },

    jumpToEvening: () => {
      const cur = get().clockMinutes;
      const mDay = ((cur % 1440) + 1440) % 1440;
      const targetM = 18 * 60 + 45;
      const delta = mDay < targetM ? targetM - mDay : 1440 - mDay + targetM;
      get().advanceClock(delta);
      get().pushToast(
        get().lang === 'en'
          ? 'Time jumped to 18:45 — evening rush (rural minibuses close at 22:00)!'
          : 'Waktu melompat ke pkl 18:45 — jam sibuk sore (angkot desa tutup 22:00)!',
        'warn',
      );
    },

    setWeather: (weather) => set({ weather }),

    toggleWeather: () => {
      const next: WeatherKind = get().weather === 'clear' ? 'rain' : 'clear';
      set({ weather: next });
      const en = get().lang === 'en';
      get().pushToast(
        next === 'rain'
          ? (en
              ? 'Rain across the province — walking & biking slow down; sheltered stops & transit stay drier.'
              : 'Hujan turun di provinsi — berjalan kaki & bersepeda melambat, halte beratap & transit lebih nyaman.')
          : (en ? 'Sky cleared up.' : 'Cuaca kembali cerah.'),
        next === 'rain' ? 'warn' : 'info',
      );
    },

    setPolicy: (key, value) => {
      set((state) => {
        const nextPolicies = { ...state.policies, [key]: value };
        if (key === 'urbanPriority') {
          const surfaceGrade: InfraGrade = value ? 'brt' : 'at-grade';
          return {
            policies: nextPolicies,
            infra: { ...state.infra, b1: surfaceGrade, b2: surfaceGrade, tram: surfaceGrade },
          };
        }
        return { policies: nextPolicies };
      });
      persist();
    },

    setInfra: (lineId, grade) => {
      set((state) => {
        const nextInfra = { ...state.infra, [lineId]: grade };
        const anyBrt = nextInfra.b1 === 'brt' || nextInfra.b2 === 'brt' || nextInfra.tram === 'brt';
        return {
          infra: nextInfra,
          policies: { ...state.policies, urbanPriority: anyBrt },
        };
      });
      persist();
      const lang = get().lang;
      const label = infraText(grade, lang, INFRA_META[grade]).label;
      get().pushToast(
        lang === 'en'
          ? `${lineId.toUpperCase()} infrastructure changed to ${label}.`
          : `Infrastruktur ${lineId.toUpperCase()} diubah ke ${label}.`,
        'info',
      );
    },

    setMessyMode: (enabled) => {
      set({ messyMode: enabled });
      persist();
      const en = get().lang === 'en';
      get().pushToast(
        enabled
          ? (en
              ? 'Real-World (Messy) Mode ON — random faults, crowding & dynamic weather active.'
              : 'Mode Dunia Nyata (Messy) aktif — gangguan acak, kepadatan penumpang & cuaca dinamis aktif.')
          : (en ? 'Real-World (Messy) Mode OFF.' : 'Mode Dunia Nyata (Messy) dimatikan.'),
        'info',
      );
    },

    toggleBadDay: () => {
      const cur = get();
      const en = cur.lang === 'en';
      const allActive =
        cur.disruptions.floodCisambung &&
        cur.disruptions.lrtSignalFault &&
        cur.disruptions.rushHourGridlock &&
        cur.weather === 'rain';
      if (allActive) {
        set({
          disruptions: { ...DEFAULT_DISRUPTIONS },
          weather: 'clear',
        });
        get().pushToast(
          en
            ? 'Bad Day preset reset — all disruptions & rain cleared.'
            : 'Preset Hari Buruk dimatikan — semua gangguan & hujan dibersihkan.',
          'info',
        );
      } else {
        set({
          disruptions: { floodCisambung: true, lrtSignalFault: true, rushHourGridlock: true },
          weather: 'rain',
        });
        get().pushToast(
          en
            ? 'BAD DAY preset active! D2 flood + L1 fault + gridlock + 3D rain — test network resilience!'
            : 'Preset HARI BURUK aktif! Banjir D2 + gangguan L1 + macet total + hujan 3D — uji ketangguhan jaringan!',
          'warn',
        );
      }
    },

    setDisruption: (key, value) => {
      set((state) => ({
        disruptions: { ...state.disruptions, [key]: value },
      }));
      const en = get().lang === 'en';
      if (key === 'floodCisambung') {
        get().pushToast(
          value
            ? (en
                ? 'Cisambung River flood! East minibus D2 suspended — use Commuter Rail K1.'
                : 'Banjir Sungai Cisambung! Angkot timur D2 dihentikan sementara — gunakan Kereta Komuter K1.')
            : (en
                ? 'Cisambung flood receded — minibus D2 resumed normal service.'
                : 'Banjir Cisambung surut — Angkot D2 kembali beroperasi normal.'),
          value ? 'warn' : 'info',
        );
      } else if (key === 'lrtSignalFault') {
        get().pushToast(
          value
            ? (en ? 'LRT L1 signal fault active! L1 speed reduced.' : 'Gangguan sinyal LRT L1 aktif! Kecepatan L1 melambat.')
            : (en ? 'LRT L1 signal fault resolved.' : 'Gangguan sinyal LRT L1 teratasi.'),
          value ? 'warn' : 'info',
        );
      } else if (key === 'rushHourGridlock') {
        get().pushToast(
          value
            ? (en
                ? 'Rush-hour gridlock! Cars & at-grade lines crawl — elevated, subway & BRT stay clear.'
                : 'Macet jam sibuk! Mobil pribadi & rute sebidang melambat drastis — jalur layang, bawah tanah & BRT tetap lancar.')
            : (en ? 'Rush-hour traffic cleared.' : 'Lalu lintas jam sibuk kembali lancar.'),
          value ? 'warn' : 'info',
        );
      }
    },

    setPersona: (persona) => {
      set({ persona });
      persist();
      const lang = get().lang;
      const def = personaText(persona, lang, getPersona(persona));
      get().pushToast(
        lang === 'en' ? `Resident profile: ${def.name} (${def.tag})` : `Profil warga: ${def.name} (${def.tag})`,
        'info',
      );
    },

    setStopBoard: (stopBoard) => set({ stopBoard }),

    startMission: (missionId) => {
      const def = DAILY_MISSIONS.find((m) => m.id === missionId);
      if (!def) return;
      const now = get().clockMinutes;
      const lang = get().lang;
      const mt = missionText(def.id, lang);
      set({
        activeMission: {
          def,
          startedAtClock: now,
          deadlineClock: now + def.budgetMinutes,
          stage: 'to-pickup',
        },
        showMissions: false,
      });
      get().pushToast(
        lang === 'en'
          ? `Mission active: ${mt.title}. Pick up at ${def.originStopName} → deliver to ${def.destinationStopName} (${def.budgetMinutes} min).`
          : `Misi aktif: ${mt.title}. Ambil di ${def.originStopName} → antar ke ${def.destinationStopName} (${def.budgetMinutes} mnt).`,
        'info',
      );
    },

    advanceMissionStage: () => {
      const cur = get().activeMission;
      if (!cur || cur.stage !== 'to-pickup') return;
      const lang = get().lang;
      const mt = missionText(cur.def.id, lang);
      set({ activeMission: { ...cur, stage: 'to-dropoff' } });
      get().pushToast(
        lang === 'en'
          ? `${mt.cargoLabel ?? 'Cargo'} picked up at ${cur.def.originStopName}! Deliver to ${cur.def.destinationStopName}.`
          : `${mt.cargoLabel ?? 'Muatan'} diambil dari ${cur.def.originStopName}! Antar ke ${cur.def.destinationStopName}.`,
        'info',
      );
    },

    completeActiveMission: () => {
      const state = get();
      const cur = state.activeMission;
      if (!cur) return;
      const bonusRp = getPersona(state.persona).missionBonusRp;
      const totalRp = cur.def.rewardRp + bonusRp;
      set({
        activeMission: null,
        missionsCompleted: state.missionsCompleted + 1,
        wallet: state.wallet + totalRp,
        points: state.points + cur.def.points,
      });
      persist();
      const lang = state.lang;
      const loc = localeFor(lang);
      const mt = missionText(cur.def.id, lang);
      const bonusText =
        bonusRp > 0
          ? (lang === 'en'
              ? ` (+Rp${bonusRp.toLocaleString(loc)} profile bonus)`
              : ` (+Rp${bonusRp.toLocaleString(loc)} bonus profil)`)
          : '';
      get().pushToast(
        lang === 'en'
          ? `Mission complete: ${mt.title}! +Rp${totalRp.toLocaleString(loc)}${bonusText} · +${cur.def.points} pts`
          : `Misi berhasil: ${mt.title}! +Rp${totalRp.toLocaleString(loc)}${bonusText} · +${cur.def.points} poin`,
        'success',
      );
    },

    failActiveMission: (reason) => {
      const state = get();
      const cur = state.activeMission;
      if (!cur) return;
      set({
        activeMission: null,
        missionsFailed: state.missionsFailed + 1,
      });
      persist();
      const lang = state.lang;
      const mt = missionText(cur.def.id, lang);
      get().pushToast(
        lang === 'en' ? `Mission failed (${mt.title}): ${reason}` : `Misi gagal (${mt.title}): ${reason}`,
        'warn',
      );
    },

    cancelMission: () => {
      if (!get().activeMission) return;
      set({ activeMission: null });
      get().pushToast(get().lang === 'en' ? 'Daily mission cancelled.' : 'Misi harian dibatalkan.', 'info');
    },

    discover: (area) => {
      const state = get();
      if (state.discovered.includes(area)) return;
      set({ discovered: [...state.discovered, area] });
      persist();
      if (get().discovered.length >= 8) get().completeTask('explorer');
    },

    savePlayer: (player) => {
      set({ savedPlayer: player });
      persist();
    },

    openJourneyPicker: (journeyPicker) =>
      set({ journeyPicker, showMap: false, showHelp: false, showMissions: false, showScorecard: false }),
    closeJourneyPicker: () => set({ journeyPicker: null }),

    markGuideSeen: () => {
      if (get().guideSeen) return;
      set({ guideSeen: true });
      persist();
    },

    resetProgress: () => {
      try {
        localStorage.removeItem(PROGRESS_KEY);
        localStorage.removeItem(OLD_PROGRESS_KEY);
      } catch {
        /* storage unavailable */
      }
      set({
        tasks: emptyTasks(),
        points: 0,
        wallet: 50000,
        journeyCount: 0,
        distanceKm: 0,
        discovered: [],
        savedPlayer: null,
        tappedIn: null,
        clockMinutes: START_CLOCK_MIN,
        weather: 'clear',
        policies: { ...DEFAULT_POLICIES },
        disruptions: { ...DEFAULT_DISRUPTIONS },
        infra: { ...DEFAULT_INFRA },
        messyMode: false,
        persona: 'umum',
        stopBoard: null,
        wayfinding: null,
        dayPassActive: false,
        activeMission: null,
        missionsCompleted: 0,
        missionsFailed: 0,
        ghostCarLast: null,
        ghostCarTotals: { trips: 0, savedRp: 0, savedCo2Kg: 0, carCostRp: 0, transitCostRp: 0 },
        villageDay: { ...INITIAL_VILLAGE_DAY },
        guideSeen: false,
        fastTravelOffer: null,
        resetNonce: get().resetNonce + 1,
      });
      get().pushToast(
        get().lang === 'en' ? 'Progress reset — starting fresh.' : 'Progres direset — mulai lagi dari nol.',
        'info',
      );
    },

    startVillageDay: () => {
      const state = get();
      const cutoffMin = state.policies.ruralNightService ? 22 * 60 : 19 * 60;
      set({
        clockMinutes: 7 * 60,
        villageDay: {
          ...INITIAL_VILLAGE_DAY,
          stage: 'to-school',
          startedAtMin: 7 * 60,
          schoolDeadlineMin: 9 * 60,
          cutoffMin,
          summaryOpen: false,
        },
        showMissions: false,
        showScorecard: false,
        showHelp: false,
        showMap: false,
      });
      state.pushToast(
        state.lang === 'en'
          ? 'Village Day started (07:00)! Reach North Campus before 09:00, then Old Market, then home.'
          : 'Hari Desa dimulai (07:00)! Ke Kampus Utara sebelum 09:00, lalu Pasar Lama, lalu pulang ke rumah.',
        'info',
      );
    },

    resetVillageDay: () => {
      set({ villageDay: { ...INITIAL_VILLAGE_DAY } });
    },

    setVillageDaySummaryOpen: (open) => {
      set((state) => ({ villageDay: { ...state.villageDay, summaryOpen: open } }));
    },

    tickVillageDay: (walkDt, waitDt) => {
      if (walkDt <= 0 && waitDt <= 0) return;
      const cur = get().villageDay;
      if (cur.stage === 'idle' || cur.stage === 'done') return;
      set({
        villageDay: {
          ...cur,
          walkSec: cur.walkSec + walkDt,
          waitSec: cur.waitSec + waitDt,
        },
      });
    },

    visitPlace: (placeId) => {
      const state = get();
      const vd = state.villageDay;
      const en = state.lang === 'en';
      const cutoffMin = state.policies.ruralNightService ? 22 * 60 : 19 * 60;

      if (placeId === 'park') {
        set((cur) => ({ comfortBoostNonce: cur.comfortBoostNonce + 1 }));
        state.pushToast(
          en
            ? 'Resting in the shade at South City Park — comfort restored!'
            : 'Beristirahat di bawah pohon teduh Taman Kota — kenyamanan pulih!',
          'success',
        );
        return { comfortBoost: true };
      }

      if (placeId === 'clinic') {
        if (state.activeMission?.def.id === 'clinic-cikaret' && state.activeMission.stage === 'to-dropoff') {
          state.completeActiveMission();
          return { comfortBoost: true };
        }
        set((cur) => ({ comfortBoostNonce: cur.comfortBoostNonce + 1 }));
        state.pushToast(
          en
            ? 'Checked in at Cikaret Village Clinic — feeling refreshed.'
            : 'Singgah di Klinik Desa Cikaret — tubuh terasa segar kembali.',
          'success',
        );
        return { comfortBoost: true };
      }

      if (placeId === 'home') {
        if (vd.stage === 'idle' || vd.stage === 'done') {
          get().startVillageDay();
          return {};
        }
        if (vd.stage === 'to-home') {
          const afterCutoff = state.clockMinutes >= cutoffMin;
          set({
            villageDay: {
              ...vd,
              stage: 'done',
              endedAtMin: state.clockMinutes,
              carryingGoods: false,
              gotHome: true,
              reachedAfterCutoff: afterCutoff,
              cutoffMin,
              summaryOpen: true,
            },
          });
          state.addPoints(afterCutoff ? 120 : 200);
          state.pushToast(
            afterCutoff
              ? en
                ? 'You made it home with groceries — though after the last angkot!'
                : 'Tiba di rumah membawa belanjaan — meski melewati jam angkot terakhir!'
              : en
                ? 'Home before dark with the groceries! Village Day complete.'
                : 'Sampai di rumah sebelum angkot tutup! Hari Desa selesai.',
            afterCutoff ? 'warn' : 'success',
          );
          return {};
        }
        state.pushToast(
          vd.stage === 'to-school'
            ? en
              ? 'Next stop: North Campus before 09:00!'
              : 'Tujuan berikutnya: Kampus Utara sebelum 09:00!'
            : en
              ? 'Next stop: buy groceries at Old Market!'
              : 'Tujuan berikutnya: beli belanjaan di Pasar Lama!',
          'info',
        );
        return {};
      }

      if (placeId === 'school') {
        if (vd.stage === 'to-school') {
          const onTime = state.clockMinutes <= vd.schoolDeadlineMin;
          set({
            villageDay: {
              ...vd,
              stage: 'to-market',
              arrivedSchoolAtMin: state.clockMinutes,
              arrivedSchoolOnTime: onTime,
              cutoffMin,
            },
          });
          state.pushToast(
            onTime
              ? en
                ? 'Arrived at North Campus on time! Next: pick up groceries at Old Market.'
                : 'Tiba di Kampus Utara tepat waktu! Berikutnya: belanja ke Pasar Lama.'
              : en
                ? 'Arrived at North Campus late (after 09:00). Next: pick up groceries at Old Market.'
                : 'Tiba terlambat di Kampus Utara (lewat 09:00). Berikutnya: ke Pasar Lama.',
            onTime ? 'success' : 'warn',
          );
          return {};
        }
        state.pushToast(
          en ? 'North Campus — main campus gate.' : 'Kampus Utara — gerbang utama kampus.',
          'info',
        );
        return {};
      }

      if (placeId === 'market') {
        if (vd.stage === 'to-market') {
          set({
            villageDay: {
              ...vd,
              stage: 'to-home',
              boughtMarketGoods: true,
              carryingGoods: true,
              cutoffMin,
            },
          });
          state.pushToast(
            en
              ? 'Groceries packed! Carrying a load slows walking & disables bikes — get home before angkot ends.'
              : 'Belanjaan dibawa! Beban memperlambat jalan & menonaktifkan sepeda — pulang sebelum angkot tutup.',
            'info',
          );
          return { droppedBike: true };
        }
        state.pushToast(
          en ? 'Old Market — bustling neighborhood market.' : 'Pasar Lama — pasar rakyat kota.',
          'info',
        );
        return {};
      }

      return {};
    },

    pushToast: (text, kind = 'info') => {
      const id = toastSeq++;
      set((state) => ({ toasts: [...state.toasts.slice(-3), { id, text, kind }] }));
      window.setTimeout(() => {
        const current = get();
        if (current.toasts.some((toast) => toast.id === id)) {
          set({ toasts: current.toasts.filter((toast) => toast.id !== id) });
        }
      }, 4600);
    },

    dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  };
});

