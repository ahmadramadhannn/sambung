import type { InfraGrade, PersonaId, ProvinceScorecard, PersonaImpact } from './simulation';
import { TASKS } from './tasks';
import { DAILY_MISSIONS } from './missions';

export type Lang = 'id' | 'en';

export const DEFAULT_LANG: Lang = 'id';

export function isLang(value: unknown): value is Lang {
  return value === 'id' || value === 'en';
}

export function localeFor(lang: Lang): string {
  return lang === 'en' ? 'en-US' : 'id-ID';
}

export function syncDocumentLang(lang: Lang): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.title =
    lang === 'en'
      ? 'Sambung — City, Village & Hinterland Transit Simulation'
      : 'Sambung — Simulasi Transit Kota, Desa & Pedalaman';
}

export function formatRp(value: number, lang: Lang = 'id'): string {
  return `Rp${Math.round(value).toLocaleString(localeFor(lang))}`;
}

export function formatDur(seconds: number, lang: Lang = 'id'): string {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds < 60) {
    return `${Math.max(1, Math.round(seconds))} ${lang === 'en' ? 'sec' : 'dtk'}`;
  }
  return `${Math.round(seconds / 60)} ${lang === 'en' ? 'min' : 'mnt'}`;
}

export function formatEtaL(seconds: number, lang: Lang = 'id'): string {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds < 10) return lang === 'en' ? 'arriving soon' : 'sebentar lagi';
  if (seconds < 60) return `±${Math.round(seconds)} ${lang === 'en' ? 'sec' : 'dtk'}`;
  return `±${formatDur(seconds, lang)}`;
}

export function modeLabel(mode: string, lang: Lang): string {
  if (lang === 'en') {
    const map: Record<string, string> = {
      mrt: 'MRT',
      lrt: 'LRT',
      train: 'Commuter Rail',
      tram: 'Tram',
      bus: 'Bus',
      angkot: 'Minibus',
    };
    return map[mode] ?? mode;
  }
  const map: Record<string, string> = {
    mrt: 'MRT',
    lrt: 'LRT',
    train: 'Kereta',
    tram: 'Trem',
    bus: 'Bus',
    angkot: 'Angkot',
  };
  return map[mode] ?? mode;
}

export function rankLabel(points: number, lang: Lang): string {
  if (lang === 'en') {
    if (points >= 1200) return 'Mobility Architect';
    if (points >= 850) return 'Mobility Champion';
    if (points >= 550) return 'Province Explorer';
    if (points >= 300) return 'Reliable Commuter';
    if (points >= 120) return 'New Rider';
    return 'Sambung Resident';
  }
  if (points >= 1200) return 'Arsitek Mobilitas';
  if (points >= 850) return 'Juara Mobilitas';
  if (points >= 550) return 'Penjelajah Provinsi';
  if (points >= 300) return 'Komuter Andal';
  if (points >= 120) return 'Penumpang Baru';
  return 'Warga Sambung';
}

export function skyLabel(weather: 'clear' | 'rain', mDay: number, lang: Lang): string {
  if (weather === 'rain') return lang === 'en' ? 'Rain' : 'Hujan';
  if (mDay >= 17 * 60 + 30 && mDay < 19 * 60) return lang === 'en' ? 'Dusk' : 'Senja';
  if (mDay >= 19 * 60 || mDay < 5 * 60 + 30) return lang === 'en' ? 'Night' : 'Malam';
  return lang === 'en' ? 'Clear' : 'Cerah';
}

const SURFACE_EN: Record<string, string> = {
  Trotoar: 'Sidewalk',
  'Aspal Panas': 'Hot Asphalt',
  Aspal: 'Asphalt',
  Tanah: 'Dirt Path',
  Rumput: 'Grass',
  Peron: 'Platform',
  Stasiun: 'Station',
  Jembatan: 'Bridge',
  JPO: 'Overpass',
};

const COVER_EN: Record<string, string> = {
  Terbuka: 'Open Sky',
  'Teduh Pohon': 'Tree Shade',
  Kanopi: 'Canopy',
  'Atap Halte': 'Shelter',
  'Dalam Gedung': 'Indoors',
  'Dalam Armada': 'Onboard',
  Berawan: 'Overcast',
  'Hujan Langsung': 'Exposed Rain',
};

export function localizeSurface(label: string, lang: Lang): string {
  return lang === 'en' ? (SURFACE_EN[label] ?? label) : label;
}

export function localizeCover(label: string, lang: Lang): string {
  return lang === 'en' ? (COVER_EN[label] ?? label) : label;
}

export function localizeBoardStatus(statusText: string, lang: Lang): string {
  if (lang === 'id') return statusText;
  return statusText
    .replace(/Tutup (\d{2}:\d{2})/, 'Closed $1')
    .replace('Putus banjir', 'Flooded')
    .replace('Gangguan', 'Delayed')
    .replace('Macet', 'Congested')
    .replace('Tiba sekarang', 'Arriving')
    .replace('sebentar lagi', 'soon')
    .replace(/\bdtk\b/g, 'sec')
    .replace(/\bmnt\b/g, 'min');
}

export function localizeInfraTag(tag: string | undefined, lang: Lang): string | undefined {
  if (!tag || lang === 'id') return tag;
  const map: Record<string, string> = {
    Layang: 'Elevated',
    'Bawah Tanah': 'Subway',
    'Jalur Khusus': 'BRT Lane',
    Sebidang: 'At-grade',
  };
  return map[tag] ?? tag;
}

export function localizeStopArea(label: string, lang: Lang): string {
  if (lang === 'id') return label;
  return label
    .replace('Kota Selatan', 'South City')
    .replace('Kota Utara', 'North City')
    .replace('Provinsi Banten', 'Banten Province')
    .replace('Wilayah Desa', 'Rural Area')
    .replace('Kawasan Terpencil', 'Hinterland')
    .replace('Pedesaan', 'Countryside')
    .replace('Perbukitan', 'Highlands')
    .replace('Persawahan', 'Rice Fields')
    .replace('Danau & Rawa', 'Lake & Marsh');
}

export const TASK_EN: Record<string, { title: string; hint: string }> = {
  taman: { title: 'Evening stroll in South City Park', hint: 'Park inside the South Tram loop' },
  tram: { title: 'Complete a Tram ride (T1)', hint: 'Board T1 and alight at your destination stop' },
  mrt: { title: 'Complete an MRT ride (M1)', hint: 'Fast north–south rail spine' },
  ring: { title: 'Ride the MRT Ring Line (M2)', hint: 'Circle connecting Alun-Alun, Downtown, Menara Lestari & Kampus Utara' },
  bus: { title: 'Try a TransKota bus', hint: 'Arrive at your stop on B1 or B2' },
  lrt: { title: 'Try the LRT (L1)', hint: 'East–west line along Boulevard Persatuan' },
  train: { title: 'Ride the Commuter Rail (K1)', hint: 'Cross the river bridge and countryside by rail' },
  ticket: { title: 'Use a Ticket Machine & KMT', hint: 'Check schedules, top up, or buy a day pass' },
  gate: { title: 'Tap-In at a Station Gate', hint: 'Tap your Sambung Card at the turnstile before boarding rail/MRT/LRT' },
  alun: { title: 'Visit Alun-Alun Utara', hint: 'Fountain plaza in North City' },
  kampus: { title: 'Visit Kampus Utara', hint: 'West of Stasiun Persatuan' },
  sepeda: { title: 'Borrow a shared bike', hint: 'Green bike docks scattered across both cities' },
  kopi: { title: 'Grab coffee at a warung (Rp5,000)', hint: 'Stalls at Pasar Lama, Taman Kota, Alun-Alun, or villages' },
  gudang: { title: 'Check out Kawasan Gudang', hint: 'Northeast corner of North City' },
  moda3: { title: 'Try 3 different transit modes', hint: 'Complete rides on Tram, MRT, LRT, Rail, Bus, or Minibus' },
  angkot: { title: 'Ride a rural minibus (D1/D2/D3)', hint: 'Connects cities to villages (closes at 22:00 by default)' },
  desa: { title: 'Visit village life', hint: 'Stop by Desa Sukamaju, Cibodas, Cikaret, or Rawa Indah' },
  terpencil: { title: 'Reach the hinterland', hint: 'Explore Bukit Kabut, Situ Rawa Biru, Perkebunan Teh, or Hutan Lindung' },
  sawah: { title: 'Walk the rice-field paths', hint: 'Visit Sawah Utara or Sawah Barat' },
  'first-ride': { title: 'First trip', hint: 'Pick a destination at a stop and arrive safely' },
  transfer: { title: 'Transfer without getting lost', hint: 'Complete a journey with at least one transfer' },
  explorer: { title: 'Province explorer', hint: 'Discover 8 different city or village areas' },
  regular: { title: 'Regular commuter', hint: 'Complete 10 transit trips' },
};

export function taskText(id: string, lang: Lang): { title: string; hint: string } {
  const def = TASKS.find((t) => t.id === id);
  if (lang === 'en' && TASK_EN[id]) return TASK_EN[id];
  return { title: def?.title ?? id, hint: def?.hint ?? '' };
}

export const MISSION_EN: Record<string, { title: string; story: string; cargoLabel: string | null; recommendedHour?: string }> = {
  'clinic-cikaret': {
    title: 'Deliver Medicine to Cikaret Clinic',
    story: 'Desa Cikaret clinic ran out of fever medicine. Use the MRT & rural minibus network before time runs out.',
    cargoLabel: 'Clinic Medicine Box (3 kg)',
  },
  'rice-pasar-lama': {
    title: 'Deliver Rice Sacks to Pasar Lama',
    story: 'Fresh harvest from Sawah Barat must reach Pasar Lama. Heavy cargo cannot be carried by bike!',
    cargoLabel: 'Rice Sack 15 kg',
  },
  'campus-commute': {
    title: 'Campus Commute & Pick Up Sibling',
    story: 'Head from Kampus Utara to Taman Selatan right on time before evening rush.',
    cargoLabel: 'Backpack & Project Folder',
  },
  'situ-before-dusk': {
    title: 'Return Before Last Minibus (22:00)',
    story: 'Wrap up errands at Situ Rawa Biru and return to Harapan Timur — test the K1 backup when Cisambung floods.',
    cargoLabel: 'Lakeside Catch Crate',
    recommendedHour: 'Afternoon/evening before 22:00',
  },
  'gudang-shift': {
    title: 'Deliver Spare Parts to Kawasan Gudang',
    story: 'Technicians at Kawasan Gudang need parts from Stasiun Selatan. Take the city ring line.',
    cargoLabel: 'Spare Parts Crate 12 kg',
  },
  'bukit-kabut-supply': {
    title: 'Supply Run to Bukit Kabut Post',
    story: 'The Bukit Kabut lookout post needs supplies from Stasiun Utara. Feel the rural frequency challenge!',
    cargoLabel: 'Supply Pack 10 kg',
  },
};

export function missionText(id: string, lang: Lang): { title: string; story: string; cargoLabel: string | null; recommendedHour?: string } {
  const def = DAILY_MISSIONS.find((m) => m.id === id);
  if (lang === 'en' && MISSION_EN[id]) return MISSION_EN[id];
  return {
    title: def?.title ?? id,
    story: def?.story ?? '',
    cargoLabel: def?.cargoLabel ?? null,
    recommendedHour: def?.recommendedHour,
  };
}

export const PERSONA_EN: Record<PersonaId, { name: string; badge: string; tag: string; summary: string }> = {
  umum: {
    name: 'General Commuter',
    badge: 'General',
    tag: 'Standard · Bike & Sprint enabled',
    summary: 'Everyday all-round rider: brisk walking, sprinting, and shared bikes for first/last-mile trips.',
  },
  lansia: {
    name: 'Senior Citizen',
    badge: 'Senior',
    tag: 'Heat & Road Sensitive · 50% Fare',
    summary: 'Walks slower, tires easily in midday heat or uneven paths, needs shade and extra transfer time.',
  },
  'shift-malam': {
    name: 'Night-Shift Worker',
    badge: 'Night Shift',
    tag: 'Late Return · Stranding Risk',
    summary: 'Often commutes home after 20:00. Rural minibuses run to 22:00, and the night policy extends them to 23:30.',
  },
  pedagang: {
    name: 'Vendor & Logistics',
    badge: 'Vendor',
    tag: 'Carrying Goods · Heat Sensitive · +Rp15k',
    summary: 'Carries goods that cause faster heat fatigue and slower pace on unshaded roads, with sales bonus per mission.',
  },
};

export function personaText(id: PersonaId, lang: Lang, fallback: { name: string; badge: string; tag: string; summary: string }) {
  return lang === 'en' ? PERSONA_EN[id] : fallback;
}

export const INFRA_EN: Record<InfraGrade, { label: string; short: string; desc: string }> = {
  'at-grade': {
    label: 'At-Grade Street',
    short: 'At-Grade',
    desc: 'Shares street intersections; low cost but vulnerable to rush-hour gridlock.',
  },
  brt: {
    label: 'Dedicated BRT/Tram Lane',
    short: 'BRT Lane',
    desc: 'Separated red lane with signal priority — bypasses road traffic.',
  },
  elevated: {
    label: 'Elevated Viaduct',
    short: 'Elevated',
    desc: 'Runs above city streets and Persatuan junctions — fast and jam-free.',
  },
  underground: {
    label: 'Underground Subway',
    short: 'Subway',
    desc: 'Exclusive high-capacity weatherproof tunnel with higher daily cost.',
  },
};

export function infraText(grade: InfraGrade, lang: Lang, fallback: { label: string; short: string; desc: string }) {
  return lang === 'en' ? INFRA_EN[grade] : fallback;
}

export const GHOST_ASSUMPTIONS_EN = [
  'Car distance uses direct Manhattan grid distance from origin to destination, not loop rail length.',
  'Average car speed is 26 km/h (24 km/h when lanes are allocated to BRT, 14 km/h during rush-hour gridlock).',
  'Car cost: fuel + wear Rp3,150/km plus downtown parking Rp8,000 (or Rp3,000 outside downtown).',
  'Average emissions: private car 0.21 kg CO₂/km vs public transit 0.045 kg CO₂/km.',
];

export function localizeLineName(code: string, name: string, lang: Lang): string {
  if (lang === 'id') return name;
  const map: Record<string, string> = {
    M1: 'North–South MRT',
    M2: 'City Ring MRT',
    L1: 'East–West LRT',
    K1: 'Commuter Rail',
    B1: 'TransKota North',
    B2: 'TransKota South',
    T1: 'South Tram',
    D1: 'West Rural Minibus',
    D2: 'East Rural Minibus',
    D3: 'South Rural Minibus',
  };
  return map[code] ?? name;
}

export function localizeImpactStatus(status: PersonaImpact['status'], lang: Lang): string {
  if (lang === 'id') return status;
  if (status === 'Aman') return 'Safe';
  if (status === 'Terbebani') return 'Strained';
  return 'Stranded';
}

export function localizeImpactNote(imp: PersonaImpact, lang: Lang): string {
  if (lang === 'id') return imp.note;
  return imp.note
    .replace('perjalanan uji lolos:', 'benchmark trips passed:')
    .replace('perjalanan uji lolos · kendala:', 'benchmark trips passed · issues:')
    .replace('tunggu singkat & tarif 50% terjangkau tanpa berlari.', 'short waits & affordable 50% fare without sprinting.')
    .replace('angkot malam aktif s.d. 23:30 dan rute pulang tersambung.', 'night minibus active until 23:30 and return routes connected.')
    .replace('koridor lancar membawa dagangan dengan biaya lintas moda hemat.', 'smooth corridor for goods with low cross-mode fares.')
    .replace('Terpapar panas siang saat jalan menuju halte tanpa peneduh.', 'Exposed to midday heat walking to unshaded stops.')
    .replace(/angkot tutup malam/g, 'minibus closed at night')
    .replace(/rute terputus/g, 'route severed')
    .replace(/tarif terlalu mahal/g, 'fare too high')
    .replace(/waktu tempuh terlalu lama/g, 'travel time too long')
    .replace(/panas siang/g, 'midday heat')
    .replace(/akses terbatas/g, 'limited access');
}

export function localizeVerdict(card: ProvinceScorecard, lang: Lang): string {
  if (lang === 'id') return card.verdictSummary;
  if (card.gradeCappedByBudget) {
    const abs = Math.abs(Math.round(card.budget.balanceRp)).toLocaleString('en-US');
    const diff = `${card.budget.balanceRp < 0 ? '−' : '+'}Rp${abs}`;
    return `Service reached ${card.rawGrade}, but is capped at B due to a budget deficit (${diff}). Adjust infrastructure or policies to stay sustainable!`;
  }
  if (card.verdictSummary.includes('gangguan krisis')) {
    return 'The network is under crisis stress! Check the K1 backup rail, upgrade viaduct/BRT corridors, or monitor affected residents.';
  }
  if (card.carFreeGrade === 'A+' || card.carFreeGrade === 'A') {
    return 'Car-free living is now viable in service AND sustainable in the daily budget! Most resident trips arrive on time and affordably.';
  }
  if (card.carFreeGrade === 'B') {
    return 'Most main corridors run well, though vulnerable groups or specific links still exceed time or fare targets.';
  }
  return 'Some residents are still left behind by long rural waits, high transfer fares, or closed evening service.';
}

export function localizeBudgetLabel(label: string, lang: Lang): string {
  if (lang === 'id') return label;
  return label
    .replace(/^Operasional dasar (\d+) lin transit$/, 'Base operations ($1 transit lines)')
    .replace(/^Ekstra armada angkot \(\+(\d+) unit\/lin\)$/, 'Extra minibus fleet (+$1 units/line)')
    .replace('Shift malam angkot desa (22:00–23:30)', 'Night-shift rural minibuses (22:00–23:30)')
    .replace('Kompensasi Tarif Terintegrasi & diskon', 'Integrated fare cap & discount subsidy')
    .replace('Cicilan infrastruktur (BRT/Layang/Bawah Tanah)', 'Infrastructure upkeep (BRT/Viaduct/Subway)');
}

export const UI = {
  id: {
    startKicker: 'SIMULASI TRANSPORTASI UMUM · MODEL PROVINSI BANTEN · SKALA',
    startTagline: 'Kota, Desa & Pedalaman — Bisakah Hidup Tanpa Mobil?',
    startDesc:
      'Uji apakah kota dan pedesaan dapat terhubung layak tanpa mobil pribadi. Jelajahi Kota Utara, Kota Selatan, desa-desa, hingga pedalaman dengan MRT, LRT, kereta komuter, trem, bus, dan angkot — jalankan misi harian berbatas waktu, bandingkan biaya serta emisi melawan mobil pribadi, dan ubah kebijakan jaringan secara langsung.',
    statCities: 'kota & desa',
    statLines: 'lin transit',
    statMissions: 'misi harian',
    statTasks: 'tugas eksplorasi',
    ctrlWalk: 'Jalan / kayuh sepeda',
    ctrlLook: 'Lihat sekeliling',
    ctrlSprintJump: 'Lari & lompat',
    ctrlAction: 'Aksi · percepat tunggu · batalkan rencana',
    ctrlMenus: 'Misi · evaluasi · peta · bantuan · suara',
    startBtnLoading: 'Menyiapkan dunia…',
    startBtn: 'Mulai Perjalanan',
    startHint: 'Gunakan keyboard & mouse · kursor akan dikunci ke permainan',
    loadingTitle: 'Menyiapkan dunia…',
    loadingSub: 'Membangun kota, jalur transit, dan kendaraan.',
    errorTitle: 'Gagal memuat dunia',
    errorMsg: 'Dunia gagal dimuat. Periksa koneksi lalu coba lagi.',
    retry: 'Coba Lagi',

    wallet: 'Saldo',
    dayPassActive: 'Terusan Aktif',
    tapIn: 'Tap-In',
    fleet: 'Armada',
    bike: 'Sepeda',
    messyMode: 'Dunia Nyata',
    angkotClosed: 'Angkot tutup',
    alertFlood: 'Banjir Cisambung · D2 Putus',
    alertSignal: 'Gangguan Sinyal LRT L1',
    alertGridlock: 'Macet Jam Sibuk',

    missionLabel: 'Misi',
    missionLeft: 'Sisa',
    missionMin: 'mnt',
    missionLimit: 'batas',
    missionPickup: 'Ambil muatan di',
    missionDropoff: 'Antar ke',
    missionCancelTitle: 'Batalkan misi harian',
    cancel: 'Batal',
    destination: 'Tujuan',
    cancelJourneyTitle: 'Batalkan rencana perjalanan (X)',

    btnMap: 'Peta',
    btnMissions: 'Misi',
    btnScorecard: 'Evaluasi',
    btnHelp: 'Panduan',
    btnSound: 'Suara',
    btnMuted: 'Senyap',
    soundOnTitle: 'Nyalakan suara ambient & kendaraan (N)',
    soundOffTitle: 'Bisukan suara ambient & kendaraan (N)',
    langSwitchTitle: 'Ganti bahasa ke English',

    stopBoardHead: 'Papan Jadwal',
    wayfinderTag: 'Panduan Stasiun',
    tracks: 'Jalur',
    levelUpBadge: 'Naik ↑',
    levelDownBadge: 'Turun ↓',
    nextStepBadge: 'LANJUT',

    guideWait: (code: string, stop: string) => `Menunggu ${code} di ${stop}`,
    guideTapIn: (stop: string) => `Tap-In dulu di Gerbang Tiket ${stop}`,
    guideBoard: (transfer: boolean, code: string, stop: string) => `${transfer ? 'Pindah ke ' : 'Naik '}${code} di ${stop}`,
    guideDest: (dest: string) => `Tujuan ${dest}`,
    guideLeg: (idx: number, count: number) => ` · etape ${idx + 1}/${count}`,
    guideMissionTo: (stage: 'to-pickup' | 'to-dropoff', stop: string) =>
      stage === 'to-pickup' ? `Misi: Menuju ${stop}` : `Misi: Antar ke ${stop}`,
    guideIdle: 'Naik angkutan atau ambil Misi Harian (J)',
    guideMissionSubLeft: 'sisa',
    guideMissionSubMin: 'menit',
    guideIdleSub: 'Uji hidup tanpa mobil lewat misi harian & Evaluasi Provinsi (K)',

    ghostVsCar: 'VS MOBIL PRIBADI',
    ghostHowBtn: 'Cara Hitung',
    ghostHowTitle: 'Lihat cara perhitungan mobil vs transit',
    ghostTransit: 'Transit',
    ghostPass: 'Terusan',
    ghostCar: 'Mobil Langsung',
    ghostParking: 'parkir',
    ghostSave: 'Hemat',
    ghostMore: 'Lebih mahal',
    ghostPrevent: 'cegah',
    ghostFaster: 'lebih cepat',
    ghostSlower: 'lebih lama',
    ghostDelayPrefix: 'Keterlambatan hari ini:',
    ghostDelayMid: 'dibanding hari normal',

    lockHint: 'Klik untuk kunci kursor · atau seret layar untuk lihat sekitar',
    speedUp: 'percepat',
    arrived: 'Tiba',
    secShort: 'dtk',
    arrivedDest: (stop: string) => `Tiba di tujuan: ${stop}`,
    arrivedXfer: (stop: string, code: string) => `Tiba di ${stop} · Transit ke ${code}`,
    stoppedAt: (stop: string) => `Berhenti di ${stop}`,
    approaching: (stop: string) => `Segera tiba: ${stop}`,
    nextStop: (stop: string) => `Berikutnya: ${stop}`,
    legLabel: (idx: number, count: number) => ` · Etape ${idx + 1}/${count}`,
    doorsClosing: 'Pintu segera tertutup',
    stopsLeftLabel: (n: number) => (n === 1 ? '1 perhentian lagi' : `${n} perhentian lagi`),
    speedUnit: 'km/j',
    rideViewHint: 'V sudut pandang · Seret/mouse lihat sekitar',

    tasksTitle: 'Tugas Eksplorasi',
    pointsUnit: 'poin',
    tripsWord: 'perjalanan',
    hintAction: 'aksi',
    hintMissions: 'misi',
    hintScore: 'evaluasi',
    hintFirst: 'orang ke-1',
    hintThird: 'orang ke-3',
    hintMap: 'peta',
    hintHelp: 'bantuan',
    hintSoundOff: 'suara mati',
    hintSound: 'suara',

    close: 'Tutup',
    kioskEyebrow: 'Mesin Tiket & Kartu Sambung · Loket KMT',
    plannerEyebrow: 'Rencana perjalanan',
    kioskTitle: 'Tiket, Terusan Harian & Isi Saldo',
    plannerTitle: 'Mau ke mana?',
    departFrom: 'Berangkat dari',
    lineWord: 'lin',
    integratedActive: ' · Tarif Terintegrasi aktif (maks Rp10.000)',
    subsidyLabel: (badge: string) => ` · Subsidi ${badge} 50%`,
    kmtTitle: 'Kartu Multi Trip · Sambung',
    kmtDayPass: 'Tiket Terusan Harian AKTIF (semua perjalanan gratis hari ini)',
    kmtTappedIn: (st: string) => `Status: Sudah Tap-In (${st})`,
    kmtReady: 'Status: Siap Tap-In di Gerbang Tiket',
    buyDayPassBtn: (price: string) => `Tiket Terusan (${price})`,
    topUpBtn: '+ Isi Saldo Rp25.000',
    transferWord: 'transfer',
    directWord: 'langsung',
    noService: 'Tutup / terputus',
    vehicleEta: (eta: string) => `Armada ${eta}`,
    saveVsCar: (amount: string) => `Hemat ${amount} vs mobil`,
    moreVsCar: (amount: string) => `${amount} lebih mahal vs mobil`,
    sameAsCar: 'Sama dengan biaya mobil',
    tripDurationPrefix: 'Trip',
    plannerSearchPlaceholder: 'Cari stasiun atau tujuan…',
    plannerFilterAll: 'Semua',
    plannerFilterDirect: 'Langsung',
    plannerFilterMission: 'Misi',
    plannerMissionBadge: 'MISI',
    plannerNoMatches: 'Tidak ada tujuan yang cocok dengan pencarian.',
    journeyFooterRail: 'Jangan lupa Tap-In Kartu Sambung di turnstile gerbang stasiun sebelum naik Kereta, MRT, atau LRT.',
    journeyFooterBus: 'Tarif dibayar saat naik. Gunakan Evaluasi (K) untuk mengaktifkan tarif terintegrasi atau angkot malam.',

    missionsEyebrow: 'KEHIDUPAN SEHARI-HARI TANPA MOBIL',
    missionsTitle: 'Misi Harian Warga',
    missionsStats: (done: number, fail: number, clock: string) => `Selesai: ${done} · Gagal tepat waktu: ${fail} · Jam ${clock}`,
    test0630: 'Pagi 06:30',
    test0630Title: 'Lewati waktu ke pagi 06:30',
    test1845: 'Uji 18:45',
    test1845Title: 'Uji jam sibuk sore (18:45)',
    personaLabel: 'Profil Warga:',
    limitLabel: (min: number) => `Batas ${min} mnt`,
    heavyTag: 'Muatan berat (wajib transit)',
    cancelMissionBtn: 'Batalkan Misi Ini',
    takeMissionBtn: (pts: number) => `Ambil Misi (+${pts} poin)`,

    scoreEyebrow: 'EKSPERIMEN "BAGAIMANA JIKA?" · SKOR & APBD PROVINSI',
    scoreTitle: 'Evaluasi & Kebijakan Jaringan',
    scoreSub: 'Nilai dihitung dari keberhasilan 12 perjalanan warga lintas profil dan keseimbangan anggaran APBD harian.',
    scoreBannerTitle: 'Kelayakan Hidup Tanpa Mobil Pribadi',
    dailyBudget: 'APBD Harian:',
    playingProfile: (name: string) => `Profil Bermain (${name}):`,
    metricPassRate: 'Keberhasilan Uji Warga',
    metricPassSub: (p: number, t: number) => `${p}/${t} perjalanan tepat waktu & biaya`,
    metricReach: 'Jangkauan < 30 Mnt',
    metricReachSub: 'bobot populasi 4 simpul utama',
    metricWait: 'Tunggu Kota / Desa',
    metricWaitCrowded: (list: string) => `Padat: ${list}`,
    metricWaitNight: 'Desa aktif s.d. 23:30',
    metricWaitClose: 'Desa tutup pkl 22:00',
    metricFarebox: 'Pemulihan Tarif APBD',
    metricFareboxSub: (rev: string, cost: string) => `Tiket ${rev} / Biaya ${cost}`,
    shadeTitle: 'Peneduh & Kenyamanan Trotoar Menuju Halte',
    shadeSummary: (avg: number, exp: number, tot: number, temp: number, surf: string, cov: string) =>
      `Rata-rata teduh akses halte ${avg}% · ${exp}/${tot} halte minim peneduh · Saat ini ${temp}°C (${surf}, ${cov})`,
    budgetHead: 'Anggaran Publik Harian (APBD Mobilitas)',
    budgetSub: (tot: string, sub: string, fare: string, cost: string) =>
      `Dana Masuk ${tot} (Subsidi ${sub} + Tiket ${fare}) vs Biaya ${cost}`,
    impactHeading: 'Siapa yang Tertinggal? · Hasil Uji Nyata Kelompok Warga',
    infraHeading: 'Tipe Infrastruktur Koridor (Terlihat di 3D · Pengaruh Kecepatan, Macet & APBD)',
    costWord: 'Biaya',
    perDay: '/hari',
    policyHeading: 'Ubah Kebijakan Operasi & Tarif',
    fleetTitle: 'Armada Angkot Pedesaan (D1–D3)',
    fleetDesc: 'Tambah unit dari 3 → 5 angkot per lin untuk memangkas tunggu & kepadatan (+Rp28,5jt/tingkat).',
    unitWord: 'unit',
    nightTitle: 'Perpanjang Angkot Desa s.d. 23:30 (+Rp40,5jt/hari)',
    nightDesc: 'Mencegah warga & pekerja shift malam terdampar setelah pkl 22:00.',
    nightOn: 'Aktif (23:30)',
    nightOff: 'Tutup 22:00',
    fareTitle: 'Tarif Terintegrasi & Batas Rp10.000 (+Rp42jt kompensasi)',
    fareDesc: 'Diskon 50% etape transfer agar perjalanan kota–desa tetap terjangkau warga.',
    fareOn: 'Aktif',
    fareOff: 'Tarif Normal',
    brtTitle: 'Jalur Khusus Semua Bus/Trem (+Rp40,5jt/hari)',
    brtDesc: 'Mengaktifkan lajur merah khusus pada B1, B2, dan T1 sekaligus (+22% kecepatan & bebas macet).',
    brtOn: 'Aktif (BRT)',
    brtOff: 'Nonaktif',
    weatherTitle: (clock: string) => `Cuaca & Simulasi Jam (Kini ${clock})`,
    weatherDesc: 'Uji panas terik siang (12:30), hujan 3D, lompat ke pagi (06:30), atau 18:45 menjelang batas angkot desa.',
    test1230: 'Uji 12:30',
    rain3d: 'Hujan 3D',
    clearSky: 'Cerah',
    disruptHeading: 'Uji Gangguan & Mode Dunia Nyata (Messy Mode)',
    badDayTitle: 'Preset Cepat: Hari Buruk & Gangguan Acak Selama Bermain',
    badDayDesc:
      'Aktifkan semua krisis sekaligus untuk uji ketahanan, atau nyalakan Mode Acak agar banjir, sinyal, kepadatan & macet muncul tak terduga saat bermain.',
    badDayReset: 'Reset Hari Buruk',
    badDayGo: 'Hari Buruk!',
    messyOn: 'Mode Acak: ON',
    messyOff: 'Mode Acak: OFF',
    floodTitle: 'Banjir Sungai Cisambung (Putus Angkot D2)',
    floodDesc: 'Menangguhkan rute timur D2 sehingga warga timur wajib memutar lewat Kereta K1.',
    floodOn: 'Banjir Aktif',
    floodOff: 'Normal',
    signalTitle: 'Gangguan Sinyal LRT L1',
    signalDesc: 'Memperlambat LRT L1 secara langsung di peta & 3D (terowongan bawah tanah lebih kebal gangguan).',
    signalOn: 'Gangguan L1',
    signalOff: 'Normal',
    jamTitle: 'Macet Total Jam Sibuk Jalan Raya',
    jamDesc: 'Memperlambat mobil pribadi (14 km/jam) dan lin sebidang — lin BRT, Layang, dan Bawah Tanah tetap lancar.',
    jamOn: 'Macet Total',
    jamOff: 'Lancar',

    mapTitle: 'Peta Jaringan',
    mapSub: (area: string, count: number) => `Model Provinsi Banten · Skala ${area} km² · ${count} lin transit`,
    mapTip: 'Klik stasiun pada peta untuk membuat rute dari halte terdekat.',

    helpTitle: 'Panduan & Kontrol',
    helpSub: 'Sambung — Kota, Desa & Pedalaman',
    helpTabGuide: 'Panduan Transit',
    helpTabControls: 'Kontrol & Lin',
    guideEyebrow: 'PANDUAN PEMULA · TRANSIT & HUB STASIUN',
    guideTitle: 'Cara Menjelajah Tanpa Mobil',
    guideIntro:
      'Sambung punya 3 hub besar yang menghubungkan beberapa lin sekaligus. Ikuti 4 langkah singkat ini dan perhatikan tanda di lantai serta papan nama stasiun.',
    guideStep1Title: 'Cek peta & temukan halte',
    guideStep1Body:
      'Tekan M untuk membuka peta jaringan. Halte & stasiun ditandai titik warna lin, tiang cahaya, dan lingkaran berwarna di lantai. Dekati lalu tekan E untuk memilih tujuan atau melihat jadwal.',
    guideStep2Title: 'Masuk stasiun, beli tiket, Tap-In',
    guideStep2Body:
      'Di stasiun kereta, MRT, atau LRT, cari Mesin Tiket untuk membeli Tiket Terusan Harian (Rp18.000) atau isi saldo. Lalu Tap-In di Gerbang Tiket dengan E — lampu hijau berarti siap masuk. Palang tetap terkunci bila belum Tap-In, dan Tap-Out otomatis saat keluar.',
    guideStep3Title: 'Pergi ke peron & naik',
    guideStep3Body:
      'Ikuti papan nama kode lin & nomor peron, atau strip kuning di lantai. Berdiri di lingkaran peron berwarna lalu tekan E saat kendaraan tiba. Tekan T untuk mempercepat waktu tunggu ×5, X untuk batal, dan pantau perhentian berikutnya di HUD.',
    guideStep4Title: 'Pindah lin lewat hub',
    guideStep4Body:
      'Saat transit, turun di stasiun transfer dan ikuti papan Transfer. Gunakan tangga, eskalator, lift, skybridge, atau galeri transfer sesuai petunjuk. Tap-In lagi hanya jika sudah keluar dari kawasan berbayar.',
    guideHubsTitle: '3 Hub Besar',
    guideHubUtaraTag: '2 LEVEL · 4 PERON',
    guideHubUtaraName: 'Stasiun Utara',
    guideHubUtaraDesc:
      'K1 Komuter di lantai dasar dan M1 MRT di layang. Peron pulau M1 baru ada di sisi barat; ikuti jalur kuning dan gapura untuk pindah ke K1.',
    guideHubSelatanTag: '5 PERON · 1 WALKING HALL',
    guideHubSelatanName: 'Stasiun Selatan',
    guideHubSelatanDesc:
      'Hall layang menghubungkan M1 (peron selatan & utara), M2 Lingkar (2 peron), dan T1 Tram. Pakai eskalator ujung, lift ke peron M2, dan galeri transfer ke M1.',
    guideHubPersatuanTag: '3 LEVEL · INTERCHANGE',
    guideHubPersatuanName: 'Persatuan',
    guideHubPersatuanDesc:
      'M1 MRT di layang, L1 LRT di atas, dan paviliun gerbang/toko di lantai dasar. Lift kaca menghubungkan semua level; dua eskalator melewati dek konsol & mezzanine.',
    guideLegendTitle: 'Arti Penanda',
    guideLegendStop: 'Lingkaran & tiang warna = titik naik/turun',
    guideLegendPath: 'Strip kuning = jalur jalan kaki / transfer',
    guideLegendGate: 'Lampu gerbang hijau = Tap-In berhasil (merah = terkunci)',
    guideLegendSign: 'Papan nama = kode lin + nomor peron',
    guideLegendLift: 'Lift & eskalator = naik-turun level hub',
    guideRideTitle: 'Cara Naik di Tiap Halte & Stasiun',
    guideRideSub:
      'Pilih jenis tempat untuk melihat langkahnya. Bedanya: stasiun rel (M1/M2/L1/K1) wajib Tap-In, sedangkan trem, bus, dan angkot bayar saat naik.',
    guideRideRailLabel: 'Stasiun Kereta / MRT / LRT',
    guideRideRailTag: 'WAJIB TAP-IN',
    guideRideRailIntro: 'Untuk lin M1, M2, L1, dan K1. Palang gerbang terkunci sampai kamu Tap-In.',
    guideRideRailStep1:
      'Masuk gedung stasiun lalu dekati Mesin Tiket (E): pilih tujuan, isi saldo Kartu Sambung, atau beli Tiket Terusan Harian Rp18.000.',
    guideRideRailStep2:
      'Tap-In di Gerbang Masuk bergaris hijau dengan E. Lampu hijau & palang terbuka berarti siap masuk; gerbang keluar dipakai untuk Tap-Out.',
    guideRideRailStep3:
      'Ikuti papan kode lin/nomor peron atau strip kuning. Berdiri di lingkaran peron berwarna, tekan E saat kendaraan tiba, lalu E lagi saat tiba di tujuan untuk turun.',
    guideRideRailTip:
      'Tap-Out otomatis saat keluar kawasan stasiun. Sudah keluar area berbayar dan mau lanjut naik rel? Tap-In lagi di gerbang masuk.',
    guideRideHubLabel: 'Stasiun Transit / Hub',
    guideRideHubTag: 'PINDAH LIN',
    guideRideHubIntro:
      'Stasiun Utara, Stasiun Selatan, dan Persatuan menyatukan beberapa lin di beberapa level. Saat transit, jangan keluar gerbang.',
    guideRideHubStep1:
      'Turun di stasiun transfer yang disebut di HUD/notifikasi. Layar akan menunjukkan lin dan platform tujuan berikutnya.',
    guideRideHubStep2:
      'Ikuti petunjuk “Jalan ke platform [kode]”, strip kuning, gapura, atau papan Transfer. Pakai lift/eskalator: Selatan lewat walking hall, Utara lewat gapura barat, Persatuan lewat lift kaca & eskalator.',
    guideRideHubStep3:
      'Di peron tujuan, berdiri di lingkaran lin lalu tekan E saat kendaraan tiba. Tap-In lagi hanya bila kamu sudah keluar dari area berbayar.',
    guideRideHubTip:
      'Lupa arah? Tekan H untuk membuka Panduan, lalu lihat bagian “3 Hub Besar” di sebelah kanan.',
    guideRideTramLabel: 'Halte Trem T1',
    guideRideTramTag: 'TANPA TAP-IN',
    guideRideTramIntro:
      'Trem T1 melingkari Kota Selatan dan tersambung ke Stasiun Selatan lewat walking hall. Halte ditandai lingkaran & tiang merah di lantai.',
    guideRideTramStep1:
      'Dekati lingkaran halte merah T1 lalu tekan E untuk memilih tujuan bila belum punya rencana perjalanan.',
    guideRideTramStep2:
      'Tunggu di halte; tekan T untuk mempercepat waktu ×5 dan X untuk batal. Saat trem berhenti, tekan E untuk naik — tarif dipotong saat naik tanpa Tap-In.',
    guideRideTramStep3:
      'Tekan E lagi saat trem berhenti di tujuan untuk turun. Di Stasiun Selatan kamu bisa lanjut ke M1/M2 lewat walking hall tanpa keluar stasiun.',
    guideRideTramTip:
      'Tiket Terusan Harian membuat trem gratis. Kebijakan Jalur Khusus di Evaluasi (K) mempercepat T1, B1, dan B2 (+22%).',
    guideRideBusLabel: 'Halte Bus B1 / B2',
    guideRideBusTag: 'TANPA TAP-IN',
    guideRideBusIntro:
      'TransKota B1 (Lingkar Utara) dan B2 (Lingkar Selatan) berhenti di halte oranye — tidak ada gerbang atau Tap-In.',
    guideRideBusStep1:
      'Dekati lingkaran halte oranye lalu tekan E untuk memilih tujuan dan melihat estimasi kedatangan bus.',
    guideRideBusStep2:
      'Tunggu di halte (T ×5, X batal). Saat bus berhenti, tekan E untuk naik; tarif dibayar saat naik dan gratis dengan Tiket Terusan Harian.',
    guideRideBusStep3:
      'Pantau perhentian berikutnya di HUD lalu tekan E saat tiba di tujuan. Di Stasiun Utara (B1) dan Stasiun Selatan (B2) kamu bisa transfer ke MRT/K1/T1.',
    guideRideBusTip:
      'Tarif Terintegrasi di Evaluasi (K) membatasi total biaya perjalanan maksimal Rp10.000 per hari.',
    guideRideAngkotLabel: 'Pangkalan Angkot D1–D3',
    guideRideAngkotTag: 'TANPA TAP-IN · 22:00',
    guideRideAngkotIntro:
      'Angkot desa D1–D3 melayani rute pedesaan dengan armada jarang, tanpa gerbang stasiun dan tanpa Tap-In.',
    guideRideAngkotStep1:
      'Pilih tujuan dengan E di lingkaran halte desa. Setelah rute dipilih, lihat jadwal dan estimasi armada di HUD.',
    guideRideAngkotStep2:
      'Tunggu di lingkaran; tekan T untuk mempercepat waktu ×5 atau X untuk batal. Saat angkot berhenti, tekan E untuk naik dan bayar saat naik.',
    guideRideAngkotStep3:
      'Semua angkot tutup pukul 22:00 kecuali kebijakan Perpanjang Angkot Desa (s.d. 23:30) aktif. Saat Banjir Cisambung, D2 bisa putus — cari rute alternatif.',
    guideRideAngkotTip:
      'Tiket Terusan Harian tetap menggratiskan angkot; cek kebijakan angkot malam dan banjir di Evaluasi (K).',
    guideKeysTitle: 'Tombol Cepat',
    guideStartBtn: 'Mulai Jelajah',
    guideReopenHint: 'Buka lagi kapan saja lewat tombol Panduan atau tekan H.',
    helpControls: 'Kontrol',
    helpCtrlWalk: 'Jalan kaki / mengayuh sepeda',
    helpCtrlSprint: 'Berlari (nonaktif saat membawa muatan berat)',
    helpCtrlJump: 'Melompat',
    helpCtrlLook: 'Memutar kamera / melihat sekitar',
    helpCtrlZoom: 'Zoom kamera orang ke-3',
    helpCtrlE: 'Naik / turun transit, pinjam sepeda, beli kopi (Rp5.000)',
    helpCtrlT: 'Percepat waktu tunggu di halte (×5)',
    helpCtrlX: 'Batalkan rencana perjalanan atau menunggu',
    helpCtrlJK: 'Misi Harian / Evaluasi & Kebijakan Provinsi',
    helpCtrlVM: 'Ganti kamera / Peta jaringan lengkap',
    helpCtrlHN: 'Panduan & bantuan / Bisukan suara ambient',
    helpCtrlEsc: 'Tutup jendela / lepas kunci kursor',
    helpTransitTitle: 'Naik Transportasi & Ekonomi',
    helpStep1: 'Dekati halte, Mesin Tiket, atau Gerbang Tiket stasiun sesuai lingkaran berwarna di lantai.',
    helpStep2:
      'Untuk Kereta (K1), MRT (M1/M2), dan LRT (L1), masuk lewat gedung stasiun → ruang tunggu → Mesin Tiket (Tiket Terusan Harian Rp18.000 atau isi saldo) → Tap-In di Gerbang Tiket (E). Palang gerbang benar-benar terkunci bila belum Tap-In, dan Tap-Out otomatis saat keluar.',
    helpStep3: 'Angkot desa (D1–D3) berfrekuensi jarang dan berhenti beroperasi pkl 22:00 kecuali diubah di menu Evaluasi (K).',
    helpStep4: 'Kerjakan Misi Harian (J) untuk penghasilan tambahan dan lihat perbandingan biaya vs mobil pribadi.',
    helpBikeTitle: 'Sepeda Bersama',
    helpBikePrefix: 'Di dock hijau (',
    helpBikeMid: ') tekan',
    helpBikeSuffix: 'untuk meminjam sepeda. Cocok untuk jarak awal/akhir (lebih lambat dari bus/trem, dan tidak bisa dipakai saat membawa muatan berat).',
    helpLinesTitle: 'Lin Transit',
    helpLoop: ' · lingkar',
    helpFooter: 'Progres, saldo, kebijakan, dan posisi terakhir tersimpan otomatis di peramban ini.',
    helpReset: 'Reset progres',
  },
  en: {
    startKicker: 'PUBLIC TRANSIT SIMULATION · BANTEN PROVINCE MODEL · SCALE',
    startTagline: 'City, Village & Hinterland — Can You Live Car-Free?',
    startDesc:
      'Test whether cities and rural villages can stay connected without a private car. Explore North City, South City, villages, and the hinterland via MRT, LRT, commuter rail, tram, bus, and minibus — take timed daily missions, compare costs and emissions against driving, and reshape network policies live.',
    statCities: 'cities & villages',
    statLines: 'transit lines',
    statMissions: 'daily missions',
    statTasks: 'explorer tasks',
    ctrlWalk: 'Walk / pedal bike',
    ctrlLook: 'Look around',
    ctrlSprintJump: 'Sprint & jump',
    ctrlAction: 'Action · fast-forward wait · cancel route',
    ctrlMenus: 'Missions · scorecard · map · help · audio',
    startBtnLoading: 'Preparing world…',
    startBtn: 'Start Journey',
    startHint: 'Keyboard & mouse · cursor locks into the simulation',
    loadingTitle: 'Preparing world…',
    loadingSub: 'Building cities, transit corridors, and vehicles.',
    errorTitle: 'Failed to load world',
    errorMsg: 'The world failed to load. Check your connection and try again.',
    retry: 'Try Again',

    wallet: 'Balance',
    dayPassActive: 'Day Pass',
    tapIn: 'Tap-In',
    fleet: 'Riding',
    bike: 'Bike',
    messyMode: 'Real World',
    angkotClosed: 'Minibus closed',
    alertFlood: 'Cisambung Flood · D2 Cut',
    alertSignal: 'LRT L1 Signal Fault',
    alertGridlock: 'Rush-Hour Gridlock',

    missionLabel: 'Mission',
    missionLeft: 'Left',
    missionMin: 'min',
    missionLimit: 'due',
    missionPickup: 'Pick up cargo at',
    missionDropoff: 'Deliver to',
    missionCancelTitle: 'Cancel daily mission',
    cancel: 'Cancel',
    destination: 'Destination',
    cancelJourneyTitle: 'Cancel journey plan (X)',

    btnMap: 'Map',
    btnMissions: 'Missions',
    btnScorecard: 'Scorecard',
    btnHelp: 'Guide',
    btnSound: 'Audio',
    btnMuted: 'Muted',
    soundOnTitle: 'Unmute ambient & vehicle audio (N)',
    soundOffTitle: 'Mute ambient & vehicle audio (N)',
    langSwitchTitle: 'Switch language to Bahasa Indonesia',

    stopBoardHead: 'Live Board',
    wayfinderTag: 'Station Wayfinding',
    tracks: 'Tracks',
    levelUpBadge: 'Up ↑',
    levelDownBadge: 'Down ↓',
    nextStepBadge: 'NEXT',

    guideWait: (code: string, stop: string) => `Waiting for ${code} at ${stop}`,
    guideTapIn: (stop: string) => `Tap-In first at ${stop} Ticket Gate`,
    guideBoard: (transfer: boolean, code: string, stop: string) => `${transfer ? 'Transfer to ' : 'Board '}${code} at ${stop}`,
    guideDest: (dest: string) => `To ${dest}`,
    guideLeg: (idx: number, count: number) => ` · leg ${idx + 1}/${count}`,
    guideMissionTo: (stage: 'to-pickup' | 'to-dropoff', stop: string) =>
      stage === 'to-pickup' ? `Mission: Go to ${stop}` : `Mission: Deliver to ${stop}`,
    guideIdle: 'Board transit or pick a Daily Mission (J)',
    guideMissionSubLeft: 'left',
    guideMissionSubMin: 'min',
    guideIdleSub: 'Test car-free living via daily missions & Scorecard (K)',

    ghostVsCar: 'VS PRIVATE CAR',
    ghostHowBtn: 'Assumptions',
    ghostHowTitle: 'View car vs transit calculation model',
    ghostTransit: 'Transit',
    ghostPass: 'Day Pass',
    ghostCar: 'Direct Car',
    ghostParking: 'parking',
    ghostSave: 'Saved',
    ghostMore: 'Extra cost',
    ghostPrevent: 'avoided',
    ghostFaster: 'faster',
    ghostSlower: 'slower',
    ghostDelayPrefix: "Today's delay:",
    ghostDelayMid: 'vs normal day',

    lockHint: 'Click to lock cursor · or drag screen to look around',
    speedUp: 'speed up',
    arrived: 'Here',
    secShort: 'sec',
    arrivedDest: (stop: string) => `Arrived at destination: ${stop}`,
    arrivedXfer: (stop: string, code: string) => `At ${stop} · Transfer to ${code}`,
    stoppedAt: (stop: string) => `Stopped at ${stop}`,
    approaching: (stop: string) => `Approaching: ${stop}`,
    nextStop: (stop: string) => `Next: ${stop}`,
    legLabel: (idx: number, count: number) => ` · Leg ${idx + 1}/${count}`,
    doorsClosing: 'Doors closing',
    stopsLeftLabel: (n: number) => (n === 1 ? '1 stop left' : `${n} stops left`),
    speedUnit: 'km/h',
    rideViewHint: 'V view · Drag or move mouse to look around',

    tasksTitle: 'Explorer Tasks',
    pointsUnit: 'pts',
    tripsWord: 'trips',
    hintAction: 'action',
    hintMissions: 'missions',
    hintScore: 'scorecard',
    hintFirst: '1st person',
    hintThird: '3rd person',
    hintMap: 'map',
    hintHelp: 'help',
    hintSoundOff: 'muted',
    hintSound: 'audio',

    close: 'Close',
    kioskEyebrow: 'Ticket Machine & Sambung Card · KMT Kiosk',
    plannerEyebrow: 'Journey Planner',
    kioskTitle: 'Tickets, Day Pass & Top-Up',
    plannerTitle: 'Where to?',
    departFrom: 'Departing from',
    lineWord: 'line',
    integratedActive: ' · Integrated Fare active (Rp10,000 cap)',
    subsidyLabel: (badge: string) => ` · ${badge} 50% subsidy`,
    kmtTitle: 'Multi-Trip Card · Sambung',
    kmtDayPass: 'Daily Pass ACTIVE (all transit rides free today)',
    kmtTappedIn: (st: string) => `Status: Tapped-In (${st})`,
    kmtReady: 'Status: Ready to Tap-In at Ticket Gate',
    buyDayPassBtn: (price: string) => `Day Pass (${price})`,
    topUpBtn: '+ Top Up Rp25,000',
    transferWord: 'transfer',
    directWord: 'direct',
    noService: 'Closed / severed',
    vehicleEta: (eta: string) => `Next vehicle ${eta}`,
    saveVsCar: (amount: string) => `Save ${amount} vs car`,
    moreVsCar: (amount: string) => `${amount} more than car`,
    sameAsCar: 'Same as driving',
    tripDurationPrefix: 'Trip',
    plannerSearchPlaceholder: 'Search stops or destinations…',
    plannerFilterAll: 'All',
    plannerFilterDirect: 'Direct',
    plannerFilterMission: 'Mission',
    plannerMissionBadge: 'MISSION',
    plannerNoMatches: 'No destinations match your filter.',
    journeyFooterRail: 'Remember to Tap-In your Sambung Card at the station turnstile before boarding Rail, MRT, or LRT.',
    journeyFooterBus: 'Fares are paid when boarding. Open Scorecard (K) to enable integrated fares or night minibuses.',

    missionsEyebrow: 'EVERYDAY LIFE WITHOUT A CAR',
    missionsTitle: 'Daily Citizen Missions',
    missionsStats: (done: number, fail: number, clock: string) => `Done: ${done} · Missed: ${fail} · Time ${clock}`,
    test0630: 'Morning 06:30',
    test0630Title: 'Skip time ahead to 06:30 morning',
    test1845: 'Test 18:45',
    test1845Title: 'Jump to evening rush (18:45)',
    personaLabel: 'Resident Profile:',
    limitLabel: (min: number) => `Limit ${min} min`,
    heavyTag: 'Heavy cargo (transit only)',
    cancelMissionBtn: 'Cancel This Mission',
    takeMissionBtn: (pts: number) => `Accept Mission (+${pts} pts)`,

    scoreEyebrow: '"WHAT IF?" EXPERIMENT · SCORE & PROVINCE BUDGET',
    scoreTitle: 'Scorecard & Network Policies',
    scoreSub: 'Graded from 12 real benchmark trips across resident profiles and daily transit budget balance.',
    scoreBannerTitle: 'Car-Free Living Viability',
    dailyBudget: 'Daily Budget:',
    playingProfile: (name: string) => `Active Profile (${name}):`,
    metricPassRate: 'Benchmark Pass Rate',
    metricPassSub: (p: number, t: number) => `${p}/${t} trips on time & within fare cap`,
    metricReach: '< 30 Min Reach',
    metricReachSub: 'weighted across 4 major hubs',
    metricWait: 'City / Rural Wait',
    metricWaitCrowded: (list: string) => `Crowded: ${list}`,
    metricWaitNight: 'Rural active till 23:30',
    metricWaitClose: 'Rural closes 22:00',
    metricFarebox: 'Farebox Recovery',
    metricFareboxSub: (rev: string, cost: string) => `Fares ${rev} / Cost ${cost}`,
    shadeTitle: 'Sidewalk Shade & Access Comfort',
    shadeSummary: (avg: number, exp: number, tot: number, temp: number, surf: string, cov: string) =>
      `Avg stop-access shade ${avg}% · ${exp}/${tot} low-shade stops · Now ${temp}°C (${surf}, ${cov})`,
    budgetHead: 'Daily Public Transit Budget',
    budgetSub: (tot: string, sub: string, fare: string, cost: string) =>
      `Revenue ${tot} (Subsidy ${sub} + Fares ${fare}) vs Cost ${cost}`,
    impactHeading: 'Who Gets Left Behind? · Real Benchmark Results',
    infraHeading: 'Corridor Infrastructure (Visible in 3D · Speed, Traffic & Budget)',
    costWord: 'Cost',
    perDay: '/day',
    policyHeading: 'Operations & Fare Policies',
    fleetTitle: 'Rural Minibus Fleet (D1–D3)',
    fleetDesc: 'Increase fleet from 3 → 5 minibuses per line to cut waits & crowding (+Rp28.5M/tier).',
    unitWord: 'units',
    nightTitle: 'Extend Rural Service to 23:30 (+Rp40.5M/day)',
    nightDesc: 'Prevents residents & night-shift workers from being stranded after 22:00.',
    nightOn: 'Active (23:30)',
    nightOff: 'Closes 22:00',
    fareTitle: 'Integrated Fare & Rp10,000 Cap (+Rp42M subsidy)',
    fareDesc: '50% transfer discount so city–village trips stay affordable.',
    fareOn: 'Active',
    fareOff: 'Normal Fare',
    brtTitle: 'Dedicated Bus/Tram Lanes (+Rp40.5M/day)',
    brtDesc: 'Activates red priority lanes on B1, B2, and T1 together (+22% speed & jam bypass).',
    brtOn: 'Active (BRT)',
    brtOff: 'Off',
    weatherTitle: (clock: string) => `Weather & Time Jump (Now ${clock})`,
    weatherDesc: 'Test midday heat (12:30), 3D rain, skip to morning (06:30), or jump to 18:45 before the rural minibus cutoff.',
    test1230: 'Test 12:30',
    rain3d: '3D Rain',
    clearSky: 'Clear',
    disruptHeading: 'Disruption Stress Tests & Real-World Mode',
    badDayTitle: 'Quick Preset: Bad Day & Random Disruptions',
    badDayDesc:
      'Trigger every crisis at once to test resilience, or enable Real-World Mode for unexpected floods, faults, crowding & gridlock.',
    badDayReset: 'Reset Bad Day',
    badDayGo: 'Bad Day!',
    messyOn: 'Random Mode: ON',
    messyOff: 'Random Mode: OFF',
    floodTitle: 'Cisambung River Flood (Cuts D2)',
    floodDesc: 'Suspends east D2 minibus so residents must reroute via Commuter Rail K1.',
    floodOn: 'Flood Active',
    floodOff: 'Normal',
    signalTitle: 'LRT L1 Signal Fault',
    signalDesc: 'Slows LRT L1 live on map & in 3D (underground tunnels are more resilient).',
    signalOn: 'L1 Fault',
    signalOff: 'Normal',
    jamTitle: 'Rush-Hour Street Gridlock',
    jamDesc: 'Slows private cars (14 km/h) and at-grade lines — BRT, Viaduct, and Subway stay smooth.',
    jamOn: 'Gridlocked',
    jamOff: 'Clear',

    mapTitle: 'Network Map',
    mapSub: (area: string, count: number) => `Banten Province Model · Scale ${area} km² · ${count} transit lines`,
    mapTip: 'Click any station on the map to route from your nearest stop.',

    helpTitle: 'Guide & Controls',
    helpSub: 'Sambung — City, Village & Hinterland',
    helpTabGuide: 'Transit Guide',
    helpTabControls: 'Controls & Lines',
    guideEyebrow: 'BEGINNER GUIDE · TRANSIT & STATION HUBS',
    guideTitle: 'How to Get Around Without a Car',
    guideIntro:
      'Sambung has 3 major hubs linking several lines at once. Follow these 4 quick steps and watch the floor markings and station signs.',
    guideStep1Title: 'Check the map & find a stop',
    guideStep1Body:
      'Press M for the network map. Stops & stations are marked by line-colored dots, light pillars, and colored floor rings. Approach one and press E to choose a destination or view the schedule.',
    guideStep2Title: 'Enter the station, buy a ticket, Tap-In',
    guideStep2Body:
      'In Rail, MRT, or LRT stations, find a Ticket Machine to buy a Daily Pass (Rp18,000) or top up. Then Tap-In at a Ticket Gate with E — a green light means you can enter. Barriers stay locked until you Tap-In, and Tap-Out is automatic on exit.',
    guideStep3Title: 'Go to the platform & board',
    guideStep3Body:
      'Follow signs for your line code and platform number, or the yellow floor strips. Stand inside the colored platform ring and press E when a vehicle arrives. Press T to fast-forward waiting ×5, X to cancel, and watch upcoming stops on the HUD.',
    guideStep4Title: 'Transfer between lines through hubs',
    guideStep4Body:
      'On a transfer journey, alight at the interchange and follow Transfer signs. Use stairs, escalators, lifts, skybridges, or transfer galleries as directed. Tap-In again only if you have exited the paid area.',
    guideHubsTitle: 'The 3 Major Hubs',
    guideHubUtaraTag: '2 LEVELS · 4 PLATFORMS',
    guideHubUtaraName: 'Stasiun Utara',
    guideHubUtaraDesc:
      'K1 Commuter Rail at ground level and M1 MRT elevated. The new M1 island platform sits on the west side; follow the yellow path and arches to transfer to K1.',
    guideHubSelatanTag: '5 PLATFORMS · 1 WALKING HALL',
    guideHubSelatanName: 'Stasiun Selatan',
    guideHubSelatanDesc:
      'An elevated walking hall links M1 (south & north platforms), M2 Loop (2 platforms), and T1 Tram. Use the end escalators, lifts to the M2 platforms, and the transfer gallery to M1.',
    guideHubPersatuanTag: '3 LEVELS · INTERCHANGE',
    guideHubPersatuanName: 'Persatuan',
    guideHubPersatuanDesc:
      'M1 MRT elevated, L1 LRT above, and a gates/shops pavilion at ground level. A glass lift serves all levels; two escalators run via the concourse deck and mezzanine.',
    guideLegendTitle: 'Sign Legend',
    guideLegendStop: 'Colored ring & beacon = boarding/alighting point',
    guideLegendPath: 'Yellow strip = walking / transfer route',
    guideLegendGate: 'Green gate light = Tap-In OK (red = locked)',
    guideLegendSign: 'Signboard = line code + platform number',
    guideLegendLift: 'Lift & escalator = change levels inside hubs',
    guideRideTitle: 'How to Ride at Each Stop & Station',
    guideRideSub:
      'Pick a place type to see its steps. Key difference: rail stations (M1/M2/L1/K1) require Tap-In, while trams, buses, and minibuses charge you when boarding.',
    guideRideRailLabel: 'Rail / MRT / LRT Station',
    guideRideRailTag: 'TAP-IN REQUIRED',
    guideRideRailIntro: 'For lines M1, M2, L1, and K1. Gate barriers stay locked until you Tap-In.',
    guideRideRailStep1:
      'Enter the station concourse and go to a Ticket Machine (E): choose your destination, top up your Sambung Card, or buy a Daily Pass for Rp18,000.',
    guideRideRailStep2:
      'Tap-In at the green-lined Entry Gate with E. Green light & open flaps mean you can enter; exit gates are for Tap-Out.',
    guideRideRailStep3:
      'Follow signs for the line code and platform number or the yellow floor strips. Stand in the colored platform ring, press E when the vehicle arrives, then E again at your stop to alight.',
    guideRideRailTip:
      'Tap-Out is automatic when you leave the station area. Left the paid zone and want to ride rail again? Tap-In again at an entry gate.',
    guideRideHubLabel: 'Transfer Station / Hub',
    guideRideHubTag: 'CHANGE LINES',
    guideRideHubIntro:
      'Stasiun Utara, Stasiun Selatan, and Persatuan link several lines across levels. When transferring, do not exit the gates.',
    guideRideHubStep1:
      'Alight at the transfer station named on the HUD/toast. The prompt shows your next line and platform code.',
    guideRideHubStep2:
      'Follow “Walk to platform [code]” prompts, yellow strips, arches, or Transfer signs. Use lifts/escalators: Selatan via the walking hall, Utara via the west arches, Persatuan via the glass lift & escalators.',
    guideRideHubStep3:
      'At the next platform, stand in the line-colored ring and press E when the vehicle arrives. Tap-In again only if you have exited the paid area.',
    guideRideHubTip:
      'Lost? Press H to reopen the Guide and check the “3 Major Hubs” cards on the right.',
    guideRideTramLabel: 'T1 Tram Stop',
    guideRideTramTag: 'NO TAP-IN',
    guideRideTramIntro:
      'T1 Tram loops around South City and connects to Stasiun Selatan via the walking hall. Stops are marked by red floor rings & beacon posts.',
    guideRideTramStep1:
      'Approach the red T1 stop ring and press E to choose a destination if you do not have an active journey plan.',
    guideRideTramStep2:
      'Wait at the stop; press T to fast-forward ×5 and X to cancel. When the tram halts, press E to board — the fare is deducted on boarding with no Tap-In.',
    guideRideTramStep3:
      'Press E again when the tram halts at your stop to alight. At Stasiun Selatan, continue to M1/M2 through the walking hall without leaving the station.',
    guideRideTramTip:
      'A Daily Pass makes tram rides free. The Dedicated Lanes policy in Scorecard (K) speeds up T1, B1, and B2 (+22%).',
    guideRideBusLabel: 'B1 / B2 Bus Stop',
    guideRideBusTag: 'NO TAP-IN',
    guideRideBusIntro:
      'TransKota B1 (North Loop) and B2 (South Loop) stop at orange rings — there are no station gates or Tap-In.',
    guideRideBusStep1:
      'Approach the orange stop ring and press E to choose your destination and see the bus ETA.',
    guideRideBusStep2:
      'Wait at the stop (T ×5, X cancel). When the bus halts, press E to board; fares are paid on boarding and free with a Daily Pass.',
    guideRideBusStep3:
      'Watch upcoming stops on the HUD and press E at your destination. At Stasiun Utara (B1) and Stasiun Selatan (B2) you can transfer to MRT/K1/T1.',
    guideRideBusTip:
      'Integrated Fare in Scorecard (K) caps your total daily trip spending at Rp10,000.',
    guideRideAngkotLabel: 'Rural Minibus D1–D3',
    guideRideAngkotTag: 'NO TAP-IN · 22:00',
    guideRideAngkotIntro:
      'Rural minibuses D1–D3 serve village routes with sparse vehicles, no station gates, and no Tap-In.',
    guideRideAngkotStep1:
      'Choose a destination with E at the village stop ring. Once routed, check the schedule and vehicle ETA on the HUD.',
    guideRideAngkotStep2:
      'Wait in the ring; press T to fast-forward ×5 or X to cancel. When the minibus halts, press E to board and pay on boarding.',
    guideRideAngkotStep3:
      'All minibuses stop service at 22:00 unless Extend Rural Service (to 23:30) is active. During Cisambung flooding D2 can be cut — find an alternative route.',
    guideRideAngkotTip:
      'A Daily Pass still makes minibus rides free; check night service and flood policies in Scorecard (K).',
    guideKeysTitle: 'Quick Keys',
    guideStartBtn: 'Start Exploring',
    guideReopenHint: 'Reopen anytime via the Guide button or press H.',
    helpControls: 'Controls',
    helpCtrlWalk: 'Walk / pedal shared bike',
    helpCtrlSprint: 'Sprint (disabled while carrying heavy cargo)',
    helpCtrlJump: 'Jump',
    helpCtrlLook: 'Rotate camera / look around',
    helpCtrlZoom: 'Zoom 3rd-person camera',
    helpCtrlE: 'Board / alight transit, borrow bike, buy coffee (Rp5,000)',
    helpCtrlT: 'Fast-forward waiting time at stops (×5)',
    helpCtrlX: 'Cancel journey plan or stop waiting',
    helpCtrlJK: 'Daily Missions / Scorecard & Province Policies',
    helpCtrlVM: 'Switch camera / Full network map',
    helpCtrlHN: 'Guide & help / Mute ambient audio',
    helpCtrlEsc: 'Close overlay / release cursor lock',
    helpTransitTitle: 'Riding Transit & Economy',
    helpStep1: 'Approach a stop, Ticket Machine, or Station Gate marked by colored ground rings.',
    helpStep2:
      'For Rail (K1), MRT (M1/M2), and LRT (L1), enter the station concourse → Ticket Machine (Daily Pass Rp18,000 or top up) → Tap-In at the Ticket Gate (E). Flap gates stay physically locked until you tap in, and auto tap-out on exit.',
    helpStep3: 'Rural minibuses (D1–D3) run infrequently and stop at 22:00 unless extended in Scorecard (K).',
    helpStep4: 'Complete Daily Missions (J) for extra income and compare trip cost vs driving a car.',
    helpBikeTitle: 'Shared Bikes',
    helpBikePrefix: 'At green docks (',
    helpBikeMid: ') press',
    helpBikeSuffix: 'to borrow a bike. Great for first/last-mile hops (slower than bus/tram, unavailable with heavy cargo).',
    helpLinesTitle: 'Transit Lines',
    helpLoop: ' · loop',
    helpFooter: 'Progress, balance, policies, and last position are saved automatically in this browser.',
    helpReset: 'Reset progress',
  },
} as const;
