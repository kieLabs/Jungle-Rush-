'use client';

import { useEffect, useRef, useState } from 'react';
import { JungleRushEngine } from '../lib/engine';
import { jungleAudio } from '../lib/audio';

export default function JungleRushGame() {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const touchStartY = useRef(null);

  const [gameState, setGameState] = useState('ready');
  const [muted, setMuted] = useState(false);
  const [hud, setHud] = useState({
    score: 0,
    relics: 0,
    best: 0,
    shield: false,
    magnet: 0,
  });

  useEffect(() => {
    setMuted(jungleAudio.muted);

    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const engine = new JungleRushEngine(canvas, {
      onHud: (data) => setHud(data),
      onState: (st) => setGameState(st),
    });
    engineRef.current = engine;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        engine.resize(width, height);
      }
    });
    ro.observe(stage);

    const onKeyDown = (e) => {
      if (['Space', 'ArrowUp', 'KeyW', 'ArrowDown', 'KeyS'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        if (engine.state === 'ready' || engine.state === 'gameover') {
          engine.start();
        } else {
          engine.jump();
        }
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        engine.slide();
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        engine.togglePause();
      }
    };

    const onVisibility = () => {
      if (document.hidden) engine.pauseIfPlaying();
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibility);
      engine.destroy();
    };
  }, []);

  const handleTouchStart = (e) => {
    if (gameState !== 'playing') return;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e) => {
    if (gameState !== 'playing' || touchStartY.current === null) return;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartY.current = null;
    if (dy > 32) {
      engineRef.current?.slide();
    } else {
      engineRef.current?.jump();
    }
  };

  const handleMute = () => {
    setMuted(jungleAudio.toggleMute());
  };

  return (
    <main className="jr-stage" ref={stageRef}>
      <canvas
        ref={canvasRef}
        className="jr-canvas"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onMouseDown={() => {
          if (gameState === 'playing') engineRef.current?.jump();
        }}
      />

      {/* Top Floating HUD */}
      <div className="jr-hud">
        <div className="jr-stats">
          <div className="jr-pill">
            <span className="jr-pill-label">Score</span>
            <span className="jr-pill-val">{hud.score}</span>
          </div>
          <div className="jr-pill">
            <span className="jr-pill-label">Relics</span>
            <span className="jr-pill-val jr-pill-relic">{hud.relics}</span>
          </div>
          <div className="jr-pill">
            <span className="jr-pill-label">Best</span>
            <span className="jr-pill-val">{hud.best}</span>
          </div>
        </div>

        <div className="jr-controls-bar">
          <button
            type="button"
            className="jr-icon-btn"
            onClick={handleMute}
            aria-label={muted ? 'Unmute Sound' : 'Mute Sound'}
            title={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          {(gameState === 'playing' || gameState === 'paused') && (
            <button
              type="button"
              className="jr-icon-btn"
              onClick={() => engineRef.current?.togglePause()}
              aria-label={gameState === 'paused' ? 'Resume' : 'Pause'}
              title={gameState === 'paused' ? 'Resume' : 'Pause'}
            >
              {gameState === 'paused' ? '▶' : '❚❚'}
            </button>
          )}
        </div>
      </div>

      {/* Active Power-ups */}
      <div className="jr-buffs">
        {hud.shield && <span className="jr-buff shield">Shield Active</span>}
        {hud.magnet > 0 && <span className="jr-buff magnet">Magnet {hud.magnet}s</span>}
      </div>

      {/* Mobile Bottom Touch Pads */}
      {gameState === 'playing' && (
        <div className="jr-touch-pads">
          <button
            type="button"
            className="jr-pad-btn"
            onTouchStart={(e) => {
              e.stopPropagation();
              engineRef.current?.slide();
            }}
          >
            Slide ↓
          </button>
          <button
            type="button"
            className="jr-pad-btn"
            onTouchStart={(e) => {
              e.stopPropagation();
              engineRef.current?.jump();
            }}
          >
            Jump ↑
          </button>
        </div>
      )}

      {/* Start / Pause / Game Over Overlay */}
      {gameState !== 'playing' && (
        <div className="jr-overlay">
          <div className="jr-card">
            <span className="jr-badge">GamerKie Presents</span>
            <h1 className="jr-title">
              {gameState === 'ready' && 'Jungle Rush'}
              {gameState === 'paused' && 'Game Paused'}
              {gameState === 'gameover' && 'Run Over'}
            </h1>
            <p className="jr-subtitle">
              {gameState === 'ready' &&
                'Sprint through ancient emerald ruins, leap over boulders, slide beneath hanging vines, and collect golden relics.'}
              {gameState === 'paused' &&
                'Take a quick breather and jump right back into your jungle streak.'}
              {gameState === 'gameover' &&
                'Great sprint! Beat your best distance on the next run.'}
            </p>

            {gameState !== 'ready' && (
              <div className="jr-score-grid">
                <div className="jr-score-box">
                  <span>Score</span>
                  <strong>{hud.score}</strong>
                </div>
                <div className="jr-score-box">
                  <span>Relics</span>
                  <strong>{hud.relics}</strong>
                </div>
                <div className="jr-score-box">
                  <span>Best</span>
                  <strong>{hud.best}</strong>
                </div>
              </div>
            )}

            <button
              type="button"
              className="jr-btn-primary"
              onClick={() =>
                gameState === 'paused'
                  ? engineRef.current?.togglePause()
                  : engineRef.current?.start()
              }
            >
              {gameState === 'ready' && 'Start Running'}
              {gameState === 'paused' && 'Resume Game'}
              {gameState === 'gameover' && 'Play Again'}
            </button>

            <div className="jr-hint-row">
              <span><b>Space / Tap</b> Jump &amp; Double Jump</span>
              <span><b>Down / Swipe ↓</b> Slide</span>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
