import { TASKS } from './game/tasks';
import { LINES } from './game/transit';
import { DAILY_MISSIONS } from './game/missions';
import { WORLD } from './game/worldMeta';
import { useGame } from './game/store';
import { localeFor, UI } from './game/i18n';

interface StartScreenProps {
  onStart: () => void;
  onPreload: () => void;
  loading: boolean;
}

export default function StartScreen({ onStart, onPreload, loading }: StartScreenProps) {
  const lang = useGame((s) => s.lang);
  const setLang = useGame((s) => s.setLang);
  const t = UI[lang];

  return (
    <div className="start-screen">
      <div className="start-card">
        <div className="start-lang-switch" role="group" aria-label="Language">
          <button
            type="button"
            className={lang === 'id' ? 'active' : ''}
            onClick={() => setLang('id')}
            aria-pressed={lang === 'id'}
          >
            ID
          </button>
          <button
            type="button"
            className={lang === 'en' ? 'active' : ''}
            onClick={() => setLang('en')}
            aria-pressed={lang === 'en'}
          >
            EN
          </button>
        </div>
        <div className="start-kicker">
          {t.startKicker} {WORLD.loreAreaKm2.toLocaleString(localeFor(lang))} KM²
        </div>
        <h1 className="start-title">SAMBUNG</h1>
        <p className="start-tagline">{t.startTagline}</p>
        <p className="start-desc">{t.startDesc}</p>
        <div className="start-stats">
          <div>
            <b>2 + 7</b>
            <span>{t.statCities}</span>
          </div>
          <div>
            <b>{LINES.length}</b>
            <span>{t.statLines}</span>
          </div>
          <div>
            <b>{DAILY_MISSIONS.length}</b>
            <span>{t.statMissions}</span>
          </div>
          <div>
            <b>{TASKS.length}</b>
            <span>{t.statTasks}</span>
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
            <span>{t.ctrlWalk}</span>
          </div>
          <div>
            <span className="keys">
              <kbd>Mouse</kbd>
            </span>
            <span>{t.ctrlLook}</span>
          </div>
          <div>
            <span className="keys">
              <kbd>Shift</kbd>
              <kbd>Space</kbd>
            </span>
            <span>{t.ctrlSprintJump}</span>
          </div>
          <div>
            <span className="keys">
              <kbd>E</kbd>
              <kbd>T</kbd>
              <kbd>X</kbd>
            </span>
            <span>{t.ctrlAction}</span>
          </div>
          <div>
            <span className="keys">
              <kbd>J</kbd>
              <kbd>K</kbd>
              <kbd>M</kbd>
              <kbd>H</kbd>
              <kbd>N</kbd>
            </span>
            <span>{t.ctrlMenus}</span>
          </div>
        </div>
        <button
          className="start-btn"
          data-start="true"
          onClick={onStart}
          onPointerEnter={onPreload}
          onFocus={onPreload}
          disabled={loading}
        >
          {loading ? t.startBtnLoading : t.startBtn}
        </button>
        <p className="start-hint">{t.startHint}</p>
      </div>
    </div>
  );
}
