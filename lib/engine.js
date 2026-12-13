import { jungleAudio } from './audio';

export class JungleRushEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.callbacks = callbacks || {};

    this.width = 960;
    this.height = 540;
    this.dpr = 1;
    this.scale = 1;
    this.groundY = 432;

    this.state = 'ready'; // 'ready' | 'playing' | 'paused' | 'gameover'
    this.rafId = null;
    this.lastTime = 0;

    // Score & progression
    this.score = 0;
    this.relics = 0;
    this.bestScore = 0;
    if (typeof window !== 'undefined') {
      this.bestScore = Number(window.localStorage.getItem('gk_jr_best') || 0);
    }

    this.speed = 360;
    this.maxSpeed = 820;
    this.elapsed = 0;
    this.spawnTimer = 1.1;
    this.relicTimer = 0.65;
    this.powerupTimer = 9.0;
    this.hudSyncTimer = 0;
    this.shakeTime = 0;

    // Player physics
    this.player = {
      x: 140,
      y: 0,
      vy: 0,
      w: 44,
      h: 64,
      slideH: 34,
      grounded: true,
      jumpsUsed: 0,
      maxJumps: 2,
      slideTimer: 0,
      jumpBuffer: 0,
      runCycle: 0,
      shield: false,
      magnetTimer: 0,
      invulnTimer: 0,
    };

    // Pooled arrays (no per-frame allocation spikes)
    this.obstacles = [];
    this.coins = [];
    this.powerups = [];
    this.particles = [];
    this.fireflies = Array.from({ length: 18 }, (_, i) => ({
      x: (i * 97) % 1000,
      y: 60 + ((i * 53) % 280),
      phase: i * 0.8,
      size: 1.5 + (i % 3) * 0.8,
    }));

    this.bgOffsetFar = 0;
    this.bgOffsetMid = 0;
    this.bgOffsetGround = 0;

    this.resize(canvas.clientWidth || 960, canvas.clientHeight || 540);
    this.resetWorld();
    this.renderFrame();
  }

  resize(w, h) {
    this.width = Math.max(320, Math.floor(w));
    this.height = Math.max(260, Math.floor(h));
    // Cap DPR at 2 for buttery-smooth mobile performance
    this.dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.scale = Math.max(0.66, Math.min(1.15, this.height / 520));
    this.groundY = Math.floor(this.height * 0.8);

    this.player.x = Math.max(72, Math.floor(this.width * 0.16));
    this.player.w = Math.round(42 * this.scale);
    this.player.h = Math.round(62 * this.scale);
    this.player.slideH = Math.round(33 * this.scale);

    if (this.player.grounded) {
      this.player.y = this.groundY;
    }

    if (this.state !== 'playing') {
      this.renderFrame();
    }
  }

  resetWorld() {
    this.score = 0;
    this.relics = 0;
    this.elapsed = 0;
    this.speed = 370 * this.scale;
    this.maxSpeed = 840 * this.scale;
    this.spawnTimer = 0.95;
    this.relicTimer = 0.5;
    this.powerupTimer = 8.5;
    this.shakeTime = 0;

    this.obstacles.length = 0;
    this.coins.length = 0;
    this.powerups.length = 0;
    this.particles.length = 0;

    const p = this.player;
    p.y = this.groundY;
    p.vy = 0;
    p.grounded = true;
    p.jumpsUsed = 0;
    p.slideTimer = 0;
    p.jumpBuffer = 0;
    p.runCycle = 0;
    p.shield = false;
    p.magnetTimer = 0;
    p.invulnTimer = 0;

    this.emitHud();
  }

  start() {
    jungleAudio.init();
    this.resetWorld();
    this.state = 'playing';
    this.lastTime = performance.now();
    this.emitState();
    this.loop(this.lastTime);
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      if (this.rafId) cancelAnimationFrame(this.rafId);
      this.rafId = null;
      this.emitState();
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.lastTime = performance.now();
      this.emitState();
      this.loop(this.lastTime);
    }
  }

  pauseIfPlaying() {
    if (this.state === 'playing') {
      this.togglePause();
    }
  }

  jump() {
    if (this.state !== 'playing') return;
    const p = this.player;
    if (p.jumpsUsed < p.maxJumps) {
      const isDouble = p.jumpsUsed === 1;
      p.vy = -(isDouble ? 635 : 700) * this.scale;
      p.grounded = false;
      p.slideTimer = 0;
      p.jumpsUsed += 1;
      p.jumpBuffer = 0;
      jungleAudio.jump(isDouble);
      this.spawnBurst(p.x + p.w * 0.4, p.y - 4, isDouble ? '#34d399' : '#f5b916', 7);
    } else {
      // Buffer jump for 120ms so landing feels crisp
      p.jumpBuffer = 0.12;
    }
  }

  slide() {
    if (this.state !== 'playing') return;
    const p = this.player;
    if (!p.grounded) {
      // Fast-drop slam to ground
      p.vy = Math.max(p.vy, 780 * this.scale);
      p.slideTimer = 0.55;
    } else {
      p.slideTimer = 0.62;
    }
    jungleAudio.slide();
  }

  spawnBurst(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 90) this.particles.shift();
      const angle = Math.random() * Math.PI * 2;
      const spd = (60 + Math.random() * 190) * this.scale;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 60 * this.scale,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        size: (2.5 + Math.random() * 3.5) * this.scale,
        color,
      });
    }
  }

  spawnObstacle() {
    const roll = Math.random();
    const s = this.scale;
    const spawnX = this.width + 60 * s;

    if (roll < 0.38) {
      // Ground Log Hurdle
      this.obstacles.push({
        type: 'log',
        x: spawnX,
        y: this.groundY - 46 * s,
        w: 42 * s,
        h: 46 * s,
        rot: 0,
      });
    } else if (roll < 0.72) {
      // Rolling Ancient Boulder
      const size = 48 * s;
      this.obstacles.push({
        type: 'boulder',
        x: spawnX,
        y: this.groundY - size,
        w: size,
        h: size,
        rot: 0,
      });
    } else {
      // Low Hanging Vine / Branch (Slide under or high double-jump)
      const h = 42 * s;
      const clearance = 42 * s;
      this.obstacles.push({
        type: 'vine',
        x: spawnX,
        y: this.groundY - clearance - h,
        w: 72 * s,
        h,
        rot: 0,
      });
    }
  }

  spawnRelicLine() {
    const s = this.scale;
    const count = 3 + Math.floor(Math.random() * 3);
    const arc = Math.random() > 0.45;
    const baseY = arc ? this.groundY - 96 * s : this.groundY - 32 * s;
    const startX = this.width + 45 * s;

    for (let i = 0; i < count; i++) {
      const archOffset = arc ? Math.sin((i / Math.max(1, count - 1)) * Math.PI) * 34 * s : 0;
      this.coins.push({
        x: startX + i * 38 * s,
        y: baseY - archOffset,
        r: 11 * s,
        phase: i * 0.5,
      });
    }
  }

  spawnPowerup() {
    const s = this.scale;
    const type = Math.random() > 0.5 ? 'shield' : 'magnet';
    this.powerups.push({
      type,
      x: this.width + 50 * s,
      y: this.groundY - (75 + Math.random() * 55) * s,
      r: 16 * s,
      phase: 0,
    });
  }

  loop = (now) => {
    if (this.state !== 'playing') return;

    // Clamp delta time to max 50ms so tab lag never causes teleportation
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    this.update(dt);
    this.renderFrame();

    this.rafId = requestAnimationFrame(this.loop);
  };

  update(dt) {
    const p = this.player;
    const s = this.scale;
    this.elapsed += dt;

    // Smooth progressive speed ramp
    const targetSpeed = Math.min(this.maxSpeed, (370 + this.elapsed * 9.5) * s);
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 3);

    // Distance score
    this.score += dt * (this.speed / s) * 0.045;

    // Parallax scrolling
    this.bgOffsetFar = (this.bgOffsetFar + this.speed * 0.14 * dt) % this.width;
    this.bgOffsetMid = (this.bgOffsetMid + this.speed * 0.42 * dt) % this.width;
    this.bgOffsetGround = (this.bgOffsetGround + this.speed * dt) % (64 * s);

    // Timers
    if (p.slideTimer > 0) p.slideTimer = Math.max(0, p.slideTimer - dt);
    if (p.jumpBuffer > 0) p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
    if (p.magnetTimer > 0) p.magnetTimer = Math.max(0, p.magnetTimer - dt);
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);

    // Gravity & Jump Physics
    const gravity = 2050 * s;
    p.vy += gravity * dt;
    p.y += p.vy * dt;

    if (p.y >= this.groundY) {
      p.y = this.groundY;
      p.vy = 0;
      p.grounded = true;
      p.jumpsUsed = 0;
      if (p.jumpBuffer > 0) {
        this.jump();
      }
    } else {
      p.grounded = false;
    }

    p.runCycle += dt * (this.speed / (34 * s));

    // Spawners
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnObstacle();
      const speedRatio = Math.min(1, (this.speed - 370 * s) / (this.maxSpeed - 370 * s));
      this.spawnTimer = 1.25 - speedRatio * 0.52 + Math.random() * 0.45;
    }

    this.relicTimer -= dt;
    if (this.relicTimer <= 0) {
      this.spawnRelicLine();
      this.relicTimer = 1.6 + Math.random() * 1.1;
    }

    this.powerupTimer -= dt;
    if (this.powerupTimer <= 0) {
      this.spawnPowerup();
      this.powerupTimer = 11 + Math.random() * 7;
    }

    // Player forgiving inner hitbox
    const curH = p.slideTimer > 0 && p.grounded ? p.slideH : p.h;
    const px = p.x + 8 * s;
    const py = p.y - curH + 6 * s;
    const pw = p.w - 16 * s;
    const ph = curH - 10 * s;

    // Update Obstacles
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const ob = this.obstacles[i];
      ob.x -= (ob.type === 'boulder' ? this.speed * 1.12 : this.speed) * dt;
      if (ob.type === 'boulder') {
        ob.rot -= (this.speed * dt) / (ob.w * 0.5);
      }

      if (ob.x + ob.w < -40) {
        this.obstacles.splice(i, 1);
        continue;
      }

      // AABB collision check
      const pad = 6 * s;
      if (
        p.invulnTimer <= 0 &&
        px < ob.x + ob.w - pad &&
        px + pw > ob.x + pad &&
        py < ob.y + ob.h - pad &&
        py + ph > ob.y + pad
      ) {
        if (p.shield) {
          p.shield = false;
          p.invulnTimer = 1.0;
          this.shakeTime = 0.18;
          jungleAudio.shieldBreak();
          this.spawnBurst(ob.x + ob.w / 2, ob.y + ob.h / 2, '#10b981', 16);
          this.obstacles.splice(i, 1);
          this.emitHud();
        } else {
          this.handleGameOver();
          return;
        }
      }
    }

    // Update Coins / Relics
    const pCenterX = p.x + p.w * 0.5;
    const pCenterY = p.y - curH * 0.5;

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      c.x -= this.speed * dt;
      c.phase += dt * 5;

      // Magnet attraction
      if (p.magnetTimer > 0) {
        const dx = pCenterX - c.x;
        const dy = pCenterY - c.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 220 * s && dist > 1) {
          c.x += (dx / dist) * 580 * s * dt;
          c.y += (dy / dist) * 580 * s * dt;
        }
      }

      if (c.x < -30) {
        this.coins.splice(i, 1);
        continue;
      }

      const dist = Math.hypot(pCenterX - c.x, pCenterY - c.y);
      if (dist < c.r + 26 * s) {
        this.relics += 1;
        this.score += 10;
        jungleAudio.coin();
        this.spawnBurst(c.x, c.y, '#ffe875', 6);
        this.coins.splice(i, 1);
      }
    }

    // Update Powerups
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pwItem = this.powerups[i];
      pwItem.x -= this.speed * dt;
      pwItem.phase += dt * 4;

      if (pwItem.x < -40) {
        this.powerups.splice(i, 1);
        continue;
      }

      const dist = Math.hypot(pCenterX - pwItem.x, pCenterY - pwItem.y);
      if (dist < pwItem.r + 28 * s) {
        if (pwItem.type === 'shield') {
          p.shield = true;
        } else {
          p.magnetTimer = 7.5;
        }
        jungleAudio.powerup();
        this.spawnBurst(pwItem.x, pwItem.y, pwItem.type === 'shield' ? '#10b981' : '#f5b916', 14);
        this.powerups.splice(i, 1);
        this.emitHud();
      }
    }

    // Update Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 420 * s * dt;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    // Update Fireflies
    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      f.x -= this.speed * 0.22 * dt;
      f.phase += dt * 3;
      if (f.x < -10) {
        f.x = this.width + 10;
        f.y = 40 + Math.random() * (this.groundY - 90);
      }
    }

    // Throttled HUD sync (10x per sec keeps React zero-lag!)
    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.1) {
      this.hudSyncTimer = 0;
      this.emitHud();
    }
  }

  handleGameOver() {
    this.state = 'gameover';
    this.shakeTime = 0.25;
    jungleAudio.crash();
    this.spawnBurst(this.player.x + this.player.w / 2, this.player.y - 26 * this.scale, '#ff3b5c', 22);

    const finalScore = Math.floor(this.score);
    if (finalScore > this.bestScore) {
      this.bestScore = finalScore;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('gk_jr_best', String(this.bestScore));
      }
    }

    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;

    this.renderFrame();
    this.emitHud();
    this.emitState();
  }

  emitHud() {
    if (this.callbacks.onHud) {
      this.callbacks.onHud({
        score: Math.floor(this.score),
        relics: this.relics,
        best: this.bestScore,
        shield: this.player.shield,
        magnet: Math.ceil(this.player.magnetTimer),
      });
    }
  }

  emitState() {
    if (this.callbacks.onState) {
      this.callbacks.onState(this.state);
    }
  }

  renderFrame() {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const s = this.scale;

    ctx.save();
    if (this.shakeTime > 0) {
      const mag = 6 * s * (this.shakeTime / 0.25);
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // 1. Night-Emerald Sky Gradient (Matches GamerKie XML Dark Theme)
    const sky = ctx.createLinearGradient(0, 0, 0, this.groundY);
    sky.addColorStop(0, '#070810');
    sky.addColorStop(0.55, '#0d1b2a');
    sky.addColorStop(1, '#0f2d28');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Moon Glow
    const moonX = W * 0.78;
    const moonY = H * 0.22;
    const moonGrad = ctx.createRadialGradient(moonX, moonY, 6 * s, moonX, moonY, 88 * s);
    moonGrad.addColorStop(0, 'rgba(255, 232, 117, 0.92)');
    moonGrad.addColorStop(0.32, 'rgba(245, 185, 22, 0.24)');
    moonGrad.addColorStop(1, 'rgba(245, 185, 22, 0)');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 88 * s, 0, Math.PI * 2);
    ctx.fill();

    // 2. Far Jungle Canopy Silhouette
    ctx.fillStyle = '#0b1e23';
    const farStep = 140 * s;
    for (let x = -(this.bgOffsetFar % farStep) - farStep; x < W + farStep; x += farStep) {
      ctx.beginPath();
      ctx.arc(x + farStep * 0.5, this.groundY - 70 * s, 95 * s, Math.PI, 0);
      ctx.lineTo(x + farStep, this.groundY);
      ctx.lineTo(x, this.groundY);
      ctx.closePath();
      ctx.fill();
    }

    // 3. Midground Ancient Pillars & Trees
    const midStep = 220 * s;
    for (let x = -(this.bgOffsetMid % midStep) - midStep; x < W + midStep; x += midStep) {
      ctx.fillStyle = '#112a2e';
      ctx.fillRect(x + 28 * s, this.groundY - 135 * s, 26 * s, 135 * s);
      ctx.fillStyle = '#0e3b35';
      ctx.beginPath();
      ctx.arc(x + 41 * s, this.groundY - 142 * s, 46 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fireflies
    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(f.phase));
      ctx.fillStyle = `rgba(255, 232, 117, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y + Math.sin(f.phase) * 5, f.size * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Jungle Trail Ground
    ctx.fillStyle = '#101528';
    ctx.fillRect(0, this.groundY, W, H - this.groundY);

    // Emerald Moss Top Edge
    ctx.fillStyle = '#10b981';
    ctx.fillRect(0, this.groundY, W, 6 * s);

    // Scrolling Stone Paving Marks
    ctx.fillStyle = 'rgba(245, 185, 22, 0.16)';
    const tileW = 64 * s;
    for (let x = -this.bgOffsetGround; x < W + tileW; x += tileW) {
      ctx.fillRect(x, this.groundY + 18 * s, 32 * s, 6 * s);
      ctx.fillRect(x + 20 * s, this.groundY + 38 * s, 22 * s, 5 * s);
    }

    // 5. Golden Relics (Coins)
    for (let i = 0; i < this.coins.length; i++) {
      const c = this.coins[i];
      const bob = Math.sin(c.phase) * 4 * s;
      ctx.fillStyle = '#f5b916';
      ctx.beginPath();
      ctx.arc(c.x, c.y + bob, c.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffe875';
      ctx.beginPath();
      ctx.arc(c.x - 2 * s, c.y + bob - 2 * s, c.r * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Power-ups
    for (let i = 0; i < this.powerups.length; i++) {
      const pw = this.powerups[i];
      const bob = Math.sin(pw.phase) * 5 * s;
      const isShield = pw.type === 'shield';
      ctx.fillStyle = isShield ? 'rgba(16, 185, 129, 0.28)' : 'rgba(245, 185, 22, 0.28)';
      ctx.beginPath();
      ctx.arc(pw.x, pw.y + bob, pw.r * 1.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isShield ? '#10b981' : '#f5b916';
      ctx.lineWidth = 2.5 * s;
      ctx.beginPath();
      ctx.arc(pw.x, pw.y + bob, pw.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(13 * s)}px Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isShield ? 'S' : 'M', pw.x, pw.y + bob + 1);
    }

    // 7. Obstacles
    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      if (ob.type === 'log') {
        ctx.fillStyle = '#6b3e26';
        ctx.beginPath();
        ctx.roundRect(ob.x, ob.y, ob.w, ob.h, 8 * s);
        ctx.fill();
        ctx.fillStyle = '#10b981';
        ctx.fillRect(ob.x + 4 * s, ob.y, ob.w - 8 * s, 7 * s);
      } else if (ob.type === 'boulder') {
        const cx = ob.x + ob.w / 2;
        const cy = ob.y + ob.h / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ob.rot);
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.arc(0, 0, ob.w / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.5 * s;
        ctx.beginPath();
        ctx.moveTo(-ob.w * 0.28, -ob.h * 0.1);
        ctx.lineTo(ob.w * 0.22, ob.h * 0.18);
        ctx.stroke();
        ctx.restore();
      } else {
        // Hanging Vine Trap
        ctx.fillStyle = '#14532d';
        ctx.fillRect(ob.x + ob.w * 0.2, 0, 5 * s, ob.y);
        ctx.fillRect(ob.x + ob.w * 0.75, 0, 5 * s, ob.y);
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.roundRect(ob.x, ob.y, ob.w, ob.h, 10 * s);
        ctx.fill();
        ctx.strokeStyle = '#fca5a5';
        ctx.lineWidth = 2 * s;
        ctx.stroke();
      }
    }

    // 8. Runner Character
    this.drawPlayer(ctx, s);

    // 9. Particles
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  drawPlayer(ctx, s) {
    const p = this.player;
    const isSliding = p.slideTimer > 0 && p.grounded;
    const h = isSliding ? p.slideH : p.h;
    const topY = p.y - h;

    // Blink during invulnerability
    if (p.invulnTimer > 0 && Math.floor(p.invulnTimer * 18) % 2 === 0) {
      return;
    }

    // Shadow on ground
    const heightRatio = Math.max(0.25, 1 - (this.groundY - p.y) / (220 * s));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.ellipse(p.x + p.w * 0.5, this.groundY + 3 * s, 20 * s * heightRatio, 5 * s * heightRatio, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shield Aura
    if (p.shield) {
      ctx.strokeStyle = '#10b981';
      ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
      ctx.lineWidth = 2.5 * s;
      ctx.beginPath();
      ctx.arc(p.x + p.w * 0.5, topY + h * 0.5, Math.max(p.w, h) * 0.68, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Legs Animation
    const legSwing = p.grounded && !isSliding ? Math.sin(p.runCycle) * 8 * s : 0;
    ctx.strokeStyle = '#ffe875';
    ctx.lineWidth = 6 * s;
    ctx.lineCap = 'round';
    if (!isSliding) {
      ctx.beginPath();
      ctx.moveTo(p.x + p.w * 0.4, p.y - 18 * s);
      ctx.lineTo(p.x + p.w * 0.4 + legSwing, p.y - 3 * s);
      ctx.moveTo(p.x + p.w * 0.6, p.y - 18 * s);
      ctx.lineTo(p.x + p.w * 0.6 - legSwing, p.y - 3 * s);
      ctx.stroke();
    }

    // Explorer Body (Emerald Jacket + Gold Trim)
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.roundRect(p.x + 5 * s, topY + (isSliding ? 4 * s : 16 * s), p.w - 10 * s, isSliding ? h - 8 * s : h - 32 * s, 9 * s);
    ctx.fill();

    // Explorer Head + Bandana
    const headR = 11 * s;
    const headX = isSliding ? p.x + p.w * 0.72 : p.x + p.w * 0.52;
    const headY = isSliding ? topY + 12 * s : topY + 11 * s;
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(headX, headY, headR, 0, Math.PI * 2);
    ctx.fill();

    // Gold Headband
    ctx.fillStyle = '#f5b916';
    ctx.fillRect(headX - headR, headY - 5 * s, headR * 2, 4 * s);

    // Visor / Eye
    ctx.fillStyle = '#070810';
    ctx.beginPath();
    ctx.arc(headX + 4 * s, headY - 1 * s, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  destroy() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }
}
