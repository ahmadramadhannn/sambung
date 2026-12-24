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
  { id: 'angkot', title: 'Naik Angkutan Desa (D1/D2/D3)', hint: 'Hubungkan kota dengan desa (tutup pkl 22:00 secara baku)', points: 75, reward: 10000 },
  { id: 'desa', title: 'Sambangi kehidupan desa', hint: 'Kunjungi Desa Sukamaju, Cibodas, Cikaret, atau Rawa Indah', points: 75, reward: 10000 },
  { id: 'terpencil', title: 'Tembus kawasan terpencil', hint: 'Jelajahi Bukit Kabut, Situ Rawa Biru, Perkebunan Teh, atau Hutan Lindung', points: 100, reward: 15000 },
  { id: 'sawah', title: 'Susuri pematang sawah', hint: 'Kunjungi Hamparan Sawah Utara atau Sawah Barat', points: 50, reward: 0 },
  { id: 'first-ride', title: 'Perjalanan pertama', hint: 'Pilih tujuan di halte dan tiba di stasiun tujuan', points: 100, reward: 10000 },
  { id: 'transfer', title: 'Pindah tanpa tersesat', hint: 'Selesaikan perjalanan dengan minimal satu transfer', points: 150, reward: 15000 },
  { id: 'explorer', title: 'Penjelajah provinsi', hint: 'Kunjungi 8 area berbeda di kota maupun desa', points: 200, reward: 20000 },
  { id: 'regular', title: 'Pelanggan setia', hint: 'Selesaikan 10 perjalanan transit', points: 250, reward: 25000 },
];
