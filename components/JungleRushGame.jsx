'use client';

import { useEffect, useRef, useState } from 'react';
import { JungleRushEngine } from '../lib/engine';
import { jungleAudio } from '../lib/audio';

export default function JungleRushGame() {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const touchRef = useRef({ x: 0, y: 0, active: false, triggered: false });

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
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        engine.moveLeft();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        engine.moveRight();
      } else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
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

  // Zero-delay 4-way swipe handler (triggers mid-swipe without waiting for finger lift)
  const handleTouchStart = (e) => {
    if (gameState !== 'playing') return;
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY, active: true, triggered: false };
  };

  const handleTouchMove = (e) => {
    const tr = touchRef.current;
    if (gameState !== 'playing' || !tr.active || tr.triggered) return;
    const t = e.touches[0];
    const dx = t.clientX - tr.x;
    const dy = t.clientY - tr.y;
    const threshold = 26;

    if (Math.abs(dx) > threshold || Math.abs(dy) > threshold) {
      tr.triggered = true;
      if (Math.abs(dx) > Math.abs(dy)) {
        if (dx > 0) engineRef.current?.moveRight();
        else engineRef.current?.moveLeft();
      } else {
        if (dy < 0) engineRef.current?.jump();
        else engineRef.current?.slide();
      }
    }
  };

  const handleTouchEnd = () => {
    touchRef.current.active = false;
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
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      />

      {/* Minimal Floating HUD */}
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

      {/* Start / Pause / Game Over Overlay */}
      {gameState !== 'playing' && (
        <div className="jr-overlay">
          <div className="jr-card">
            <span className="jr-badge">GamerKie Presents</span>
            <h1 className="jr-title">
              {gameState === 'ready' && 'Jungle Rush 3D'}
              {gameState === 'paused' && 'Game Paused'}
              {gameState === 'gameover' && 'Run Over'}
            </h1>
            <p className="jr-subtitle">
              {gameState === 'ready' &&
                'Run. Escape. Survive! Switch lanes across ancient temple paths, leap over logs & boulders, and slide beneath stone traps.'}
              {gameState === 'paused' &&
                'Take a quick breather and jump right back into the temple sprint.'}
              {gameState === 'gameover' &&
                'Great 3D sprint! Beat your best score on the next run.'}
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
              <span><b>A / D / Swipe ◀▶</b> Switch Lanes</span>
              <span><b>W / Swipe ▲</b> Jump</span>
              <span><b>S / Swipe ▼</b> Slide</span>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
