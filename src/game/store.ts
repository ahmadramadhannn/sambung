import { create } from 'zustand';
import type { JourneyOption, JourneyPlan } from './journey';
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

export interface TaskDef {
  id: string;
  title: string;
  hint: string;
  points: number;
  reward: number;
}

export const TASKS: TaskDef[] = [
  { id: 'taman', title: 'Jalan sore di Taman Kota Selatan', hint: 'Taman di dalam loop Trem Selatan', points: 50, reward: 0 },
  { id: 'tram', title: 'Selesaikan perjalanan Trem (T1)', hint: 'Naik T1 lalu turun di halte tujuan', points: 75, reward: 0 },
  { id: 'mrt', title: 'Selesaikan perjalanan MRT (M1)', hint: 'Lintas cepat utara–selatan', points: 75, reward: 0 },
  { id: 'ring', title: 'Keliling MRT Lingkar Kota (M2)', hint: 'Lin lingkar yang menghubungkan Alun-Alun, Pusat Kota, Menara Lestari & Kampus Utara', points: 100, reward: 5000 },
  { id: 'bus', title: 'Jajal bus TransKota', hint: 'Tiba di tujuan dengan B1 atau B2', points: 75, reward: 0 },
  { id: 'lrt', title: 'Jajal LRT (L1)', hint: 'Lin timur–barat di Boulevard Persatuan', points: 75, reward: 0 },
  { id: 'train', title: 'Naik Kereta Komuter (K1)', hint: 'Lintasi jembatan sungai & pedesaan naik kereta api', points: 100, reward: 10000 },
  { id: 'ticket', title: 'Gunakan Mesin Tiket & KMT', hint: 'Cek jadwal, isi saldo, atau beli tiket terusan di Mesin Tiket', points: 50, reward: 5000 },
  { id: 'gate', title: 'Tap-In di Gerbang Tiket', hint: 'Sentuhkan Kartu Sambung di turnstile sebelum naik kereta/MRT/LRT', points: 50, reward: 5000 },
  { id: 'alun', title: 'Mampir ke Alun-Alun Utara', hint: 'Plaza dengan air mancur di Kota Utara', points: 50, reward: 0 },
  { id: 'kampus', title: 'Kunjungi Kampus Utara', hint: 'Di sisi barat Stasiun Persatuan', points: 75, reward: 0 },
  { id: 'sepeda', title: 'Pinjam sepeda bersama', hint: 'Dock sepeda hijau tersebar di dua kota', points: 50, reward: 0 },
  { id: 'kopi', title: 'Ngopi di warung (Rp5.000)', hint: 'Warung di Pasar Lama, Taman Kota, Alun-Alun, atau desa', points: 25, reward: 0 },
  { id: 'gudang', title: 'Intip Kawasan Gudang', hint: 'Sudut timur laut Kota Utara', points: 50, reward: 0 },
  { id: 'moda3', title: 'Coba 3 moda transportasi berbeda', hint: 'Selesaikan perjalanan Trem, MRT, LRT, Kereta, bus, atau angkot', points: 150, reward: 0 },
  { id: 'angkot', title: 'Naik Angkutan Desa (D1/D2/D3)', hint: 'Hubungkan kota dengan desa (tutup pkl 19:00 secara baku)', points: 75, reward: 10000 },
  { id: 'desa', title: 'Sambangi kehidupan desa', hint: 'Kunjungi Desa Sukamaju, Cibodas, Cikaret, atau Rawa Indah', points: 75, reward: 10000 },
  { id: 'terpencil', title: 'Tembus kawasan terpencil', hint: 'Jelajahi Bukit Kabut, Situ Rawa Biru, Perkebunan Teh, atau Hutan Lindung', points: 100, reward: 15000 },
  { id: 'sawah', title: 'Susuri pematang sawah', hint: 'Kunjungi Hamparan Sawah Utara atau Sawah Barat', points: 50, reward: 0 },
  { id: 'first-ride', title: 'Perjalanan pertama', hint: 'Pilih tujuan di halte dan tiba di stasiun tujuan', points: 100, reward: 10000 },
  { id: 'transfer', title: 'Pindah tanpa tersesat', hint: 'Selesaikan perjalanan dengan minimal satu transfer', points: 150, reward: 15000 },
  { id: 'explorer', title: 'Penjelajah provinsi', hint: 'Kunjungi 8 area berbeda di kota maupun desa', points: 200, reward: 20000 },
  { id: 'regular', title: 'Pelanggan setia', hint: 'Selesaikan 10 perjalanan transit', points: 250, reward: 25000 },
];

export type ToastKind = 'info' | 'success' | 'warn';

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

export type PromptTone = 'board' | 'wait' | 'dock' | 'coffee' | 'alight' | 'cancel' | 'plan' | 'gate' | 'ticket' | 'warn';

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

export interface RideState {
  code: string;
  name: string;
  color: string;
  modeLabel: string;
  nextStop: string;
  atStop: string | null;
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
  crowded?: boolean;
}

export interface StopBoardState {
  stationName: string;
  entries: StopBoardEntry[];
}

export interface GhostCarTotals {
  trips: number;
  savedRp: number;
  savedCo2Kg: number;
  carCostRp: number;
  transitCostRp: number;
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
  locked: boolean;
  ambientMuted: boolean;
  clockMinutes: number;
  weather: WeatherKind;
  policies: PolicyState;
  disruptions: DisruptionState;
  infra: InfraConfig;
  messyMode: boolean;
  persona: PersonaId;
  stopBoard: StopBoardState | null;
  dayPassActive: boolean;
  activeMission: ActiveMissionState | null;
  missionsCompleted: number;
  missionsFailed: number;
  ghostCarLast: GhostCarComparison | null;
  ghostCarTotals: GhostCarTotals;
  start: () => void;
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
  clockMinutes?: number;
  policies?: Partial<PolicyState>;
  infra?: InfraConfig;
  messyMode?: boolean;
  persona?: PersonaId;
  dayPassActive?: boolean;
  missionsCompleted?: number;
  missionsFailed?: number;
  ghostCarTotals?: GhostCarTotals;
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
    clockMinutes: START_CLOCK_MIN,
    policies: { ...DEFAULT_POLICIES },
    infra: { ...DEFAULT_INFRA },
    messyMode: false,
    persona: 'umum',
    dayPassActive: false,
    missionsCompleted: 0,
    missionsFailed: 0,
    ghostCarTotals: { trips: 0, savedRp: 0, savedCo2Kg: 0, carCostRp: 0, transitCostRp: 0 },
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
    };
  } catch {
    return empty;
  }
}

let toastSeq = 1;
const initial = loadProgress();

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
          clockMinutes: state.clockMinutes,
          policies: state.policies,
          infra: state.infra,
          messyMode: state.messyMode,
          persona: state.persona,
          dayPassActive: state.dayPassActive,
          missionsCompleted: state.missionsCompleted,
          missionsFailed: state.missionsFailed,
          ghostCarTotals: state.ghostCarTotals,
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
    locked: false,
    ambientMuted: Boolean(initial.ambientMuted),
    clockMinutes: initial.clockMinutes ?? START_CLOCK_MIN,
    weather: 'clear',
    policies: { ...DEFAULT_POLICIES, ...(initial.policies ?? {}) },
    disruptions: { ...DEFAULT_DISRUPTIONS },
    infra: { ...DEFAULT_INFRA, ...(initial.infra ?? {}) },
    messyMode: Boolean(initial.messyMode),
    persona: initial.persona ?? 'umum',
    stopBoard: null,
    dayPassActive: Boolean(initial.dayPassActive),
    activeMission: null,
    missionsCompleted: initial.missionsCompleted ?? 0,
    missionsFailed: initial.missionsFailed ?? 0,
    ghostCarLast: null,
    ghostCarTotals: initial.ghostCarTotals ?? { trips: 0, savedRp: 0, savedCo2Kg: 0, carCostRp: 0, transitCostRp: 0 },

    start: () => set({ phase: 'playing' }),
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
      set({ ambientMuted: next });
      persist();
      get().pushToast(next ? 'Suara ambient & kendaraan dimatikan.' : 'Suara ambient & kendaraan dinyalakan.', 'info');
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
      const reward = def.reward ? ` · +Rp${def.reward.toLocaleString('id-ID')}` : '';
      get().pushToast(`Tugas selesai: ${def.title} (+${def.points} poin${reward})`, 'success');
      if (TASKS.every((task) => get().tasks[task.id])) {
        window.setTimeout(() => get().pushToast('Semua tugas eksplorasi selesai — lanjutkan Misi Harian & Evaluasi!', 'success'), 700);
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
        state.pushToast(`Saldo kurang. Butuh Rp${amount.toLocaleString('id-ID')}. Isi saldo di Mesin Tiket atau selesaikan Misi Harian.`, 'warn');
        return false;
      }
      set({ wallet: state.wallet - amount });
      persist();
      return true;
    },

    topUp: (amount = 25000) => {
      if (amount <= 0) return;
      set((state) => ({ wallet: state.wallet + amount }));
      persist();
      get().completeTask('ticket');
      get().pushToast(`Saldo Kartu Sambung +Rp${amount.toLocaleString('id-ID')} berhasil diisi!`, 'success');
    },

    buyDayPass: () => {
      const state = get();
      if (state.dayPassActive) {
        state.pushToast('Tiket Terusan Harian sudah aktif untuk hari ini.', 'info');
        return true;
      }
      if (!state.spend(DAY_PASS_PRICE, false)) return false;
      set({ dayPassActive: true });
      persist();
      state.completeTask('ticket');
      state.pushToast(`Tiket Terusan Harian aktif (−Rp${DAY_PASS_PRICE.toLocaleString('id-ID')}) — semua naik transit gratis hari ini!`, 'success');
      return true;
    },

    buyCoffeeAtWarung: (warungName) => {
      const state = get();
      if (!state.spend(COFFEE_PRICE, false)) return;
      state.pushToast(`Kopi susu hangat dari ${warungName} (−Rp${COFFEE_PRICE.toLocaleString('id-ID')}). Segar kembali!`, 'info');
      state.completeTask('kopi');
    },

    tapIn: (stationName) => {
      set({ tappedIn: stationName });
      get().completeTask('gate');
      get().pushToast(`Tap-In berhasil di ${stationName}. Gerbang terbuka!`, 'success');
    },

    tapOut: (silent = false) => {
      const prev = get().tappedIn;
      if (!prev) return;
      set({ tappedIn: null });
      if (!silent) get().pushToast(`Tap-Out selesai (masuk dari ${prev}). Terima kasih!`, 'info');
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
      get().pushToast(`Tiba di ${plan.destinationName}. +20 poin perjalanan!`, 'success');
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
        get().pushToast('Hari baru dimulai (04:30) — Tiket Terusan Harian kemarin berakhir.', 'info');
      } else {
        set({ clockMinutes: next });
      }
    },

    jumpToEvening: () => {
      const cur = get().clockMinutes;
      const mDay = ((cur % 1440) + 1440) % 1440;
      const targetM = 18 * 60 + 45;
      const delta = mDay < targetM ? targetM - mDay : 1440 - mDay + targetM;
      get().advanceClock(delta);
      get().pushToast('Waktu melompat ke pkl 18:45 — 15 menit menjelang batas operasional angkot desa (19:00)!', 'warn');
    },

    setWeather: (weather) => set({ weather }),

    toggleWeather: () => {
      const next: WeatherKind = get().weather === 'clear' ? 'rain' : 'clear';
      set({ weather: next });
      get().pushToast(
        next === 'rain'
          ? 'Hujan turun di provinsi — berjalan kaki & bersepeda melambat, halte beratap & transit lebih nyaman.'
          : 'Cuaca kembali cerah.',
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
      get().pushToast(`Infrastruktur ${lineId.toUpperCase()} diubah ke ${INFRA_META[grade].label}.`, 'info');
    },

    setMessyMode: (enabled) => {
      set({ messyMode: enabled });
      persist();
      get().pushToast(
        enabled
          ? 'Mode Dunia Nyata (Messy) aktif — gangguan acak, kepadatan penumpang & cuaca dinamis aktif.'
          : 'Mode Dunia Nyata (Messy) dimatikan.',
        'info',
      );
    },

    toggleBadDay: () => {
      const cur = get();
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
        get().pushToast('Preset Hari Buruk dimatikan — semua gangguan & hujan dibersihkan.', 'info');
      } else {
        set({
          disruptions: { floodCisambung: true, lrtSignalFault: true, rushHourGridlock: true },
          weather: 'rain',
        });
        get().pushToast(
          'Preset HARI BURUK aktif! Banjir D2 + gangguan L1 + macet total + hujan 3D — uji ketangguhan jaringan!',
          'warn',
        );
      }
    },

    setDisruption: (key, value) => {
      set((state) => ({
        disruptions: { ...state.disruptions, [key]: value },
      }));
      if (key === 'floodCisambung') {
        get().pushToast(
          value
            ? 'Banjir Sungai Cisambung! Angkot timur D2 dihentikan sementara — gunakan Kereta Komuter K1.'
            : 'Banjir Cisambung surut — Angkot D2 kembali beroperasi normal.',
          value ? 'warn' : 'info',
        );
      } else if (key === 'lrtSignalFault') {
        get().pushToast(
          value ? 'Gangguan sinyal LRT L1 aktif! Kecepatan L1 melambat.' : 'Gangguan sinyal LRT L1 teratasi.',
          value ? 'warn' : 'info',
        );
      } else if (key === 'rushHourGridlock') {
        get().pushToast(
          value
            ? 'Macet jam sibuk! Mobil pribadi & rute sebidang melambat drastis — jalur layang, bawah tanah & BRT tetap lancar.'
            : 'Lalu lintas jam sibuk kembali lancar.',
          value ? 'warn' : 'info',
        );
      }
    },

    setPersona: (persona) => {
      set({ persona });
      persist();
      const def = getPersona(persona);
      get().pushToast(`Profil warga: ${def.name} (${def.tag})`, 'info');
    },

    setStopBoard: (stopBoard) => set({ stopBoard }),

    startMission: (missionId) => {
      const def = DAILY_MISSIONS.find((m) => m.id === missionId);
      if (!def) return;
      const now = get().clockMinutes;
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
        `Misi aktif: ${def.title}. Ambil di ${def.originStopName} → antar ke ${def.destinationStopName} (${def.budgetMinutes} mnt).`,
        'info',
      );
    },

    advanceMissionStage: () => {
      const cur = get().activeMission;
      if (!cur || cur.stage !== 'to-pickup') return;
      set({ activeMission: { ...cur, stage: 'to-dropoff' } });
      get().pushToast(
        `${cur.def.cargoLabel ?? 'Muatan'} diambil dari ${cur.def.originStopName}! Antar ke ${cur.def.destinationStopName}.`,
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
      const bonusText = bonusRp > 0 ? ` (+Rp${bonusRp.toLocaleString('id-ID')} bonus profil)` : '';
      get().pushToast(
        `Misi berhasil: ${cur.def.title}! +Rp${totalRp.toLocaleString('id-ID')}${bonusText} · +${cur.def.points} poin`,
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
      get().pushToast(`Misi gagal (${cur.def.title}): ${reason}`, 'warn');
    },

    cancelMission: () => {
      if (!get().activeMission) return;
      set({ activeMission: null });
      get().pushToast('Misi harian dibatalkan.', 'info');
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
        dayPassActive: false,
        activeMission: null,
        missionsCompleted: 0,
        missionsFailed: 0,
        ghostCarLast: null,
        ghostCarTotals: { trips: 0, savedRp: 0, savedCo2Kg: 0, carCostRp: 0, transitCostRp: 0 },
        fastTravelOffer: null,
      });
      get().pushToast('Progres direset — mulai lagi dari nol.', 'info');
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

