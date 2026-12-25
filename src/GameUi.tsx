import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { DAY_PASS_PRICE, TASKS, useGame, type Lang } from './game/store';
import type { GameEngine } from './game/engine';
import { Minimap } from './game/minimap';
import { LINES } from './game/transit';
import { formatDuration, formatEta, formatRupiah } from './game/journey';
import { WORLD } from './game/worldMeta';
import { playTicketChime } from './game/audio';
import {
  GHOST_ASSUMPTIONS_EN,
  infraText,
  localeFor,
  localizeBoardStatus,
  localizeBudgetLabel,
  localizeCover,
  localizeImpactNote,
  localizeImpactStatus,
  localizeInfraTag,
  localizeLineName,
  localizeStopArea,
  localizeSurface,
  localizeVerdict,
  missionText,
  modeLabel,
  personaText,
  rankLabel,
  skyLabel,
  taskText,
  UI,
} from './game/i18n';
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
  const lang = useGame((s) => s.lang);
  const t = UI[lang];

  const mDay = ((minute % 1440) + 1440) % 1440;
  const ruralClosed = mDay >= 22 * 60 && !ruralNightService;
  const sky = skyLabel(weather, mDay, lang);
  const hasTags = !!(personaLabel || messyMode || alertText || onBike || tappedIn || dayPassActive || ridingCode || ruralClosed);

  return (
    <div className={`hud-card comfort-tone-${comfort.tone} ${comfort.fatigued ? 'is-fatigued' : ''}`}>
      <div className="hud-card-top">
        <div className="hud-loc">
          <span className="loc-dot" />
          <div>
            <div className="loc-city">{localizeStopArea(city, lang)}</div>
            <div className="loc-area">{localizeStopArea(area, lang)}</div>
          </div>
        </div>
        <div className={`hud-clock ${weather === 'rain' ? 'is-rain' : ''}`}>
          <b>{formatClock(minute)}</b>
          <span>{sky}</span>
        </div>
      </div>

      <div className="hud-comfort-line">
        <b>{comfort.feelsLikeC}°C</b>
        <span className="comfort-meta">
          {localizeSurface(comfort.surfaceLabel, lang)} · {localizeCover(comfort.coverLabel, lang)}
        </span>
        <span className="comfort-pct">{comfort.level}%</span>
      </div>
      <div className="comfort-track">
        <div className="comfort-fill" style={{ width: `${Math.max(0, Math.min(100, comfort.level))}%` }} />
      </div>

      <div className="hud-wallet-row">
        <span className="hud-wallet-label">{t.wallet}</span>
        <b className="hud-wallet-val">{formatRupiah(wallet, lang)}</b>
        {dayPassActive && <span className="hud-tag tag-pass">{t.dayPassActive}</span>}
        {tappedIn && <span className="hud-tag tag-tapin">{t.tapIn} · {tappedIn}</span>}
      </div>

      {hasTags && (personaLabel || messyMode || alertText || onBike || ridingCode || ruralClosed) && (
        <div className="hud-tag-row">
          {ridingCode && <span className="hud-tag tag-ride">{t.fleet} {ridingCode}</span>}
          {onBike && <span className="hud-tag tag-bike">{t.bike}</span>}
          {personaLabel && <span className="hud-tag tag-persona">{personaLabel}</span>}
          {messyMode && <span className="hud-tag tag-messy">{t.messyMode}</span>}
          {ruralClosed && <span className="hud-tag tag-alert">{t.angkotClosed}</span>}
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

function MissionChip({
  activeMission,
  onCancel,
}: {
  activeMission: NonNullable<ReturnType<typeof useGame.getState>['activeMission']>;
  onCancel: () => void;
}) {
  const missionRemaining = useGame((s) => Math.max(0, Math.ceil(activeMission.deadlineClock - s.clockMinutes)));
  const lang = useGame((s) => s.lang);
  const t = UI[lang];
  const mt = missionText(activeMission.def.id, lang);

  return (
    <div className={`mission-chip ${missionRemaining <= 12 ? 'mission-urgent' : ''}`}>
      <div className="mission-chip-body">
        <span className="mission-chip-label">
          {t.missionLabel} · {t.missionLeft} {missionRemaining} {t.missionMin} ({t.missionLimit}{' '}
          {formatClock(activeMission.deadlineClock)})
        </span>
        <b>{mt.title}</b>
        <span>
          {activeMission.stage === 'to-pickup'
            ? `${t.missionPickup} ${activeMission.def.originStopName}`
            : `${t.missionDropoff} ${activeMission.def.destinationStopName}`}
          {mt.cargoLabel ? ` · ${mt.cargoLabel}` : ''}
        </span>
      </div>
      <button className="journey-cancel" onClick={onCancel} title={t.missionCancelTitle}>
        {t.cancel}
      </button>
    </div>
  );
}

function formatDurationShort(sec: number, lang: Lang): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}${lang === 'en' ? 's' : ' dtk'}`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}${lang === 'en' ? 'm' : ' mnt'} ${rem}${lang === 'en' ? 's' : ' dtk'}`;
}

function VillageDayChip({
  onCancel,
  onOpenSummary,
}: {
  onCancel: () => void;
  onOpenSummary: () => void;
}) {
  const vd = useGame((s) => s.villageDay);
  const clock = useGame((s) => s.clockMinutes);
  const lang = useGame((s) => s.lang);
  const en = lang === 'en';
  if (vd.stage === 'idle') return null;

  const isDone = vd.stage === 'done';
  const isLateForSchool = vd.stage === 'to-school' && clock > vd.schoolDeadlineMin;
  const isPastCutoff = vd.stage !== 'done' && clock >= vd.cutoffMin;

  const stageTitle =
    vd.stage === 'to-school'
      ? en
        ? '1/3 · Reach North Campus'
        : '1/3 · Ke Kampus Utara'
      : vd.stage === 'to-market'
        ? en
          ? '2/3 · Buy groceries at Old Market'
          : '2/3 · Belanja di Pasar Lama'
        : vd.stage === 'to-home'
          ? en
            ? '3/3 · Carry groceries home'
            : '3/3 · Pulang bawa belanjaan'
          : en
            ? 'Village Day Complete'
            : 'Hari Desa Selesai';

  const stageSub =
    vd.stage === 'to-school'
      ? en
        ? 'Class starts 09:00 · via L1 Kampus Utara'
        : 'Kelas mulai 09:00 · lewat L1 Kampus Utara'
      : vd.stage === 'to-market'
        ? en
          ? 'Via M2 Pasar Lama · walk 65 m to door'
          : 'Lewat M2 Pasar Lama · jalan 65 m ke pintu'
        : vd.stage === 'to-home'
          ? en
            ? `Angkot ends ${formatClock(vd.cutoffMin)} · D3 Desa Cikaret`
            : `Angkot tutup ${formatClock(vd.cutoffMin)} · D3 Desa Cikaret`
          : en
            ? 'Click to view Day Summary'
            : 'Klik untuk lihat Ringkasan Hari';

  return (
    <div
      className={`mission-chip ${isLateForSchool || isPastCutoff ? 'mission-urgent' : ''}`}
      style={{
        borderColor: isDone ? '#10b981' : isLateForSchool || isPastCutoff ? '#f59e0b' : '#f97316',
        cursor: isDone ? 'pointer' : undefined,
      }}
      onClick={isDone ? onOpenSummary : undefined}
    >
      <div className="mission-chip-body">
        <span className="mission-chip-label">
          {en ? 'VILLAGE DAY' : 'HARI DESA'}
          {vd.carryingGoods ? (en ? ' · CARRYING LOAD' : ' · BAWA BELANJAAN') : ''}
          {!isDone ? ` · ${formatDurationShort(vd.walkSec, lang)}` : ''}
        </span>
        <b>{stageTitle}</b>
        <span>{stageSub}</span>
      </div>
      <button
        className="journey-cancel"
        onClick={(e) => {
          e.stopPropagation();
          onCancel();
        }}
        title={en ? 'Close Village Day' : 'Tutup Hari Desa'}
      >
        ×
      </button>
    </div>
  );
}

function VillageDaySummaryOverlay({
  onClose,
  onRestart,
}: {
  onClose: () => void;
  onRestart: () => void;
}) {
  const vd = useGame((s) => s.villageDay);
  const lang = useGame((s) => s.lang);
  const en = lang === 'en';
  if (!vd.summaryOpen) return null;

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div
        className="overlay-card max-w-md w-full p-5 rounded-2xl bg-slate-900/95 border border-slate-700/80 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <div className="text-[11px] font-bold tracking-widest uppercase text-amber-400">
              {en ? 'End-of-Day Summary' : 'Ringkasan Hari Desa'}
            </div>
            <h2 className="text-xl font-bold mt-0.5">
              {en ? 'Home → School → Market → Home' : 'Rumah → Kampus → Pasar → Rumah'}
            </h2>
          </div>
          <button
            className="text-slate-400 hover:text-white text-xl leading-none px-1.5 py-0.5"
            onClick={onClose}
            aria-label={en ? 'Close' : 'Tutup'}
          >
            ×
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 mb-4">
          <div className="rounded-xl bg-slate-800/80 border border-slate-700/60 p-3">
            <div className="text-[11px] text-slate-400 uppercase tracking-wide">{en ? 'Walking Time' : 'Waktu Jalan'}</div>
            <div className="text-lg font-bold text-sky-300 mt-0.5">{formatDurationShort(vd.walkSec, lang)}</div>
          </div>
          <div className="rounded-xl bg-slate-800/80 border border-slate-700/60 p-3">
            <div className="text-[11px] text-slate-400 uppercase tracking-wide">{en ? 'Waiting Time' : 'Waktu Tunggu'}</div>
            <div className="text-lg font-bold text-amber-300 mt-0.5">{formatDurationShort(vd.waitSec, lang)}</div>
          </div>
          <div className="rounded-xl bg-slate-800/80 border border-slate-700/60 p-3">
            <div className="text-[11px] text-slate-400 uppercase tracking-wide">{en ? 'Total Fare' : 'Total Ongkos'}</div>
            <div className="text-lg font-bold text-emerald-300 mt-0.5">{formatRupiah(vd.fareRp, lang)}</div>
          </div>
          <div className="rounded-xl bg-slate-800/80 border border-slate-700/60 p-3">
            <div className="text-[11px] text-slate-400 uppercase tracking-wide">{en ? 'Arrived Home' : 'Tiba di Rumah'}</div>
            <div className={`text-lg font-bold mt-0.5 ${vd.gotHome && !vd.reachedAfterCutoff ? 'text-emerald-400' : 'text-amber-400'}`}>
              {vd.endedAtMin !== null ? formatClock(vd.endedAtMin) : '—'}
            </div>
          </div>
        </div>

        <div className="space-y-2 text-sm mb-5">
          <div className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-slate-800/50">
            <span className="text-slate-300">{en ? 'Class start (09:00)' : 'Jam masuk kampus (09:00)'}</span>
            <span className={vd.arrivedSchoolOnTime ? 'font-semibold text-emerald-400' : 'font-semibold text-amber-400'}>
              {vd.arrivedSchoolOnTime
                ? en ? 'On time' : 'Tepat waktu'
                : en ? 'Late' : 'Terlambat'}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-slate-800/50">
            <span className="text-slate-300">{en ? 'Groceries carried home' : 'Belanjaan dibawa pulang'}</span>
            <span className={vd.boughtMarketGoods ? 'font-semibold text-emerald-400' : 'font-semibold text-slate-400'}>
              {vd.boughtMarketGoods ? (en ? 'Yes' : 'Ya') : (en ? 'No' : 'Tidak')}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-slate-800/50">
            <span className="text-slate-300">{en ? `Before last angkot (${formatClock(vd.cutoffMin)})` : `Sebelum angkot tutup (${formatClock(vd.cutoffMin)})`}</span>
            <span className={vd.gotHome && !vd.reachedAfterCutoff ? 'font-semibold text-emerald-400' : 'font-semibold text-amber-400'}>
              {vd.gotHome && !vd.reachedAfterCutoff
                ? en ? 'Got home!' : 'Tepat waktu!'
                : en ? 'After cutoff' : 'Lewat batas'}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            className="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-sm font-semibold transition-colors"
            onClick={onClose}
          >
            {en ? 'Continue Exploring' : 'Lanjut Jelajah'}
          </button>
          <button
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold transition-colors"
            onClick={onRestart}
          >
            {en ? 'Play Village Day Again' : 'Ulangi Hari Desa'}
          </button>
        </div>
      </div>
    </div>
  );
}

function formatWayDist(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.max(5, Math.round(m / 5) * 5)} m`;
}

function StationWayfinding({ lang, ghostOpen }: { lang: 'id' | 'en'; ghostOpen: boolean }) {
  const wf = useGame((s) => s.wayfinding);
  if (!wf) return null;
  const t = UI[lang];
  const placed: { x: number; y: number; lane: number }[] = [];
  const markers = wf.items.flatMap((item) => {
    const sx = item.screenX;
    const sy = item.screenY;
    if (sx === undefined || sy === undefined) return [];
    const down = sy < 0.34;
    let lane = 0;
    while (
      placed.some((p) => p.lane === lane && Math.abs(p.y - sy) < 0.055 && Math.abs(p.x - sx) < 0.18)
    ) {
      lane += 1;
    }
    placed.push({ x: sx, y: sy, lane });
    return [{ item, lane, down, sx, sy }];
  });
  return (
    <>
      <div className="way-marker-layer" aria-hidden="true">
        {markers.map(({ item, lane, down, sx, sy }) => {
          const shift = sx < 0.22 ? 'translateX(-6px)' : sx > 0.78 ? 'translateX(calc(-100% + 6px))' : 'translateX(-50%)';
          const style = {
            left: `${sx * 100}%`,
            top: `${sy * 100}%`,
            '--way-color': item.color,
            '--way-lane': lane,
          } as CSSProperties;
          const tagStyle = { transform: shift } as CSSProperties;
          return (
            <div
              key={item.id}
              className={`way-marker${down ? ' way-marker-down' : ''}${item.primary ? ' is-primary' : ''}`}
              style={style}
            >
              <span className="way-marker-tag" style={tagStyle} title={item.sub ? `${item.label} — ${item.sub}` : item.label}>
                {item.verticalDir && (
                  <span className={`way-level-badge is-${item.verticalDir}`}>
                    <i className="way-level-glyph">{item.verticalDir === 'up' ? '↑' : '↓'}</i>
                    {item.verticalDir === 'up' ? t.levelUpBadge : t.levelDownBadge}
                  </span>
                )}
                <span className="way-marker-label">{item.label}</span>
              </span>
              <span className="way-marker-pin" />
            </div>
          );
        })}
      </div>
      {!ghostOpen && (
        <div className="wayfinder-panel">
          <div className="wayfinder-head">
            <span className="wayfinder-tag">{t.wayfinderTag}</span>
            <b className="wayfinder-zone">{wf.zoneName}</b>
            <span className="wayfinder-level">{wf.level}</span>
          </div>
          <p className="wayfinder-hint">{wf.hint}</p>
          <div className="wayfinder-grid">
            {wf.items.map((item) => {
              const style = { '--way-color': item.color } as CSSProperties;
              return (
                <div
                  key={item.id}
                  className={`wayfinder-item${item.dim ? ' is-dim' : ''}${item.primary ? ' is-primary' : ''}`}
                  style={style}
                  title={item.sub ? `${item.label} — ${item.sub}` : item.label}
                >
                  <span className="wayfinder-swatch" />
                  <div className="wayfinder-text">
                    <b>
                      <span className="wayfinder-label-text">{item.label}</span>
                      {item.primary && <span className="way-next-pill">{t.nextStepBadge}</span>}
                      {item.lineCode && <span className="wayfinder-line-tag">{item.lineCode}</span>}
                      {item.verticalDir && (
                        <span className={`way-level-badge is-${item.verticalDir}`}>
                          <i className="way-level-glyph">{item.verticalDir === 'up' ? '↑' : '↓'}</i>
                          {item.verticalDir === 'up' ? t.levelUpBadge : t.levelDownBadge}
                        </span>
                      )}
                    </b>
                    {item.sub && <em>{item.sub}</em>}
                  </div>
                  <span className="wayfinder-meta">
                    <i className="wayfinder-arrow" style={{ transform: `rotate(${item.dir}rad)` }}>
                      ↑
                    </i>
                    <span>{formatWayDist(item.distM)}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

export function GameHud({ engine }: { engine: GameEngine }) {
  const phase = useGame((s) => s.phase);
  const lang = useGame((s) => s.lang);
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
  const villageDay = useGame((s) => s.villageDay);
  const startVillageDay = useGame((s) => s.startVillageDay);
  const resetVillageDay = useGame((s) => s.resetVillageDay);
  const setVillageDaySummaryOpen = useGame((s) => s.setVillageDaySummaryOpen);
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
  const toggleLang = useGame((s) => s.toggleLang);
  const cancelMission = useGame((s) => s.cancelMission);
  const dismissGhostCar = useGame((s) => s.dismissGhostCar);
  const dismissToast = useGame((s) => s.dismissToast);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [showGhostAssumptions, setShowGhostAssumptions] = useState(false);
  const t = UI[lang];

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

  const doneCount = TASKS.filter((tItem) => tasks[tItem.id]).length;
  const playing = phase === 'playing';
  const anyModal = showMap || showHelp || showMissions || showScorecard || !!journeyPicker || villageDay.summaryOpen;

  const personaDef = personaText(persona, lang, getPersona(persona));
  const alertText = disruptions.floodCisambung
    ? t.alertFlood
    : disruptions.lrtSignalFault
      ? t.alertSignal
      : disruptions.rushHourGridlock
        ? t.alertGridlock
        : null;

  const ghostAssumptions = lang === 'en' ? GHOST_ASSUMPTIONS_EN : GHOST_CAR_ASSUMPTIONS;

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
            <VillageDayChip onCancel={() => resetVillageDay()} onOpenSummary={() => setVillageDaySummaryOpen(true)} />

            {activeJourney && !riding && (
              <div className="journey-chip" style={{ borderColor: activeJourney.color }}>
                <div className="journey-chip-body">
                  <span className="journey-chip-label">{t.destination}</span>
                  <b>{activeJourney.destinationName}</b>
                  <span>
                    {activeJourney.lineCode} → {activeJourney.nextStop}
                  </span>
                </div>
                <button
                  className="journey-cancel"
                  onClick={() => engine.cancelJourney()}
                  title={t.cancelJourneyTitle}
                >
                  {t.cancel}
                </button>
              </div>
            )}
          </div>

          <div className="hud-top-right">
            <div className="minimap-box" ref={mapRef} />
            <div className="mini-btn-row">
              <button className="mini-btn" onClick={() => toggleMap()}>
                {t.btnMap} <kbd>M</kbd>
              </button>
              <button className={`mini-btn ${activeMission ? 'mini-btn-active' : ''}`} onClick={() => toggleMissions()}>
                {t.btnMissions} <kbd>J</kbd>
              </button>
              <button
                className={`mini-btn ${villageDay.stage !== 'idle' && villageDay.stage !== 'done' ? 'mini-btn-active' : ''}`}
                onClick={() => (villageDay.stage === 'done' ? setVillageDaySummaryOpen(true) : startVillageDay())}
              >
                {lang === 'en' ? 'Village Day' : 'Hari Desa'}
              </button>
              <button className="mini-btn" onClick={() => toggleScorecard()}>
                {t.btnScorecard} <kbd>K</kbd>
              </button>
              <button className="mini-btn" onClick={() => toggleHelp()}>
                {t.btnHelp} <kbd>H</kbd>
              </button>
              <button
                className={`mini-btn ${ambientMuted ? 'mini-btn-muted' : ''}`}
                onClick={() => toggleAmbientMute()}
                aria-pressed={ambientMuted}
                title={ambientMuted ? t.soundOnTitle : t.soundOffTitle}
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
                {ambientMuted ? t.btnMuted : t.btnSound} <kbd>N</kbd>
              </button>
              <button
                className="mini-btn mini-btn-lang"
                onClick={() => toggleLang()}
                title={t.langSwitchTitle}
              >
                {lang === 'id' ? 'ID' : 'EN'}
              </button>
            </div>

            {stopBoard && !riding && !anyModal && (
              <div className="stop-board">
                <div className="stop-board-head">
                  <span className="stop-board-live" />
                  <span>
                    {t.stopBoardHead} · {stopBoard.stationName}
                  </span>
                </div>
                <div className="stop-board-rows">
                  {stopBoard.entries.map((entry) => (
                    <div key={entry.lineCode} className="stop-board-row">
                      <span className="stop-board-code" style={{ background: entry.lineColor }}>
                        {entry.lineCode}
                      </span>
                      <span className="stop-board-line">
                        {localizeLineName(entry.lineCode, entry.lineName, lang)}
                        {entry.infraTag ? <em className="stop-board-infra">{localizeInfraTag(entry.infraTag, lang)}</em> : null}
                        {entry.tracks ? (
                          <em className={`stop-board-tracks${entry.tracks === 4 ? ' is-four' : ''}`}>
                            {entry.tracks} {t.tracks}
                          </em>
                        ) : null}
                      </span>
                      <span className={`stop-board-eta status-${entry.status}`}>
                        {localizeBoardStatus(entry.statusText, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <StationWayfinding lang={lang} ghostOpen={!!ghostCarLast} />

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
                        ? t.guideWait(activeJourney.lineCode, activeJourney.boardStop)
                        : !tappedIn && (activeJourney.lineCode === 'K1' || activeJourney.lineCode === 'M1' || activeJourney.lineCode === 'M2' || activeJourney.lineCode === 'L1')
                          ? t.guideTapIn(activeJourney.boardStop)
                          : t.guideBoard(activeJourney.legIndex > 0, activeJourney.lineCode, activeJourney.boardStop)}
                    </div>
                    <div className="guide-sub">
                      {t.guideDest(activeJourney.destinationName)}
                      {activeJourney.legCount > 1 ? t.guideLeg(activeJourney.legIndex, activeJourney.legCount) : ''}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <span className="guide-badge guide-badge-e">E</span>
                  <div className="guide-text">
                    <div className="guide-main">
                      {activeMission
                        ? t.guideMissionTo(
                            activeMission.stage,
                            activeMission.stage === 'to-pickup'
                              ? activeMission.def.originStopName
                              : activeMission.def.destinationStopName,
                          )
                        : t.guideIdle}
                    </div>
                    <div className="guide-sub">
                      {activeMission ? (
                        <>
                          {missionText(activeMission.def.id, lang).title} · {t.guideMissionSubLeft}{' '}
                          <MissionRemaining deadline={activeMission.deadlineClock} /> {t.guideMissionSubMin}
                        </>
                      ) : (
                        t.guideIdleSub
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          <div className={`toast-stack ${!riding && !anyModal ? 'toast-stack-below-guide' : ''}`}>
            {!locked && !anyModal && <div className="lock-hint">{t.lockHint}</div>}
            {toasts.map((toast) => (
              <div key={toast.id} className={`toast toast-${toast.kind}`} onClick={() => dismissToast(toast.id)}>
                {toast.text}
              </div>
            ))}
          </div>

          {ghostCarLast && !anyModal && (
            <div className="ghost-card" onClick={() => dismissGhostCar()}>
              <div className="ghost-head">
                <span>
                  {t.ghostVsCar} · {ghostCarLast.destinationName}
                </span>
                <div className="ghost-head-btns">
                  <button
                    className="ghost-assump-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowGhostAssumptions((v) => !v);
                    }}
                    title={t.ghostHowTitle}
                  >
                    {t.ghostHowBtn}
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
                  <small>
                    {t.ghostTransit} ({ghostCarLast.transitDistanceKm} km)
                  </small>
                  <b>
                    {ghostCarLast.transitDurationMin} {t.missionMin} ·{' '}
                    {ghostCarLast.transitFareRp === 0 ? t.ghostPass : formatRupiah(ghostCarLast.transitFareRp, lang)}
                  </b>
                  <span>{ghostCarLast.transitCo2Kg} kg CO₂</span>
                </div>
                <div>
                  <small>
                    {t.ghostCar} ({ghostCarLast.carDistanceKm} km)
                  </small>
                  <b>
                    {ghostCarLast.carDurationMin} {t.missionMin} · {formatRupiah(ghostCarLast.carCostRp, lang)}
                  </b>
                  <span>
                    {ghostCarLast.carCo2Kg} kg CO₂ · {t.ghostParking} {formatRupiah(ghostCarLast.parkingCostRp, lang)}
                  </span>
                </div>
              </div>
              <div className="ghost-verdict">
                {ghostCarLast.savedRp >= 0
                  ? `${t.ghostSave} ${formatRupiah(ghostCarLast.savedRp, lang)}`
                  : `${t.ghostMore} ${formatRupiah(Math.abs(ghostCarLast.savedRp), lang)}`}
                {ghostCarLast.savedCo2Kg >= 0
                  ? ` · ${t.ghostPrevent} ${ghostCarLast.savedCo2Kg} kg CO₂`
                  : ` · +${Math.abs(ghostCarLast.savedCo2Kg)} kg CO₂`}
                {ghostCarLast.timeDiffMin >= 0
                  ? ` · ${ghostCarLast.timeDiffMin} ${t.missionMin} ${t.ghostFaster}`
                  : ` · +${Math.abs(ghostCarLast.timeDiffMin)} ${t.missionMin} ${t.ghostSlower}`}
              </div>
              {ghostCarLast.messyDelayMin > 0 && (
                <div className="ghost-messy-note">
                  {t.ghostDelayPrefix} +{ghostCarLast.messyDelayMin} {t.missionMin} {t.ghostDelayMid} (
                  {ghostCarLast.expectedNormalMin} {t.missionMin}).
                </div>
              )}
              {showGhostAssumptions && (
                <ul className="ghost-assumptions" onClick={(e) => e.stopPropagation()}>
                  {ghostAssumptions.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="hud-bottom-center">
            {waiting && (
              <div className="waiting-pill">
                <span className="spinner" />
                {waiting}… <kbd>T</kbd> {t.speedUp}
              </div>
            )}
            {riding && (
              <div
                className={`ride-bar ${riding.atDestination ? 'is-dest' : riding.doorsClosing ? 'is-closing' : riding.approaching ? 'is-approaching' : ''}`}
              >
                <span className="ride-badge" style={{ background: riding.color }}>
                  {riding.code}
                </span>
                <div className="ride-info">
                  <div className="ride-head-row">
                    <span className="ride-name">{localizeLineName(riding.code, riding.name, lang)}</span>
                    <div className="ride-meta-pills">
                      <span className="ride-speed">
                        {riding.speedKmh} {t.speedUnit}
                      </span>
                      {riding.stopsLeft !== null && riding.stopsLeft > 0 && (
                        <span className="ride-stops-left">{t.stopsLeftLabel(riding.stopsLeft)}</span>
                      )}
                      {riding.doorsClosing && !riding.atDestination && (
                        <span className="ride-door-warn">{t.doorsClosing}</span>
                      )}
                      <span className={`ride-eta ${riding.atStop ? 'is-here' : riding.approaching ? 'is-near' : ''}`}>
                        {riding.atStop ? t.arrived : `${riding.etaSec} ${t.secShort}`}
                      </span>
                    </div>
                  </div>
                  <div className="ride-next">
                    {riding.atStop
                      ? riding.atDestination
                        ? t.arrivedDest(riding.atStop)
                        : riding.isTransferStop
                          ? t.arrivedXfer(riding.atStop, riding.transferToCode ?? '')
                          : t.stoppedAt(riding.atStop)
                      : riding.approaching
                        ? t.approaching(riding.nextStop)
                        : t.nextStop(riding.nextStop)}
                  </div>
                  {riding.upcomingStops.length > 0 && (
                    <div className="ride-route-lcd">
                      <div className="ride-progress-track">
                        <div
                          className="ride-progress-fill"
                          style={{
                            width: `${Math.round(riding.segmentProgress * 100)}%`,
                            background: riding.color,
                          }}
                        />
                        <span
                          className="ride-train-pip"
                          style={{
                            left: `${Math.round(riding.segmentProgress * 100)}%`,
                            borderColor: riding.color,
                          }}
                        />
                      </div>
                      <div className="ride-strip">
                        {riding.upcomingStops.map((stItem, idx) => (
                          <span
                            key={`${stItem.id}-${idx}`}
                            className={`ride-stop-node ${idx === 0 ? 'is-next' : ''} ${stItem.isDestination ? 'is-goal' : ''} ${stItem.isTransfer ? 'is-xfer' : ''}`}
                          >
                            <i className="ride-stop-dot" />
                            <span>{stItem.name}</span>
                            {stItem.isTransfer && stItem.transferToCode && (
                              <em className="ride-xfer-tag">→ {stItem.transferToCode}</em>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="ride-foot-row">
                    <span className="ride-destination">
                      {t.guideDest(riding.destinationName)}
                      {riding.legCount > 1 ? t.legLabel(riding.legIndex, riding.legCount) : ''}
                    </span>
                    <span className="ride-view-hint">{t.rideViewHint}</span>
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
              <span className="task-head-title">{t.tasksTitle}</span>
              <span className="task-head-right">
                <span className="task-score">
                  {points}/{TOTAL_POINTS} {t.pointsUnit} · {doneCount}/{TASKS.length}
                </span>
                <span className="task-caret">{tasksOpen ? '▾' : '▸'}</span>
              </span>
            </button>
            <div className="task-progress">
              <div className="task-progress-fill" style={{ width: `${Math.min(100, (points / TOTAL_POINTS) * 100)}%` }} />
            </div>
            <div className="task-meta">
              <span>{rankLabel(points, lang)}</span>
              <span>
                {journeyCount} {t.tripsWord} · {distanceKm.toFixed(1)} km
              </span>
            </div>
            {tasksOpen && (
              <ul className="task-list">
                {TASKS.map((task) => {
                  const tx = taskText(task.id, lang);
                  return (
                    <li key={task.id} className={tasks[task.id] ? 'done' : ''}>
                      <span className="task-check">{tasks[task.id] ? '✓' : ''}</span>
                      <div>
                        <div className="task-title">{tx.title}</div>
                        <div className="task-hint">
                          {tx.hint} · +{task.points} {t.pointsUnit}
                          {task.reward > 0 ? ` · ${formatRupiah(task.reward, lang)}` : ''}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="hud-bottom-right">
            <div className="hint-row">
              <kbd>E</kbd> {t.hintAction}
              <kbd>J</kbd> {t.hintMissions}
              <kbd>K</kbd> {t.hintScore}
              <kbd>V</kbd> {perspective === 'third' ? t.hintFirst : t.hintThird}
              <kbd>M</kbd> {t.hintMap}
              <kbd>H</kbd> {t.hintHelp}
              <kbd>N</kbd> {ambientMuted ? t.hintSoundOff : t.hintSound}
            </div>
          </div>
        </div>
      )}

      {playing && showMap && <MapOverlay engine={engine} onClose={closeOverlays} />}
      {playing && showMissions && <MissionsOverlay onClose={closeOverlays} />}
      {playing && showScorecard && <ScorecardOverlay engine={engine} onClose={closeOverlays} />}
      {playing && showHelp && <HelpOverlay onClose={closeOverlays} />}
      {playing && journeyPicker && <JourneyOverlay engine={engine} onClose={closeOverlays} />}
      {playing && villageDay.summaryOpen && (
        <VillageDaySummaryOverlay
          onClose={() => setVillageDaySummaryOpen(false)}
          onRestart={() => startVillageDay()}
        />
      )}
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
  const activeMission = useGame((s) => s.activeMission);
  const lang = useGame((s) => s.lang);
  const topUp = useGame((s) => s.topUp);
  const buyDayPass = useGame((s) => s.buyDayPass);
  const t = UI[lang];
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'direct' | 'mission'>('all');
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => refresh((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!picker) return null;
  const missionTargetName = activeMission
    ? (activeMission.stage === 'to-pickup'
        ? activeMission.def.originStopName
        : activeMission.def.destinationStopName
      ).toLowerCase()
    : null;
  const rawOptions = engine.getJourneyOptions(picker.stopId);
  const q = search.trim().toLowerCase();
  const options = rawOptions
    .filter((option) => {
      if (filterMode === 'direct' && option.plan.transfers > 0) return false;
      if (filterMode === 'mission') {
        if (!missionTargetName) return false;
        if (option.destinationName.toLowerCase() !== missionTargetName) return false;
      }
      if (!q) return true;
      const route = option.plan.legs.map((leg) => leg.code).join(' ').toLowerCase();
      return option.destinationName.toLowerCase().includes(q) || route.includes(q);
    })
    .sort((a, b) => {
      const am = missionTargetName && a.destinationName.toLowerCase() === missionTargetName ? 0 : 1;
      const bm = missionTargetName && b.destinationName.toLowerCase() === missionTargetName ? 0 : 1;
      return am - bm;
    });
  const isRailStation = picker.lineCode === 'K1' || picker.lineCode === 'M1' || picker.lineCode === 'M2' || picker.lineCode === 'L1';
  const personaDef = getPersona(persona);
  const pText = personaText(persona, lang, personaDef);

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card journey-card" onClick={(event) => event.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <div className="journey-eyebrow">{picker.fromKiosk ? t.kioskEyebrow : t.plannerEyebrow}</div>
            <h2>{picker.fromKiosk ? t.kioskTitle : t.plannerTitle}</h2>
            <p>
              {t.departFrom} {picker.stopName} · {t.lineWord} {picker.lineCode}
              {policies.integratedFare ? t.integratedActive : ''}
              {personaDef.fareMult < 1 ? t.subsidyLabel(pText.badge) : ''}
            </p>
          </div>
          <div className="journey-head-actions">
            <div className="journey-wallet">
              {t.wallet} <b>{formatRupiah(wallet, lang)}</b>
            </div>
            <button className="overlay-close" onClick={onClose}>
              {t.close} <kbd>Esc</kbd>
            </button>
          </div>
        </div>
        {(picker.fromKiosk || wallet < 10000 || isRailStation || !dayPassActive) && (
          <div className="kiosk-bar">
            <div className="kiosk-card">
              <span className="kiosk-card-badge">KMT</span>
              <div>
                <div className="kiosk-card-title">{t.kmtTitle}</div>
                <div className="kiosk-card-sub">
                  {dayPassActive ? t.kmtDayPass : tappedIn ? t.kmtTappedIn(tappedIn) : t.kmtReady}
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
                  {t.buyDayPassBtn(formatRupiah(DAY_PASS_PRICE, lang))}
                </button>
              )}
              <button
                className="kiosk-topup"
                onClick={() => {
                  playTicketChime();
                  topUp(25000);
                }}
              >
                {t.topUpBtn}
              </button>
            </div>
          </div>
        )}
        <div className="journey-toolbar">
          <input
            type="search"
            className="journey-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.plannerSearchPlaceholder}
            aria-label={t.plannerSearchPlaceholder}
          />
          <div className="journey-filters" role="group">
            <button
              type="button"
              className={`journey-filter-chip${filterMode === 'all' ? ' active' : ''}`}
              onClick={() => setFilterMode('all')}
            >
              {t.plannerFilterAll}
            </button>
            <button
              type="button"
              className={`journey-filter-chip${filterMode === 'direct' ? ' active' : ''}`}
              onClick={() => setFilterMode('direct')}
            >
              {t.plannerFilterDirect}
            </button>
            {missionTargetName && (
              <button
                type="button"
                className={`journey-filter-chip${filterMode === 'mission' ? ' active' : ''}`}
                onClick={() => setFilterMode('mission')}
              >
                {t.plannerFilterMission}
              </button>
            )}
          </div>
        </div>
        <div className="journey-options">
          {options.length === 0 && <div className="journey-empty">{t.plannerNoMatches}</div>}
          {options.map((option) => {
            const route = option.plan.legs.map((leg) => leg.code).join(' → ');
            const effectiveFare = dayPassActive ? 0 : option.plan.totalFare;
            const affordable = effectiveFare <= wallet;
            const isMissionTarget =
              !!missionTargetName && option.destinationName.toLowerCase() === missionTargetName;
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
            const carLabel =
              ghost.savedRp > 0
                ? t.saveVsCar(formatRupiah(ghost.savedRp, lang))
                : ghost.savedRp < 0
                  ? t.moreVsCar(formatRupiah(Math.abs(ghost.savedRp), lang))
                  : t.sameAsCar;
            return (
              <button
                key={option.destinationId}
                className={`journey-option ${affordable ? '' : 'unaffordable'}${isMissionTarget ? ' is-mission' : ''}`}
                onClick={() => engine.selectJourney(picker.stopId, option.destinationId)}
              >
                <span className="journey-route-dot" style={{ background: option.plan.legs[0].color }} />
                <span className="journey-option-main">
                  <span className="journey-option-top">
                    <b>{option.destinationName}</b>
                    {isMissionTarget && <span className="journey-mission-tag">{t.plannerMissionBadge}</span>}
                    <span className="journey-fare">{dayPassActive ? t.ghostPass : formatRupiah(effectiveFare, lang)}</span>
                  </span>
                  <span className="journey-option-route">
                    {route}
                    {option.plan.transfers > 0 ? ` · ${option.plan.transfers} ${t.transferWord}` : ` · ${t.directWord}`}
                  </span>
                  <span className="journey-option-meta">
                    {t.tripDurationPrefix} {formatDuration(option.plan.totalDuration, lang)} ·{' '}
                    {noService ? t.noService : t.vehicleEta(formatEta(option.eta, lang))}
                    {' · '}
                    {carLabel}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="journey-footer">{isRailStation ? t.journeyFooterRail : t.journeyFooterBus}</div>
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
  const jumpToMorning = useGame((s) => s.jumpToMorning);
  const jumpToEvening = useGame((s) => s.jumpToEvening);
  const startMission = useGame((s) => s.startMission);
  const cancelMission = useGame((s) => s.cancelMission);
  const lang = useGame((s) => s.lang);
  const t = UI[lang];
  const curPersona = getPersona(persona);
  const curPText = personaText(persona, lang, curPersona);

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card mission-modal" onClick={(e) => e.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <div className="journey-eyebrow">{t.missionsEyebrow}</div>
            <h2>{t.missionsTitle}</h2>
            <p>{t.missionsStats(missionsCompleted, missionsFailed, formatClock(clockMinutes))}</p>
          </div>
          <div className="overlay-head-actions">
            <button className="policy-toggle" onClick={() => jumpToMorning()} title={t.test0630Title}>
              {t.test0630}
            </button>
            <button className="policy-toggle" onClick={() => jumpToEvening()} title={t.test1845Title}>
              {t.test1845}
            </button>
            <button className="overlay-close" onClick={onClose}>
              {t.close} <kbd>J</kbd>
            </button>
          </div>
        </div>

        <div className="persona-strip">
          <div className="persona-strip-label">
            <b>{t.personaLabel}</b> {curPText.summary}
          </div>
          <div className="persona-pills">
            {PERSONAS.map((p) => (
              <button
                key={p.id}
                className={`persona-pill ${persona === p.id ? 'active' : ''}`}
                onClick={() => setPersona(p.id)}
              >
                {personaText(p.id, lang, p).badge}
              </button>
            ))}
          </div>
        </div>

        <div className="mission-grid">
          {DAILY_MISSIONS.map((m) => {
            const mt = missionText(m.id, lang);
            const isCurrent = activeMission?.def.id === m.id;
            const totalReward = m.rewardRp + curPersona.missionBonusRp;
            return (
              <div key={m.id} className={`mission-card ${isCurrent ? 'mission-card-active' : ''}`}>
                <div className="mission-card-top">
                  <b>{mt.title}</b>
                  <span className="mission-reward">+{formatRupiah(totalReward, lang)}</span>
                </div>
                <p className="mission-story">{mt.story}</p>
                <div className="mission-tags">
                  <span>
                    {m.originStopName} → {m.destinationStopName}
                  </span>
                  <span>{t.limitLabel(m.budgetMinutes)}</span>
                  {m.heavyCargo && <span className="tag-heavy">{t.heavyTag}</span>}
                  {mt.recommendedHour && <span className="tag-time">{mt.recommendedHour}</span>}
                </div>
                <div className="mission-card-actions">
                  {isCurrent ? (
                    <button className="mission-btn-cancel" onClick={() => cancelMission()}>
                      {t.cancelMissionBtn}
                    </button>
                  ) : (
                    <button className="mission-btn" onClick={() => startMission(m.id)}>
                      {t.takeMissionBtn(m.points)}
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
  const jumpToMorning = useGame((s) => s.jumpToMorning);
  const jumpToMidday = useGame((s) => s.jumpToMidday);
  const jumpToEvening = useGame((s) => s.jumpToEvening);
  const weather = useGame((s) => s.weather);
  const toggleWeather = useGame((s) => s.toggleWeather);
  const missionsCompleted = useGame((s) => s.missionsCompleted);
  const missionsFailed = useGame((s) => s.missionsFailed);
  const comfort = useGame((s) => s.comfort);
  const lang = useGame((s) => s.lang);
  const t = UI[lang];

  const card = computeProvinceScorecard(policies, clockMinutes, missionsCompleted, missionsFailed, disruptions, persona, infra, weather);
  const shadeHourBucket = Math.floor((((clockMinutes % 1440) + 1440) % 1440) / 30);
  const shadeStats = useMemo(
    () => engine.getNetworkShadeStats(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, shadeHourBucket, infra, policies],
  );
  const curPersona = getPersona(persona);
  const curPText = personaText(persona, lang, curPersona);
  const badDayActive =
    disruptions.floodCisambung && disruptions.lrtSignalFault && disruptions.rushHourGridlock && weather === 'rain';
  const budgetBalance = card.budget.balanceRp;

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card scorecard-modal" onClick={(e) => e.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <div className="journey-eyebrow">{t.scoreEyebrow}</div>
            <h2>{t.scoreTitle}</h2>
            <p>{t.scoreSub}</p>
          </div>
          <button className="overlay-close" onClick={onClose}>
            {t.close} <kbd>K</kbd>
          </button>
        </div>

        <div className="score-banner">
          <div className={`score-grade grade-${card.carFreeGrade[0].toLowerCase()}`}>{card.carFreeGrade}</div>
          <div className="score-banner-main">
            <div className="score-banner-toprow">
              <div className="score-banner-title">{t.scoreBannerTitle}</div>
              <div className={`budget-pill ${card.budget.overBudget ? 'budget-deficit' : 'budget-surplus'}`}>
                {t.dailyBudget} {budgetBalance < 0 ? '−' : '+'}
                {formatRupiah(Math.abs(budgetBalance), lang)}
              </div>
            </div>
            <p className="score-banner-desc">{localizeVerdict(card, lang)}</p>
          </div>
        </div>

        <div className="persona-strip">
          <div className="persona-strip-label">
            <b>{t.playingProfile(curPText.name)}</b> {curPText.tag}
          </div>
          <div className="persona-pills">
            {PERSONAS.map((p) => (
              <button
                key={p.id}
                className={`persona-pill ${persona === p.id ? 'active' : ''}`}
                onClick={() => setPersona(p.id)}
              >
                {personaText(p.id, lang, p).badge}
              </button>
            ))}
          </div>
        </div>

        <div className="score-metrics">
          <div className="score-stat">
            <span>{t.metricPassRate}</span>
            <b>{card.outcomePassRatePct}%</b>
            <small>{t.metricPassSub(card.passedBenchmarkCount, card.totalBenchmarkCount)}</small>
          </div>
          <div className="score-stat">
            <span>{t.metricReach}</span>
            <b>{card.reachableWithin30Pct}%</b>
            <small>{t.metricReachSub}</small>
          </div>
          <div className="score-stat">
            <span>{t.metricWait}</span>
            <b>
              {card.avgUrbanWaitMin} / {card.avgRuralWaitMin} {t.missionMin}
            </b>
            <small>
              {card.crowdedLines.length > 0
                ? t.metricWaitCrowded(card.crowdedLines.join(', '))
                : card.ruralEveningActive
                  ? t.metricWaitNight
                  : t.metricWaitClose}
            </small>
          </div>
          <div className="score-stat">
            <span>{t.metricFarebox}</span>
            <b>{card.fareboxRecoveryPct}%</b>
            <small>{t.metricFareboxSub(formatRupiah(card.budget.fareRevenueRp, lang), formatRupiah(card.budget.operatingCostRp, lang))}</small>
          </div>
        </div>

        {shadeStats && (
          <div className="shade-audit-strip">
            <div className="shade-audit-main">
              <b>{t.shadeTitle}</b>
              <span>
                {t.shadeSummary(
                  shadeStats.avgStopShadePct,
                  shadeStats.exposedStopsCount,
                  shadeStats.totalSampledStops,
                  comfort.feelsLikeC,
                  localizeSurface(comfort.surfaceLabel, lang),
                  localizeCover(comfort.coverLabel, lang),
                )}
              </span>
            </div>
            <span className={`comfort-badge tone-${comfort.tone}`}>{comfort.level}%</span>
          </div>
        )}

        <div className={`budget-panel ${card.budget.overBudget ? 'over' : ''}`}>
          <div className="budget-panel-head">
            <b>{t.budgetHead}</b>
            <span>
              {t.budgetSub(
                formatRupiah(card.budget.totalRevenueRp, lang),
                formatRupiah(card.budget.subsidyPoolRp, lang),
                formatRupiah(card.budget.fareRevenueRp, lang),
                formatRupiah(card.budget.operatingCostRp, lang),
              )}
            </span>
          </div>
          <div className="budget-breakdown">
            {card.budget.costBreakdown.map((item) => (
              <span key={item.label} className="budget-chip">
                {localizeBudgetLabel(item.label, lang)}: <b>{formatRupiah(item.amountRp, lang)}</b>
              </span>
            ))}
          </div>
        </div>

        <div className="policy-section">
          <h3>{t.impactHeading}</h3>
          <div className="impact-grid">
            {card.personaImpacts.map((imp) => (
              <div key={imp.id} className={`impact-card impact-${imp.status.toLowerCase()}`}>
                <div className="impact-top">
                  <b>{personaText(imp.id, lang, getPersona(imp.id)).name}</b>
                  <span className={`impact-badge badge-${imp.status.toLowerCase()}`}>
                    {localizeImpactStatus(imp.status, lang)}
                  </span>
                </div>
                <p>{localizeImpactNote(imp, lang)}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="policy-section">
          <h3>{t.infraHeading}</h3>
          <div className="policy-list">
            {CONFIGURABLE_INFRA_LINES.map((cfg) => {
              const current = infra[cfg.lineId] ?? 'at-grade';
              const meta = infraText(current, lang, INFRA_META[current]);
              return (
                <div key={cfg.lineId} className="policy-row">
                  <div>
                    <b>
                      {cfg.code} · {localizeLineName(cfg.code, cfg.name, lang)}
                    </b>
                    <p>
                      {meta.desc} · {t.costWord}:{' '}
                      <b>
                        {INFRA_META[current].dailyCostRp === 0
                          ? `Rp0${t.perDay}`
                          : `${formatRupiah(INFRA_META[current].dailyCostRp, lang)}${t.perDay}`}
                      </b>
                    </p>
                  </div>
                  <div className="policy-seg">
                    {cfg.options.map((opt) => (
                      <button
                        key={opt}
                        className={current === opt ? 'active' : ''}
                        onClick={() => setInfra(cfg.lineId, opt)}
                      >
                        {infraText(opt, lang, INFRA_META[opt]).short}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="policy-section">
          <h3>{t.policyHeading}</h3>
          <div className="policy-list">
            <div className="policy-row">
              <div>
                <b>{t.fleetTitle}</b>
                <p>{t.fleetDesc}</p>
              </div>
              <div className="policy-seg">
                {([0, 1, 2] as const).map((level) => (
                  <button
                    key={level}
                    className={policies.ruralFleetBoost === level ? 'active' : ''}
                    onClick={() => setPolicy('ruralFleetBoost', level)}
                  >
                    {level + 3} {t.unitWord}
                  </button>
                ))}
              </div>
            </div>

            <div className="policy-row">
              <div>
                <b>{t.nightTitle}</b>
                <p>{t.nightDesc}</p>
              </div>
              <button
                className={`policy-toggle ${policies.ruralNightService ? 'on' : ''}`}
                onClick={() => setPolicy('ruralNightService', !policies.ruralNightService)}
              >
                {policies.ruralNightService ? t.nightOn : t.nightOff}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>{t.fareTitle}</b>
                <p>{t.fareDesc}</p>
              </div>
              <button
                className={`policy-toggle ${policies.integratedFare ? 'on' : ''}`}
                onClick={() => setPolicy('integratedFare', !policies.integratedFare)}
              >
                {policies.integratedFare ? t.fareOn : t.fareOff}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>{t.brtTitle}</b>
                <p>{t.brtDesc}</p>
              </div>
              <button
                className={`policy-toggle ${policies.urbanPriority ? 'on' : ''}`}
                onClick={() => setPolicy('urbanPriority', !policies.urbanPriority)}
              >
                {policies.urbanPriority ? t.brtOn : t.brtOff}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>{t.weatherTitle(formatClock(clockMinutes))}</b>
                <p>{t.weatherDesc}</p>
              </div>
              <div className="policy-actions-inline">
                <button className="policy-toggle" onClick={() => jumpToMorning()} title={t.test0630Title}>
                  {t.test0630}
                </button>
                <button className="policy-toggle" onClick={() => jumpToMidday()}>
                  {t.test1230}
                </button>
                <button className="policy-toggle" onClick={() => jumpToEvening()}>
                  {t.test1845}
                </button>
                <button className={`policy-toggle ${weather === 'rain' ? 'on' : ''}`} onClick={() => toggleWeather()}>
                  {weather === 'rain' ? t.rain3d : t.clearSky}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="policy-section">
          <h3>{t.disruptHeading}</h3>
          <div className="policy-list">
            <div className="policy-row policy-row-messy">
              <div>
                <b>{t.badDayTitle}</b>
                <p>{t.badDayDesc}</p>
              </div>
              <div className="policy-actions-inline">
                <button className={`policy-toggle ${badDayActive ? 'danger' : ''}`} onClick={() => toggleBadDay()}>
                  {badDayActive ? t.badDayReset : t.badDayGo}
                </button>
                <button className={`policy-toggle ${messyMode ? 'on' : ''}`} onClick={() => setMessyMode(!messyMode)}>
                  {messyMode ? t.messyOn : t.messyOff}
                </button>
              </div>
            </div>

            <div className="policy-row">
              <div>
                <b>{t.floodTitle}</b>
                <p>{t.floodDesc}</p>
              </div>
              <button
                className={`policy-toggle ${disruptions.floodCisambung ? 'danger' : ''}`}
                onClick={() => setDisruption('floodCisambung', !disruptions.floodCisambung)}
              >
                {disruptions.floodCisambung ? t.floodOn : t.floodOff}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>{t.signalTitle}</b>
                <p>{t.signalDesc}</p>
              </div>
              <button
                className={`policy-toggle ${disruptions.lrtSignalFault ? 'danger' : ''}`}
                onClick={() => setDisruption('lrtSignalFault', !disruptions.lrtSignalFault)}
              >
                {disruptions.lrtSignalFault ? t.signalOn : t.signalOff}
              </button>
            </div>

            <div className="policy-row">
              <div>
                <b>{t.jamTitle}</b>
                <p>{t.jamDesc}</p>
              </div>
              <button
                className={`policy-toggle ${disruptions.rushHourGridlock ? 'danger' : ''}`}
                onClick={() => setDisruption('rushHourGridlock', !disruptions.rushHourGridlock)}
              >
                {disruptions.rushHourGridlock ? t.jamOn : t.jamOff}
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
  const lang = useGame((s) => s.lang);
  const t = UI[lang];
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
            <h2>{t.mapTitle}</h2>
            <p>{t.mapSub(WORLD.loreAreaKm2.toLocaleString(localeFor(lang)), LINES.length)}</p>
          </div>
          <button className="overlay-close" onClick={onClose}>
            {t.close} <kbd>M</kbd>
          </button>
        </div>
        <div className="map-canvas" ref={ref} />
        <div className="map-tip">{t.mapTip}</div>
        <div className="map-legend">
          {LINES.map((l) => (
            <div key={l.id} className="legend-item">
              <span className="legend-dot" style={{ background: l.color }} />
              <b>{l.code}</b> {localizeLineName(l.code, l.name, lang)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function HelpOverlay({ onClose }: { onClose: () => void }) {
  const resetProgress = useGame((s) => s.resetProgress);
  const lang = useGame((s) => s.lang);
  const setLang = useGame((s) => s.setLang);
  const guideSeen = useGame((s) => s.guideSeen);
  const markGuideSeen = useGame((s) => s.markGuideSeen);
  const [tab, setTab] = useState<'guide' | 'controls'>(() => (guideSeen ? 'controls' : 'guide'));
  const [rideMode, setRideMode] = useState<'rail' | 'hub' | 'tram' | 'bus' | 'angkot'>('rail');
  const t = UI[lang];

  useEffect(
    () => () => {
      markGuideSeen();
    },
    [markGuideSeen],
  );

  const guideSteps = [
    { title: t.guideStep1Title, body: t.guideStep1Body },
    { title: t.guideStep2Title, body: t.guideStep2Body },
    { title: t.guideStep3Title, body: t.guideStep3Body },
    { title: t.guideStep4Title, body: t.guideStep4Body },
  ];
  const guideRides = [
    {
      id: 'rail' as const,
      color: '#2563eb',
      chips: [
        { code: 'M1', color: '#2563eb' },
        { code: 'M2', color: '#7c3aed' },
        { code: 'L1', color: '#0d9488' },
        { code: 'K1', color: '#db2777' },
      ],
      label: t.guideRideRailLabel,
      tag: t.guideRideRailTag,
      intro: t.guideRideRailIntro,
      steps: [t.guideRideRailStep1, t.guideRideRailStep2, t.guideRideRailStep3],
      tip: t.guideRideRailTip,
    },
    {
      id: 'hub' as const,
      color: '#7c3aed',
      chips: [
        { code: 'M1', color: '#2563eb' },
        { code: 'M2', color: '#7c3aed' },
        { code: 'L1', color: '#0d9488' },
        { code: 'K1', color: '#db2777' },
      ],
      label: t.guideRideHubLabel,
      tag: t.guideRideHubTag,
      intro: t.guideRideHubIntro,
      steps: [t.guideRideHubStep1, t.guideRideHubStep2, t.guideRideHubStep3],
      tip: t.guideRideHubTip,
    },
    {
      id: 'tram' as const,
      color: '#dc2626',
      chips: [{ code: 'T1', color: '#dc2626' }],
      label: t.guideRideTramLabel,
      tag: t.guideRideTramTag,
      intro: t.guideRideTramIntro,
      steps: [t.guideRideTramStep1, t.guideRideTramStep2, t.guideRideTramStep3],
      tip: t.guideRideTramTip,
    },
    {
      id: 'bus' as const,
      color: '#ea580c',
      chips: [
        { code: 'B1', color: '#ea580c' },
        { code: 'B2', color: '#c98a0b' },
      ],
      label: t.guideRideBusLabel,
      tag: t.guideRideBusTag,
      intro: t.guideRideBusIntro,
      steps: [t.guideRideBusStep1, t.guideRideBusStep2, t.guideRideBusStep3],
      tip: t.guideRideBusTip,
    },
    {
      id: 'angkot' as const,
      color: '#16a34a',
      chips: [
        { code: 'D1', color: '#16a34a' },
        { code: 'D2', color: '#0284c7' },
        { code: 'D3', color: '#9333ea' },
      ],
      label: t.guideRideAngkotLabel,
      tag: t.guideRideAngkotTag,
      intro: t.guideRideAngkotIntro,
      steps: [t.guideRideAngkotStep1, t.guideRideAngkotStep2, t.guideRideAngkotStep3],
      tip: t.guideRideAngkotTip,
    },
  ];
  const activeRide = guideRides.find((ride) => ride.id === rideMode) ?? guideRides[0];

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <div className="overlay-card help-card" onClick={(e) => e.stopPropagation()}>
        <div className="overlay-head">
          <div>
            <h2>{t.helpTitle}</h2>
            <p>{t.helpSub}</p>
          </div>
          <div className="overlay-head-actions">
            <button
              className="policy-toggle"
              onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
              title={t.langSwitchTitle}
            >
              {lang === 'id' ? 'ID → EN' : 'EN → ID'}
            </button>
            <button className="overlay-close" onClick={onClose}>
              {t.close} <kbd>H</kbd>
            </button>
          </div>
        </div>

        <div className="help-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={tab === 'guide'}
            className={tab === 'guide' ? 'active' : ''}
            onClick={() => setTab('guide')}
          >
            {t.helpTabGuide}
          </button>
          <button
            role="tab"
            aria-selected={tab === 'controls'}
            className={tab === 'controls' ? 'active' : ''}
            onClick={() => setTab('controls')}
          >
            {t.helpTabControls}
          </button>
        </div>

        {tab === 'guide' ? (
          <div className="guide-tab">
            <div className="guide-hero">
              <span className="guide-eyebrow">{t.guideEyebrow}</span>
              <h3>{t.guideTitle}</h3>
              <p>{t.guideIntro}</p>
            </div>
            <div className="guide-layout">
              <div className="guide-steps">
                {guideSteps.map((step, i) => (
                  <article key={step.title} className="guide-step">
                    <div className="guide-step-num">{i + 1}</div>
                    <div>
                      <h4>{step.title}</h4>
                      <p>{step.body}</p>
                    </div>
                  </article>
                ))}
                <div className="guide-keys">
                  <span className="guide-subhead">{t.guideKeysTitle}</span>
                  <div className="guide-key-row">
                    <span><kbd>E</kbd> {t.hintAction}</span>
                    <span><kbd>M</kbd> {t.hintMap}</span>
                    <span><kbd>T</kbd> ×5</span>
                    <span><kbd>X</kbd> {t.cancel}</span>
                    <span><kbd>H</kbd> {t.btnHelp}</span>
                  </div>
                </div>
              </div>
              <aside className="guide-side">
                <h3>{t.guideHubsTitle}</h3>
                <div className="guide-hub-card">
                  <div className="guide-hub-head">
                    <b>{t.guideHubUtaraName}</b>
                    <span className="guide-hub-lines">
                      <i style={{ background: '#2563eb' }}>M1</i>
                      <i style={{ background: '#db2777' }}>K1</i>
                    </span>
                  </div>
                  <em>{t.guideHubUtaraTag}</em>
                  <p>{t.guideHubUtaraDesc}</p>
                </div>
                <div className="guide-hub-card">
                  <div className="guide-hub-head">
                    <b>{t.guideHubSelatanName}</b>
                    <span className="guide-hub-lines">
                      <i style={{ background: '#2563eb' }}>M1</i>
                      <i style={{ background: '#7c3aed' }}>M2</i>
                      <i style={{ background: '#dc2626' }}>T1</i>
                    </span>
                  </div>
                  <em>{t.guideHubSelatanTag}</em>
                  <p>{t.guideHubSelatanDesc}</p>
                </div>
                <div className="guide-hub-card">
                  <div className="guide-hub-head">
                    <b>{t.guideHubPersatuanName}</b>
                    <span className="guide-hub-lines">
                      <i style={{ background: '#2563eb' }}>M1</i>
                      <i style={{ background: '#0d9488' }}>L1</i>
                    </span>
                  </div>
                  <em>{t.guideHubPersatuanTag}</em>
                  <p>{t.guideHubPersatuanDesc}</p>
                </div>
                <h3>{t.guideLegendTitle}</h3>
                <ul className="guide-legend">
                  <li><span className="gl-icon gl-ring" />{t.guideLegendStop}</li>
                  <li><span className="gl-icon gl-path" />{t.guideLegendPath}</li>
                  <li><span className="gl-icon gl-gate" />{t.guideLegendGate}</li>
                  <li><span className="gl-icon gl-sign">Aa</span>{t.guideLegendSign}</li>
                  <li><span className="gl-icon gl-lift" />{t.guideLegendLift}</li>
                </ul>
              </aside>
            </div>
            <section className="guide-ride">
              <div className="guide-ride-head">
                <span className="guide-subhead">{t.guideRideTitle}</span>
                <p>{t.guideRideSub}</p>
              </div>
              <div className="guide-ride-tabs" role="tablist" aria-label={t.guideRideTitle}>
                {guideRides.map((ride) => (
                  <button
                    key={ride.id}
                    role="tab"
                    aria-selected={activeRide.id === ride.id}
                    className={activeRide.id === ride.id ? 'active' : ''}
                    style={activeRide.id === ride.id ? { borderColor: ride.color } : undefined}
                    onClick={() => setRideMode(ride.id)}
                  >
                    <span className="guide-ride-dot" style={{ background: ride.color }} />
                    {ride.label}
                  </button>
                ))}
              </div>
              <div className="guide-ride-panel" style={{ borderLeftColor: activeRide.color }}>
                <div className="guide-ride-panel-head">
                  <div>
                    <span className="guide-ride-lines">
                      {activeRide.chips.map((chip) => (
                        <i key={chip.code} style={{ background: chip.color }}>{chip.code}</i>
                      ))}
                    </span>
                    <h4>{activeRide.label}</h4>
                  </div>
                  <em style={{ color: activeRide.color }}>{activeRide.tag}</em>
                </div>
                <p className="guide-ride-intro">{activeRide.intro}</p>
                <ol className="guide-ride-steps">
                  {activeRide.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <div className="guide-ride-tip">
                  <b>TIPS</b>
                  <span>{activeRide.tip}</span>
                </div>
              </div>
            </section>
            <div className="guide-actions">
              <button className="guide-start-btn" onClick={onClose}>
                {t.guideStartBtn}
              </button>
              <span>{t.guideReopenHint}</span>
            </div>
          </div>
        ) : (
          <div className="help-grid">
            <section>
              <h3>{t.helpControls}</h3>
              <ul className="key-table">
                <li>
                  <span>
                    <kbd>W</kbd>
                    <kbd>A</kbd>
                    <kbd>S</kbd>
                    <kbd>D</kbd>
                  </span>
                  {t.helpCtrlWalk}
                </li>
                <li>
                  <span>
                    <kbd>Shift</kbd>
                  </span>
                  {t.helpCtrlSprint}
                </li>
                <li>
                  <span>
                    <kbd>Space</kbd>
                  </span>
                  {t.helpCtrlJump}
                </li>
                <li>
                  <span>
                    <kbd>Mouse</kbd>
                  </span>
                  {t.helpCtrlLook}
                </li>
                <li>
                  <span>
                    <kbd>Scroll</kbd>
                  </span>
                  {t.helpCtrlZoom}
                </li>
                <li>
                  <span>
                    <kbd>E</kbd>
                  </span>
                  {t.helpCtrlE}
                </li>
                <li>
                  <span>
                    <kbd>T</kbd>
                  </span>
                  {t.helpCtrlT}
                </li>
                <li>
                  <span>
                    <kbd>X</kbd>
                  </span>
                  {t.helpCtrlX}
                </li>
                <li>
                  <span>
                    <kbd>J</kbd> / <kbd>K</kbd>
                  </span>
                  {t.helpCtrlJK}
                </li>
                <li>
                  <span>
                    <kbd>V</kbd> / <kbd>M</kbd>
                  </span>
                  {t.helpCtrlVM}
                </li>
                <li>
                  <span>
                    <kbd>H</kbd> / <kbd>N</kbd>
                  </span>
                  {t.helpCtrlHN}
                </li>
                <li>
                  <span>
                    <kbd>Esc</kbd>
                  </span>
                  {t.helpCtrlEsc}
                </li>
              </ul>
            </section>
            <section>
              <h3>{t.helpTransitTitle}</h3>
              <ol className="help-steps">
                <li>{t.helpStep1}</li>
                <li>{t.helpStep2}</li>
                <li>{t.helpStep3}</li>
                <li>{t.helpStep4}</li>
              </ol>
              <h3>{t.helpBikeTitle}</h3>
              <p className="help-p">
                {t.helpBikePrefix}
                <span className="inline-dot" style={{ background: '#22c55e' }} />
                {t.helpBikeMid} <kbd>E</kbd> {t.helpBikeSuffix}
              </p>
              <h3>{t.helpLinesTitle}</h3>
              <ul className="line-list">
                {LINES.map((l) => (
                  <li key={l.id}>
                    <span className="legend-dot" style={{ background: l.color }} />
                    <b>{l.code}</b>
                    <span>{localizeLineName(l.code, l.name, lang)}</span>
                    <em>
                      {modeLabel(l.mode, lang)}
                      {l.isLoop ? t.helpLoop : ''}
                    </em>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}

        <div className="help-footer">
          <span>{t.helpFooter}</span>
          <button className="help-reset" onClick={() => resetProgress()}>
            {t.helpReset}
          </button>
        </div>
      </div>
    </div>
  );
}
