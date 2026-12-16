import { create } from 'zustand';

export interface TaskDef {
  id: string;
  title: string;
  hint: string;
  points: number;
}

export const TASKS: TaskDef[] = [
  { id: 'taman', title: 'Jalan sore di Taman Kota Selatan', hint: 'Taman di dalam loop Trem Selatan', points: 50 },
  { id: 'tram', title: 'Naik Trem Selatan (T1)', hint: 'Trem lingkar pusat kota Selatan', points: 75 },
  { id: 'mrt', title: 'Naik MRT (M1)', hint: 'Lintas cepat utara–selatan', points: 75 },
  { id: 'bus', title: 'Jajal bus TransKota', hint: 'Bus lingkar B1 (Utara) atau B2 (Selatan)', points: 75 },
  { id: 'lrt', title: 'Jajal LRT (L1)', hint: 'Lin timur–barat di Boulevard Persatuan', points: 75 },
  { id: 'alun', title: 'Mampir ke Alun-Alun Utara', hint: 'Plaza dengan air mancur di Kota Utara', points: 50 },
  { id: 'kampus', title: 'Kunjungi Kampus Utara', hint: 'Di sisi barat Stasiun Persatuan', points: 75 },
  { id: 'sepeda', title: 'Pinjam sepeda bersama', hint: 'Dock sepeda hijau tersebar di dua kota', points: 50 },
  { id: 'kopi', title: 'Ngopi di warung', hint: 'Warung di Pasar Lama, Taman Kota, atau Alun-Alun', points: 25 },
  { id: 'gudang', title: 'Intip Kawasan Gudang', hint: 'Sudut timur laut Kota Utara', points: 50 },
  { id: 'moda3', title: 'Coba 3 moda transportasi berbeda', hint: 'Trem, MRT, LRT, atau TransKota', points: 150 },
];

export type ToastKind = 'info' | 'success' | 'warn';

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

export type PromptTone = 'board' | 'wait' | 'dock' | 'coffee' | 'alight' | 'cancel';

export interface PromptState {
  text: string;
  sub?: string;
  tone: PromptTone;
}

export interface RideState {
  code: string;
  name: string;
  color: string;
  modeLabel: string;
  nextStop: string;
  atStop: string | null;
}

interface GameState {
  phase: 'title' | 'playing';
  perspective: 'third' | 'first';
  city: string;
  area: string;
  prompt: PromptState | null;
  waiting: string | null;
  riding: RideState | null;
  onBike: boolean;
  toasts: Toast[];
  tasks: Record<string, boolean>;
  points: number;
  showMap: boolean;
  showHelp: boolean;
  locked: boolean;
  start: () => void;
  toggleMap: () => void;
  toggleHelp: () => void;
  closeOverlays: () => void;
  setLocked: (v: boolean) => void;
  togglePerspective: () => void;
  completeTask: (id: string) => void;
  resetProgress: () => void;
  pushToast: (text: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
}

const PROGRESS_KEY = 'sambung-progress-v1';

function emptyTasks(): Record<string, boolean> {
  return Object.fromEntries(TASKS.map((t) => [t.id, false]));
}

function loadProgress(): { tasks: Record<string, boolean>; points: number } {
  const tasks = emptyTasks();
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return { tasks, points: 0 };
    const data = JSON.parse(raw) as { tasks?: Record<string, unknown> } | null;
    if (!data || typeof data !== 'object' || !data.tasks) return { tasks, points: 0 };
    let points = 0;
    for (const t of TASKS) {
      if (data.tasks[t.id]) {
        tasks[t.id] = true;
        points += t.points;
      }
    }
    return { tasks, points };
  } catch {
    return { tasks, points: 0 };
  }
}

function saveProgress(tasks: Record<string, boolean>, points: number) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ tasks, points }));
  } catch {
    /* storage unavailable */
  }
}

let toastSeq = 1;
const initial = loadProgress();

export const useGame = create<GameState>((set, get) => ({
  phase: 'title',
  perspective: 'third',
  city: 'Provinsi Banten',
  area: 'Kota Selatan',
  prompt: null,
  waiting: null,
  riding: null,
  onBike: false,
  toasts: [],
  tasks: initial.tasks,
  points: initial.points,
  showMap: false,
  showHelp: false,
  locked: false,

  start: () => set({ phase: 'playing' }),
  toggleMap: () => set((s) => ({ showMap: !s.showMap, showHelp: false })),
  toggleHelp: () => set((s) => ({ showHelp: !s.showHelp, showMap: false })),
  closeOverlays: () => set({ showMap: false, showHelp: false }),
  setLocked: (v) => set({ locked: v }),
  togglePerspective: () => set((s) => ({ perspective: s.perspective === 'third' ? 'first' : 'third' })),

  completeTask: (id) => {
    const st = get();
    if (st.tasks[id]) return;
    const def = TASKS.find((t) => t.id === id);
    if (!def) return;
    set({ tasks: { ...st.tasks, [id]: true }, points: st.points + def.points });
    saveProgress(get().tasks, get().points);
    get().pushToast(`Tugas selesai: ${def.title} (+${def.points} poin)`, 'success');
    const allDone = TASKS.every((t) => t.id === id || get().tasks[t.id]);
    if (allDone) {
      window.setTimeout(() => {
        get().pushToast('Semua tugas selesai — kamu Juara Mobilitas Sambung!', 'success');
      }, 700);
    }
  },

  resetProgress: () => {
    try {
      localStorage.removeItem(PROGRESS_KEY);
    } catch {
      /* storage unavailable */
    }
    set({ tasks: emptyTasks(), points: 0 });
    get().pushToast('Progres tugas direset — mulai lagi dari nol.', 'info');
  },

  pushToast: (text, kind = 'info') => {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
    window.setTimeout(() => {
      const cur = get();
      if (cur.toasts.some((t) => t.id === id)) {
        set({ toasts: cur.toasts.filter((t) => t.id !== id) });
      }
    }, 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
