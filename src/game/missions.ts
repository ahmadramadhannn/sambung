export interface DailyMissionDef {
  id: string;
  title: string;
  story: string;
  originStopName: string;
  destinationStopName: string;
  budgetMinutes: number;
  cargoLabel: string | null;
  heavyCargo: boolean;
  rewardRp: number;
  points: number;
  recommendedHour?: string;
}

export const DAILY_MISSIONS: DailyMissionDef[] = [
  {
    id: 'clinic-cikaret',
    title: 'Antar Obat ke Klinik Desa Cikaret',
    story: 'Puskesmas Desa Cikaret kehabisan stok obat demam. Naik MRT & Angkot Desa lalu jalan kaki hingga pintu Klinik Desa Cikaret sebelum batas waktu.',
    originStopName: 'Stasiun Selatan',
    destinationStopName: 'Desa Cikaret',
    budgetMinutes: 85,
    cargoLabel: 'Kotak Obat Klinik (3 kg)',
    heavyCargo: false,
    rewardRp: 45000,
    points: 120,
  },
  {
    id: 'rice-pasar-lama',
    title: 'Kirim Karung Beras ke Pasar Lama',
    story: 'Hasil panen dari Sawah Barat harus tiba di Pasar Lama. Karung berat tidak bisa dibawa bersepeda!',
    originStopName: 'Sawah Barat',
    destinationStopName: 'Pasar Lama',
    budgetMinutes: 70,
    cargoLabel: 'Karung Beras 15 kg',
    heavyCargo: true,
    rewardRp: 55000,
    points: 150,
  },
  {
    id: 'campus-commute',
    title: 'Komuter Kampus & Jemput Adik',
    story: 'Dari kawasan Kampus Utara menuju Taman Selatan tepat waktu sebelum jam pulang.',
    originStopName: 'Kampus Utara',
    destinationStopName: 'Taman Selatan',
    budgetMinutes: 55,
    cargoLabel: 'Tas Kuliah & Proyek',
    heavyCargo: false,
    rewardRp: 35000,
    points: 110,
  },
  {
    id: 'situ-before-dusk',
    title: 'Pulang Sebelum Angkot Terakhir (22:00)',
    story: 'Selesaikan urusan di Situ Rawa Biru dan kembali ke Harapan Timur — uji rute cadangan K1 saat Sungai Cisambung banjir.',
    originStopName: 'Situ Rawa Biru',
    destinationStopName: 'Harapan Timur',
    budgetMinutes: 70,
    cargoLabel: 'Hasil Tangkapan Situ',
    heavyCargo: true,
    rewardRp: 65000,
    points: 180,
    recommendedHour: 'Sore/malam sebelum 22:00',
  },
  {
    id: 'gudang-shift',
    title: 'Antar Suku Cadang Kawasan Gudang',
    story: 'Teknisi di Kawasan Gudang menunggu komponen dari Stasiun Selatan. Gunakan jalur lingkar kota.',
    originStopName: 'Stasiun Selatan',
    destinationStopName: 'Kawasan Gudang',
    budgetMinutes: 60,
    cargoLabel: 'Peti Suku Cadang 12 kg',
    heavyCargo: true,
    rewardRp: 40000,
    points: 130,
  },
  {
    id: 'bukit-kabut-supply',
    title: 'Logistik Pos Bukit Kabut',
    story: 'Pos pantau Bukit Kabut butuh logistik dari Stasiun Utara. Rasakan tantangan frekuensi pedesaan!',
    originStopName: 'Stasiun Utara',
    destinationStopName: 'Bukit Kabut',
    budgetMinutes: 65,
    cargoLabel: 'Ransel Logistik 10 kg',
    heavyCargo: true,
    rewardRp: 60000,
    points: 170,
  },
];
