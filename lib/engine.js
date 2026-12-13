import * as THREE from 'three';
import { jungleAudio } from './audio';

const LANES = [-2.6, 0, 2.6];

export class JungleRushEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks || {};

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

    this.speed = 22;
    this.maxSpeed = 48;
    this.elapsed = 0;
    this.spawnDist = 20;
    this.powerupTimer = 10;
    this.hudSyncTimer = 0;
    this.shakeTime = 0;

    // Player 3D state
    this.laneIndex = 1; // 0 = Left, 1 = Center, 2 = Right
    this.playerX = 0;
    this.playerY = 0;
    this.vy = 0;
    this.grounded = true;
    this.slideTimer = 0;
    this.runCycle = 0;
    this.shield = false;
    this.magnetTimer = 0;
    this.invulnTimer = 0;

    // Active world objects
    this.pathSegments = [];
    this.scenery = [];
    this.obstacles = [];
    this.coins = [];
    this.powerups = [];
    this.particles = [];

    this.initThree();
    this.createSharedAssets();
    this.buildWorld();
    this.buildPlayer();
    this.resetWorld();
    this.resize(canvas.clientWidth || 960, canvas.clientHeight || 540);
    this.renderer.render(this.scene, this.camera);
  }

  initThree() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070d16);
    this.scene.fog = new THREE.FogExp2(0x070d16, 0.0155);

    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 130);
    this.camera.position.set(0, 4.7, 7.6);
    this.camera.lookAt(0, 1.5, -14);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 1.75)
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Lightweight 3-point jungle night lighting (no expensive shadow maps)
    const hemi = new THREE.HemisphereLight(0x88f7d4, 0x0b1222, 0.95);
    this.scene.add(hemi);

    const moonLight = new THREE.DirectionalLight(0xffe875, 1.15);
    moonLight.position.set(10, 22, 12);
    this.scene.add(moonLight);

    const rimLight = new THREE.DirectionalLight(0x10b981, 0.65);
    rimLight.position.set(-12, 8, -18);
    this.scene.add(rimLight);
  }

  createSharedAssets() {
    // Shared Geometries & Materials (Zero runtime GC lag)
    this.geo = {
      road: new THREE.BoxGeometry(8.8, 0.6, 12),
      laneLine: new THREE.BoxGeometry(0.12, 0.04, 12),
      curb: new THREE.BoxGeometry(0.45, 0.85, 12),
      ground: new THREE.PlaneGeometry(140, 140),
      trunk: new THREE.CylinderGeometry(0.28, 0.42, 4.2, 6),
      canopy: new THREE.ConeGeometry(1.9, 3.6, 6),
      ruinPillar: new THREE.BoxGeometry(1.1, 4.8, 1.1),
      log: new THREE.CylinderGeometry(0.55, 0.55, 2.25, 8),
      boulder: new THREE.DodecahedronGeometry(0.75, 0),
      pillarObs: new THREE.BoxGeometry(1.8, 3.4, 1.4),
      archPost: new THREE.BoxGeometry(0.26, 3.0, 0.35),
      archBeam: new THREE.BoxGeometry(2.35, 1.45, 0.55),
      coin: new THREE.CylinderGeometry(0.42, 0.42, 0.14, 12),
      orb: new THREE.OctahedronGeometry(0.48, 0),
      particle: new THREE.BoxGeometry(0.2, 0.2, 0.2),
    };

    this.mat = {
      road: new THREE.MeshLambertMaterial({ color: 0x162033 }),
      roadAlt: new THREE.MeshLambertMaterial({ color: 0x1b273d }),
      laneLine: new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.42 }),
      curb: new THREE.MeshLambertMaterial({ color: 0x0f766e }),
      ground: new THREE.MeshLambertMaterial({ color: 0x061414 }),
      trunk: new THREE.MeshLambertMaterial({ color: 0x4a2e1b }),
      canopy: new THREE.MeshLambertMaterial({ color: 0x0d5c46 }),
      ruin: new THREE.MeshLambertMaterial({ color: 0x263449 }),
      log: new THREE.MeshLambertMaterial({ color: 0x6b3e26 }),
      moss: new THREE.MeshLambertMaterial({ color: 0x10b981 }),
      boulder: new THREE.MeshLambertMaterial({ color: 0x64748b }),
      pillarObs: new THREE.MeshLambertMaterial({ color: 0x334155 }),
      danger: new THREE.MeshLambertMaterial({ color: 0xe11d48 }),
      gold: new THREE.MeshPhongMaterial({
        color: 0xf5b916,
        emissive: 0x664400,
        shininess: 80,
      }),
      shield: new THREE.MeshPhongMaterial({
        color: 0x10b981,
        emissive: 0x065f46,
        shininess: 90,
      }),
      magnet: new THREE.MeshPhongMaterial({
        color: 0xf59e0b,
        emissive: 0x78350f,
        shininess: 90,
      }),
    };
  }

  buildWorld() {
    // Distant jungle floor plane
    const floor = new THREE.Mesh(this.geo.ground, this.mat.ground);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.32, -45);
    this.scene.add(floor);

    // Moon in sky
    const moon = new THREE.Mesh(
      new THREE.CircleGeometry(6, 20),
      new THREE.MeshBasicMaterial({ color: 0xffe875, fog: false })
    );
    moon.position.set(22, 26, -98);
    this.scene.add(moon);

    // 11 Recycled Temple Road Segments (length 12 each = 132 depth)
    for (let i = 0; i < 11; i++) {
      const seg = new THREE.Group();
      const road = new THREE.Mesh(this.geo.road, i % 2 === 0 ? this.mat.road : this.mat.roadAlt);
      road.position.y = -0.3;
      seg.add(road);

      // Subtle emerald lane dividers
      const leftLine = new THREE.Mesh(this.geo.laneLine, this.mat.laneLine);
      leftLine.position.set(-1.3, 0.01, 0);
      seg.add(leftLine);

      const rightLine = new THREE.Mesh(this.geo.laneLine, this.mat.laneLine);
      rightLine.position.set(1.3, 0.01, 0);
      seg.add(rightLine);

      // Mossy temple stone curbs
      const leftCurb = new THREE.Mesh(this.geo.curb, this.mat.curb);
      leftCurb.position.set(-4.6, 0.05, 0);
      seg.add(leftCurb);

      const rightCurb = new THREE.Mesh(this.geo.curb, this.mat.curb);
      rightCurb.position.set(4.6, 0.05, 0);
      seg.add(rightCurb);

      seg.position.z = 12 - i * 12;
      this.scene.add(seg);
      this.pathSegments.push(seg);
    }

    // Recycled Side Jungle Trees & Ancient Pillars
    for (let i = 0; i < 24; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const isRuin = i % 5 === 0;
      const prop = new THREE.Group();

      if (isRuin) {
        const p = new THREE.Mesh(this.geo.ruinPillar, this.mat.ruin);
        p.position.y = 2.4;
        prop.add(p);
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 0.35, 1.4),
          this.mat.moss
        );
        cap.position.y = 4.9;
        prop.add(cap);
      } else {
        const trunk = new THREE.Mesh(this.geo.trunk, this.mat.trunk);
        trunk.position.y = 2.1;
        prop.add(trunk);

        const leaves = new THREE.Mesh(this.geo.canopy, this.mat.canopy);
        leaves.position.y = 4.9;
        prop.add(leaves);
      }

      prop.position.set(side * (6.6 + (i % 3) * 1.4), 0, 10 - i * 5.2);
      this.scene.add(prop);
      this.scenery.push(prop);
    }
  }

  buildPlayer() {
    this.playerRoot = new THREE.Group();
    this.playerBody = new THREE.Group();
    this.playerRoot.add(this.playerBody);

    // Lightweight blob shadow directly on path
    this.playerShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.7, 14),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45 })
    );
    this.playerShadow.rotation.x = -Math.PI / 2;
    this.playerShadow.position.y = 0.03;
    this.scene.add(this.playerShadow);

    const jacketMat = new THREE.MeshLambertMaterial({ color: 0x10b981 });
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xfde68a });
    const goldMat = new THREE.MeshLambertMaterial({ color: 0xf5b916 });
    const pantsMat = new THREE.MeshLambertMaterial({ color: 0x0f172a });
    const packMat = new THREE.MeshLambertMaterial({ color: 0x78350f });

    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.78, 0.4), jacketMat);
    torso.position.y = 1.06;
    this.playerBody.add(torso);

    // Explorer Backpack (visible from behind)
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.56, 0.24), packMat);
    pack.position.set(0, 1.08, 0.28);
    this.playerBody.add(pack);

    // Head + Gold Bandana
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), skinMat);
    head.position.y = 1.72;
    this.playerBody.add(head);

    const band = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), goldMat);
    band.position.y = 1.82;
    this.playerBody.add(band);

    // Articulated Limbs
    const legGeo = new THREE.BoxGeometry(0.24, 0.68, 0.26);
    const armGeo = new THREE.BoxGeometry(0.2, 0.62, 0.22);

    this.leftLeg = new THREE.Mesh(legGeo, pantsMat);
    this.leftLeg.position.set(-0.18, 0.36, 0);
    this.playerBody.add(this.leftLeg);

    this.rightLeg = new THREE.Mesh(legGeo, pantsMat);
    this.rightLeg.position.set(0.18, 0.36, 0);
    this.playerBody.add(this.rightLeg);

    this.leftArm = new THREE.Mesh(armGeo, jacketMat);
    this.leftArm.position.set(-0.46, 1.08, 0);
    this.playerBody.add(this.leftArm);

    this.rightArm = new THREE.Mesh(armGeo, jacketMat);
    this.rightArm.position.set(0.46, 1.08, 0);
    this.playerBody.add(this.rightArm);

    // Shield Aura Sphere
    this.shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.22, 14, 12),
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.25,
        wireframe: true,
      })
    );
    this.shieldMesh.position.y = 1.0;
    this.shieldMesh.visible = false;
    this.playerRoot.add(this.shieldMesh);

    this.scene.add(this.playerRoot);
  }

  resize(w, h) {
    const width = Math.max(320, Math.floor(w));
    const height = Math.max(240, Math.floor(h));
    this.camera.aspect = width / height;
    // Slightly widen FOV on narrow portrait phones so all 3 lanes stay crisp
    this.camera.fov = width < height ? 72 : 60;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.state !== 'playing') {
      this.renderer.render(this.scene, this.camera);
    }
  }

  clearDynamicEntities() {
    for (const o of this.obstacles) this.scene.remove(o.mesh);
    for (const c of this.coins) this.scene.remove(c.mesh);
    for (const p of this.powerups) this.scene.remove(p.mesh);
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.obstacles.length = 0;
    this.coins.length = 0;
    this.powerups.length = 0;
    this.particles.length = 0;
  }

  resetWorld() {
    this.clearDynamicEntities();
    this.score = 0;
    this.relics = 0;
    this.speed = 22;
    this.elapsed = 0;
    this.spawnDist = 18;
    this.powerupTimer = 9;
    this.shakeTime = 0;

    this.laneIndex = 1;
    this.playerX = 0;
    this.playerY = 0;
    this.vy = 0;
    this.grounded = true;
    this.slideTimer = 0;
    this.runCycle = 0;
    this.shield = false;
    this.magnetTimer = 0;
    this.invulnTimer = 0;

    this.playerRoot.position.set(0, 0, 0);
    this.playerBody.rotation.set(0, 0, 0);
    this.playerBody.scale.set(1, 1, 1);
    this.playerBody.position.set(0, 0, 0);
    this.playerRoot.visible = true;
    this.shieldMesh.visible = false;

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
    if (this.state === 'playing') this.togglePause();
  }

  moveLeft() {
    if (this.state !== 'playing') return;
    if (this.laneIndex > 0) {
      this.laneIndex -= 1;
      jungleAudio.tone(330, 480, 0.06, 'sine', 0.08);
    }
  }

  moveRight() {
    if (this.state !== 'playing') return;
    if (this.laneIndex < 2) {
      this.laneIndex += 1;
      jungleAudio.tone(330, 480, 0.06, 'sine', 0.08);
    }
  }

  jump() {
    if (this.state !== 'playing') return;
    if (this.grounded) {
      this.vy = 14.2;
      this.grounded = false;
      this.slideTimer = 0;
      jungleAudio.jump(false);
    }
  }

  slide() {
    if (this.state !== 'playing') return;
    if (!this.grounded) {
      // Fast-drop slam to ground
      this.vy = Math.min(this.vy, -24);
      this.slideTimer = 0.65;
    } else {
      this.slideTimer = 0.72;
    }
    jungleAudio.slide();
  }

  spawnBurst(x, y, z, colorHex, count = 10) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 50) {
        const old = this.particles.shift();
        this.scene.remove(old.mesh);
      }
      const mesh = new THREE.Mesh(this.geo.particle, mat);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 9,
        vy: 2 + Math.random() * 6,
        vz: (Math.random() - 0.5) * 9,
        life: 0.45 + Math.random() * 0.25,
      });
    }
  }

  createObstacleMesh(type) {
    const group = new THREE.Group();

    if (type === 'low_log') {
      const log = new THREE.Mesh(this.geo.log, this.mat.log);
      log.rotation.z = Math.PI / 2;
      log.position.y = 0.55;
      group.add(log);
      const topMoss = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.6), this.mat.moss);
      topMoss.position.y = 1.06;
      group.add(topMoss);
      return { mesh: group, type, halfZ: 0.55 };
    }

    if (type === 'boulder') {
      const rock = new THREE.Mesh(this.geo.boulder, this.mat.boulder);
      rock.position.y = 0.75;
      group.add(rock);
      return { mesh: group, rock, type, halfZ: 0.7 };
    }

    if (type === 'high_arch') {
      const leftP = new THREE.Mesh(this.geo.archPost, this.mat.ruin);
      leftP.position.set(-1.05, 1.5, 0);
      group.add(leftP);

      const rightP = new THREE.Mesh(this.geo.archPost, this.mat.ruin);
      rightP.position.set(1.05, 1.5, 0);
      group.add(rightP);

      const beam = new THREE.Mesh(this.geo.archBeam, this.mat.danger);
      beam.position.y = 1.95; // Bottom edge at y=1.22 -> slide under cleanly!
      group.add(beam);
      return { mesh: group, type, halfZ: 0.45 };
    }

    // tall_pillar (must switch lane)
    const pillar = new THREE.Mesh(this.geo.pillarObs, this.mat.pillarObs);
    pillar.position.y = 1.7;
    group.add(pillar);
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.35, 1.48), this.mat.danger);
    band.position.y = 1.6;
    group.add(band);
    return { mesh: group, type: 'tall_pillar', halfZ: 0.7 };
  }

  spawnRow() {
    const zStart = -96;
    const types = ['low_log', 'high_arch', 'tall_pillar', 'boulder'];
    const laneOrder = [0, 1, 2].sort(() => Math.random() - 0.5);
    const numObstacles = Math.random() < 0.58 ? 2 : 1;

    const blockedLanes = new Set();

    for (let i = 0; i < numObstacles; i++) {
      const lane = laneOrder[i];
      const type = types[Math.floor(Math.random() * types.length)];
      const ob = this.createObstacleMesh(type);
      ob.lane = lane;
      ob.mesh.position.set(LANES[lane], 0, zStart);
      this.scene.add(ob.mesh);
      this.obstacles.push(ob);
      blockedLanes.add(lane);
    }

    // Spawn golden coin trail in an open lane to guide the player
    const openLane = laneOrder[numObstacles] ?? 1;
    if (!blockedLanes.has(openLane) && Math.random() < 0.85) {
      for (let k = 0; k < 5; k++) {
        const mesh = new THREE.Mesh(this.geo.coin, this.mat.gold);
        mesh.rotation.x = Math.PI / 2;
        mesh.position.set(LANES[openLane], 0.95, zStart - 5 + k * 2.4);
        this.scene.add(mesh);
        this.coins.push({ mesh, phase: k * 0.4 });
      }
    }
  }

  spawnPowerup() {
    const type = Math.random() > 0.5 ? 'shield' : 'magnet';
    const lane = Math.floor(Math.random() * 3);
    const mesh = new THREE.Mesh(
      this.geo.orb,
      type === 'shield' ? this.mat.shield : this.mat.magnet
    );
    mesh.position.set(LANES[lane], 1.25, -98);
    this.scene.add(mesh);
    this.powerups.push({ mesh, type, phase: 0 });
  }

  loop = (now) => {
    if (this.state !== 'playing') return;
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame(this.loop);
  };

  update(dt) {
    this.elapsed += dt;
    this.speed = Math.min(this.maxSpeed, 22 + this.elapsed * 0.42);
    this.score += dt * this.speed * 0.45;

    if (this.slideTimer > 0) this.slideTimer = Math.max(0, this.slideTimer - dt);
    if (this.magnetTimer > 0) this.magnetTimer = Math.max(0, this.magnetTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);

    // Smooth 3-lane horizontal movement + subtle bank tilt
    const targetX = LANES[this.laneIndex];
    const dx = targetX - this.playerX;
    this.playerX += dx * Math.min(1, dt * 15);
    this.playerBody.rotation.z = THREE.MathUtils.clamp(-dx * 0.14, -0.35, 0.35);

    // Vertical Jump Physics
    this.vy -= 38 * dt;
    this.playerY += this.vy * dt;
    if (this.playerY <= 0) {
      this.playerY = 0;
      this.vy = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Running & Sliding Animation
    const isSliding = this.slideTimer > 0 && this.grounded;
    this.runCycle += dt * (this.speed * 0.62);

    if (isSliding) {
      this.playerBody.scale.y = 0.5;
      this.playerBody.rotation.x = -0.35;
      this.leftLeg.rotation.x = 0.4;
      this.rightLeg.rotation.x = -0.2;
    } else {
      this.playerBody.scale.y = 1;
      this.playerBody.rotation.x = this.grounded ? 0.08 : -0.15;
      const swing = this.grounded ? Math.sin(this.runCycle) * 0.85 : 0.45;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.8;
      this.rightArm.rotation.x = swing * 0.8;
    }

    this.playerRoot.position.set(this.playerX, this.playerY, 0);
    this.playerRoot.visible =
      this.invulnTimer <= 0 || Math.floor(this.invulnTimer * 18) % 2 === 0;

    const shadowScale = Math.max(0.45, 1 - this.playerY * 0.22);
    this.playerShadow.position.set(this.playerX, 0.03, 0);
    this.playerShadow.scale.set(shadowScale, shadowScale, 1);

    this.shieldMesh.visible = this.shield;
    if (this.shield) this.shieldMesh.rotation.y += dt * 2.2;

    // Chase Camera Smooth Follow + Shake
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      const mag = 0.35 * (this.shakeTime / 0.25);
      shakeX = (Math.random() - 0.5) * mag;
      shakeY = (Math.random() - 0.5) * mag;
    }
    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, this.playerX * 0.52, dt * 8) + shakeX;
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, 4.7 + this.playerY * 0.32, dt * 7) + shakeY;
    this.camera.lookAt(this.playerX * 0.35, 1.55 + this.playerY * 0.2, -16);

    // Recycle Temple Road & Scenery
    const dz = this.speed * dt;
    for (let i = 0; i < this.pathSegments.length; i++) {
      const seg = this.pathSegments[i];
      seg.position.z += dz;
      if (seg.position.z > 20) seg.position.z -= 11 * 12;
    }

    for (let i = 0; i < this.scenery.length; i++) {
      const prop = this.scenery[i];
      prop.position.z += dz;
      if (prop.position.z > 16) prop.position.z -= 24 * 5.2;
    }

    // Spawners
    this.spawnDist -= dz;
    if (this.spawnDist <= 0) {
      this.spawnRow();
      this.spawnDist = 17 + this.speed * 0.26 + Math.random() * 5;
    }

    this.powerupTimer -= dt;
    if (this.powerupTimer <= 0) {
      this.spawnPowerup();
      this.powerupTimer = 12 + Math.random() * 8;
    }

    // Player Hitbox Heights
    const playerBottom = this.playerY;
    const playerTop = isSliding ? 0.85 : this.playerY + 1.85;

    // Update Obstacles & Collisions
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const ob = this.obstacles[i];
      const obSpeed = ob.type === 'boulder' ? this.speed * 1.24 : this.speed;
      ob.mesh.position.z += obSpeed * dt;
      if (ob.rock) ob.rock.rotation.x += obSpeed * dt * 0.9;

      if (ob.mesh.position.z > 12) {
        this.scene.remove(ob.mesh);
        this.obstacles.splice(i, 1);
        continue;
      }

      if (
        this.invulnTimer <= 0 &&
        Math.abs(ob.mesh.position.z) < ob.halfZ + 0.38 &&
        Math.abs(this.playerX - ob.mesh.position.x) < 1.02
      ) {
        let hit = false;
        if (ob.type === 'low_log') hit = playerBottom < 0.92;
        else if (ob.type === 'boulder') hit = playerBottom < 1.18;
        else if (ob.type === 'high_arch') hit = playerTop > 1.18;
        else hit = true; // tall_pillar

        if (hit) {
          if (this.shield) {
            this.shield = false;
            this.invulnTimer = 1.0;
            this.shakeTime = 0.2;
            jungleAudio.shieldBreak();
            this.spawnBurst(ob.mesh.position.x, 1.2, ob.mesh.position.z, 0x10b981, 14);
            this.scene.remove(ob.mesh);
            this.obstacles.splice(i, 1);
            this.emitHud();
          } else {
            this.handleGameOver();
            return;
          }
        }
      }
    }

    // Update Golden Relics (Coins)
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      c.mesh.position.z += dz;
      c.mesh.rotation.z += dt * 4.5;
      c.phase += dt * 4;

      if (this.magnetTimer > 0 && c.mesh.position.z > -18 && c.mesh.position.z < 3) {
        c.mesh.position.x = THREE.MathUtils.lerp(c.mesh.position.x, this.playerX, dt * 10);
        c.mesh.position.y = THREE.MathUtils.lerp(c.mesh.position.y, this.playerY + 1.0, dt * 10);
      }

      if (c.mesh.position.z > 10) {
        this.scene.remove(c.mesh);
        this.coins.splice(i, 1);
        continue;
      }

      const dist = Math.hypot(
        c.mesh.position.x - this.playerX,
        c.mesh.position.y - (this.playerY + 0.95),
        c.mesh.position.z
      );
      if (dist < 1.25) {
        this.relics += 1;
        this.score += 15;
        jungleAudio.coin();
        this.spawnBurst(c.mesh.position.x, c.mesh.position.y, 0, 0xffe875, 5);
        this.scene.remove(c.mesh);
        this.coins.splice(i, 1);
      }
    }

    // Update Power-ups
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pw = this.powerups[i];
      pw.mesh.position.z += dz;
      pw.mesh.rotation.y += dt * 3;
      pw.phase += dt * 4;
      pw.mesh.position.y = 1.25 + Math.sin(pw.phase) * 0.25;

      if (pw.mesh.position.z > 10) {
        this.scene.remove(pw.mesh);
        this.powerups.splice(i, 1);
        continue;
      }

      const dist = Math.hypot(
        pw.mesh.position.x - this.playerX,
        pw.mesh.position.y - (this.playerY + 1.0),
        pw.mesh.position.z
      );
      if (dist < 1.35) {
        if (pw.type === 'shield') this.shield = true;
        else this.magnetTimer = 8.0;
        jungleAudio.powerup();
        this.spawnBurst(
          pw.mesh.position.x,
          pw.mesh.position.y,
          0,
          pw.type === 'shield' ? 0x10b981 : 0xf5b916,
          12
        );
        this.scene.remove(pw.mesh);
        this.powerups.splice(i, 1);
        this.emitHud();
      }
    }

    // Update Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      pt.vy -= 18 * dt;
      pt.life -= dt;
      pt.mesh.scale.setScalar(Math.max(0.01, pt.life * 1.6));
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
      }
    }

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
    this.spawnBurst(this.playerX, this.playerY + 1.1, 0, 0xe11d48, 18);

    const finalScore = Math.floor(this.score);
    if (finalScore > this.bestScore) {
      this.bestScore = finalScore;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('gk_jr_best', String(this.bestScore));
      }
    }

    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;

    this.renderer.render(this.scene, this.camera);
    this.emitHud();
    this.emitState();
  }

  emitHud() {
    if (this.callbacks.onHud) {
      this.callbacks.onHud({
        score: Math.floor(this.score),
        relics: this.relics,
        best: this.bestScore,
        shield: this.shield,
        magnet: Math.ceil(this.magnetTimer),
      });
    }
  }

  emitState() {
    if (this.callbacks.onState) this.callbacks.onState(this.state);
  }

  destroy() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.clearDynamicEntities();
    Object.values(this.geo).forEach((g) => g.dispose());
    Object.values(this.mat).forEach((m) => m.dispose());
    this.renderer.dispose();
  }
}
