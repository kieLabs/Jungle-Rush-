'use client';

import { useEffect } from 'react';
import { JungleGameController } from '../lib/gameController';

export default function JungleRushGame() {
  useEffect(() => {
    const controller = new JungleGameController();
    controller.init();
    return () => {
      controller.destroy();
    };
  }, []);

  return (
    <main id="gameShell" aria-label="Jungle Rush 3D game">
      <div id="world" aria-label="3D jungle running scene" />
      <div className="world-vignette" />

      {/* Loading Screen */}
      <div id="loadingScreen" className="loading-screen">
        <div className="loading-mark">JR</div>
        <div className="loading-title">JUNGLE RUSH 3D</div>
        <div className="loading-subtitle">G A M E R K I E</div>
        <div className="loading-track">
          <span />
        </div>
        <p id="loadingStatus">Awakening the ancient temple…</p>
      </div>

      {/* Top Navigation & Wallet Bar */}
      <header className="topbar" id="topbar">
        <button type="button" className="brand-lockup" data-action="home" aria-label="GamerKie home">
          <span className="brand-symbol">G</span>
          <span className="brand-copy">
            <b>GAMERKIE</b>
            <small>ARCADE ADVENTURES</small>
          </span>
        </button>

        <div className="wallet">
          <div className="wallet-pill">
            <span>🪙</span>
            <b id="walletCoins">0</b>
          </div>
          <div className="wallet-pill">
            <span>💎</span>
            <b id="walletGems">0</b>
          </div>
          <div className="wallet-pill token-pill">
            <span>🏵️</span>
            <b id="walletTokens">0</b>
          </div>
        </div>

        <div className="top-actions">
          <button type="button" className="icon-btn" id="fullscreenBtn" title="Fullscreen" aria-label="Fullscreen">
            ⛶
          </button>
          <button type="button" className="icon-btn" data-action="settings" title="Settings" aria-label="Settings">
            ⚙
          </button>
        </div>
      </header>

      {/* Active Gameplay HUD */}
      <section className="game-hud hidden" id="gameHud" aria-live="polite">
        <div className="hud-left">
          <button type="button" className="hud-pause" id="pauseBtn" aria-label="Pause game">
            Ⅱ
          </button>
          <div className="hud-stat">
            <small>SCORE</small>
            <b id="hudScore">0</b>
          </div>
          <div className="hud-stat">
            <small>DISTANCE</small>
            <b>
              <span id="hudDistance">0</span>
              <em>m</em>
            </b>
          </div>
        </div>

        <div className="hud-center">
          <div className="hud-currency">
            <span>🪙</span>
            <b id="runCoins">0</b>
          </div>
          <div className="hud-currency gem">
            <span>💎</span>
            <b id="runGems">0</b>
          </div>
        </div>

        <div className="hud-right">
          <div className="active-powers" id="activePowers" />
          <div className="special-wrap">
            <div className="special-label">
              RELIC DASH <span id="specialPercent">0%</span>
            </div>
            <div className="special-meter">
              <i id="specialMeter" />
            </div>
          </div>
          <button type="button" className="hud-settings" data-action="settings" aria-label="Quick settings">
            ⚙
          </button>
        </div>

        {/* Dynamic Subah/Din/Shaam/Raat + Road Type + Mode Strip */}
        <div className="hud-env-strip">
          <span className="env-badge time" id="timeBadge">
            DIN • DAYLIGHT
          </span>
          <span className="env-badge road" id="roadBadge">
            CLEAN FOREST ROAD
          </span>
          <div className="mode-objective" id="modeObjective">
            CLASSIC ENDLESS
          </div>
        </div>

        <div className="monster-warning" id="monsterWarning">
          THE GIANT BEAR IS CLOSING IN!
        </div>
      </section>

      {/* Mobile Touch Buttons */}
      <section className="mobile-controls hidden" id="mobileControls" aria-label="Touch controls">
        <div className="control-cluster left-cluster">
          <button type="button" data-control="left" aria-label="Move left">
            ‹
          </button>
          <button type="button" data-control="right" aria-label="Move right">
            ›
          </button>
        </div>
        <div className="control-cluster right-cluster">
          <button type="button" data-control="slide" aria-label="Slide">
            ⌄
          </button>
          <button type="button" data-control="jump" aria-label="Jump">
            ⌃
          </button>
          <button type="button" data-control="special" aria-label="Relic dash">
            ✦
          </button>
        </div>
      </section>

      {/* Home Screen */}
      <section className="home-screen screen-layer" id="homeScreen">
        <div className="home-content">
          <div className="eyebrow">
            <span className="eyebrow-line" /> AN ANCIENT WORLD AWAITS <span className="eyebrow-line" />
          </div>
          <div className="hero-title-wrap">
            <div className="hero-kicker">GAMERKIE ORIGINAL • 3D GLB</div>
            <h1>
              JUNGLE <span>RUSH</span>
            </h1>
            <div className="hero-tagline">RUN. ESCAPE. SURVIVE!</div>
          </div>
          <p className="hero-description">
            Outrun the giant bear across changing roads, day-to-night skies, and charging wild animals.
          </p>

          <div className="home-play-row">
            <button type="button" className="primary-btn play-btn" data-action="play">
              <span className="play-triangle">▶</span> START RUN
            </button>
            <button type="button" className="secondary-btn" data-action="modes">
              GAME MODES <span>⌄</span>
            </button>
          </div>

          <div className="home-grid">
            <button type="button" className="menu-tile" data-action="characters">
              <span className="tile-icon">🧑🏽‍🚀</span>
              <span>
                <b>CHARACTERS</b>
                <small>Choose your 3D hero</small>
              </span>
              <i>›</i>
            </button>
            <button type="button" className="menu-tile" data-action="shop">
              <span className="tile-icon">🛍️</span>
              <span>
                <b>JUNGLE SHOP</b>
                <small>3D Gear &amp; power-ups</small>
              </span>
              <i>›</i>
            </button>
            <button type="button" className="menu-tile" data-action="upgrades">
              <span className="tile-icon">⚒️</span>
              <span>
                <b>UPGRADES</b>
                <small>Become unstoppable</small>
              </span>
              <i>›</i>
            </button>
            <button type="button" className="menu-tile" data-action="missions">
              <span className="tile-icon">📜</span>
              <span>
                <b>MISSIONS</b>
                <small>Daily &amp; weekly goals</small>
              </span>
              <i>›</i>
            </button>
            <button type="button" className="menu-tile" data-action="achievements">
              <span className="tile-icon">🏆</span>
              <span>
                <b>ACHIEVEMENTS</b>
                <small>Claim your legend</small>
              </span>
              <i>›</i>
            </button>
            <button type="button" className="menu-tile" data-action="rewards">
              <span className="tile-icon">🎁</span>
              <span>
                <b>DAILY REWARDS</b>
                <small>7-day treasure trail</small>
              </span>
              <i>›</i>
            </button>
          </div>

          <div className="home-footer">
            <span>
              BEST DISTANCE <b id="homeBestDistance">0 m</b>
            </span>
            <span>
              BEST SCORE <b id="homeBestScore">0</b>
            </span>
            <span>
              TOTAL DISTANCE <b id="homeTotalDistance">0 m</b>
            </span>
            <span>
              RUNS <b id="homeTotalRuns">0</b>
            </span>
            <button type="button" data-action="howto">
              HOW TO PLAY ↗
            </button>
          </div>
        </div>
        <div className="hero-side-note">
          <span>01</span>
          <i />
          <span>THE LOST TEMPLE</span>
        </div>
      </section>

      {/* Modal Layer */}
      <section className="modal-layer hidden" id="modalLayer" aria-modal="true" role="dialog" aria-label="Game Menu">
        <div className="modal-backdrop" data-action="close-modal" />
        <article className="modal-panel">
          <div className="modal-topline">
            <span className="modal-kicker">GAMERKIE • JUNGLE RUSH 3D</span>
            <button type="button" className="modal-close" data-action="close-modal" aria-label="Close">
              ×
            </button>
          </div>
          <div id="modalContent" />
        </article>
      </section>

      <div className="toast" id="toast" role="status" aria-live="polite" />
      <div className="orientation-hint" id="orientationHint">
        For the best jungle view, rotate your device to landscape.
      </div>
    </main>
  );
}
