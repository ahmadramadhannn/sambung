import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import StartScreen from './StartScreen';
import type { GameEngine } from './game/engine';

type GameUi = typeof import('./GameUi');

interface Session {
  engine: GameEngine;
  Hud: ComponentType<{ engine: GameEngine }>;
}

let gameModules: Promise<[typeof import('./game/engine'), GameUi]> | null = null;

function loadGame() {
  gameModules ??= Promise.all([import('./game/engine'), import('./GameUi')]);
  return gameModules;
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      // second frame guarantees the loading state was actually painted before heavy startup work
      requestAnimationFrame(() => {
        setTimeout(resolve, 0);
      });
    });
  });
}

export default function App() {
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    },
    [],
  );

  const preload = useCallback(() => {
    void loadGame().catch(() => {
      gameModules = null;
    });
  }, []);

  const handleStart = useCallback(async () => {
    if (loading) return;
    if (engineRef.current) {
      engineRef.current.startGame();
      return;
    }
    setError(null);
    setLoading(true);
    await nextPaint();
    try {
      const [{ GameEngine }, { GameHud }] = await loadGame();
      const host = stageRef.current;
      if (!host) throw new Error('stage unavailable');
      const engine = new GameEngine(host);
      engineRef.current = engine;
      await engine.init();
      if (engineRef.current !== engine) return;
      engine.startGame();
      setSession({ engine, Hud: GameHud });
      setLoading(false);
    } catch (err) {
      console.error('Gagal memulai Sambung', err);
      gameModules = null;
      engineRef.current?.dispose();
      engineRef.current = null;
      setError('Dunia gagal dimuat. Periksa koneksi lalu coba lagi.');
      setLoading(false);
    }
  }, [loading]);

  return (
    <div className="app">
      <div ref={stageRef} className="stage" />
      {session && <session.Hud engine={session.engine} />}
      {!session && !loading && !error && (
        <StartScreen onStart={handleStart} onPreload={preload} loading={loading} />
      )}
      {!session && (loading || error) && (
        <div className="start-screen loading-screen">
          <div className="start-card loading-card">
            {error ? (
              <>
                <div className="loading-title">Gagal memuat dunia</div>
                <p className="loading-sub">{error}</p>
                <button className="start-btn" onClick={handleStart}>
                  Coba Lagi
                </button>
              </>
            ) : (
              <>
                <div className="loading-spinner" aria-hidden="true" />
                <div className="loading-title">Menyiapkan dunia…</div>
                <p className="loading-sub">Membangun kota, jalur transit, dan kendaraan.</p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
