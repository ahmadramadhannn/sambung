import { useEffect, useRef, useState } from 'react';
import { useGame, TASKS } from './game/store';
import { GameEngine } from './game/engine';
import { Minimap } from './game/minimap';
import { LINES } from './game/transit';
import { WORLD } from './game/layout';

const TOTAL_POINTS = TASKS.reduce((a, t) => a + t.points, 0);

const MODE_TEXT: Record<string, string> = { mrt: 'MRT', lrt: 'LRT', tram: 'Trem', bus: 'Bus' };

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<GameEngine | null>(null);
  const phase = useGame((s) => s.phase);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const eng = new GameEngine(el);
    if (import.meta.env.DEV) (window as unknown as { __sambung?: GameEngine }).__sambung = eng;
    setEngine(eng);
    return () => {
      eng.dispose();
      setEngine(null);
    };
  }, []);

  return (
    <div className="app">
      <div ref={mountRef} className="stage" />
      {engine && <Hud engine={engine} />}
      {engine && phase === 'title' && <StartScreen engine={engine} />}
    </div>
  );
}

function StartScreen({ engine }: { engine: GameEngine }) {
  return (
    <div className="start-screen">
      <div className="start-card">
        <div className="start-kicker">
          PROVINSI BANTEN · {WORLD.loreAreaKm2.toLocaleString('id-ID')} KM² · SKALA 1 : {WORLD.metersPerUnit * 1000}
        </div>
        <h1 className="start-title">SAMBUNG</h1>
        <p className="start-tagline">Dua Kota, Satu Jaringan</p>
        <p className="start-desc">
          Kota Utara dan Kota Selatan terhubung penuh oleh MRT, LRT, trem pusat kota, dan bus TransKota — tanpa
          perlu mobil atau motor pribadi. Jalan kaki, sepeda bersama, naik transportasi umum, dan selesaikan tugas
          perjalananmu.
        </p>
        <div className="start-stats">
          <div>
            <b>2</b>
            <span>kota</span>
          </div>
          <div>
            <b>5</b>
            <span>lin transit</span>
          </div>
          <div>
            <b>{WORLD.loreAreaKm2.toLocaleString('id-ID')} km²</b>
            <span>luas wilayah</span>
          </div>
          <div>
            <b>{TASKS.length}</b>
            <span>tugas perjalanan</span>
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
            </span>
            <span>Naik / turun transit · sepeda · kopi</span>
          </div>
          <div>
            <span className="keys">
              <kbd>V</kbd>
              <kbd>M</kbd>
              <kbd>H</kbd>
            </span>
            <span>Kamera orang ke-3/ke-1 · peta · bantuan</span>
          </div>
        </div>
        <button className="start-btn" onClick={() => engine.startGame()}>
          Mulai Perjalanan
        </button>
        <p className="start-hint">Gunakan keyboard &amp; mouse · kursor akan dikunci ke permainan</p>
      </div>
    </div>
  );
}

function Hud({ engine }: { engine: GameEngine }) {
  const phase = useGame((s) => s.phase);
  const city = useGame((s) => s.city);
  const area = useGame((s) => s.area);
  const perspective = useGame((s) => s.perspective);
  const locked = useGame((s) => s.locked);
  const showMap = useGame((s) => s.showMap);
  const showHelp = useGame((s) => s.showHelp);
  const riding = useGame((s) => s.riding);
  const waiting = useGame((s) => s.waiting);
  const prompt = useGame((s) => s.prompt);
  const onBike = useGame((s) => s.onBike);
  const toasts = useGame((s) => s.toasts);
  const tasks = useGame((s) => s.tasks);
  const points = useGame((s) => s.points);
  const closeOverlays = useGame((s) => s.closeOverlays);
  const toggleMap = useGame((s) => s.toggleMap);
  const toggleHelp = useGame((s) => s.toggleHelp);
  const dismissToast = useGame((s) => s.dismissToast);
  const [tasksOpen, setTasksOpen] = useState(true);

  const mapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = mapRef.current;
    if (phase !== 'playing' || !el) return;
    let mm: Minimap | null = null;
    let cancelled = false;
    // defer creation one tick so StrictMode's throwaway mount never initializes Pixi
    const timer = window.setTimeout(() => {
      Minimap.create(el, 208, false, engine.getWorld(), engine.getMapSource)
        .then((m) => {
          if (cancelled) m.destroy();
          else mm = m;
        })
        .catch(() => {});
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      mm?.destroy();
    };
  }, [engine, phase]);

  const doneCount = TASKS.filter((t) => tasks[t.id]).length;
  const playing = phase === 'playing';

  return (
    <>
      {playing && (
        <div className="hud">
          <div className="hud-top-left">
            <div className="loc-chip">
              <span className="loc-dot" />
              <div>
                <div className="loc-city">{city}</div>
                <div className="loc-area">{area}</div>
              </div>
            </div>
            {onBike && <div className="mode-chip mode-bike">Sepeda bersama</div>}
            {riding && (
              <div className="mode-chip mode-ride" style={{ borderColor: riding.color }}>
                Dalam {riding.modeLabel} {riding.code}
              </div>
            )}
          </div>

          <div className="hud-top-right">
            <div className="minimap-box" ref={mapRef} />
            <div className="mini-btn-row">
              <button className="mini-btn" onClick={() => toggleMap()}>
                Peta <kbd>M</kbd>
              </button>
              <button className="mini-btn" onClick={() => toggleHelp()}>
                Bantuan <kbd>H</kbd>
              </button>
            </div>
          </div>

          {perspective === 'first' && <div className="crosshair" />}

          <div className="toast-stack">
            {toasts.map((t) => (
              <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismissToast(t.id)}>
                {t.text}
              </div>
            ))}
          </div>

          <div className="hud-bottom-center">
            {waiting && (
              <div className="waiting-pill">
                <span className="spinner" />
                {waiting}…
              </div>
            )}
            {riding && (
              <div className="ride-bar">
                <span className="ride-badge" style={{ background: riding.color }}>
                  {riding.code}
                </span>
                <div className="ride-info">
                  <div className="ride-name">{riding.name}</div>
                  <div className="ride-next">
                    {riding.atStop ? `Berhenti di ${riding.atStop}` : `Stasiun berikutnya: ${riding.nextStop}`}
                  </div>
                </div>
              </div>
            )}
            {prompt && (
              <div className={`prompt-bar prompt-${prompt.tone}`}>
                <span className="keycap">E</span>
                <div className="prompt-text">
                  <div className="prompt-main">{prompt.text}</div>
                  {prompt.sub && <div className="prompt-sub">{prompt.sub}</div>}
                </div>
              </div>
            )}
          </div>

          <div className={`task-panel ${tasksOpen ? '' : 'collapsed'}`}>
            <button className="task-head" onClick={() => setTasksOpen((v) => !v)}>
              <span className="task-head-title">Tugas Perjalanan</span>
              <span className="task-score">
                {points}/{TOTAL_POINTS} poin · {doneCount}/{TASKS.length}
              </span>
            </button>
            <div className="task-progress">
              <div className="task-progress-fill" style={{ width: `${(points / TOTAL_POINTS) * 100}%` }} />
            </div>
            {tasksOpen && (
              <ul className="task-list">
                {TASKS.map((t) => (
                  <li key={t.id} className={tasks[t.id] ? 'done' : ''}>
                    <span className="task-check">{tasks[t.id] ? '✓' : ''}</span>
                    <div>
                      <div className="task-title">{t.title}</div>
                      <div className="task-hint">
                        {t.hint} · +{t.points}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="hud-bottom-right">
            <div className="hint-row">
              <kbd>E</kbd> aksi
              <kbd>V</kbd> {perspective === 'third' ? 'orang ke-1' : 'orang ke-3'}
              <kbd>M</kbd> peta
              <kbd>H</kbd> bantuan
            </div>
          </div>

          {!locked && !showMap && !showHelp && <div className="lock-hint">Klik di layar untuk mengunci kursor &amp; melanjutkan</div>}
        </div>
      )}

      {playing && showMap && <MapOverlay engine={engine} onClose={closeOverlays} />}
      {playing && showHelp && <HelpOverlay onClose={closeOverlays} />}
    </>
  );
}

function MapOverlay({ engine, onClose }: { engine: GameEngine; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size] = useState(() => Math.min(600, Math.floor(Math.min(window.innerWidth, window.innerHeight) * 0.7)));

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let mm: Minimap | null = null;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      Minimap.create(el, size, true, engine.getWorld(), engine.getMapSource)
        .then((m) => {
          if (cancelled) m.destroy();
          else mm = m;
        })
        .catch(() => {});
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      mm?.destroy();
    };
  }, [engine, size]);

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card map-card" onClick={(e) => e.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <h2>Peta Jaringan</h2>
            <p>
              Kota Utara &amp; Kota Selatan · {WORLD.loreAreaKm2.toLocaleString('id-ID')} km² · {LINES.length} lin transit
            </p>
          </div>
          <button className="overlay-close" onClick={onClose}>
            Tutup <kbd>M</kbd>
          </button>
        </div>
        <div className="map-canvas" ref={ref} />
        <div className="map-legend">
          {LINES.map((l) => (
            <div key={l.id} className="legend-item">
              <span className="legend-dot" style={{ background: l.color }} />
              <b>{l.code}</b> {l.name}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function HelpOverlay({ onClose }: { onClose: () => void }) {
  const resetProgress = useGame((s) => s.resetProgress);
  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card help-card" onClick={(e) => e.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <h2>Bantuan &amp; Kontrol</h2>
            <p>Sambung — Dua Kota, Satu Jaringan</p>
          </div>
          <button className="overlay-close" onClick={onClose}>
            Tutup <kbd>H</kbd>
          </button>
        </div>
        <div className="help-grid">
          <section>
            <h3>Kontrol</h3>
            <ul className="key-table">
              <li>
                <span>
                  <kbd>W</kbd>
                  <kbd>A</kbd>
                  <kbd>S</kbd>
                  <kbd>D</kbd>
                </span>
                Jalan kaki / mengayuh sepeda
              </li>
              <li>
                <span>
                  <kbd>Shift</kbd>
                </span>
                Berlari saat jalan kaki
              </li>
              <li>
                <span>
                  <kbd>Space</kbd>
                </span>
                Melompat
              </li>
              <li>
                <span>
                  <kbd>Mouse</kbd>
                </span>
                Memutar kamera / melihat sekitar
              </li>
              <li>
                <span>
                  <kbd>Scroll</kbd>
                </span>
                Zoom kamera orang ke-3
              </li>
              <li>
                <span>
                  <kbd>E</kbd>
                </span>
                Naik / turun transit, pinjam / kembalikan sepeda, beli kopi
              </li>
              <li>
                <span>
                  <kbd>V</kbd>
                </span>
                Ganti kamera orang ke-3 ↔ orang ke-1
              </li>
              <li>
                <span>
                  <kbd>M</kbd>
                </span>
                Peta jaringan lengkap
              </li>
              <li>
                <span>
                  <kbd>H</kbd>
                </span>
                Bantuan ini
              </li>
              <li>
                <span>
                  <kbd>Esc</kbd>
                </span>
                Tutup jendela / lepas kunci kursor
              </li>
            </ul>
          </section>
          <section>
            <h3>Naik Transportasi</h3>
            <ol className="help-steps">
              <li>Dekati halte atau stasiun — tandai lingkaran berwarna di lantai.</li>
              <li>
                Tekan <kbd>E</kbd>. Kalau kendaraan sedang berhenti, kamu langsung naik. Kalau belum, kamu menunggu
                di halte itu.
              </li>
              <li>
                Saat kendaraan tiba, kamu naik otomatis. Sedikit bergerak atau tekan <kbd>E</kbd> untuk batal
                menunggu.
              </li>
              <li>
                Saat kendaraan berhenti di halte tujuan, tekan <kbd>E</kbd> untuk turun.
              </li>
            </ol>
            <h3>Sepeda Bersama</h3>
            <p className="help-p">
              Di dock hijau (<span className="inline-dot" style={{ background: '#22c55e' }} />) tekan <kbd>E</kbd>{' '}
              untuk meminjam sepeda. Kembalikan di dock mana pun, atau tekan <kbd>E</kbd> di mana saja untuk turun
              (sepeda dikembalikan otomatis).
            </p>
            <h3>Lin Transit</h3>
            <ul className="line-list">
              {LINES.map((l) => (
                <li key={l.id}>
                  <span className="legend-dot" style={{ background: l.color }} />
                  <b>{l.code}</b>
                  <span>{l.name}</span>
                  <em>
                    {MODE_TEXT[l.mode] ?? l.mode}
                    {l.isLoop ? ' · lingkar' : ''}
                  </em>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="help-footer">
          <span>Progres tugas tersimpan otomatis di peramban ini.</span>
          <button className="help-reset" onClick={() => resetProgress()}>
            Reset progres
          </button>
        </div>
      </div>
    </div>
  );
}
