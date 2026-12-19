import { useCallback, useEffect, useRef, useState } from 'react';
import StartScreen from './StartScreen';
import { GameEngine } from './game/engine';
import { GameHud } from './GameUi';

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
  const [session, setSession] = useState<GameEngine | null>(null);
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
    // Modules are statically imported so nothing needs deferred fetching.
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
      const host = stageRef.current;
      if (!host) throw new Error('stage unavailable');
      const engine = new GameEngine(host);
      engineRef.current = engine;
      await engine.init();
      if (engineRef.current !== engine) return;
      engine.startGame();
      setSession(engine);
      setLoading(false);
    } catch (err) {
      console.error('Gagal memulai Sambung', err);
      engineRef.current?.dispose();
      engineRef.current = null;
      setError('Dunia gagal dimuat. Periksa koneksi lalu coba lagi.');
      setLoading(false);
    }
  }, [loading]);

  return (
    <div className="app">
      <div ref={stageRef} className="stage" />
      {session && <GameHud engine={session} />}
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
