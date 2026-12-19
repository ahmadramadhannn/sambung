import { useEffect, useMemo, useRef, useState } from 'react';
import { DAY_PASS_PRICE, TASKS, useGame } from './game/store';
import type { GameEngine } from './game/engine';
import { Minimap } from './game/minimap';
import { LINES } from './game/transit';
import { formatDuration, formatEta, formatRupiah } from './game/journey';
import { WORLD } from './game/worldMeta';
import { playTicketChime } from './game/audio';
import {
  computeGhostCarComparison,
  computeProvinceScorecard,
  CONFIGURABLE_INFRA_LINES,
  DAILY_MISSIONS,
  formatClock,
  getPersona,
  GHOST_CAR_ASSUMPTIONS,
  INFRA_META,
  PERSONAS,
} from './game/simulation';

const TOTAL_POINTS = TASKS.reduce((a, t) => a + t.points, 0);

const MODE_TEXT: Record<string, string> = { mrt: 'MRT', lrt: 'LRT', train: 'Kereta', tram: 'Trem', bus: 'Bus', angkot: 'Angkot' };

function rankFor(points: number): string {
  if (points >= 1200) return 'Arsitek Mobilitas';
  if (points >= 850) return 'Juara Mobilitas';
  if (points >= 550) return 'Penjelajah Provinsi';
  if (points >= 300) return 'Komuter Andal';
  if (points >= 120) return 'Penumpang Baru';
  return 'Warga Sambung';
}

// Isolated clock+comfort+wallet telemetry subscription so 1s clock ticks don't re-render the whole HUD.
function TelemetryPanel({
  city,
  area,
  wallet,
  personaLabel,
  messyMode,
  alertText,
  onBike,
  tappedIn,
  dayPassActive,
  ridingCode,
}: {
  city: string;
  area: string;
  wallet: number;
  personaLabel: string | null;
  messyMode: boolean;
  alertText: string | null;
  onBike: boolean;
  tappedIn: string | null;
  dayPassActive: boolean;
  ridingCode: string | null;
}) {
  const minute = useGame((s) => Math.floor(s.clockMinutes));
  const weather = useGame((s) => s.weather);
  const ruralNightService = useGame((s) => s.policies.ruralNightService);
  const comfort = useGame((s) => s.comfort);

  const mDay = ((minute % 1440) + 1440) % 1440;
  const ruralClosed = mDay >= 19 * 60 && !ruralNightService;
  const skyLabel =
    weather === 'rain'
      ? 'Hujan'
      : mDay >= 17 * 60 + 30 && mDay < 19 * 60
        ? 'Senja'
        : mDay >= 19 * 60 || mDay < 5 * 60 + 30
          ? 'Malam'
          : 'Cerah';

  const hasTags = !!(personaLabel || messyMode || alertText || onBike || tappedIn || dayPassActive || ridingCode || ruralClosed);

  return (
    <div className={`hud-card comfort-tone-${comfort.tone} ${comfort.fatigued ? 'is-fatigued' : ''}`}>
      <div className="hud-card-top">
        <div className="hud-loc">
          <span className="loc-dot" />
          <div>
            <div className="loc-city">{city}</div>
            <div className="loc-area">{area}</div>
          </div>
        </div>
        <div className={`hud-clock ${weather === 'rain' ? 'is-rain' : ''}`}>
          <b>{formatClock(minute)}</b>
          <span>{skyLabel}</span>
        </div>
      </div>

      <div className="hud-comfort-line">
        <b>{comfort.feelsLikeC}°C</b>
        <span className="comfort-meta">
          {comfort.surfaceLabel} · {comfort.coverLabel}
        </span>
        <span className="comfort-pct">{comfort.level}%</span>
      </div>
      <div className="comfort-track">
        <div className="comfort-fill" style={{ width: `${Math.max(0, Math.min(100, comfort.level))}%` }} />
      </div>

      <div className="hud-wallet-row">
        <span className="hud-wallet-label">Saldo</span>
        <b className="hud-wallet-val">{formatRupiah(wallet)}</b>
        {dayPassActive && <span className="hud-tag tag-pass">Terusan Aktif</span>}
        {tappedIn && <span className="hud-tag tag-tapin">Tap-In · {tappedIn}</span>}
      </div>

      {hasTags && (personaLabel || messyMode || alertText || onBike || ridingCode || ruralClosed) && (
        <div className="hud-tag-row">
          {ridingCode && <span className="hud-tag tag-ride">Armada {ridingCode}</span>}
          {onBike && <span className="hud-tag tag-bike">Sepeda</span>}
          {personaLabel && <span className="hud-tag tag-persona">{personaLabel}</span>}
          {messyMode && <span className="hud-tag tag-messy">Dunia Nyata</span>}
          {ruralClosed && <span className="hud-tag tag-alert">Angkot tutup</span>}
          {alertText && <span className="hud-tag tag-alert">{alertText}</span>}
        </div>
      )}
    </div>
  );
}

function MissionRemaining({ deadline }: { deadline: number }) {
  const remaining = useGame((s) => Math.max(0, Math.ceil(deadline - s.clockMinutes)));
  return <>{remaining}</>;
}

function MissionChip({ activeMission, onCancel }: { activeMission: NonNullable<ReturnType<typeof useGame.getState>['activeMission']>; onCancel: () => void }) {
  const missionRemaining = useGame((s) => Math.max(0, Math.ceil(activeMission.deadlineClock - s.clockMinutes)));
  return (
    <div className={`mission-chip ${missionRemaining <= 12 ? 'mission-urgent' : ''}`}>
      <div className="mission-chip-body">
        <span className="mission-chip-label">
          Misi · Sisa {missionRemaining} mnt (batas {formatClock(activeMission.deadlineClock)})
        </span>
        <b>{activeMission.def.title}</b>
        <span>
          {activeMission.stage === 'to-pickup'
            ? `Ambil muatan di ${activeMission.def.originStopName}`
            : `Antar ke ${activeMission.def.destinationStopName}`}
          {activeMission.def.cargoLabel ? ` · ${activeMission.def.cargoLabel}` : ''}
        </span>
      </div>
      <button className="journey-cancel" onClick={onCancel} title="Batalkan misi harian">
        Batal
      </button>
    </div>
  );
}

export function GameHud({ engine }: { engine: GameEngine }) {
  const phase = useGame((s) => s.phase);
  const city = useGame((s) => s.city);
  const area = useGame((s) => s.area);
  const perspective = useGame((s) => s.perspective);
  const locked = useGame((s) => s.locked);
  const showMap = useGame((s) => s.showMap);
  const showHelp = useGame((s) => s.showHelp);
  const showMissions = useGame((s) => s.showMissions);
  const showScorecard = useGame((s) => s.showScorecard);
  const ambientMuted = useGame((s) => s.ambientMuted);
  const riding = useGame((s) => s.riding);
  const activeJourney = useGame((s) => s.activeJourney);
  const journeyPicker = useGame((s) => s.journeyPicker);
  const waiting = useGame((s) => s.waiting);
  const prompt = useGame((s) => s.prompt);
  const onBike = useGame((s) => s.onBike);
  const tappedIn = useGame((s) => s.tappedIn);
  const dayPassActive = useGame((s) => s.dayPassActive);
  const disruptions = useGame((s) => s.disruptions);
  const messyMode = useGame((s) => s.messyMode);
  const persona = useGame((s) => s.persona);
  const stopBoard = useGame((s) => s.stopBoard);
  const activeMission = useGame((s) => s.activeMission);
  const ghostCarLast = useGame((s) => s.ghostCarLast);
  const toasts = useGame((s) => s.toasts);
  const tasks = useGame((s) => s.tasks);
  const points = useGame((s) => s.points);
  const wallet = useGame((s) => s.wallet);
  const journeyCount = useGame((s) => s.journeyCount);
  const distanceKm = useGame((s) => s.distanceKm);
  const closeOverlays = useGame((s) => s.closeOverlays);
  const toggleMap = useGame((s) => s.toggleMap);
  const toggleHelp = useGame((s) => s.toggleHelp);
  const toggleMissions = useGame((s) => s.toggleMissions);
  const toggleScorecard = useGame((s) => s.toggleScorecard);
  const toggleAmbientMute = useGame((s) => s.toggleAmbientMute);
  const cancelMission = useGame((s) => s.cancelMission);
  const dismissGhostCar = useGame((s) => s.dismissGhostCar);
  const dismissToast = useGame((s) => s.dismissToast);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [showGhostAssumptions, setShowGhostAssumptions] = useState(false);

  const mapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = mapRef.current;
    if (phase !== 'playing' || !el) return;
    let mm: Minimap | null = null;
    let cancelled = false;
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
  const anyModal = showMap || showHelp || showMissions || showScorecard || !!journeyPicker;

  const personaDef = getPersona(persona);
  const alertText = disruptions.floodCisambung
    ? 'Banjir Cisambung · D2 Putus'
    : disruptions.lrtSignalFault
      ? 'Gangguan Sinyal LRT L1'
      : disruptions.rushHourGridlock
        ? 'Macet Jam Sibuk'
        : null;

  return (
    <>
      {playing && (
        <div className="hud">
          <div className="hud-top-left">
            <TelemetryPanel
              city={city}
              area={area}
              wallet={wallet}
              personaLabel={persona !== 'umum' ? personaDef.badge : null}
              messyMode={messyMode}
              alertText={alertText}
              onBike={onBike}
              tappedIn={tappedIn}
              dayPassActive={dayPassActive}
              ridingCode={riding ? `${riding.modeLabel} ${riding.code}` : null}
            />

            {activeMission && <MissionChip activeMission={activeMission} onCancel={() => cancelMission()} />}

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
          </div>

          <div className="hud-top-right">
            <div className="minimap-box" ref={mapRef} />
            <div className="mini-btn-row">
              <button className="mini-btn" onClick={() => toggleMap()}>
                Peta <kbd>M</kbd>
              </button>
              <button className={`mini-btn ${activeMission ? 'mini-btn-active' : ''}`} onClick={() => toggleMissions()}>
                Misi <kbd>J</kbd>
              </button>
              <button className="mini-btn" onClick={() => toggleScorecard()}>
                Evaluasi <kbd>K</kbd>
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

            {stopBoard && !riding && !anyModal && (
              <div className="stop-board">
                <div className="stop-board-head">
                  <span className="stop-board-live" />
                  <span>Papan Jadwal · {stopBoard.stationName}</span>
                </div>
                <div className="stop-board-rows">
                  {stopBoard.entries.map((entry) => (
                    <div key={entry.lineCode} className="stop-board-row">
                      <span className="stop-board-code" style={{ background: entry.lineColor }}>
                        {entry.lineCode}
                      </span>
                      <span className="stop-board-line">
                        {entry.lineName}
                        {entry.infraTag ? <em className="stop-board-infra">{entry.infraTag}</em> : null}
                        {entry.tracks ? (
                          <em className={`stop-board-tracks${entry.tracks === 4 ? ' is-four' : ''}`}>
                            {entry.tracks} Jalur
                          </em>
                        ) : null}
                      </span>
                      <span className={`stop-board-eta status-${entry.status}`}>{entry.statusText}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {perspective === 'first' && <div className="crosshair" />}

          {!riding && !anyModal && (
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
                        : !tappedIn && (activeJourney.lineCode === 'K1' || activeJourney.lineCode === 'M1' || activeJourney.lineCode === 'M2' || activeJourney.lineCode === 'L1')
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
                    <div className="guide-main">
                      {activeMission
                        ? activeMission.stage === 'to-pickup'
                          ? `Misi: Menuju ${activeMission.def.originStopName}`
                          : `Misi: Antar ke ${activeMission.def.destinationStopName}`
                        : 'Naik angkutan atau ambil Misi Harian (J)'}
                    </div>
                    <div className="guide-sub">
                      {activeMission
                        ? <>{activeMission.def.title} · sisa <MissionRemaining deadline={activeMission.deadlineClock} /> menit</>
                        : 'Uji hidup tanpa mobil lewat misi harian & Evaluasi Provinsi (K)'}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          <div className={`toast-stack ${!riding && !anyModal ? 'toast-stack-below-guide' : ''}`}>
            {toasts.map((t) => (
              <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismissToast(t.id)}>
                {t.text}
              </div>
            ))}
          </div>

          {ghostCarLast && !anyModal && (
            <div className="ghost-card" onClick={() => dismissGhostCar()}>
              <div className="ghost-head">
                <span>VS MOBIL PRIBADI · {ghostCarLast.destinationName}</span>
                <div className="ghost-head-btns">
                  <button
                    className="ghost-assump-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowGhostAssumptions((v) => !v);
                    }}
                    title="Lihat cara perhitungan mobil vs transit"
                  >
                    Cara Hitung
                  </button>
                  <button
                    className="ghost-close"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissGhostCar();
                    }}
                  >
                    ×
                  </button>
                </div>
              </div>
              <div className="ghost-grid">
                <div>
                  <small>Transit ({ghostCarLast.transitDistanceKm} km)</small>
                  <b>{ghostCarLast.transitDurationMin} mnt · {ghostCarLast.transitFareRp === 0 ? 'Terusan' : formatRupiah(ghostCarLast.transitFareRp)}</b>
                  <span>{ghostCarLast.transitCo2Kg} kg CO₂</span>
                </div>
                <div>
                  <small>Mobil Langsung ({ghostCarLast.carDistanceKm} km)</small>
                  <b>{ghostCarLast.carDurationMin} mnt · {formatRupiah(ghostCarLast.carCostRp)}</b>
                  <span>{ghostCarLast.carCo2Kg} kg CO₂ · parkir {formatRupiah(ghostCarLast.parkingCostRp)}</span>
                </div>
              </div>
              <div className="ghost-verdict">
                {ghostCarLast.savedRp >= 0
                  ? `Hemat ${formatRupiah(ghostCarLast.savedRp)}`
                  : `Lebih mahal ${formatRupiah(Math.abs(ghostCarLast.savedRp))}`}
                {ghostCarLast.savedCo2Kg >= 0
                  ? ` · cegah ${ghostCarLast.savedCo2Kg} kg CO₂`
                  : ` · +${Math.abs(ghostCarLast.savedCo2Kg)} kg CO₂`}
                {ghostCarLast.timeDiffMin >= 0
                  ? ` · ${ghostCarLast.timeDiffMin} mnt lebih cepat`
                  : ` · +${Math.abs(ghostCarLast.timeDiffMin)} mnt lebih lama`}
              </div>
              {ghostCarLast.messyDelayMin > 0 && (
                <div className="ghost-messy-note">
                  Keterlambatan hari ini: +{ghostCarLast.messyDelayMin} mnt dibanding hari normal ({ghostCarLast.expectedNormalMin} mnt).
                </div>
              )}
              {showGhostAssumptions && (
                <ul className="ghost-assumptions" onClick={(e) => e.stopPropagation()}>
                  {GHOST_CAR_ASSUMPTIONS.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="hud-bottom-center">
            {!locked && !anyModal && <div className="lock-hint">Klik di layar untuk mengunci kursor &amp; melanjutkan</div>}
            {waiting && (
              <div className="waiting-pill">
                <span className="spinner" />
                {waiting}… <kbd>T</kbd> percepat
              </div>
            )}
            {riding && (
              <div className={`ride-bar ${riding.atDestination ? 'is-dest' : riding.approaching ? 'is-approaching' : ''}`}>
                <span className="ride-badge" style={{ background: riding.color }}>
                  {riding.code}
                </span>
                <div className="ride-info">
                  <div className="ride-head-row">
                    <span className="ride-name">{riding.name}</span>
                    <span className={`ride-eta ${riding.atStop ? 'is-here' : riding.approaching ? 'is-near' : ''}`}>
                      {riding.atStop ? 'Tiba' : `${riding.etaSec} dtk`}
                    </span>
                  </div>
                  <div className="ride-next">
                    {riding.atStop
                      ? riding.atDestination
                        ? `Tiba di tujuan: ${riding.atStop}`
                        : riding.isTransferStop
                          ? `Tiba di ${riding.atStop} · Transit ke ${riding.transferToCode}`
                          : `Berhenti di ${riding.atStop}`
                      : riding.approaching
                        ? `Segera tiba: ${riding.nextStop}`
                        : `Berikutnya: ${riding.nextStop}`}
                  </div>
                  {riding.upcomingStops.length > 0 && (
                    <div className="ride-strip">
                      {riding.upcomingStops.map((stItem, idx) => (
                        <span
                          key={`${stItem.id}-${idx}`}
                          className={`ride-stop-node ${idx === 0 ? 'is-next' : ''} ${stItem.isDestination ? 'is-goal' : ''} ${stItem.isTransfer ? 'is-xfer' : ''}`}
                        >
                          <i className="ride-stop-dot" />
                          <span>{stItem.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="ride-destination">
                    Tujuan {riding.destinationName}
                    {riding.legCount > 1 ? ` · Etape ${riding.legIndex + 1}/${riding.legCount}` : ''}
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
              <span className="task-head-title">Tugas Eksplorasi</span>
              <span className="task-head-right">
                <span className="task-score">
                  {points}/{TOTAL_POINTS} poin · {doneCount}/{TASKS.length}
                </span>
                <span className="task-caret">{tasksOpen ? '▾' : '▸'}</span>
              </span>
            </button>
            <div className="task-progress">
              <div className="task-progress-fill" style={{ width: `${Math.min(100, (points / TOTAL_POINTS) * 100)}%` }} />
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
              <kbd>J</kbd> misi
              <kbd>K</kbd> evaluasi
              <kbd>V</kbd> {perspective === 'third' ? 'orang ke-1' : 'orang ke-3'}
              <kbd>M</kbd> peta
              <kbd>H</kbd> bantuan
              <kbd>N</kbd> {ambientMuted ? 'suara mati' : 'suara'}
            </div>
          </div>
        </div>
      )}

      {playing && showMap && <MapOverlay engine={engine} onClose={closeOverlays} />}
      {playing && showMissions && <MissionsOverlay onClose={closeOverlays} />}
      {playing && showScorecard && <ScorecardOverlay engine={engine} onClose={closeOverlays} />}
      {playing && showHelp && <HelpOverlay onClose={closeOverlays} />}
      {playing && journeyPicker && <JourneyOverlay engine={engine} onClose={closeOverlays} />}
    </>
  );
}

function JourneyOverlay({ engine, onClose }: { engine: GameEngine; onClose: () => void }) {
  const picker = useGame((s) => s.journeyPicker);
  const wallet = useGame((s) => s.wallet);
  const tappedIn = useGame((s) => s.tappedIn);
  const dayPassActive = useGame((s) => s.dayPassActive);
  const policies = useGame((s) => s.policies);
  const disruptions = useGame((s) => s.disruptions);
  const infra = useGame((s) => s.infra);
  const persona = useGame((s) => s.persona);
  const topUp = useGame((s) => s.topUp);
  const buyDayPass = useGame((s) => s.buyDayPass);
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => refresh((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!picker) return null;
  const options = engine.getJourneyOptions(picker.stopId);
  const isRailStation = picker.lineCode === 'K1' || picker.lineCode === 'M1' || picker.lineCode === 'M2' || picker.lineCode === 'L1';
  const personaDef = getPersona(persona);
  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card journey-card" onClick={(event) => event.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <div className="journey-eyebrow">
              {picker.fromKiosk ? 'Mesin Tiket & Kartu Sambung · Loket KMT' : 'Rencana perjalanan'}
            </div>
            <h2>{picker.fromKiosk ? 'Tiket, Terusan Harian & Isi Saldo' : 'Mau ke mana?'}</h2>
            <p>
              Berangkat dari {picker.stopName} · lin {picker.lineCode}
              {policies.integratedFare ? ' · Tarif Terintegrasi aktif (maks Rp10.000)' : ''}
              {personaDef.fareMult < 1 ? ` · Subsidi ${personaDef.badge} 50%` : ''}
            </p>
          </div>
          <div className="journey-head-actions">
            <div className="journey-wallet">Saldo <b>{formatRupiah(wallet)}</b></div>
            <button className="overlay-close" onClick={onClose}>Tutup <kbd>Esc</kbd></button>
          </div>
        </div>
        {(picker.fromKiosk || wallet < 10000 || isRailStation || !dayPassActive) && (
          <div className="kiosk-bar">
            <div className="kiosk-card">
              <span className="kiosk-card-badge">KMT</span>
              <div>
                <div className="kiosk-card-title">Kartu Multi Trip · Sambung</div>
                <div className="kiosk-card-sub">
                  {dayPassActive
                    ? 'Tiket Terusan Harian AKTIF (semua perjalanan gratis hari ini)'
                    : tappedIn
                      ? `Status: Sudah Tap-In (${tappedIn})`
                      : 'Status: Siap Tap-In di Gerbang Tiket'}
                </div>
              </div>
            </div>
            <div className="kiosk-actions">
              {!dayPassActive && (
                <button
                  className="kiosk-pass"
                  onClick={() => {
                    if (buyDayPass()) playTicketChime();
                  }}
                >
                  Tiket Terusan ({formatRupiah(DAY_PASS_PRICE)})
                </button>
              )}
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
          </div>
        )}
        <div className="journey-options">
          {options.map((option) => {
            const route = option.plan.legs.map((leg) => leg.code).join(' → ');
            const effectiveFare = dayPassActive ? 0 : option.plan.totalFare;
            const affordable = effectiveFare <= wallet;
            const ghost = computeGhostCarComparison(
              option.plan,
              Math.max(2, Math.round(option.plan.totalDuration * 0.25)),
              effectiveFare,
              policies,
              dayPassActive,
              disruptions,
              infra,
            );
            const noService = !Number.isFinite(option.eta);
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
                    <span className="journey-fare">{dayPassActive ? 'Terusan' : formatRupiah(effectiveFare)}</span>
                  </span>
                  <span className="journey-option-route">
                    {route}{option.plan.transfers > 0 ? ` · ${option.plan.transfers} transfer` : ' · langsung'}
                  </span>
                  <span className="journey-option-meta">
                    {formatDuration(option.plan.totalDuration)} ·{' '}
                    {noService ? 'Tutup / terputus' : `Kendaraan ${formatEta(option.eta)}`}
                    {' · '}Hemat {formatRupiah(ghost.savedRp)} vs mobil
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="journey-footer">
          {isRailStation
            ? 'Jangan lupa Tap-In Kartu Sambung di turnstile gerbang stasiun sebelum naik Kereta, MRT, atau LRT.'
            : 'Tarif dibayar saat naik. Gunakan Evaluasi (K) untuk mengaktifkan tarif terintegrasi atau angkot malam.'}
        </div>
      </div>
    </div>
  );
}

function MissionsOverlay({ onClose }: { onClose: () => void }) {
  const activeMission = useGame((s) => s.activeMission);
  const missionsCompleted = useGame((s) => s.missionsCompleted);
  const missionsFailed = useGame((s) => s.missionsFailed);
  const persona = useGame((s) => s.persona);
  const setPersona = useGame((s) => s.setPersona);
  const clockMinutes = useGame((s) => s.clockMinutes);
  const jumpToEvening = useGame((s) => s.jumpToEvening);
  const startMission = useGame((s) => s.startMission);
  const cancelMission = useGame((s) => s.cancelMission);
  const curPersona = getPersona(persona);

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card mission-modal" onClick={(e) => e.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <div className="journey-eyebrow">KEHIDUPAN SEHARI-HARI TANPA MOBIL</div>
            <h2>Misi Harian Warga</h2>
            <p>
              Selesai: {missionsCompleted} · Gagal tepat waktu: {missionsFailed} · Jam {formatClock(clockMinutes)}
            </p>
          </div>
          <div className="overlay-head-actions">
            <button className="policy-toggle" onClick={() => jumpToEvening()} title="Uji jam sibuk sore sebelum pkl 19:00">
              Uji 18:45
            </button>
            <button className="overlay-close" onClick={onClose}>
              Tutup <kbd>J</kbd>
            </button>
          </div>
        </div>

        <div className="persona-strip">
          <div className="persona-strip-label">
            <b>Profil Warga:</b> {curPersona.summary}
          </div>
          <div className="persona-pills">
            {PERSONAS.map((p) => (
              <button
                key={p.id}
                className={`persona-pill ${persona === p.id ? 'active' : ''}`}
                onClick={() => setPersona(p.id)}
              >
                {p.badge}
              </button>
            ))}
          </div>
        </div>

        <div className="mission-grid">
          {DAILY_MISSIONS.map((m) => {
            const isCurrent = activeMission?.def.id === m.id;
            const totalReward = m.rewardRp + curPersona.missionBonusRp;
            return (
              <div key={m.id} className={`mission-card ${isCurrent ? 'mission-card-active' : ''}`}>
                <div className="mission-card-top">
                  <b>{m.title}</b>
                  <span className="mission-reward">+{formatRupiah(totalReward)}</span>
                </div>
                <p className="mission-story">{m.story}</p>
                <div className="mission-tags">
                  <span>{m.originStopName} → {m.destinationStopName}</span>
                  <span>Batas {m.budgetMinutes} mnt</span>
                  {m.heavyCargo && <span className="tag-heavy">Muatan berat (wajib transit)</span>}
                  {m.recommendedHour && <span className="tag-time">{m.recommendedHour}</span>}
                </div>
                <div className="mission-card-actions">
                  {isCurrent ? (
                    <button className="mission-btn-cancel" onClick={() => cancelMission()}>
                      Batalkan Misi Ini
                    </button>
                  ) : (
                    <button className="mission-btn" onClick={() => startMission(m.id)}>
                      Ambil Misi (+{m.points} poin)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ScorecardOverlay({ engine, onClose }: { engine: GameEngine; onClose: () => void }) {
  const policies = useGame((s) => s.policies);
  const setPolicy = useGame((s) => s.setPolicy);
  const disruptions = useGame((s) => s.disruptions);
  const setDisruption = useGame((s) => s.setDisruption);
  const infra = useGame((s) => s.infra);
  const setInfra = useGame((s) => s.setInfra);
  const messyMode = useGame((s) => s.messyMode);
  const setMessyMode = useGame((s) => s.setMessyMode);
  const toggleBadDay = useGame((s) => s.toggleBadDay);
  const persona = useGame((s) => s.persona);
  const setPersona = useGame((s) => s.setPersona);
  const clockMinutes = useGame((s) => s.clockMinutes);
  const jumpToMidday = useGame((s) => s.jumpToMidday);
  const jumpToEvening = useGame((s) => s.jumpToEvening);
  const weather = useGame((s) => s.weather);
  const toggleWeather = useGame((s) => s.toggleWeather);
  const missionsCompleted = useGame((s) => s.missionsCompleted);
  const missionsFailed = useGame((s) => s.missionsFailed);
  const comfort = useGame((s) => s.comfort);

  const card = computeProvinceScorecard(policies, clockMinutes, missionsCompleted, missionsFailed, disruptions, persona, infra, weather);
  const shadeHourBucket = Math.floor((((clockMinutes % 1440) + 1440) % 1440) / 30);
  const shadeStats = useMemo(
    () => engine.getNetworkShadeStats(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, shadeHourBucket, infra, policies],
  );
  const curPersona = getPersona(persona);
  const badDayActive =
    disruptions.floodCisambung && disruptions.lrtSignalFault && disruptions.rushHourGridlock && weather === 'rain';
  const budgetBalance = card.budget.balanceRp;

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card scorecard-modal" onClick={(e) => e.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <div className="journey-eyebrow">EKSPERIMEN "BAGAIMANA JIKA?" · SKOR &amp; APBD PROVINSI</div>
            <h2>Evaluasi &amp; Kebijakan Jaringan</h2>
            <p>Nilai dihitung dari keberhasilan 12 perjalanan warga lintas profil dan keseimbangan anggaran APBD harian.</p>
          </div>
          <button className="overlay-close" onClick={onClose}>
            Tutup <kbd>K</kbd>
          </button>
        </div>

        <div className="score-banner">
          <div className={`score-grade grade-${card.carFreeGrade[0].toLowerCase()}`}>{card.carFreeGrade}</div>
          <div className="score-banner-main">
            <div className="score-banner-toprow">
              <div className="score-banner-title">Kelayakan Hidup Tanpa Mobil Pribadi</div>
              <div className={`budget-pill ${card.budget.overBudget ? 'budget-deficit' : 'budget-surplus'}`}>
                APBD Harian: {budgetBalance < 0 ? '−' : '+'}
                {formatRupiah(Math.abs(budgetBalance))}
              </div>
            </div>
            <p className="score-banner-desc">{card.verdictSummary}</p>
          </div>
        </div>

        <div className="persona-strip">
          <div className="persona-strip-label">
            <b>Profil Bermain ({curPersona.name}):</b> {curPersona.tag}
          </div>
          <div className="persona-pills">
            {PERSONAS.map((p) => (
              <button
                key={p.id}
                className={`persona-pill ${persona === p.id ? 'active' : ''}`}
                onClick={() => setPersona(p.id)}
              >
                {p.badge}
              </button>
            ))}
          </div>
        </div>

        <div className="score-metrics">
          <div className="score-stat">
            <span>Keberhasilan Uji Warga</span>
            <b>{card.outcomePassRatePct}%</b>
            <small>{card.passedBenchmarkCount}/{card.totalBenchmarkCount} perjalanan tepat waktu &amp; biaya</small>
          </div>
          <div className="score-stat">
            <span>Jangkauan &lt; 30 Mnt</span>
            <b>{card.reachableWithin30Pct}%</b>
            <small>bobot populasi 4 simpul utama</small>
          </div>
          <div className="score-stat">
            <span>Tunggu Kota / Desa</span>
            <b>{card.avgUrbanWaitMin} / {card.avgRuralWaitMin} mnt</b>
            <small>
              {card.crowdedLines.length > 0
                ? `Padat: ${card.crowdedLines.join(', ')}`
                : card.ruralEveningActive
                  ? 'Desa aktif s.d. 23:30'
                  : 'Desa tutup pkl 19:00'}
            </small>
          </div>
          <div className="score-stat">
            <span>Pemulihan Tarif APBD</span>
            <b>{card.fareboxRecoveryPct}%</b>
            <small>Tiket {formatRupiah(card.budget.fareRevenueRp)} / Biaya {formatRupiah(card.budget.operatingCostRp)}</small>
          </div>
        </div>

        {shadeStats && (
          <div className="shade-audit-strip">
            <div className="shade-audit-main">
              <b>Peneduh &amp; Kenyamanan Trotoar Menuju Halte</b>
              <span>
                Rata-rata teduh akses halte <b>{shadeStats.avgStopShadePct}%</b> · {shadeStats.exposedStopsCount}/{shadeStats.totalSampledStops} halte minim peneduh · Saat ini <b>{comfort.feelsLikeC}°C</b> ({comfort.surfaceLabel}, {comfort.coverLabel})
              </span>
            </div>
            <span className={`comfort-badge tone-${comfort.tone}`}>{comfort.level}%</span>
          </div>
        )}

        <div className={`budget-panel ${card.budget.overBudget ? 'over' : ''}`}>
          <div className="budget-panel-head">
            <b>Anggaran Publik Harian (APBD Mobilitas)</b>
            <span>
              Dana Masuk {formatRupiah(card.budget.totalRevenueRp)} (Subsidi {formatRupiah(card.budget.subsidyPoolRp)} + Tiket{' '}
              {formatRupiah(card.budget.fareRevenueRp)}) vs Biaya {formatRupiah(card.budget.operatingCostRp)}
            </span>
          </div>
          <div className="budget-breakdown">
            {card.budget.costBreakdown.map((item) => (
              <span key={item.label} className="budget-chip">
                {item.label}: <b>{formatRupiah(item.amountRp)}</b>
              </span>
            ))}
          </div>
        </div>

        <div className="policy-section">
          <h3>Siapa yang Tertinggal? · Hasil Uji Nyata Kelompok Warga</h3>
          <div className="impact-grid">
            {card.personaImpacts.map((imp) => (
              <div key={imp.id} className={`impact-card impact-${imp.status.toLowerCase()}`}>
                <div className="impact-top">
                  <b>{imp.name}</b>
                  <span className={`impact-badge badge-${imp.status.toLowerCase()}`}>{imp.status}</span>
                </div>
                <p>{imp.note}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="policy-section">
          <h3>Tipe Infrastruktur Koridor (Terlihat di 3D · Pengaruh Kecepatan, Macet &amp; APBD)</h3>
          <div className="policy-list">
            {CONFIGURABLE_INFRA_LINES.map((cfg) => {
              const current = infra[cfg.lineId] ?? 'at-grade';
              return (
                <div key={cfg.lineId} className="policy-row">
                  <div>
                    <b>{cfg.code} · {cfg.name}</b>
                    <p>
                      {INFRA_META[current].desc} · Biaya: <b>{INFRA_META[current].dailyCostRp === 0 ? 'Rp0/hari' : `${formatRupiah(INFRA_META[current].dailyCostRp)}/hari`}</b>
                    </p>
                  </div>
                  <div className="policy-seg">
                    {cfg.options.map((opt) => (
                      <button
                        key={opt}
                        className={current === opt ? 'active' : ''}
                        onClick={() => setInfra(cfg.lineId, opt)}
                      >
                        {INFRA_META[opt].short}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="policy-section">
          <h3>Ubah Kebijakan Operasi &amp; Tarif</h3>
          <div className="policy-list">
            <div className="policy-row">
              <div>
                <b>Armada Angkot Pedesaan (D1–D3)</b>
                <p>Tambah unit dari 1 → 3 angkot per lin untuk memangkas tunggu &amp; kepadatan (+Rp950rb/tingkat).</p>
              </div>
              <div className="policy-seg">
                {([0, 1, 2] as const).map((level) => (
                  <button
                    key={level}
                    className={policies.ruralFleetBoost === level ? 'active' : ''}
                    onClick={() => setPolicy('ruralFleetBoost', level)}
                  >
                    {level + 1} unit
                  </button>
                ))}
              </div>
            </div>

            <div className="policy-row">
              <div>
                <b>Perpanjang Angkot Desa s.d. 23:30 (+Rp1,35jt/hari)</b>
                <p>Mencegah warga &amp; pekerja shift malam terdampar setelah pkl 19:00.</p>
              </div>
              <button
                className={`policy-toggle ${policies.ruralNightService ? 'on' : ''}`}
                onClick={() => setPolicy('ruralNightService', !policies.ruralNightService)}
              >
                {policies.ruralNightService ? 'Aktif (23:30)' : 'Tutup 19:00'}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>Tarif Terintegrasi &amp; Batas Rp10.000 (+Rp1,4jt kompensasi)</b>
                <p>Diskon 50% etape transfer agar perjalanan kota–desa tetap terjangkau warga.</p>
              </div>
              <button
                className={`policy-toggle ${policies.integratedFare ? 'on' : ''}`}
                onClick={() => setPolicy('integratedFare', !policies.integratedFare)}
              >
                {policies.integratedFare ? 'Aktif' : 'Tarif Normal'}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>Jalur Khusus Semua Bus/Trem (+Rp1,35jt/hari)</b>
                <p>Mengaktifkan lajur merah khusus pada B1, B2, dan T1 sekaligus (+22% kecepatan &amp; bebas macet).</p>
              </div>
              <button
                className={`policy-toggle ${policies.urbanPriority ? 'on' : ''}`}
                onClick={() => setPolicy('urbanPriority', !policies.urbanPriority)}
              >
                {policies.urbanPriority ? 'Aktif (BRT)' : 'Nonaktif'}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>Cuaca &amp; Simulasi Jam (Kini {formatClock(clockMinutes)})</b>
                <p>Uji panas terik siang (12:30), hujan 3D, atau lompat ke 18:45 menjelang batas angkot desa.</p>
              </div>
              <div className="policy-actions-inline">
                <button className="policy-toggle" onClick={() => jumpToMidday()}>
                  Uji 12:30
                </button>
                <button className="policy-toggle" onClick={() => jumpToEvening()}>
                  Uji 18:45
                </button>
                <button className={`policy-toggle ${weather === 'rain' ? 'on' : ''}`} onClick={() => toggleWeather()}>
                  {weather === 'rain' ? 'Hujan 3D' : 'Cerah'}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="policy-section">
          <h3>Uji Gangguan &amp; Mode Dunia Nyata (Messy Mode)</h3>
          <div className="policy-list">
            <div className="policy-row policy-row-messy">
              <div>
                <b>Preset Cepat: Hari Buruk &amp; Gangguan Acak Selama Bermain</b>
                <p>Aktifkan semua krisis sekaligus untuk uji ketahanan, atau nyalakan Mode Acak agar banjir, sinyal, kepadatan &amp; macet muncul tak terduga saat bermain.</p>
              </div>
              <div className="policy-actions-inline">
                <button className={`policy-toggle ${badDayActive ? 'danger' : ''}`} onClick={() => toggleBadDay()}>
                  {badDayActive ? 'Reset Hari Buruk' : 'Hari Buruk!'}
                </button>
                <button className={`policy-toggle ${messyMode ? 'on' : ''}`} onClick={() => setMessyMode(!messyMode)}>
                  {messyMode ? 'Mode Acak: ON' : 'Mode Acak: OFF'}
                </button>
              </div>
            </div>

            <div className="policy-row">
              <div>
                <b>Banjir Sungai Cisambung (Putus Angkot D2)</b>
                <p>Menangguhkan rute timur D2 sehingga warga timur wajib memutar lewat Kereta K1.</p>
              </div>
              <button
                className={`policy-toggle ${disruptions.floodCisambung ? 'danger' : ''}`}
                onClick={() => setDisruption('floodCisambung', !disruptions.floodCisambung)}
              >
                {disruptions.floodCisambung ? 'Banjir Aktif' : 'Normal'}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>Gangguan Sinyal LRT L1</b>
                <p>Memperlambat LRT L1 secara langsung di peta &amp; 3D (terowongan bawah tanah lebih kebal gangguan).</p>
              </div>
              <button
                className={`policy-toggle ${disruptions.lrtSignalFault ? 'danger' : ''}`}
                onClick={() => setDisruption('lrtSignalFault', !disruptions.lrtSignalFault)}
              >
                {disruptions.lrtSignalFault ? 'Gangguan L1' : 'Normal'}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>Macet Total Jam Sibuk Jalan Raya</b>
                <p>Memperlambat mobil pribadi (14 km/jam) dan lin sebidang — lin BRT, Layang, dan Bawah Tanah tetap lancar.</p>
              </div>
              <button
                className={`policy-toggle ${disruptions.rushHourGridlock ? 'danger' : ''}`}
                onClick={() => setDisruption('rushHourGridlock', !disruptions.rushHourGridlock)}
              >
                {disruptions.rushHourGridlock ? 'Macet Total' : 'Lancar'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MapOverlay({ engine, onClose }: { engine: GameEngine; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size] = useState(() =>
    Math.max(300, Math.min(540, Math.floor(Math.min(window.innerWidth * 0.72, window.innerHeight * 0.54)))),
  );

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
              Model Provinsi Banten · Skala {WORLD.loreAreaKm2.toLocaleString('id-ID')} km² · {LINES.length} lin transit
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
                Berlari (nonaktif saat membawa muatan berat)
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
                Naik / turun transit, pinjam sepeda, beli kopi (Rp5.000)
              </li>
              <li>
                <span>
                  <kbd>T</kbd>
                </span>
                Percepat waktu tunggu di halte (×5)
              </li>
              <li>
                <span>
                  <kbd>X</kbd>
                </span>
                Batalkan rencana perjalanan atau menunggu
              </li>
              <li>
                <span>
                  <kbd>J</kbd> / <kbd>K</kbd>
                </span>
                Misi Harian / Evaluasi &amp; Kebijakan Provinsi
              </li>
              <li>
                <span>
                  <kbd>V</kbd> / <kbd>M</kbd>
                </span>
                Ganti kamera / Peta jaringan lengkap
              </li>
              <li>
                <span>
                  <kbd>H</kbd> / <kbd>N</kbd>
                </span>
                Bantuan / Bisukan suara ambient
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
            <h3>Naik Transportasi &amp; Ekonomi</h3>
            <ol className="help-steps">
              <li>Dekati halte, Mesin Tiket, atau Gerbang Tiket stasiun sesuai lingkaran berwarna di lantai.</li>
              <li>
                Untuk Kereta (K1), MRT (M1/M2), dan LRT (L1), masuk lewat gedung stasiun → ruang tunggu → Mesin Tiket
                (Tiket Terusan Harian Rp18.000 atau isi saldo) → Tap-In di Gerbang Tiket (<kbd>E</kbd>). Palang gerbang
                benar-benar terkunci bila belum Tap-In, dan Tap-Out otomatis saat keluar.
              </li>
              <li>
                Angkot desa (D1–D3) berfrekuensi jarang dan berhenti beroperasi pkl 19:00 kecuali diubah di menu Evaluasi (<kbd>K</kbd>).
              </li>
              <li>
                Kerjakan Misi Harian (<kbd>J</kbd>) untuk penghasilan tambahan dan lihat perbandingan biaya vs mobil pribadi.
              </li>
            </ol>
            <h3>Sepeda Bersama</h3>
            <p className="help-p">
              Di dock hijau (<span className="inline-dot" style={{ background: '#22c55e' }} />) tekan <kbd>E</kbd>{' '}
              untuk meminjam sepeda. Cocok untuk jarak awal/akhir (lebih lambat dari bus/trem, dan tidak bisa dipakai saat membawa muatan berat).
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
          <span>Progres, saldo, kebijakan, dan posisi terakhir tersimpan otomatis di peramban ini.</span>
          <button className="help-reset" onClick={() => resetProgress()}>
            Reset progres
          </button>
        </div>
      </div>
    </div>
  );
}


