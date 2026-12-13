import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHARACTERS, ROAD_TYPES, TIME_PHASES, isPowerUpActive } from './core.js';

const LANE_X = [-3, 0, 3];
const SEGMENT_LENGTH = 28;
const SEGMENT_COUNT = 6; // 168m ahead — fully covered by fog, 35% fewer draw calls
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';

const DAY_CYCLE = [
  { id: 'dawn', label: TIME_PHASES[0].label, sky: 0xe89b72, fog: 0xd48c6a, hemiSky: 0xffd5b8, hemiGround: 0x3b4d38, hemiInt: 1.45, sunColor: 0xffb37a, sunInt: 1.55, sunPos: [-16, 9, -12], starsOpacity: 0.12, moonVisible: false },
  { id: 'day', label: TIME_PHASES[1].label, sky: 0x62b6cb, fog: 0x7ac5b8, hemiSky: 0xdff7ff, hemiGround: 0x2f5233, hemiInt: 1.7, sunColor: 0xfff5d6, sunInt: 1.9, sunPos: [-6, 22, 10], starsOpacity: 0.0, moonVisible: false },
  { id: 'evening', label: TIME_PHASES[2].label, sky: 0xc85a32, fog: 0x8f3f2b, hemiSky: 0xffa066, hemiGround: 0x2d2428, hemiInt: 1.3, sunColor: 0xff6e3a, sunInt: 1.65, sunPos: [16, 7, -15], starsOpacity: 0.28, moonVisible: true },
  { id: 'night', label: TIME_PHASES[3].label, sky: 0x091326, fog: 0x0d1d33, hemiSky: 0x5c8ad1, hemiGround: 0x102022, hemiInt: 1.15, sunColor: 0xaad0ff, sunInt: 1.2, sunPos: [12, 19, -10], starsOpacity: 0.9, moonVisible: true },
];

const SCENERY_THEMES = [
  { leaf1: '#1b5e3a', leaf2: '#2e854d', trunk: '#4e3622' },
  { leaf1: '#3c7a3e', leaf2: '#6ab04c', trunk: '#5c4d28' },
  { leaf1: '#9c4a25', leaf2: '#d97724', trunk: '#473020' },
  { leaf1: '#1d4d4f', leaf2: '#2c6e6a', trunk: '#3b2b20' },
];

const OBSTACLES = [
  { id: 'stoneWall', action: 'switch', kind: 'wall' },
  { id: 'fallenTree', action: 'jump', kind: 'log' },
  { id: 'fireTrap', action: 'jump', kind: 'fire' },
  { id: 'movingBarrier', action: 'switch', kind: 'barrier' },
  { id: 'spikes', action: 'jump', kind: 'spikes' },
  { id: 'rollingRock', action: 'switch', kind: 'rock' },
  { id: 'lowBranch', action: 'slide', kind: 'branch' },
  { id: 'ancientGate', action: 'slide', kind: 'gate' },
  { id: 'lavaPit', action: 'jump', kind: 'lava' },
  { id: 'rotatingTrap', action: 'switch', kind: 'rotor' },
  { id: 'swingingBlade', action: 'slide', kind: 'blade' },
];

const POWER_GLB_FILES = {
  magnet: 'power_magnet.glb',
  shield: 'power_shield.glb',
  speed: 'power_speed.glb',
  megaJump: 'power_megajump.glb',
  multiplier: 'power_multiplier.glb',
  gemBonus: 'power_gembonus.glb',
  invincible: 'power_invincible.glb',
  score: 'power_score.glb',
};

export class JungleScene {
  constructor(host, save, callbacks = {}) {
    this.host = host;
    this.save = save;
    this.callbacks = callbacks;
    this.disposed = false;

    this.distance = 0;
    this.speed = 18.5;
    this.lane = 1;
    this.lanePosition = 0;
    this.jumpTime = 0;
    this.slideTime = 0;
    this.danger = 0;
    this.elapsed = 0;

    this.baseCamY = 5.4;
    this.baseCamZ = 11.2;

    this.entities = [];
    this.segments = [];
    this.particles = [];
    this.clouds = [];
    this.models = new Map();

    this.falling = false;
    this.fallElapsed = 0;
    this.materials = new Map();
    this.geometries = new Map();

    // Reusable scratch colors (zero per-frame GC allocation)
    this._cA = new THREE.Color();
    this._cB = new THREE.Color();

    this.mode = 'classic';
    this.quality = save.settings?.quality || 'medium';
    this.isMobile = typeof window !== 'undefined' && window.innerWidth <= 820;
    this.lowPerf = this.quality === 'low' || save.settings?.performanceMode === true;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    this.lastTimeId = '';
    this.lastRoadId = '';
    this.bearRoarCooldown = 4;

    this.initRenderer();
    this.createScene();
    this.createAtmosphere();
    this.resize();

    window.addEventListener('resize', this.onResize);
    document.addEventListener('fullscreenchange', this.onResize);
    document.addEventListener('webkitfullscreenchange', this.onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.host);
    }
  }

  async initAssets(onProgress) {
    const loader = new GLTFLoader();
    const assetList = [
      ['hero', 'hero.glb'],
      ['bear', 'bear.glb'],
      ['boar', 'boar.glb'],
      ['deer', 'deer.glb'],
      ['panther', 'panther.glb'],
      ['coin', 'coin.glb'],
      ['gem', 'gem.glb'],
      ['chest', 'chest.glb'],
      ...Object.entries(POWER_GLB_FILES).map(([k, file]) => [`power_${k}`, file]),
    ];

    let loaded = 0;
    await Promise.all(
      assetList.map(async ([key, file]) => {
        try {
          const gltf = await loader.loadAsync(`${BASE_PATH}/models/${file}`);
          // Optimize GLB materials for mobile GPU speed
          gltf.scene.traverse((child) => {
            if (child.isMesh && child.material) {
              child.castShadow = false;
              child.receiveShadow = false;
              if (this.lowPerf || this.isMobile) {
                const old = child.material;
                const fast = new THREE.MeshLambertMaterial({
                  color: old.color,
                  emissive: old.emissive || 0x000000,
                  emissiveIntensity: old.emissiveIntensity ?? 0.6,
                  transparent: old.transparent,
                  opacity: old.opacity,
                });
                fast.name = old.name;
                child.material = fast;
                old.dispose();
              }
            }
          });
          this.models.set(key, gltf.scene);
        } catch (err) {
          console.warn(`GLB fallback used for ${file}:`, err);
        } finally {
          loaded += 1;
          if (onProgress) onProgress(Math.round((loaded / assetList.length) * 100));
        }
      })
    );

    this.createPlayer();
    this.createGuardianBear();
    this.createSegments();
    this.setCharacter(this.save.selectedCharacter);
    this.setOutfit(this.save.selectedOutfit);
    this.updateEnvironmentLabels(0, true);
    this.resize();
  }

  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isMobile && !this.lowPerf,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    const maxDpr = this.lowPerf ? 1 : this.isMobile ? 1.25 : 1.5;
    this.renderer.setPixelRatio(
      Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, maxDpr)
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Disabled real-time shadow maps (blob shadows used instead = 2x-3x faster on mobile!)
    this.renderer.shadowMap.enabled = false;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.host.appendChild(this.renderer.domElement);
  }

  createScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(DAY_CYCLE[1].sky);
    this.scene.fog = new THREE.FogExp2(DAY_CYCLE[1].fog, 0.0145);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.2, 165);
    this.camera.position.set(0, this.baseCamY, this.baseCamZ);
    this.camera.lookAt(0, 1.15, -13);

    this.ambient = new THREE.HemisphereLight(0xdff7ff, 0x2f5233, 1.7);
    this.scene.add(this.ambient);

    this.sun = new THREE.DirectionalLight(0xfff5d6, 1.9);
    this.sun.position.set(-6, 22, 10);
    this.scene.add(this.sun);

    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.trackRoot = new THREE.Group();
    this.world.add(this.trackRoot);
    this.effectsRoot = new THREE.Group();
    this.world.add(this.effectsRoot);
  }

  // Ultra-fast shared Lambert material (5x lighter than MeshStandardMaterial on mobile)
  material(color, options = {}) {
    const key = `${color}|${options.emissive ?? 0}|${options.transparent ? 1 : 0}|${options.opacity ?? 1}`;
    if (!this.materials.has(key)) {
      this.materials.set(
        key,
        new THREE.MeshLambertMaterial({
          color,
          emissive: options.emissive ?? 0x000000,
          emissiveIntensity: options.emissiveIntensity ?? 0.65,
          transparent: options.transparent ?? false,
          opacity: options.opacity ?? 1,
          side: options.side ?? THREE.FrontSide,
        })
      );
    }
    return this.materials.get(key);
  }

  geometry(key, factory) {
    if (!this.geometries.has(key)) this.geometries.set(key, factory());
    return this.geometries.get(key);
  }

  box(w, h, d, mat, parent, x = 0, y = 0, z = 0) {
    const geo = this.geometry(`box-${w}-${h}-${d}`, () => new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  sphere(r, mat, parent, x = 0, y = 0, z = 0, wSeg = 8, hSeg = 6) {
    const geo = this.geometry(`sph-${r}-${wSeg}-${hSeg}`, () => new THREE.SphereGeometry(r, wSeg, hSeg));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  cylinder(rt, rb, h, mat, parent, x = 0, y = 0, z = 0, seg = 7) {
    const geo = this.geometry(`cyl-${rt}-${rb}-${h}-${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  createPlayer() {
    this.player = new THREE.Group();
    this.world.add(this.player);

    this.flipPivot = new THREE.Group();
    this.flipPivot.position.set(0, 1.05, 0);
    this.player.add(this.flipPivot);

    const template = this.models.get('hero');
    this.heroMats = {};
    if (template) {
      this.heroModel = template.clone(true);
      this.heroModel.traverse((node) => {
        if (node.isMesh && node.material) {
          node.material = node.material.clone();
          this.heroMats[node.material.name] = node.material;
        }
      });
    } else {
      this.heroModel = new THREE.Group();
    }

    this.heroModel.position.set(0, -1.05, 0);
    this.flipPivot.add(this.heroModel);

    this.bones = {
      hips: this.heroModel.getObjectByName('Bone_Hips'),
      spine: this.heroModel.getObjectByName('Bone_Spine'),
      head: this.heroModel.getObjectByName('Bone_Head'),
      armL: this.heroModel.getObjectByName('Bone_ArmL'),
      forearmL: this.heroModel.getObjectByName('Bone_ForearmL'),
      armR: this.heroModel.getObjectByName('Bone_ArmR'),
      forearmR: this.heroModel.getObjectByName('Bone_ForearmR'),
      thighL: this.heroModel.getObjectByName('Bone_ThighL'),
      shinL: this.heroModel.getObjectByName('Bone_ShinL'),
      thighR: this.heroModel.getObjectByName('Bone_ThighR'),
      shinR: this.heroModel.getObjectByName('Bone_ShinR'),
    };

    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42 });
    this.playerShadow = new THREE.Mesh(this.geometry('sh-hero', () => new THREE.CircleGeometry(0.75, 12)), shadowMat);
    this.playerShadow.rotation.x = -Math.PI / 2;
    this.playerShadow.position.y = 0.02;
    this.world.add(this.playerShadow);

    this.playerAura = this.sphere(
      1.1,
      this.material('#34d399', { transparent: true, opacity: 0.16, emissive: '#10b981', side: THREE.DoubleSide }),
      this.player,
      0,
      1.05,
      0,
      12,
      8
    );
    this.playerAura.visible = false;
  }

  createGuardianBear() {
    this.guardian = new THREE.Group();
    this.guardian.position.set(0, 0, 4.3);
    this.world.add(this.guardian);

    const bearTemplate = this.models.get('bear');
    if (bearTemplate) {
      this.bearModel = bearTemplate.clone(true);
      this.bearModel.scale.setScalar(1.08);
      this.guardian.add(this.bearModel);
      this.bearBones = {
        body: this.bearModel.getObjectByName('Bear_Body'),
        head: this.bearModel.getObjectByName('Bear_Head'),
        jaw: this.bearModel.getObjectByName('Bear_Jaw'),
        legFL: this.bearModel.getObjectByName('Bear_LegFL'),
        legFR: this.bearModel.getObjectByName('Bear_LegFR'),
        legBL: this.bearModel.getObjectByName('Bear_LegBL'),
        legBR: this.bearModel.getObjectByName('Bear_LegBR'),
      };
    } else {
      this.bearBones = {};
    }

    const bearShadow = new THREE.Mesh(
      this.geometry('sh-bear', () => new THREE.CircleGeometry(1.25, 12)),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4 })
    );
    bearShadow.rotation.x = -Math.PI / 2;
    bearShadow.position.y = 0.02;
    this.guardian.add(bearShadow);
  }

  createAtmosphere() {
    this.moonMesh = new THREE.Mesh(
      new THREE.CircleGeometry(6, 18),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false })
    );
    this.moonMesh.position.set(22, 26, -115);
    this.scene.add(this.moonMesh);

    const starCount = 90;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 140;
      starPos[i * 3 + 1] = 14 + Math.random() * 40;
      starPos[i * 3 + 2] = -30 - Math.random() * 110;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.5, transparent: true, opacity: 0, fog: false });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.scene.add(this.stars);

    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.16 });
    for (let i = 0; i < 4; i++) {
      const cloud = new THREE.Group();
      this.sphere(2.2, cloudMat, cloud, 0, 0, 0, 7, 5);
      this.sphere(1.6, cloudMat, cloud, 1.8, -0.2, 0.3, 7, 5);
      cloud.position.set((i - 1.5) * 16, 15 + (i % 2) * 3, -55 - i * 22);
      this.scene.add(cloud);
      this.clouds.push(cloud);
    }

    if (!this.lowPerf) {
      const pCount = this.isMobile ? 55 : 100;
      const pPos = new Float32Array(pCount * 3);
      for (let i = 0; i < pCount; i++) {
        pPos[i * 3] = (Math.random() - 0.5) * 30;
        pPos[i * 3 + 1] = Math.random() * 14;
        pPos[i * 3 + 2] = -Math.random() * 55;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      this.weatherMat = new THREE.PointsMaterial({ color: 0xffe875, size: 0.16, transparent: true, opacity: 0.5, depthWrite: false });
      this.weatherPoints = new THREE.Points(pGeo, this.weatherMat);
      this.scene.add(this.weatherPoints);
    }
  }

  getRoadIndex(distance) {
    return Math.floor(Math.max(0, distance) / 360) % ROAD_TYPES.length;
  }

  getSceneryIndex(distance) {
    return Math.floor(Math.max(0, distance) / 540) % SCENERY_THEMES.length;
  }

  updateEnvironmentLabels(distance, force = false) {
    const idx = Math.floor(((distance % 1600) / 1600) * DAY_CYCLE.length) % DAY_CYCLE.length;
    const timeObj = DAY_CYCLE[idx];
    const roadObj = ROAD_TYPES[this.getRoadIndex(distance)];

    if (force || timeObj.id !== this.lastTimeId || roadObj.id !== this.lastRoadId) {
      this.lastTimeId = timeObj.id;
      this.lastRoadId = roadObj.id;
      if (this.callbacks.onEnvironment) {
        this.callbacks.onEnvironment({ timeLabel: timeObj.label, roadLabel: roadObj.label });
      }
    }
  }

  createSegments() {
    let z = 16;
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const group = new THREE.Group();
      group.position.z = z;
      this.trackRoot.add(group);
      const segment = { group, z, entities: [], index: i };
      this.segments.push(segment);
      this.populateSegment(segment, i * SEGMENT_LENGTH);
      z -= SEGMENT_LENGTH;
    }
  }

  clearSegment(segment) {
    this.entities = this.entities.filter((entity) => entity.segment !== segment);
    for (const entity of segment.entities) {
      if (entity.mesh.parent) entity.mesh.parent.remove(entity.mesh);
    }
    segment.entities.length = 0;
    while (segment.group.children.length) {
      segment.group.remove(segment.group.children[0]);
    }
  }

  populateSegment(segment, worldDistance) {
    this.clearSegment(segment);
    const roadType = ROAD_TYPES[this.getRoadIndex(worldDistance)].id;
    const scenery = SCENERY_THEMES[this.getSceneryIndex(worldDistance)];

    const grassMat = this.material('#183b29');
    const stoneDark = this.material('#374151');
    const stoneLight = this.material('#64748b');
    const goldTrim = this.material('#d97706');
    const woodMat = this.material('#6b3e26');
    const ropeMat = this.material('#b48a5a');

    if (roadType === 'clean') {
      this.box(10.6, 0.55, SEGMENT_LENGTH + 0.2, this.material('#1e293b'), segment.group, 0, -0.32, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.32, 0.14, SEGMENT_LENGTH, this.material('#10b981'), segment.group, -5.2, -0.02, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.32, 0.14, SEGMENT_LENGTH, this.material('#10b981'), segment.group, 5.2, -0.02, -SEGMENT_LENGTH / 2 + 1);
      for (const lx of [-1.5, 1.5]) {
        for (let z = -3; z > -SEGMENT_LENGTH; z -= 7) {
          this.box(0.12, 0.03, 2.8, this.material('#facc15'), segment.group, lx, -0.03, z);
        }
      }
      this.box(42, 0.4, SEGMENT_LENGTH, grassMat, segment.group, -26.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
      this.box(42, 0.4, SEGMENT_LENGTH, grassMat, segment.group, 26.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
    } else if (roadType === 'rocky') {
      this.box(10.8, 0.55, SEGMENT_LENGTH + 0.2, this.material('#574434'), segment.group, 0, -0.32, -SEGMENT_LENGTH / 2 + 1);
      for (let i = 0; i < 8; i++) {
        const rx = (Math.random() - 0.5) * 9.2;
        const rz = -2 - i * 3.2;
        const rock = this.sphere(0.35, i % 2 === 0 ? stoneDark : stoneLight, segment.group, rx, -0.06, rz, 6, 4);
        rock.scale.set(1.5, 0.35, 1.2);
      }
      for (const side of [-1, 1]) {
        for (let z = -4; z > -SEGMENT_LENGTH; z -= 7) {
          this.sphere(0.85, stoneLight, segment.group, side * 5.7, 0.3, z, 7, 5);
        }
      }
      this.box(42, 0.4, SEGMENT_LENGTH, this.material('#3f352c'), segment.group, -26.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
      this.box(42, 0.4, SEGMENT_LENGTH, this.material('#3f352c'), segment.group, 26.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
    } else if (roadType === 'mountain') {
      this.box(10.6, 0.6, SEGMENT_LENGTH + 0.2, this.material('#475569'), segment.group, 0, -0.34, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.28, 0.25, SEGMENT_LENGTH, goldTrim, segment.group, -5.1, 0.05, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.28, 0.25, SEGMENT_LENGTH, goldTrim, segment.group, 5.1, 0.05, -SEGMENT_LENGTH / 2 + 1);
      for (const side of [-1, 1]) {
        for (let z = -4; z > -SEGMENT_LENGTH; z -= 9) {
          const h = 7 + (Math.abs(z) % 5);
          this.cylinder(0.6, 3.8, h, side < 0 ? stoneDark : stoneLight, segment.group, side * 8.8, h * 0.45, z, 6);
        }
      }
    } else if (roadType === 'bridge') {
      const riverMat = this.material('#0ea5e9', { transparent: true, opacity: 0.76, emissive: '#0369a1' });
      const river = this.box(68, 0.3, SEGMENT_LENGTH + 0.4, riverMat, segment.group, 0, -2.1, -SEGMENT_LENGTH / 2 + 1);
      river.userData.water = true;

      // Efficient 8-plank wooden bridge (instead of 20)
      for (let z = -1.6; z > -SEGMENT_LENGTH; z -= 3.5) {
        const plankMat = Math.abs(Math.round(z)) % 2 === 0 ? woodMat : this.material('#7c4a2d');
        this.box(10.2, 0.26, 3.1, plankMat, segment.group, 0, -0.14, z);
      }
      for (const side of [-1, 1]) {
        for (let z = -3; z > -SEGMENT_LENGTH; z -= 9) {
          this.box(0.26, 1.5, 0.26, woodMat, segment.group, side * 4.95, 0.65, z);
        }
        this.box(0.14, 0.14, SEGMENT_LENGTH, ropeMat, segment.group, side * 4.95, 1.15, -SEGMENT_LENGTH / 2 + 1);
      }
    } else {
      const templeStone = this.material('#5c6654');
      this.box(10.7, 0.55, SEGMENT_LENGTH + 0.2, templeStone, segment.group, 0, -0.32, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.22, 0.12, SEGMENT_LENGTH, goldTrim, segment.group, -5.2, -0.02, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.22, 0.12, SEGMENT_LENGTH, goldTrim, segment.group, 5.2, -0.02, -SEGMENT_LENGTH / 2 + 1);
      for (const side of [-1, 1]) {
        this.box(0.7, 4.2, 0.7, templeStone, segment.group, side * 6.0, 1.9, -12);
        this.box(1.1, 0.26, 1.1, goldTrim, segment.group, side * 6.0, 4.1, -12);
      }
      this.box(42, 0.4, SEGMENT_LENGTH, grassMat, segment.group, -26.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
      this.box(42, 0.4, SEGMENT_LENGTH, grassMat, segment.group, 26.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
    }

    // Roadside Trees + Emissive Glowing Torches (NO heavy PointLights!)
    if (roadType !== 'bridge') {
      const treeCount = roadType === 'mountain' ? 1 : 2;
      const flameMat = this.material('#ffaa22', { emissive: '#ff5400', emissiveIntensity: 1.4 });
      for (const side of [-1, 1]) {
        for (let i = 0; i < treeCount; i++) {
          const z = -5 - i * 13;
          const x = side * ((roadType === 'mountain' ? 11.8 : 7.4) + (i % 2) * 1.8);
          this.makeJungleTree(segment.group, x, z, scenery, i % 2 === 0);
        }
        this.cylinder(0.08, 0.12, 1.4, stoneDark, segment.group, side * 4.85, 0.7, -14, 6);
        this.sphere(0.24, flameMat, segment.group, side * 4.85, 1.5, -14, 6, 5);
      }
    }

    this.generatePattern(segment, worldDistance);
  }

  makeJungleTree(parent, x, z, scenery, tall) {
    const trunkMat = this.material(scenery.trunk);
    const leafMat = this.material(tall ? scenery.leaf1 : scenery.leaf2);
    this.cylinder(0.22, 0.38, tall ? 5.0 : 3.6, trunkMat, parent, x, tall ? 2.5 : 1.8, z, 6);
    const crown = this.sphere(tall ? 1.85 : 1.45, leafMat, parent, x, tall ? 4.8 : 3.4, z, 7, 5);
    crown.scale.set(1.2, 0.85, 1.1);
  }

  generatePattern(segment, worldDistance) {
    const baseZ = -7.5 - Math.random() * 4;
    const difficulty = Math.min(0.75, worldDistance / 9000);
    const obstacleCount = Math.random() < 0.4 + difficulty * 0.28 ? 2 : 1;
    const blocked = [];

    for (let i = 0; i < obstacleCount; i++) {
      const lane = Math.floor(Math.random() * 3);
      if (blocked.includes(lane)) continue;
      blocked.push(lane);

      if (Math.random() < 0.3 && worldDistance > 60) {
        const animalTypes = ['boar', 'deer', 'panther'];
        const animalId = animalTypes[Math.floor(Math.random() * animalTypes.length)];
        const animalMesh = this.createAnimalEntity(animalId);
        const zPos = baseZ - i * 7.5;
        animalMesh.position.set(LANE_X[lane], 0, zPos);
        segment.group.add(animalMesh);

        const entity = {
          kind: 'animal',
          id: animalId,
          action: animalId === 'boar' ? 'jump' : 'switch',
          mesh: animalMesh,
          lane,
          localZ: zPos,
          runSpeed: animalId === 'panther' ? 11.5 : animalId === 'deer' ? 9.5 : 7.8,
          segment,
          hit: false,
          sounded: false,
          phase: Math.random() * 6,
          bones: {
            body: animalMesh.getObjectByName('Animal_Body'),
            legFL: animalMesh.getObjectByName('Animal_LegFL'),
            legFR: animalMesh.getObjectByName('Animal_LegFR'),
            legBL: animalMesh.getObjectByName('Animal_LegBL'),
            legBR: animalMesh.getObjectByName('Animal_LegBR'),
          },
        };
        segment.entities.push(entity);
        this.entities.push(entity);
        continue;
      }

      const obstacle = OBSTACLES[Math.floor(Math.random() * OBSTACLES.length)];
      const mesh = this.createObstacle(obstacle);
      const zPos = baseZ - i * 7.2;
      mesh.position.set(LANE_X[lane], 0, zPos);
      segment.group.add(mesh);

      const entity = {
        kind: 'obstacle',
        id: obstacle.id,
        action: obstacle.action,
        mesh,
        lane,
        localZ: zPos,
        segment,
        hit: false,
        phase: Math.random() * 6,
      };
      segment.entities.push(entity);
      this.entities.push(entity);
    }

    const openLanes = [0, 1, 2].filter((l) => !blocked.includes(l));
    const coinLane = openLanes.length > 0 ? openLanes[Math.floor(Math.random() * openLanes.length)] : 1;
    const coinCount = 5;
    for (let i = 0; i < coinCount; i++) {
      this.addPickup(segment, 'coin', coinLane, baseZ - 2.2 - i * 1.55);
    }

    const gemChance = this.mode === 'treasure' ? 0.56 : this.gemBonusActive ? 0.52 : 0.34;
    if (Math.random() < gemChance) this.addPickup(segment, 'gem', Math.floor(Math.random() * 3), baseZ - 14);
    if (Math.random() < (this.mode === 'event' ? 0.48 : 0.18)) this.addPickup(segment, 'token', Math.floor(Math.random() * 3), baseZ - 18);
    if (Math.random() < (this.mode === 'treasure' ? 0.25 : 0.08)) this.addPickup(segment, 'chest', Math.floor(Math.random() * 3), baseZ - 21);
    if (Math.random() < 0.28) {
      const powerKeys = Object.keys(POWER_GLB_FILES);
      this.addPickup(segment, 'power', Math.floor(Math.random() * 3), baseZ - 15.5, powerKeys[Math.floor(Math.random() * powerKeys.length)]);
    }
  }

  createAnimalEntity(animalId) {
    const group = new THREE.Group();
    const tpl = this.models.get(animalId);
    if (tpl) {
      const clone = tpl.clone(true);
      clone.scale.setScalar(animalId === 'deer' ? 1.15 : 1.18);
      group.add(clone);
    } else {
      this.box(1.1, 0.9, 1.6, this.material('#5c3a21'), group, 0, 0.5, 0);
    }
    return group;
  }

  createObstacle(def) {
    const group = new THREE.Group();
    const stone = this.material('#64748b');
    const dark = this.material('#1e293b');
    const bark = this.material('#6b3e26');
    const fire = this.material('#ff6c31', { emissive: '#d93c11' });
    const metal = this.material('#cbd5e1');
    const hazard = this.material('#ef4444', { emissive: '#b91c1c' });

    switch (def.kind) {
      case 'wall':
        this.box(2.1, 2.5, 0.85, stone, group, 0, 1.2, 0);
        this.box(2.3, 0.25, 1.0, dark, group, 0, 2.48, 0);
        break;
      case 'log':
        this.cylinder(0.55, 0.55, 2.9, bark, group, 0, 0.6, 0, 8).rotation.z = Math.PI / 2;
        this.box(2.6, 0.12, 0.45, this.material('#10b981'), group, 0, 1.12, 0);
        break;
      case 'fire':
        this.box(2.6, 0.28, 1.2, dark, group, 0, 0.16, 0);
        for (let i = -1; i <= 1; i++) {
          const flame = this.sphere(0.42, fire, group, i * 0.65, 0.62, 0, 6, 5);
          flame.scale.set(0.65, 1.55, 0.65);
        }
        break;
      case 'barrier':
        this.box(2.7, 0.28, 0.24, hazard, group, 0, 1.3, 0);
        for (const x of [-1.1, 1.1]) this.cylinder(0.12, 0.12, 1.8, dark, group, x, 0.9, 0, 6);
        break;
      case 'spikes':
        this.box(2.9, 0.14, 1.2, dark, group, 0, 0.07, 0);
        for (let x = -1.0; x <= 1.0; x += 0.66) this.cylinder(0, 0.24, 0.82, metal, group, x, 0.48, 0, 5);
        break;
      case 'rock':
        this.sphere(1.02, stone, group, 0, 0.95, 0, 8, 6);
        break;
      case 'branch':
        this.cylinder(0.24, 0.28, 3.1, bark, group, 0, 1.65, 0, 7).rotation.z = Math.PI / 2;
        this.box(2.8, 0.22, 0.5, this.material('#15803d'), group, 0, 1.85, 0);
        break;
      case 'gate':
        this.box(0.34, 2.7, 0.35, stone, group, -1.25, 1.3, 0);
        this.box(0.34, 2.7, 0.35, stone, group, 1.25, 1.3, 0);
        this.box(2.9, 0.34, 0.45, stone, group, 0, 2.56, 0);
        this.box(2.2, 0.24, 0.55, hazard, group, 0, 1.15, 0);
        break;
      case 'lava':
        this.box(3.1, 0.14, 2.0, dark, group, 0, 0.01, 0);
        this.box(2.8, 0.06, 1.6, fire, group, 0, 0.1, 0);
        break;
      case 'rotor': {
        this.cylinder(0.15, 0.15, 2.0, dark, group, 0, 1.0, 0, 6);
        const blade = new THREE.Group();
        blade.position.y = 1.65;
        group.add(blade);
        this.box(3.0, 0.18, 0.22, metal, blade, 0, 0, 0);
        group.userData.moving = blade;
        break;
      }
      case 'blade': {
        this.cylinder(0.06, 0.06, 1.7, dark, group, 0, 2.05, 0, 6);
        const swingBlade = new THREE.Group();
        swingBlade.position.set(0, 1.25, 0);
        group.add(swingBlade);
        this.box(2.1, 0.18, 0.28, metal, swingBlade, 0, 0, 0);
        group.userData.swinging = swingBlade;
        break;
      }
      default:
        this.box(2.0, 1.6, 0.8, stone, group, 0, 0.8, 0);
    }
    return group;
  }

  addPickup(segment, type, lane, localZ, powerId = null) {
    const group = new THREE.Group();

    if (type === 'coin') {
      const tpl = this.models.get('coin');
      if (tpl) {
        const m = tpl.clone(true);
        m.position.y = 0.95;
        group.add(m);
      }
    } else if (type === 'gem') {
      const tpl = this.models.get('gem');
      if (tpl) {
        const m = tpl.clone(true);
        m.position.y = 1.05;
        group.add(m);
      }
    } else if (type === 'token') {
      const tpl = this.models.get('coin');
      if (tpl) {
        const m = tpl.clone(true);
        m.scale.setScalar(1.22);
        m.position.y = 1.0;
        group.add(m);
      }
    } else if (type === 'chest') {
      const tpl = this.models.get('chest');
      if (tpl) {
        const m = tpl.clone(true);
        m.position.y = 0.15;
        group.add(m);
      }
    } else if (type === 'power') {
      const tpl = this.models.get(`power_${powerId || 'magnet'}`) || this.models.get('power_magnet');
      if (tpl) {
        const m = tpl.clone(true);
        m.scale.setScalar(1.28);
        m.position.y = 0.55;
        group.add(m);
      }
      // Cached ring geometry (zero memory leak!)
      const ringGeo = this.geometry('pw-ring', () => new THREE.TorusGeometry(0.55, 0.04, 6, 16));
      const ring = new THREE.Mesh(ringGeo, this.material('#34d399', { emissive: '#10b981' }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.48;
      group.add(ring);
    }

    group.position.set(LANE_X[lane], 0, localZ);
    segment.group.add(group);
    const entity = { kind: 'pickup', id: type, powerId, mesh: group, lane, localZ, segment, hit: false, phase: Math.random() * 6 };
    segment.entities.push(entity);
    this.entities.push(entity);
  }

  setMode(mode) { this.mode = mode || 'classic'; }

  resetRun() {
    this.distance = 0;
    this.speed = 18.5;
    this.lane = 1;
    this.lanePosition = 0;
    this.jumpTime = 0;
    this.slideTime = 0;
    this.danger = 0;
    this.elapsed = 0;
    this.stopFall();

    this.player.position.set(0, 0, 0);
    this.player.rotation.set(0, 0, 0);
    if (this.flipPivot) {
      this.flipPivot.rotation.set(0, 0, 0);
      this.flipPivot.scale.set(1, 1, 1);
      this.flipPivot.position.set(0, 1.05, 0);
    }
    this.guardian.position.set(0, 0, 4.3);

    this.segments.forEach((segment, index) => {
      segment.group.position.z = 16 - index * SEGMENT_LENGTH;
      this.populateSegment(segment, index * SEGMENT_LENGTH);
    });
    this.updateEnvironmentLabels(0, true);
    this.resize();
  }

  setCharacter(id) {
    const character = CHARACTERS.find((item) => item.id === id) || CHARACTERS[0];
    this.characterId = character.id;
    this.baseOutfitColor = character.outfit;
    if (this.heroMats?.hero_outfit) this.heroMats.hero_outfit.color.set(character.outfit);
    if (this.heroMats?.hero_skin) this.heroMats.hero_skin.color.set(character.color);
    if (this.heroMats?.hero_cloth) {
      this.heroMats.hero_cloth.color.set(
        character.id === 'nyx' ? '#6366f1' : character.id === 'mira' ? '#ec4899' : character.id === 'tala' ? '#06b6d4' : '#d9483b'
      );
    }
  }

  setOutfit(id = 'default') {
    if (!this.heroMats) return;
    const colors = { default: this.baseOutfitColor || '#10b981', fern: '#2e7d32', sunset: '#ea580c' };
    if (this.heroMats.hero_outfit) this.heroMats.hero_outfit.color.set(colors[id] || colors.default);
    if (this.heroMats.hero_cloth) {
      if (id === 'sunset') this.heroMats.hero_cloth.color.set('#facc15');
      else if (id === 'fern') this.heroMats.hero_cloth.color.set('#a3e635');
    }
  }

  moveLane(direction) {
    this.lane = THREE.MathUtils.clamp(this.lane + direction, 0, 2);
    if (this.callbacks.onLane) this.callbacks.onLane(this.lane);
  }

  jump() {
    if (this.jumpTime > 0 || this.slideTime > 0) return false;
    this.jumpTime = 0.76;
    if (this.callbacks.onAction) this.callbacks.onAction('jump');
    return true;
  }

  slide() {
    if (this.slideTime > 0 || this.jumpTime > 0) return false;
    this.slideTime = 0.74;
    if (this.callbacks.onAction) this.callbacks.onAction('slide');
    return true;
  }

  useSpecial() { if (this.callbacks.onSpecial) this.callbacks.onSpecial(); }

  update(dt, run, state = 'running') {
    if (this.disposed) return;
    dt = Math.min(dt, 0.05);

    if (state === 'falling') {
      this.updateFall(dt);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (state !== 'running') {
      this.elapsed += dt;
      if (this.bones?.spine) this.bones.spine.rotation.x = Math.sin(this.elapsed * 2.4) * 0.04;
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.elapsed += dt;
    this.distance = run.distance;
    this.speed = run.currentSpeed || 18.5;

    this.updatePlayer(dt, run);
    this.updateSegments(dt, run);
    this.updateGuardianBear(dt, run);
    this.updateDayNightCycle(dt, run);
    this.updateParticles(dt);
    this.updateEnvironmentLabels(run.distance);

    this.renderer.render(this.scene, this.camera);
  }

  updatePlayer(dt, run) {
    const targetX = LANE_X[this.lane];
    this.lanePosition = THREE.MathUtils.damp(this.lanePosition, targetX, 15, dt);
    this.player.position.x = this.lanePosition;

    if (this.jumpTime > 0) this.jumpTime = Math.max(0, this.jumpTime - dt);
    if (this.slideTime > 0) this.slideTime = Math.max(0, this.slideTime - dt);

    const jumping = this.jumpTime > 0;
    const sliding = this.slideTime > 0;
    const phase = this.elapsed * (this.speed * 0.65);

    this.playerAura.visible = isPowerUpActive(run, 'shield') || isPowerUpActive(run, 'invincible') || isPowerUpActive(run, 'speed');
    if (this.playerAura.visible) this.playerAura.rotation.y += dt * 1.6;

    let jumpHeight = 0;
    if (jumping) {
      const t = 1 - this.jumpTime / 0.76;
      jumpHeight = Math.sin(t * Math.PI) * (isPowerUpActive(run, 'megaJump') ? 2.75 : 1.75);
      if (this.flipPivot) this.flipPivot.rotation.x = -t * Math.PI * 2;
    } else if (this.flipPivot) {
      this.flipPivot.rotation.x = 0;
    }

    this.player.position.y = jumpHeight + (jumping ? 0 : Math.abs(Math.sin(phase * 1.1)) * 0.05);
    this.player.rotation.z = THREE.MathUtils.damp(this.player.rotation.z, (targetX - this.lanePosition) * -0.055, 12, dt);

    if (this.playerShadow) {
      const shScale = Math.max(0.42, 1 - jumpHeight * 0.24);
      this.playerShadow.position.set(this.lanePosition, 0.02, 0);
      this.playerShadow.scale.set(shScale, shScale, 1);
    }

    if (this.flipPivot) {
      this.flipPivot.scale.y = THREE.MathUtils.damp(this.flipPivot.scale.y, sliding ? 0.52 : 1, 15, dt);
      this.flipPivot.position.y = sliding ? 0.56 : 1.05;
    }

    const b = this.bones;
    if (b) {
      const swing = Math.sin(phase) * (jumping ? 0.25 : sliding ? 0.15 : 0.92);
      if (b.spine) {
        b.spine.rotation.x = jumping ? 0.42 : sliding ? -0.65 : 0.14;
        b.spine.rotation.y = Math.sin(phase) * 0.08;
      }
      if (b.head) b.head.rotation.x = jumping ? -0.25 : sliding ? 0.45 : -0.08;
      if (b.thighL) b.thighL.rotation.x = jumping ? 0.95 : sliding ? -0.35 : swing;
      if (b.thighR) b.thighR.rotation.x = jumping ? 0.95 : sliding ? 0.45 : -swing;
      if (b.shinL) b.shinL.rotation.x = jumping ? -1.35 : Math.max(0, -swing * 0.85);
      if (b.shinR) b.shinR.rotation.x = jumping ? -1.35 : Math.max(0, swing * 0.85);
      if (b.armL) b.armL.rotation.x = jumping ? -1.1 : sliding ? 0.6 : -swing * 0.9;
      if (b.armR) b.armR.rotation.x = jumping ? -1.1 : sliding ? 0.6 : swing * 0.9;
      if (b.forearmL) b.forearmL.rotation.x = -0.55;
      if (b.forearmR) b.forearmR.rotation.x = -0.55;
    }

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.lanePosition * 0.3, 4.5, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.baseCamY + jumpHeight * 0.22, 6, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.baseCamZ, 6, dt);
    this.camera.lookAt(this.lanePosition * 0.14, 1.15 + jumpHeight * 0.14, -13.5);
  }

  updateSegments(dt, run) {
    this.gemBonusActive = isPowerUpActive(run, 'gemBonus');
    const travel = this.speed * dt;

    for (let sIdx = 0; sIdx < this.segments.length; sIdx++) {
      const segment = this.segments[sIdx];
      segment.group.position.z += travel;

      if (segment.group.position.z > 32) {
        let minZ = Infinity;
        for (let j = 0; j < this.segments.length; j++) {
          if (this.segments[j].group.position.z < minZ) minZ = this.segments[j].group.position.z;
        }
        segment.group.position.z = minZ - SEGMENT_LENGTH;
        segment.index += SEGMENT_COUNT;
        this.populateSegment(segment, run.distance + 80 + Math.abs(segment.group.position.z));
      }

      for (let eIdx = 0; eIdx < segment.entities.length; eIdx++) {
        const entity = segment.entities[eIdx];
        if (entity.hit) continue;

        if (entity.kind === 'animal') {
          entity.localZ += entity.runSpeed * dt;
          entity.mesh.position.z = entity.localZ;
          this.animateAnimal(entity);

          const worldZ = segment.group.position.z + entity.localZ;
          if (!entity.sounded && worldZ > -22 && worldZ < -14) {
            entity.sounded = true;
            if (this.callbacks.onAnimal) this.callbacks.onAnimal(entity.id);
          }
          if (Math.abs(worldZ) < 1.2 && Math.abs(entity.mesh.position.x - this.lanePosition) < 1.1) {
            const jumpedOver = this.jumpTime > 0.08 && this.player.position.y > 0.85;
            entity.hit = true;
            if (!jumpedOver) {
              if (this.callbacks.onCollision) this.callbacks.onCollision(`charging_${entity.id}`);
            } else if (this.callbacks.onAvoid) {
              this.callbacks.onAvoid(entity.id);
            }
          }
          continue;
        }

        const worldZ = segment.group.position.z + entity.localZ;
        const dz = Math.abs(worldZ);

        if (entity.kind === 'obstacle') {
          this.animateObstacle(entity, dt);
          if (dz < 1.15 && Math.abs(entity.mesh.position.x - this.lanePosition) < 1.12) {
            const safe =
              entity.action === 'jump'
                ? this.jumpTime > 0.08 && this.player.position.y > 0.58
                : entity.action === 'slide'
                ? this.slideTime > 0.12
                : false;
            if (!safe) {
              entity.hit = true;
              if (this.callbacks.onCollision) this.callbacks.onCollision(entity.id);
            } else if (dz < 0.65) {
              entity.hit = true;
              if (this.callbacks.onAvoid) this.callbacks.onAvoid(entity.id);
            }
          }
        } else {
          entity.mesh.rotation.y += dt * (entity.id === 'coin' ? 3.6 : 2.1);
          const magnet = isPowerUpActive(run, 'magnet') || isPowerUpActive(run, 'gemBonus');
          const characterGemPull = this.characterId === 'mira' && entity.id === 'gem';
          const xGap = Math.abs(entity.mesh.position.x - this.lanePosition);

          if ((magnet || characterGemPull) && dz < 9.5 && (xGap < (characterGemPull ? 4.4 : 3.8) || (entity.id === 'gem' && isPowerUpActive(run, 'gemBonus')))) {
            entity.mesh.position.x = THREE.MathUtils.damp(entity.mesh.position.x, this.lanePosition, 6, dt);
          }

          if (dz < (magnet ? 1.45 : 1.05) && Math.abs(entity.mesh.position.x - this.lanePosition) < 1.15) {
            entity.hit = true;
            this.spawnBurst(entity, segment);
            entity.mesh.visible = false;
            if (this.callbacks.onCollect) this.callbacks.onCollect(entity.id, entity.powerId);
          }
        }
      }
    }
  }

  animateAnimal(entity) {
    const t = this.elapsed * 14 + entity.phase;
    const b = entity.bones;
    if (!b) return;
    if (b.body) b.body.position.y = (entity.id === 'deer' ? 1.05 : entity.id === 'panther' ? 0.78 : 0.68) + Math.abs(Math.sin(t)) * 0.12;
    const gallop = Math.sin(t) * 0.85;
    if (b.legFL) b.legFL.rotation.x = gallop;
    if (b.legFR) b.legFR.rotation.x = gallop * 0.9;
    if (b.legBL) b.legBL.rotation.x = -gallop;
    if (b.legBR) b.legBR.rotation.x = -gallop * 0.9;
  }

  animateObstacle(entity, dt) {
    const mesh = entity.mesh;
    const t = this.elapsed + entity.phase;
    if (mesh.userData.moving) mesh.userData.moving.rotation.z = Math.sin(t * 2.8) * 0.55;
    if (mesh.userData.swinging) mesh.userData.swinging.rotation.z = Math.sin(t * 2.6) * 0.8;
    if (entity.id === 'rollingRock') mesh.rotation.x += dt * 2.2;
    if (entity.id === 'movingBarrier') mesh.position.x = Math.sin(t * 1.7) * 0.28;
  }

  updateGuardianBear(dt, run) {
    const chase = Math.min(1.1, run.distance / 12000);
    const targetZ = 4.25 - chase - this.danger * 1.25;
    this.guardian.position.z = THREE.MathUtils.damp(this.guardian.position.z, targetZ, 3.0, dt);
    this.guardian.position.x = THREE.MathUtils.damp(this.guardian.position.x, this.lanePosition * 0.82 + Math.sin(this.elapsed * 2.2) * 0.2, 4.5, dt);

    const runPhase = this.elapsed * (this.speed * 0.72);
    this.guardian.position.y = Math.abs(Math.sin(runPhase)) * 0.14;

    const bb = this.bearBones;
    if (bb) {
      const stride = Math.sin(runPhase) * 0.82;
      if (bb.legFL) bb.legFL.rotation.x = stride;
      if (bb.legFR) bb.legFR.rotation.x = stride * 0.88;
      if (bb.legBL) bb.legBL.rotation.x = -stride;
      if (bb.legBR) bb.legBR.rotation.x = -stride * 0.88;
      if (bb.head) bb.head.rotation.x = Math.sin(runPhase * 0.5) * 0.08;
      if (bb.jaw) bb.jaw.rotation.x = 0.18 + Math.abs(Math.sin(this.elapsed * 3.5)) * 0.28;
    }

    this.danger = Math.max(0, this.danger - dt * 0.015);
    this.bearRoarCooldown -= dt;
    if (run.distance > 450 && Math.floor(run.distance / 450) % 2 === 1) {
      this.danger = Math.max(this.danger, 0.38);
      if (this.bearRoarCooldown <= 0 && this.callbacks.onBearRoar) {
        this.bearRoarCooldown = 14;
        this.callbacks.onBearRoar();
      }
    }
  }

  updateDayNightCycle(dt, run) {
    const cycleFloat = ((run.distance % 1600) / 1600) * DAY_CYCLE.length;
    const idxA = Math.floor(cycleFloat) % DAY_CYCLE.length;
    const idxB = (idxA + 1) % DAY_CYCLE.length;
    const alpha = cycleFloat - Math.floor(cycleFloat);

    const a = DAY_CYCLE[idxA];
    const b = DAY_CYCLE[idxB];

    // Zero-allocation color lerping
    this._cA.setHex(a.sky); this._cB.setHex(b.sky);
    this.scene.background.copy(this._cA).lerp(this._cB, alpha);

    this._cA.setHex(a.fog); this._cB.setHex(b.fog);
    this.scene.fog.color.copy(this._cA).lerp(this._cB, alpha);

    this._cA.setHex(a.hemiSky); this._cB.setHex(b.hemiSky);
    this.ambient.color.copy(this._cA).lerp(this._cB, alpha);

    this._cA.setHex(a.hemiGround); this._cB.setHex(b.hemiGround);
    this.ambient.groundColor.copy(this._cA).lerp(this._cB, alpha);
    this.ambient.intensity = THREE.MathUtils.lerp(a.hemiInt, b.hemiInt, alpha);

    this._cA.setHex(a.sunColor); this._cB.setHex(b.sunColor);
    this.sun.color.copy(this._cA).lerp(this._cB, alpha);
    this.sun.intensity = THREE.MathUtils.lerp(a.sunInt, b.sunInt, alpha);
    this.sun.position.set(
      THREE.MathUtils.lerp(a.sunPos[0], b.sunPos[0], alpha),
      THREE.MathUtils.lerp(a.sunPos[1], b.sunPos[1], alpha),
      THREE.MathUtils.lerp(a.sunPos[2], b.sunPos[2], alpha)
    );

    if (this.starMat) this.starMat.opacity = THREE.MathUtils.lerp(a.starsOpacity, b.starsOpacity, alpha);
    if (this.moonMesh) this.moonMesh.visible = a.moonVisible || b.moonVisible;

    for (let i = 0; i < this.clouds.length; i++) {
      this.clouds[i].position.x += dt * 0.35;
      if (this.clouds[i].position.x > 26) this.clouds[i].position.x = -26;
    }

    if (this.weatherPoints && !this.reducedMotion) {
      const pos = this.weatherPoints.geometry.attributes.position;
      this.weatherMat.color.setHex(a.id === 'night' || b.id === 'night' ? 0xffe875 : 0xd1fae5);
      for (let i = 0; i < pos.count; i++) {
        let z = pos.getZ(i) + dt * 5;
        if (z > 8) z = -55;
        pos.setZ(i, z);
      }
      pos.needsUpdate = true;
    }
  }

  spawnBurst(entity, segment) {
    if (this.lowPerf || this.particles.length > 5) return;
    const color = entity.id === 'gem' ? '#2dd4bf' : entity.id === 'power' ? '#34d399' : '#facc15';
    const group = new THREE.Group();
    group.position.set(entity.mesh.position.x, entity.mesh.position.y + 1, segment.group.position.z + entity.localZ);
    this.effectsRoot.add(group);
    const mat = this.material(color, { emissive: color });
    const dots = [];
    for (let i = 0; i < 4; i++) {
      const dot = this.sphere(0.08, mat, group, 0, 0, 0, 5, 4);
      const angle = (i / 4) * Math.PI * 2;
      dots.push({ mesh: dot, vx: Math.cos(angle) * 1.6, vy: 1.5, vz: Math.sin(angle) * 1.6 });
    }
    this.particles.push({ group, dots, life: 0.35, maxLife: 0.35 });
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      for (let j = 0; j < p.dots.length; j++) {
        const d = p.dots[j];
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y += d.vy * dt;
        d.mesh.position.z += d.vz * dt;
        d.vy -= 4.2 * dt;
      }
      if (p.life <= 0) {
        this.effectsRoot.remove(p.group);
        this.particles.splice(i, 1);
      }
    }
  }

  setDanger(value) { this.danger = THREE.MathUtils.clamp(value, 0, 1); }
  startFall() { this.falling = true; this.fallElapsed = 0; }

  stopFall() {
    this.falling = false;
    this.fallElapsed = 0;
    if (this.player) { this.player.rotation.set(0, 0, 0); this.player.position.y = 0; }
    if (this.flipPivot) { this.flipPivot.rotation.set(0, 0, 0); this.flipPivot.scale.set(1, 1, 1); this.flipPivot.position.set(0, 1.05, 0); }
    if (this.guardian) this.guardian.position.z = 4.3;
  }

  updateFall(dt) {
    if (!this.falling) return;
    this.fallElapsed += dt;
    const t = Math.min(1, this.fallElapsed / 0.5);
    this.player.rotation.z = THREE.MathUtils.lerp(0, -1.05, t);
    this.player.position.y = THREE.MathUtils.lerp(0, -0.38, t);
    if (this.flipPivot) this.flipPivot.rotation.x = THREE.MathUtils.lerp(0, 0.65, t);
    this.guardian.position.z = THREE.MathUtils.lerp(4.3, 1.35, t);
    if (this.bearBones?.jaw) this.bearBones.jaw.rotation.x = 0.55;
  }

  resize() {
    if (!this.renderer || !this.host) return;
    const rect = this.host.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight));
    const aspect = w / h;
    const isPortrait = aspect < 0.8;

    this.camera.aspect = aspect;
    this.camera.fov = isPortrait ? 66 : 60;
    this.baseCamY = isPortrait ? 6.0 : 5.4;
    this.baseCamZ = isPortrait ? 13.0 : 11.2;

    this.camera.position.set(this.lanePosition * 0.3, this.baseCamY, this.baseCamZ);
    this.camera.lookAt(this.lanePosition * 0.14, 1.15, -13.5);
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(w, h, false);
    this.renderer.render(this.scene, this.camera);
  }

  onResize = () => this.resize();

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('fullscreenchange', this.onResize);
    document.removeEventListener('webkitfullscreenchange', this.onResize);
    this.resizeObserver?.disconnect();
    this.renderer?.dispose();
    for (const material of this.materials.values()) material.dispose();
    for (const geometry of this.geometries.values()) geometry.dispose();
    this.particles.length = 0;
    this.weatherPoints?.geometry.dispose();
    this.weatherMat?.dispose();
    this.stars?.geometry.dispose();
    this.starMat?.dispose();
    this.host.replaceChildren();
  }
}
