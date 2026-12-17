import { create } from 'zustand';
import type { JourneyOption, JourneyPlan } from './journey';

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
  { id: 'bus', title: 'Jajal bus TransKota', hint: 'Tiba di tujuan dengan B1 atau B2', points: 75, reward: 0 },
  { id: 'lrt', title: 'Jajal LRT (L1)', hint: 'Lin timur–barat di Boulevard Persatuan', points: 75, reward: 0 },
  { id: 'train', title: 'Naik Kereta Komuter (K1)', hint: 'Lintasi jembatan sungai & pedesaan naik kereta api', points: 100, reward: 10000 },
  { id: 'ticket', title: 'Gunakan Mesin Tiket & KMT', hint: 'Cek jadwal, isi saldo, atau beli tiket di Mesin Tiket stasiun', points: 50, reward: 5000 },
  { id: 'gate', title: 'Tap-In di Gerbang Tiket', hint: 'Sentuhkan Kartu Sambung di turnstile sebelum naik kereta/MRT/LRT', points: 50, reward: 5000 },
  { id: 'alun', title: 'Mampir ke Alun-Alun Utara', hint: 'Plaza dengan air mancur di Kota Utara', points: 50, reward: 0 },
  { id: 'kampus', title: 'Kunjungi Kampus Utara', hint: 'Di sisi barat Stasiun Persatuan', points: 75, reward: 0 },
  { id: 'sepeda', title: 'Pinjam sepeda bersama', hint: 'Dock sepeda hijau tersebar di dua kota', points: 50, reward: 0 },
  { id: 'kopi', title: 'Ngopi di warung', hint: 'Warung di Pasar Lama, Taman Kota, atau Alun-Alun', points: 25, reward: 0 },
  { id: 'gudang', title: 'Intip Kawasan Gudang', hint: 'Sudut timur laut Kota Utara', points: 50, reward: 0 },
  { id: 'moda3', title: 'Coba 3 moda transportasi berbeda', hint: 'Selesaikan perjalanan Trem, MRT, LRT, Kereta, bus, atau angkot', points: 150, reward: 0 },
  { id: 'angkot', title: 'Naik Angkutan Desa (D1/D2/D3)', hint: 'Hubungkan kota dengan desa dan kawasan terpencil', points: 75, reward: 10000 },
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

interface GameState {
  phase: 'title' | 'playing';
  perspective: 'third' | 'first';
  city: string;
  area: string;
  prompt: PromptState | null;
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
  locked: boolean;
  ambientMuted: boolean;
  start: () => void;
  toggleMap: () => void;
  toggleHelp: () => void;
  toggleAmbientMute: () => void;
  closeOverlays: () => void;
  setLocked: (v: boolean) => void;
  togglePerspective: () => void;
  completeTask: (id: string) => void;
  addPoints: (amount: number) => void;
  spend: (amount: number) => boolean;
  topUp: (amount?: number) => void;
  tapIn: (stationName: string) => void;
  tapOut: (silent?: boolean) => void;
  completeJourney: (plan: JourneyPlan) => void;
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
}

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
    locked: false,
    ambientMuted: Boolean(initial.ambientMuted),

    start: () => set({ phase: 'playing' }),
    toggleMap: () => set((state) => ({ showMap: !state.showMap, showHelp: false, journeyPicker: null })),
    toggleHelp: () => set((state) => ({ showHelp: !state.showHelp, showMap: false, journeyPicker: null })),
    toggleAmbientMute: () => {
      const next = !get().ambientMuted;
      set({ ambientMuted: next });
      persist();
      get().pushToast(next ? 'Suara ambient & kendaraan dimatikan.' : 'Suara ambient & kendaraan dinyalakan.', 'info');
    },
    closeOverlays: () => set({ showMap: false, showHelp: false, journeyPicker: null }),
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
        window.setTimeout(() => get().pushToast('Semua tugas selesai — kamu Juara Mobilitas Sambung!', 'success'), 700);
      }
    },

    addPoints: (amount) => {
      if (amount <= 0) return;
      set((state) => ({ points: state.points + amount }));
      persist();
    },

    spend: (amount) => {
      const state = get();
      if (state.wallet < amount) {
        state.pushToast(`Saldo kurang. Butuh Rp${amount.toLocaleString('id-ID')}. Isi saldo di Mesin Tiket.`, 'warn');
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

    completeJourney: (plan) => {
      const state = get();
      const journeys = state.journeyCount + 1;
      const distanceKm = state.distanceKm + (plan.totalDistance * 5) / 1000;
      set({ journeyCount: journeys, distanceKm, points: state.points + 20 });
      persist();
      if (journeys === 1) get().completeTask('first-ride');
      if (plan.transfers > 0) get().completeTask('transfer');
      if (journeys >= 10) get().completeTask('regular');
      get().pushToast(`Tiba di ${plan.destinationName}. +20 poin perjalanan!`, 'success');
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

    openJourneyPicker: (journeyPicker) => set({ journeyPicker, showMap: false, showHelp: false }),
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
      }, 4200);
    },

    dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  };
});
