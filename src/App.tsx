import { useEffect, useRef, useState } from 'react';
import { useGame, TASKS } from './game/store';
import { GameEngine } from './game/engine';
import { Minimap } from './game/minimap';
import { LINES } from './game/transit';
import { formatDuration, formatEta, formatRupiah } from './game/journey';
import { WORLD } from './game/layout';
import { playTicketChime } from './game/audio';

const TOTAL_POINTS = TASKS.reduce((a, t) => a + t.points, 0);

const MODE_TEXT: Record<string, string> = { mrt: 'MRT', lrt: 'LRT', train: 'Kereta', tram: 'Trem', bus: 'Bus', angkot: 'Angkot' };

function rankFor(points: number): string {
  if (points >= 900) return 'Juara Mobilitas';
  if (points >= 600) return 'Penjelajah Kota';
  if (points >= 350) return 'Kommuter Andal';
  if (points >= 150) return 'Penumpang Baru';
  return 'Warga Sambung';
}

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
          SIMULASI TRANSPORTASI UMUM · PROVINSI BANTEN · {WORLD.loreAreaKm2.toLocaleString('id-ID')} KM²
        </div>
        <h1 className="start-title">SAMBUNG</h1>
        <p className="start-tagline">Kota, Desa &amp; Pedalaman — Satu Jaringan</p>
        <p className="start-desc">
          Game simulasi angkutan umum: jelajahi Kota Utara, Kota Selatan, desa-desa di pinggiran, hingga kawasan
          terpencil seperti Bukit Kabut, Situ Rawa Biru, persawahan, dan perkebunan dengan MRT, LRT, kereta komuter,
          trem, bus TransKota, serta angkutan desa.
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
              <kbd>X</kbd>
            </span>
            <span>Batalkan rencana perjalanan · menunggu</span>
          </div>
          <div>
            <span className="keys">
              <kbd>V</kbd>
              <kbd>M</kbd>
              <kbd>H</kbd>
              <kbd>N</kbd>
            </span>
            <span>Kamera · peta · bantuan · suara ambient</span>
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
  const ambientMuted = useGame((s) => s.ambientMuted);
  const riding = useGame((s) => s.riding);
  const activeJourney = useGame((s) => s.activeJourney);
  const journeyPicker = useGame((s) => s.journeyPicker);
  const waiting = useGame((s) => s.waiting);
  const prompt = useGame((s) => s.prompt);
  const onBike = useGame((s) => s.onBike);
  const tappedIn = useGame((s) => s.tappedIn);
  const toasts = useGame((s) => s.toasts);
  const tasks = useGame((s) => s.tasks);
  const points = useGame((s) => s.points);
  const wallet = useGame((s) => s.wallet);
  const journeyCount = useGame((s) => s.journeyCount);
  const distanceKm = useGame((s) => s.distanceKm);
  const closeOverlays = useGame((s) => s.closeOverlays);
  const toggleMap = useGame((s) => s.toggleMap);
  const toggleHelp = useGame((s) => s.toggleHelp);
  const toggleAmbientMute = useGame((s) => s.toggleAmbientMute);
  const dismissToast = useGame((s) => s.dismissToast);
  const [tasksOpen, setTasksOpen] = useState(false);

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
            {tappedIn && <div className="mode-chip mode-tapin">Kartu Tap-In · {tappedIn}</div>}
            {riding && (
              <div className="mode-chip mode-ride" style={{ borderColor: riding.color }}>
                Dalam {riding.modeLabel} {riding.code}
              </div>
            )}
            {activeJourney && !riding && (
              <div className="journey-chip" style={{ borderColor: activeJourney.color }}>
                <div className="journey-chip-body">
                  <span className="journey-chip-label">Tujuan</span>
                  <b>{activeJourney.destinationName}</b>
                  <span>{activeJourney.lineCode} → {activeJourney.nextStop}</span>
                </div>
                <button
                  className="journey-cancel"
                  onClick={() => engine.cancelJourney()}
                  title="Batalkan rencana perjalanan (X)"
                >
                  Batal
                </button>
              </div>
            )}
            <div className="wallet-chip">
              <span>Saldo</span>
              <b>{formatRupiah(wallet)}</b>
            </div>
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
              <button
                className={`mini-btn ${ambientMuted ? 'mini-btn-muted' : ''}`}
                onClick={() => toggleAmbientMute()}
                aria-pressed={ambientMuted}
                title={ambientMuted ? 'Nyalakan suara ambient & kendaraan (N)' : 'Bisukan suara ambient & kendaraan (N)'}
              >
                <svg className="mini-btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  {ambientMuted ? (
                    <>
                      <line x1="22" y1="9" x2="16" y2="15" />
                      <line x1="16" y1="9" x2="22" y2="15" />
                    </>
                  ) : (
                    <>
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                    </>
                  )}
                </svg>
                {ambientMuted ? 'Senyap' : 'Suara'} <kbd>N</kbd>
              </button>
            </div>
          </div>

          {perspective === 'first' && <div className="crosshair" />}

          {!riding && !showMap && !showHelp && !journeyPicker && (
            <div className="guide-bar" style={activeJourney ? { borderColor: activeJourney.color } : undefined}>
              {activeJourney ? (
                <>
                  <span className="guide-badge" style={{ background: activeJourney.color }}>
                    {activeJourney.lineCode}
                  </span>
                  <div className="guide-text">
                    <div className="guide-main">
                      {waiting
                        ? `Menunggu ${activeJourney.lineCode} di ${activeJourney.boardStop}`
                        : !tappedIn && (activeJourney.lineCode === 'K1' || activeJourney.lineCode === 'M1' || activeJourney.lineCode === 'L1')
                          ? `Tap-In dulu di Gerbang Tiket ${activeJourney.boardStop}`
                          : `${activeJourney.legIndex > 0 ? 'Pindah ke ' : 'Naik '}${activeJourney.lineCode} di ${activeJourney.boardStop}`}
                    </div>
                    <div className="guide-sub">
                      Tujuan {activeJourney.destinationName}
                      {activeJourney.legCount > 1 ? ` · etape ${activeJourney.legIndex + 1}/${activeJourney.legCount}` : ''}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <span className="guide-badge guide-badge-e">E</span>
                  <div className="guide-text">
                    <div className="guide-main">Naik angkutan umum pertamamu</div>
                    <div className="guide-sub">Stasiun rel: pakai Mesin Tiket &amp; Tap-In di gerbang lalu tekan E</div>
                  </div>
                </>
              )}
            </div>
          )}

          <div className={`toast-stack ${!riding && !showMap && !showHelp && !journeyPicker ? 'toast-stack-below-guide' : ''}`}>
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
                  <div className="ride-destination">
                    Tujuan {riding.destinationName} · leg {riding.legIndex + 1}/{riding.legCount}
                  </div>
                </div>
              </div>
            )}
            {prompt && (
              <div className={`prompt-bar prompt-${prompt.tone} ${prompt.noKey ? 'no-key' : ''}`}>
                {!prompt.noKey && <span className="keycap">E</span>}
                <div className="prompt-text">
                  <div className="prompt-main">{prompt.text}</div>
                  {prompt.sub && <div className="prompt-sub">{prompt.sub}</div>}
                </div>
              </div>
            )}
          </div>

          <div className={`task-panel ${tasksOpen ? '' : 'collapsed'}`}>
            <button className="task-head" onClick={() => setTasksOpen((v) => !v)} aria-expanded={tasksOpen}>
              <span className="task-head-title">Tugas Perjalanan</span>
              <span className="task-head-right">
                <span className="task-score">
                  {points}/{TOTAL_POINTS} poin · {doneCount}/{TASKS.length}
                </span>
                <span className="task-caret">{tasksOpen ? '▾' : '▸'}</span>
              </span>
            </button>
            <div className="task-progress">
              <div className="task-progress-fill" style={{ width: `${(points / TOTAL_POINTS) * 100}%` }} />
            </div>
            <div className="task-meta">
              <span>{rankFor(points)}</span>
              <span>{journeyCount} perjalanan · {distanceKm.toFixed(1)} km</span>
            </div>
            {tasksOpen && (
              <ul className="task-list">
                {TASKS.map((t) => (
                  <li key={t.id} className={tasks[t.id] ? 'done' : ''}>
                    <span className="task-check">{tasks[t.id] ? '✓' : ''}</span>
                    <div>
                      <div className="task-title">{t.title}</div>
                      <div className="task-hint">
                        {t.hint} · +{t.points} poin{t.reward > 0 ? ` · ${formatRupiah(t.reward)}` : ''}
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
              <kbd>N</kbd> {ambientMuted ? 'suara mati' : 'suara'}
            </div>
          </div>

          {!locked && !showMap && !showHelp && !journeyPicker && <div className="lock-hint">Klik di layar untuk mengunci kursor &amp; melanjutkan</div>}
        </div>
      )}

      {playing && showMap && <MapOverlay engine={engine} onClose={closeOverlays} />}
      {playing && showHelp && <HelpOverlay onClose={closeOverlays} />}
      {playing && journeyPicker && <JourneyOverlay engine={engine} onClose={closeOverlays} />}
    </>
  );
}

function JourneyOverlay({ engine, onClose }: { engine: GameEngine; onClose: () => void }) {
  const picker = useGame((s) => s.journeyPicker);
  const wallet = useGame((s) => s.wallet);
  const tappedIn = useGame((s) => s.tappedIn);
  const topUp = useGame((s) => s.topUp);
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => refresh((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!picker) return null;
  const options = engine.getJourneyOptions(picker.stopId);
  const isRailStation = picker.lineCode === 'K1' || picker.lineCode === 'M1' || picker.lineCode === 'L1';
  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card journey-card" onClick={(event) => event.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <div className="journey-eyebrow">
              {picker.fromKiosk ? 'Mesin Tiket & Kartu Sambung · Loket KMT' : 'Rencana perjalanan'}
            </div>
            <h2>{picker.fromKiosk ? 'Tiket, Jadwal & Isi Saldo' : 'Mau ke mana?'}</h2>
            <p>Berangkat dari {picker.stopName} · stasiun {picker.lineCode}</p>
          </div>
          <div className="journey-head-actions">
            <div className="journey-wallet">Saldo <b>{formatRupiah(wallet)}</b></div>
            <button className="overlay-close" onClick={onClose}>Tutup <kbd>Esc</kbd></button>
          </div>
        </div>
        {(picker.fromKiosk || wallet < 10000 || isRailStation) && (
          <div className="kiosk-bar">
            <div className="kiosk-card">
              <span className="kiosk-card-badge">KMT</span>
              <div>
                <div className="kiosk-card-title">Kartu Multi Trip · Sambung</div>
                <div className="kiosk-card-sub">
                  {tappedIn ? `Status: Sudah Tap-In (${tappedIn})` : 'Status: Siap Tap-In di Gerbang Tiket'}
                </div>
              </div>
            </div>
            <button
              className="kiosk-topup"
              onClick={() => {
                playTicketChime();
                topUp(25000);
              }}
            >
              + Isi Saldo Rp25.000
            </button>
          </div>
        )}
        <div className="journey-options">
          {options.map((option) => {
            const route = option.plan.legs.map((leg) => leg.code).join(' → ');
            const affordable = option.plan.totalFare <= wallet;
            return (
              <button
                key={option.destinationId}
                className={`journey-option ${affordable ? '' : 'unaffordable'}`}
                onClick={() => engine.selectJourney(picker.stopId, option.destinationId)}
              >
                <span className="journey-route-dot" style={{ background: option.plan.legs[0].color }} />
                <span className="journey-option-main">
                  <span className="journey-option-top">
                    <b>{option.destinationName}</b>
                    <span className="journey-fare">{formatRupiah(option.plan.totalFare)}</span>
                  </span>
                  <span className="journey-option-route">
                    {route}{option.plan.transfers > 0 ? ` · ${option.plan.transfers} transfer` : ' · langsung'}
                  </span>
                  <span className="journey-option-meta">
                    {formatDuration(option.plan.totalDuration)} · Kendaraan {formatEta(option.eta)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="journey-footer">
          {isRailStation
            ? 'Jangan lupa Tap-In Kartu Sambung di turnstile gerbang stasiun sebelum naik Kereta, MRT, atau LRT.'
            : 'Tarif dibayar saat naik. Turun di halte lain akan membatalkan sisa perjalanan.'}
        </div>
      </div>
    </div>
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
      Minimap.create(el, size, true, engine.getWorld(), engine.getMapSource, (stopId) => engine.planFromNearestStop(stopId))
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
              Kota, Desa &amp; Pedalaman · {WORLD.loreAreaKm2.toLocaleString('id-ID')} km² · {LINES.length} lin transit
            </p>
          </div>
          <button className="overlay-close" onClick={onClose}>
            Tutup <kbd>M</kbd>
          </button>
        </div>
        <div className="map-canvas" ref={ref} />
        <div className="map-tip">Klik stasiun pada peta untuk membuat rute dari halte terdekat.</div>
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
            <p>Sambung — Kota, Desa &amp; Pedalaman</p>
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
                  <kbd>X</kbd>
                </span>
                Batalkan rencana perjalanan atau menunggu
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
                  <kbd>N</kbd>
                </span>
                Bisukan / nyalakan suara ambient &amp; kendaraan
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
              <li>Dekati halte, Mesin Tiket, atau Gerbang Tiket stasiun sesuai lingkaran berwarna di lantai.</li>
              <li>
                Untuk Kereta (K1), MRT (M1), dan LRT (L1), gunakan Mesin Tiket untuk beli tiket/isi saldo lalu Tap-In di
                Gerbang Tiket (<kbd>E</kbd>).
              </li>
              <li>
                Tekan <kbd>E</kbd> di peron untuk memilih tujuan, menunggu, atau naik. Tarif terpotong saldo saat naik.
              </li>
              <li>
                Tekan <kbd>E</kbd> saat berhenti di halte tujuan, lalu Tap-Out saat keluar gerbang stasiun.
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
          <span>Progres, saldo, dan posisi terakhir tersimpan otomatis di peramban ini.</span>
          <button className="help-reset" onClick={() => resetProgress()}>
            Reset progres
          </button>
        </div>
      </div>
    </div>
  );
}
