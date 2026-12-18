import { TASKS } from './game/tasks';
import { LINES } from './game/transit';
import { DAILY_MISSIONS } from './game/missions';
import { WORLD } from './game/worldMeta';

interface StartScreenProps {
  onStart: () => void;
  onPreload: () => void;
  loading: boolean;
}

export default function StartScreen({ onStart, onPreload, loading }: StartScreenProps) {
  return (
    <div className="start-screen">
      <div className="start-card">
        <div className="start-kicker">
          SIMULASI TRANSPORTASI UMUM · MODEL PROVINSI BANTEN · SKALA {WORLD.loreAreaKm2.toLocaleString('id-ID')} KM²
        </div>
        <h1 className="start-title">SAMBUNG</h1>
        <p className="start-tagline">Kota, Desa &amp; Pedalaman — Bisakah Hidup Tanpa Mobil?</p>
        <p className="start-desc">
          Uji apakah kota dan pedesaan dapat terhubung layak tanpa mobil pribadi. Jelajahi Kota Utara, Kota Selatan,
          desa-desa, hingga pedalaman dengan MRT, LRT, kereta komuter, trem, bus, dan angkot — jalankan misi harian
          berbatas waktu, bandingkan biaya serta emisi melawan mobil pribadi, dan ubah kebijakan jaringan secara langsung.
        </p>
        <div className="start-stats">
          <div>
            <b>2 + 7</b>
            <span>kota &amp; desa</span>
          </div>
          <div>
            <b>{LINES.length}</b>
            <span>lin transit</span>
          </div>
          <div>
            <b>{DAILY_MISSIONS.length}</b>
            <span>misi harian</span>
          </div>
          <div>
            <b>{TASKS.length}</b>
            <span>tugas eksplorasi</span>
          </div>
        </div>
        <div className="start-controls">
          <div>
            <span className="keys">
              <kbd>W</kbd>
              <kbd>A</kbd>
              <kbd>S</kbd>
              <kbd>D</kbd>
            </span>
            <span>Jalan / kayuh sepeda</span>
          </div>
          <div>
            <span className="keys">
              <kbd>Mouse</kbd>
            </span>
            <span>Lihat sekeliling</span>
          </div>
          <div>
            <span className="keys">
              <kbd>Shift</kbd>
              <kbd>Space</kbd>
            </span>
            <span>Lari &amp; lompat</span>
          </div>
          <div>
            <span className="keys">
              <kbd>E</kbd>
              <kbd>T</kbd>
              <kbd>X</kbd>
            </span>
            <span>Aksi · percepat tunggu · batalkan rencana</span>
          </div>
          <div>
            <span className="keys">
              <kbd>J</kbd>
              <kbd>K</kbd>
              <kbd>M</kbd>
              <kbd>H</kbd>
              <kbd>N</kbd>
            </span>
            <span>Misi · evaluasi · peta · bantuan · suara</span>
          </div>
        </div>
        <button
          className="start-btn"
          onClick={onStart}
          onPointerEnter={onPreload}
          onFocus={onPreload}
          disabled={loading}
        >
          {loading ? 'Menyiapkan dunia…' : 'Mulai Perjalanan'}
        </button>
        <p className="start-hint">Gunakan keyboard &amp; mouse · kursor akan dikunci ke permainan</p>
      </div>
    </div>
  );
}
