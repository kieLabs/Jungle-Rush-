import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHARACTERS, POWERUPS, ROAD_TYPES, TIME_PHASES, isPowerUpActive } from './core.js';

const LANE_X = [-3, 0, 3];
const SEGMENT_LENGTH = 28;
const SEGMENT_COUNT = 9;
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';

// Subah, Din, Shaam, Raat sky/fog/light presets
const DAY_CYCLE = [
  {
    id: 'dawn',
    label: TIME_PHASES[0].label, // SUBAH • DAWN
    sky: 0xe89b72,
    fog: 0xd48c6a,
    hemiSky: 0xffd5b8,
    hemiGround: 0x3b4d38,
    hemiInt: 1.55,
    sunColor: 0xffb37a,
    sunInt: 1.95,
    sunPos: [-16, 9, -12],
    starsOpacity: 0.12,
    moonVisible: false,
    torchInt: 0.9,
  },
  {
    id: 'day',
    label: TIME_PHASES[1].label, // DIN • DAYLIGHT
    sky: 0x62b6cb,
    fog: 0x7ac5b8,
    hemiSky: 0xdff7ff,
    hemiGround: 0x2f5233,
    hemiInt: 1.85,
    sunColor: 0xfff5d6,
    sunInt: 2.45,
    sunPos: [-6, 22, 10],
    starsOpacity: 0.0,
    moonVisible: false,
    torchInt: 0.0,
  },
  {
    id: 'evening',
    label: TIME_PHASES[2].label, // SHAAM • SUNSET
    sky: 0xc85a32,
    fog: 0x8f3f2b,
    hemiSky: 0xffa066,
    hemiGround: 0x2d2428,
    hemiInt: 1.35,
    sunColor: 0xff6e3a,
    sunInt: 2.05,
    sunPos: [16, 7, -15],
    starsOpacity: 0.28,
    moonVisible: true,
    torchInt: 1.35,
  },
  {
    id: 'night',
    label: TIME_PHASES[3].label, // RAAT • MOONLIGHT
    sky: 0x091326,
    fog: 0x0d1d33,
    hemiSky: 0x4b79b8,
    hemiGround: 0x0b1718,
    hemiInt: 0.95,
    sunColor: 0x9ec5ff,
    sunInt: 1.15,
    sunPos: [12, 19, -10],
    starsOpacity: 0.92,
    moonVisible: true,
    torchInt: 2.1,
  },
];

// Alag-alag Jungle Scenery Themes
const SCENERY_THEMES = [
  { name: 'EMERALD RAINFOREST', leaf1: '#1b5e3a', leaf2: '#2e854d', trunk: '#4e3622' },
  { name: 'BAMBOO & PALM GROVE', leaf1: '#3c7a3e', leaf2: '#6ab04c', trunk: '#5c4d28' },
  { name: 'AUTUMN CANOPY', leaf1: '#9c4a25', leaf2: '#d97724', trunk: '#473020' },
  { name: 'MISTY PINE HIGHLANDS', leaf1: '#1d4d4f', leaf2: '#2c6e6a', trunk: '#3b2b20' },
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

    this.entities = [];
    this.segments = [];
    this.particles = [];
    this.torchLights = [];
    this.clouds = [];
    this.models = new Map();

    this.falling = false;
    this.fallElapsed = 0;
    this.materials = new Map();
    this.geometries = new Map();

    this.mode = 'classic';
    this.quality = save.settings?.quality || 'high';
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    this.lastTimeId = '';
    this.lastRoadId = '';
    this.bearRoarCooldown = 4;
    this.animalSoundCooldown = 0;

    this.initRenderer();
    this.createScene();
    this.createAtmosphere();
    this.resize();
    window.addEventListener('resize', this.onResize);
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
          gltf.scene.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = this.renderer.shadowMap.enabled;
              child.receiveShadow = this.renderer.shadowMap.enabled;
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
  }

  initRenderer() {
    const low = this.quality === 'low' || this.save.settings?.performanceMode;
    this.renderer = new THREE.WebGLRenderer({
      antialias: !low,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, low ? 1 : 1.55)
    );
    this.renderer.setSize(
      this.host.clientWidth || window.innerWidth,
      this.host.clientHeight || window.innerHeight
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !low;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.host.appendChild(this.renderer.domElement);
  }

  createScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(DAY_CYCLE[1].sky);
    this.scene.fog = new THREE.FogExp2(DAY_CYCLE[1].fog, 0.0125);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 260);
    this.camera.position.set(0, 5.4, 11.2);
    this.camera.lookAt(0, 1.15, -13);

    this.ambient = new THREE.HemisphereLight(0xdff7ff, 0x2f5233, 1.85);
    this.scene.add(this.ambient);

    this.sun = new THREE.DirectionalLight(0xfff5d6, 2.4);
    this.sun.position.set(-6, 22, 10);
    this.sun.castShadow = this.renderer.shadowMap.enabled;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = -16;
    this.sun.shadow.camera.right = 16;
    this.sun.shadow.camera.top = 20;
    this.sun.shadow.camera.bottom = -16;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 52;
    this.scene.add(this.sun);

    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.trackRoot = new THREE.Group();
    this.world.add(this.trackRoot);
    this.effectsRoot = new THREE.Group();
    this.world.add(this.effectsRoot);
  }

  material(color, options = {}) {
    const key = `${color}|${options.roughness ?? 0.8}|${options.metalness ?? 0}|${options.emissive ?? 0}|${options.transparent ? 1 : 0}|${options.opacity ?? 1}`;
    if (!this.materials.has(key)) {
      this.materials.set(
        key,
        new THREE.MeshStandardMaterial({
          color,
          roughness: options.roughness ?? 0.8,
          metalness: options.metalness ?? 0,
          emissive: options.emissive ?? 0,
          emissiveIntensity: options.emissiveIntensity ?? 0.4,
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
    mesh.castShadow = this.renderer.shadowMap.enabled;
    mesh.receiveShadow = this.renderer.shadowMap.enabled;
    parent.add(mesh);
    return mesh;
  }

  sphere(r, mat, parent, x = 0, y = 0, z = 0, wSeg = 12, hSeg = 9) {
    const geo = this.geometry(`sph-${r}-${wSeg}-${hSeg}`, () => new THREE.SphereGeometry(r, wSeg, hSeg));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = this.renderer.shadowMap.enabled;
    parent.add(mesh);
    return mesh;
  }

  cylinder(rt, rb, h, mat, parent, x = 0, y = 0, z = 0, seg = 10) {
    const geo = this.geometry(`cyl-${rt}-${rb}-${h}-${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = this.renderer.shadowMap.enabled;
    mesh.receiveShadow = this.renderer.shadowMap.enabled;
    parent.add(mesh);
    return mesh;
  }

  // =========================================================================
  // 1. BONE-RIGGED HERO FROM hero.glb (With 360° Flip Spin Support)
  // =========================================================================
  createPlayer() {
    this.player = new THREE.Group();
    this.player.position.set(0, 0, 0);
    this.world.add(this.player);

    // Flip pivot centered at hero's waist (y = 1.05) for smooth 360° somersault!
    this.flipPivot = new THREE.Group();
    this.flipPivot.position.set(0, 1.05, 0);
    this.player.add(this.flipPivot);

    const template = this.models.get('hero');
    if (template) {
      this.heroModel = template.clone(true);
      // Clone materials so outfit/skin changes don't affect template
      this.heroMats = {};
      this.heroModel.traverse((node) => {
        if (node.isMesh && node.material) {
          node.material = node.material.clone();
          this.heroMats[node.material.name] = node.material;
        }
      });
    } else {
      this.heroModel = new THREE.Group();
      this.heroMats = {};
    }

    this.heroModel.position.set(0, -1.05, 0);
    this.flipPivot.add(this.heroModel);

    // Bind Skeleton Bones from GLB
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

    // Ground contact shadow
    const shadowGeo = new THREE.CircleGeometry(0.75, 16);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
    });
    this.playerShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.playerShadow.rotation.x = -Math.PI / 2;
    this.playerShadow.position.y = 0.02;
    this.world.add(this.playerShadow);

    // Active Power-Up Aura
    this.playerAura = this.sphere(
      1.12,
      this.material('#34d399', {
        transparent: true,
        opacity: 0.14,
        emissive: '#10b981',
        emissiveIntensity: 0.9,
        side: THREE.DoubleSide,
      }),
      this.player,
      0,
      1.05,
      0,
      16,
      12
    );
    this.playerAura.visible = false;
  }

  // =========================================================================
  // 2. CHASING 3D BHALU (BEAR) FROM bear.glb
  // =========================================================================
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
  }

  // =========================================================================
  // 3. SKY, STARS, MOON, CLOUDS & WEATHER
  // =========================================================================
  createAtmosphere() {
    // Moon disc
    this.moonMesh = new THREE.Mesh(
      new THREE.CircleGeometry(6.5, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false })
    );
    this.moonMesh.position.set(24, 28, -125);
    this.scene.add(this.moonMesh);

    // Night Starfield
    const starCount = 160;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 160;
      starPos[i * 3 + 1] = 14 + Math.random() * 45;
      starPos[i * 3 + 2] = -30 - Math.random() * 140;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.45,
      transparent: true,
      opacity: 0,
      fog: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.scene.add(this.stars);

    // Drifting Jungle Clouds
    const cloudMat = this.material('#f8fafc', { transparent: true, opacity: 0.18, roughness: 1 });
    for (let i = 0; i < 6; i++) {
      const cloud = new THREE.Group();
      for (let j = 0; j < 4; j++) {
        this.sphere(1.8 + Math.random() * 0.9, cloudMat, cloud, j * 1.3 - 1.9, Math.random() * 0.6, Math.random() * 1.1, 9, 7);
      }
      cloud.position.set((Math.random() - 0.5) * 48, 14 + Math.random() * 6, -45 - Math.random() * 130);
      this.scene.add(cloud);
      this.clouds.push(cloud);
    }

    // Weather particles (Rain / Fireflies)
    const pCount = this.quality === 'low' ? 90 : 200;
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 34;
      pPos[i * 3 + 1] = Math.random() * 16;
      pPos[i * 3 + 2] = -Math.random() * 65;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    this.weatherMat = new THREE.PointsMaterial({
      color: 0xffe875,
      size: 0.14,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.weatherPoints = new THREE.Points(pGeo, this.weatherMat);
    this.scene.add(this.weatherPoints);
  }

  // =========================================================================
  // 4. DYNAMIC ROADS & SCENERY GENERATION
  // =========================================================================
  getRoadIndex(distance) {
    // Switches road style every 360m (Clean -> Patharili -> Pahad -> Temple -> River Bridge)
    return Math.floor(Math.max(0, distance) / 360) % ROAD_TYPES.length;
  }

  getSceneryIndex(distance) {
    return Math.floor(Math.max(0, distance) / 540) % SCENERY_THEMES.length;
  }

  updateEnvironmentLabels(distance, force = false) {
    const cyclePos = ((distance % 1600) / 1600) * DAY_CYCLE.length;
    const idx = Math.floor(cyclePos) % DAY_CYCLE.length;
    const timeObj = DAY_CYCLE[idx];
    const roadObj = ROAD_TYPES[this.getRoadIndex(distance)];

    if (force || timeObj.id !== this.lastTimeId || roadObj.id !== this.lastRoadId) {
      this.lastTimeId = timeObj.id;
      this.lastRoadId = roadObj.id;
      if (this.callbacks.onEnvironment) {
        this.callbacks.onEnvironment({
          timeLabel: timeObj.label,
          roadLabel: roadObj.label,
        });
      }
    }
  }

  createSegments() {
    let z = 16;
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const group = new THREE.Group();
      group.position.z = z;
      this.trackRoot.add(group);
      const segment = { group, z, entities: [], lights: [], index: i };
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
    if (segment.lights?.length) {
      const remove = new Set(segment.lights);
      this.torchLights = this.torchLights.filter((l) => !remove.has(l));
      segment.lights.length = 0;
    }
    while (segment.group.children.length) {
      segment.group.remove(segment.group.children[0]);
    }
  }

  populateSegment(segment, worldDistance) {
    this.clearSegment(segment);
    const roadType = ROAD_TYPES[this.getRoadIndex(worldDistance)].id;
    const scenery = SCENERY_THEMES[this.getSceneryIndex(worldDistance)];

    const grassMat = this.material('#183b29', { roughness: 0.92 });
    const stoneDark = this.material('#374151', { roughness: 0.85 });
    const stoneLight = this.material('#64748b', { roughness: 0.78 });
    const goldTrim = this.material('#d97706', { metalness: 0.45, roughness: 0.4 });
    const woodMat = this.material('#6b3e26', { roughness: 0.82 });
    const ropeMat = this.material('#b48a5a', { roughness: 0.9 });

    // 1. Build Road Surface by Road Type
    if (roadType === 'clean') {
      // CLEAN FOREST ROAD: Smooth dark forest highway + crisp lane markings + lush emerald borders
      const asphalt = this.material('#1e293b', { roughness: 0.62 });
      this.box(10.6, 0.55, SEGMENT_LENGTH + 0.2, asphalt, segment.group, 0, -0.32, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.32, 0.14, SEGMENT_LENGTH, this.material('#10b981'), segment.group, -5.2, -0.02, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.32, 0.14, SEGMENT_LENGTH, this.material('#10b981'), segment.group, 5.2, -0.02, -SEGMENT_LENGTH / 2 + 1);
      for (const lx of [-1.5, 1.5]) {
        for (let z = -2; z > -SEGMENT_LENGTH; z -= 4.6) {
          this.box(0.12, 0.03, 2.1, this.material('#facc15'), segment.group, lx, -0.03, z);
        }
      }
      // Side green terrain
      this.box(46, 0.4, SEGMENT_LENGTH, grassMat, segment.group, -28.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
      this.box(46, 0.4, SEGMENT_LENGTH, grassMat, segment.group, 28.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
    } else if (roadType === 'rocky') {
      // PATHARILI JAMIN: Rugged rocky dirt trail + 3D cobble stones & side rocks
      const dirtMat = this.material('#574434', { roughness: 0.95 });
      this.box(10.8, 0.55, SEGMENT_LENGTH + 0.2, dirtMat, segment.group, 0, -0.32, -SEGMENT_LENGTH / 2 + 1);
      for (let i = 0; i < 24; i++) {
        const rx = (Math.random() - 0.5) * 9.8;
        const rz = -1 - Math.random() * (SEGMENT_LENGTH - 2);
        const rock = this.sphere(0.24 + Math.random() * 0.25, i % 2 === 0 ? stoneDark : stoneLight, segment.group, rx, -0.06, rz, 7, 5);
        rock.scale.set(1.4, 0.35, 1.2);
      }
      for (const side of [-1, 1]) {
        for (let z = -2; z > -SEGMENT_LENGTH; z -= 3.5) {
          const boulder = this.sphere(0.65 + Math.random() * 0.45, stoneLight, segment.group, side * (5.5 + Math.random() * 0.6), 0.25, z, 8, 6);
          boulder.scale.set(1.2, 0.85, 1.1);
        }
      }
      this.box(46, 0.4, SEGMENT_LENGTH, this.material('#3f352c'), segment.group, -28.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
      this.box(46, 0.4, SEGMENT_LENGTH, this.material('#3f352c'), segment.group, 28.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
    } else if (roadType === 'mountain') {
      // PAHAD CLIFF ROAD: High mountain pass with towering craggy cliff walls & rocky ledges
      const cliffMat = this.material('#475569', { roughness: 0.9 });
      const peakMat = this.material('#64748b', { roughness: 0.85 });
      this.box(10.6, 0.6, SEGMENT_LENGTH + 0.2, cliffMat, segment.group, 0, -0.34, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.28, 0.25, SEGMENT_LENGTH, goldTrim, segment.group, -5.1, 0.05, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.28, 0.25, SEGMENT_LENGTH, goldTrim, segment.group, 5.1, 0.05, -SEGMENT_LENGTH / 2 + 1);

      for (const side of [-1, 1]) {
        for (let z = -3; z > -SEGMENT_LENGTH; z -= 6.5) {
          const h = 6 + Math.random() * 7;
          const mtn = this.cylinder(0.6, 3.6, h, side < 0 ? cliffMat : peakMat, segment.group, side * (8.2 + Math.random() * 2.2), h * 0.45, z, 7);
          mtn.rotation.y = Math.random() * Math.PI;
          // Snow/mist cap on tall mountain peaks
          if (h > 9.5) {
            this.cylinder(0.2, 1.35, 2.2, this.material('#e2e8f0'), segment.group, mtn.position.x, h * 0.85, z, 7);
          }
        }
      }
    } else if (roadType === 'bridge') {
      // RIVER WOOD BRIDGE: Wooden planks over animated shimmering blue river water
      const riverMat = this.material('#0ea5e9', {
        transparent: true,
        opacity: 0.78,
        emissive: '#0369a1',
        emissiveIntensity: 0.55,
        roughness: 0.2,
      });
      const river = this.box(75, 0.3, SEGMENT_LENGTH + 0.4, riverMat, segment.group, 0, -2.1, -SEGMENT_LENGTH / 2 + 1);
      river.userData.water = true;

      // Support beams & individual wooden bridge planks
      this.box(0.45, 0.45, SEGMENT_LENGTH, woodMat, segment.group, -4.4, -0.35, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.45, 0.45, SEGMENT_LENGTH, woodMat, segment.group, 4.4, -0.35, -SEGMENT_LENGTH / 2 + 1);

      for (let z = -0.6; z > -SEGMENT_LENGTH; z -= 1.4) {
        const plankTone = Math.abs(Math.round(z)) % 2 === 0 ? woodMat : this.material('#7c4a2d');
        this.box(10.2, 0.22, 1.18, plankTone, segment.group, 0, -0.12, z);
      }

      // Rope & timber bridge railings
      for (const side of [-1, 1]) {
        for (let z = -2; z > -SEGMENT_LENGTH; z -= 7) {
          this.box(0.26, 1.55, 0.26, woodMat, segment.group, side * 4.95, 0.65, z);
        }
        this.cylinder(0.06, 0.06, SEGMENT_LENGTH, ropeMat, segment.group, side * 4.95, 1.15, -SEGMENT_LENGTH / 2 + 1, 6).rotation.x = Math.PI / 2;
        this.cylinder(0.05, 0.05, SEGMENT_LENGTH, ropeMat, segment.group, side * 4.95, 0.68, -SEGMENT_LENGTH / 2 + 1, 6).rotation.x = Math.PI / 2;
      }
    } else {
      // ANCIENT TEMPLE ROAD: Mossy stone blocks, carved pillars & torches
      const templeStone = this.material('#5c6654', { roughness: 0.82 });
      this.box(10.7, 0.55, SEGMENT_LENGTH + 0.2, templeStone, segment.group, 0, -0.32, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.22, 0.12, SEGMENT_LENGTH, goldTrim, segment.group, -5.2, -0.02, -SEGMENT_LENGTH / 2 + 1);
      this.box(0.22, 0.12, SEGMENT_LENGTH, goldTrim, segment.group, 5.2, -0.02, -SEGMENT_LENGTH / 2 + 1);
      for (let j = 0; j < 5; j++) {
        this.box(10.3, 0.05, 0.14, stoneDark, segment.group, 0, -0.01, -3 - j * 5.2);
      }
      for (const side of [-1, 1]) {
        for (let i = 0; i < 2; i++) {
          const z = -5 - i * 14;
          this.box(0.68, 4.2, 0.68, templeStone, segment.group, side * 6.0, 1.9, z);
          this.box(1.1, 0.26, 1.1, goldTrim, segment.group, side * 6.0, 4.1, z);
        }
      }
      this.box(46, 0.4, SEGMENT_LENGTH, grassMat, segment.group, -28.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
      this.box(46, 0.4, SEGMENT_LENGTH, grassMat, segment.group, 28.5, -0.45, -SEGMENT_LENGTH / 2 + 1);
    }

    // 2. Roadside Jungle Trees & Flaming Torches (except over river bridge)
    if (roadType !== 'bridge') {
      for (const side of [-1, 1]) {
        const treeCount = roadType === 'mountain' ? 2 : 4;
        for (let i = 0; i < treeCount; i++) {
          const z = -2.5 - i * 6.4 - Math.random() * 1.5;
          const x = side * ((roadType === 'mountain' ? 11.5 : 6.8) + Math.random() * 4.5);
          this.makeJungleTree(segment.group, x, z, scenery, i % 2 === 0);
        }

        // Torch light for evening/night visibility
        const torchGroup = new THREE.Group();
        torchGroup.position.set(side * 4.85, 0, -14);
        segment.group.add(torchGroup);
        this.cylinder(0.08, 0.12, 1.4, stoneDark, torchGroup, 0, 0.7, 0, 8);
        this.sphere(
          0.22,
          this.material('#ff9f1c', { emissive: '#ff5400', emissiveIntensity: 1.8 }),
          torchGroup,
          0,
          1.48,
          0,
          8,
          6
        );
        const light = new THREE.PointLight(0xff8c24, 1.2, 11, 2);
        light.position.set(0, 1.55, 0);
        torchGroup.add(light);
        this.torchLights.push(light);
        segment.lights.push(light);
      }
    }

    this.generatePattern(segment, worldDistance);
  }

  makeJungleTree(parent, x, z, scenery, tall) {
    const trunkMat = this.material(scenery.trunk, { roughness: 0.9 });
    const leaf1 = this.material(scenery.leaf1, { roughness: 0.82 });
    const leaf2 = this.material(scenery.leaf2, { roughness: 0.78 });
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    parent.add(group);

    this.cylinder(0.22, 0.38, tall ? 5.2 : 3.6, trunkMat, group, 0, tall ? 2.6 : 1.8, 0, 8);
    for (let j = 0; j < 3; j++) {
      const crown = this.sphere(
        tall ? 1.55 : 1.2,
        j % 2 === 0 ? leaf1 : leaf2,
        group,
        (j - 1) * 0.8,
        (tall ? 4.5 : 3.2) + j * 0.25,
        0,
        9,
        7
      );
      crown.scale.set(1.15, 0.82, 1.05);
    }
  }

  // =========================================================================
  // 5. OBSTACLES, RUNNING ANIMALS & GLB PICKUPS
  // =========================================================================
  generatePattern(segment, worldDistance) {
    const baseZ = -7.5 - Math.random() * 4.5;
    const difficulty = Math.min(0.75, worldDistance / 9000);
    const obstacleCount = Math.random() < 0.4 + difficulty * 0.28 ? 2 : 1;
    const blocked = [];

    for (let i = 0; i < obstacleCount; i++) {
      const lane = Math.floor(Math.random() * 3);
      if (blocked.includes(lane)) continue;
      blocked.push(lane);

      // 30% chance to spawn a live running jungle animal charging straight toward the hero!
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

    // Coin Line in Safe Open Lane
    const openLanes = [0, 1, 2].filter((l) => !blocked.includes(l));
    const coinLane = openLanes.length > 0 ? openLanes[Math.floor(Math.random() * openLanes.length)] : 1;
    const coinCount = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < coinCount; i++) {
      this.addPickup(segment, 'coin', coinLane, baseZ - 2.2 - i * 1.4);
    }

    // Gems, Tokens, Chests & Distinct GLB Power-Ups
    const gemChance = this.mode === 'treasure' ? 0.56 : this.gemBonusActive ? 0.52 : 0.34;
    if (Math.random() < gemChance) {
      this.addPickup(segment, 'gem', Math.floor(Math.random() * 3), baseZ - 14);
    }
    if (Math.random() < (this.mode === 'event' ? 0.48 : 0.18)) {
      this.addPickup(segment, 'token', Math.floor(Math.random() * 3), baseZ - 18);
    }
    if (Math.random() < (this.mode === 'treasure' ? 0.25 : 0.08)) {
      this.addPickup(segment, 'chest', Math.floor(Math.random() * 3), baseZ - 21);
    }
    if (Math.random() < 0.28) {
      const powerKeys = Object.keys(POWER_GLB_FILES);
      const pickedPower = powerKeys[Math.floor(Math.random() * powerKeys.length)];
      this.addPickup(segment, 'power', Math.floor(Math.random() * 3), baseZ - 15.5, pickedPower);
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
    const fire = this.material('#ff6c31', { emissive: '#d93c11', emissiveIntensity: 1.5 });
    const metal = this.material('#cbd5e1', { metalness: 0.72, roughness: 0.28 });
    const hazard = this.material('#ef4444', { emissive: '#b91c1c', emissiveIntensity: 0.6 });

    switch (def.kind) {
      case 'wall':
        this.box(2.1, 2.5, 0.85, stone, group, 0, 1.2, 0);
        this.box(2.3, 0.25, 1.0, dark, group, 0, 2.48, 0);
        break;
      case 'log':
        this.cylinder(0.55, 0.55, 2.9, bark, group, 0, 0.6, 0, 10).rotation.z = Math.PI / 2;
        this.box(2.6, 0.12, 0.45, this.material('#10b981'), group, 0, 1.12, 0);
        break;
      case 'fire':
        this.box(2.6, 0.28, 1.2, dark, group, 0, 0.16, 0);
        for (let i = -1; i <= 1; i++) {
          const flame = this.sphere(0.42, fire, group, i * 0.65, 0.62, 0, 8, 7);
          flame.scale.set(0.65, 1.55, 0.65);
        }
        break;
      case 'barrier':
        this.box(2.7, 0.28, 0.24, hazard, group, 0, 1.3, 0);
        for (const x of [-1.1, 1.1]) this.cylinder(0.12, 0.12, 1.8, dark, group, x, 0.9, 0, 8);
        break;
      case 'spikes':
        this.box(2.9, 0.14, 1.2, dark, group, 0, 0.07, 0);
        for (let x = -1.1; x <= 1.1; x += 0.55) {
          this.cylinder(0, 0.22, 0.82, metal, group, x, 0.48, 0, 6);
        }
        break;
      case 'rock':
        this.sphere(1.02, stone, group, 0, 0.95, 0, 10, 8);
        break;
      case 'branch':
        this.cylinder(0.24, 0.28, 3.1, bark, group, 0, 1.65, 0, 8).rotation.z = Math.PI / 2;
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
        this.cylinder(0.15, 0.15, 2.0, dark, group, 0, 1.0, 0, 8);
        const blade = new THREE.Group();
        blade.position.y = 1.65;
        group.add(blade);
        this.box(3.0, 0.18, 0.22, metal, blade, 0, 0, 0);
        this.sphere(0.28, hazard, blade, 0, 0, 0, 8, 6);
        group.userData.moving = blade;
        break;
      }
      case 'blade': {
        this.cylinder(0.06, 0.06, 1.7, dark, group, 0, 2.05, 0, 8);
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
      } else {
        this.cylinder(0.32, 0.32, 0.11, this.material('#facc15'), group, 0, 0.95, 0, 12).rotation.x = Math.PI / 2;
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
      // Load the specific realistic 3D GLB model for this exact power-up!
      const key = `power_${powerId || 'magnet'}`;
      const tpl = this.models.get(key) || this.models.get('power_magnet');
      if (tpl) {
        const m = tpl.clone(true);
        m.scale.setScalar(1.28);
        m.position.y = 0.55;
        group.add(m);
      }
      // Glowing base ring underneath power-up
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.04, 8, 22),
        this.material('#34d399', { emissive: '#10b981', emissiveIntensity: 1.4 })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.48;
      group.add(ring);
    }

    group.position.set(LANE_X[lane], 0, localZ);
    segment.group.add(group);
    const entity = {
      kind: 'pickup',
      id: type,
      powerId,
      mesh: group,
      lane,
      localZ,
      segment,
      hit: false,
      phase: Math.random() * 6,
    };
    segment.entities.push(entity);
    this.entities.push(entity);
  }

  // =========================================================================
  // 6. CHARACTER & OUTFIT CUSTOMIZATION ON BONE HERO
  // =========================================================================
  setMode(mode) {
    this.mode = mode || 'classic';
  }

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
  }

  setCharacter(id) {
    const character = CHARACTERS.find((item) => item.id === id) || CHARACTERS[0];
    this.characterId = character.id;
    this.baseOutfitColor = character.outfit;
    if (this.heroMats?.hero_outfit) this.heroMats.hero_outfit.color.set(character.outfit);
    if (this.heroMats?.hero_skin) this.heroMats.hero_skin.color.set(character.color);
    if (this.heroMats?.hero_cloth) {
      this.heroMats.hero_cloth.color.set(
        character.id === 'nyx'
          ? '#6366f1'
          : character.id === 'mira'
          ? '#ec4899'
          : character.id === 'tala'
          ? '#06b6d4'
          : '#d9483b'
      );
    }
  }

  setOutfit(id = 'default') {
    if (!this.heroMats) return;
    const colors = {
      default: this.baseOutfitColor || '#10b981',
      fern: '#2e7d32',
      sunset: '#ea580c',
    };
    if (this.heroMats.hero_outfit) {
      this.heroMats.hero_outfit.color.set(colors[id] || colors.default);
    }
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

  useSpecial() {
    if (this.callbacks.onSpecial) this.callbacks.onSpecial();
  }

  // =========================================================================
  // 7. MAIN 60 FPS UPDATE LOOP
  // =========================================================================
  update(dt, run, state = 'running') {
    if (this.disposed) return;
    dt = Math.min(dt, 0.05);

    if (state === 'falling') {
      this.updateFall(dt);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (state !== 'running') {
      // Gentle idle breathing on home screen
      this.elapsed += dt;
      if (this.bones?.spine) {
        this.bones.spine.rotation.x = Math.sin(this.elapsed * 2.4) * 0.04;
      }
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

    // Aura visibility
    this.playerAura.visible =
      isPowerUpActive(run, 'shield') ||
      isPowerUpActive(run, 'invincible') ||
      isPowerUpActive(run, 'speed');
    if (this.playerAura.visible) {
      this.playerAura.rotation.y += dt * 1.6;
      this.playerAura.scale.setScalar(1.04 + Math.sin(this.elapsed * 8) * 0.05);
    }

    // Jump Height + Full 360° Forward Somersault Flip!
    let jumpHeight = 0;
    if (jumping) {
      const t = 1 - this.jumpTime / 0.76; // 0 -> 1
      const maxH = isPowerUpActive(run, 'megaJump') ? 2.75 : 1.75;
      jumpHeight = Math.sin(t * Math.PI) * maxH;

      // Smooth 360-degree flip rotation around X axis
      if (this.flipPivot) {
        this.flipPivot.rotation.x = -t * Math.PI * 2;
      }
    } else if (this.flipPivot) {
      this.flipPivot.rotation.x = 0;
    }

    this.player.position.y = jumpHeight + (jumping ? 0 : Math.abs(Math.sin(phase * 1.1)) * 0.05);
    this.player.rotation.z = THREE.MathUtils.damp(
      this.player.rotation.z,
      (targetX - this.lanePosition) * -0.055,
      12,
      dt
    );

    // Shadow scaling with height
    if (this.playerShadow) {
      const shScale = Math.max(0.42, 1 - jumpHeight * 0.24);
      this.playerShadow.position.set(this.lanePosition, 0.02, 0);
      this.playerShadow.scale.set(shScale, shScale, 1);
    }

    // Slide squash
    if (this.flipPivot) {
      this.flipPivot.scale.y = THREE.MathUtils.damp(this.flipPivot.scale.y, sliding ? 0.52 : 1, 15, dt);
      this.flipPivot.position.y = sliding ? 0.56 : 1.05;
    }

    // Skeleton Bone Articulation
    const b = this.bones;
    if (b) {
      const swing = Math.sin(phase) * (jumping ? 0.25 : sliding ? 0.15 : 0.92);
      if (b.spine) {
        b.spine.rotation.x = jumping ? 0.42 : sliding ? -0.65 : 0.14;
        b.spine.rotation.y = Math.sin(phase) * 0.08;
      }
      if (b.head) {
        b.head.rotation.x = jumping ? -0.25 : sliding ? 0.45 : -0.08;
      }
      if (b.thighL) b.thighL.rotation.x = jumping ? 0.95 : sliding ? -0.35 : swing;
      if (b.thighR) b.thighR.rotation.x = jumping ? 0.95 : sliding ? 0.45 : -swing;
      if (b.shinL) b.shinL.rotation.x = jumping ? -1.35 : Math.max(0, -swing * 0.85);
      if (b.shinR) b.shinR.rotation.x = jumping ? -1.35 : Math.max(0, swing * 0.85);
      if (b.armL) b.armL.rotation.x = jumping ? -1.1 : sliding ? 0.6 : -swing * 0.9;
      if (b.armR) b.armR.rotation.x = jumping ? -1.1 : sliding ? 0.6 : swing * 0.9;
      if (b.forearmL) b.forearmL.rotation.x = -0.55;
      if (b.forearmR) b.forearmR.rotation.x = -0.55;
    }

    // Smooth Chase Camera
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.lanePosition * 0.3, 4.2, dt);
    this.camera.lookAt(this.lanePosition * 0.14, 1.15 + jumpHeight * 0.14, -13.5);
  }

  updateSegments(dt, run) {
    this.gemBonusActive = isPowerUpActive(run, 'gemBonus');
    const travel = this.speed * dt;

    for (const segment of this.segments) {
      segment.group.position.z += travel;

      for (const child of segment.group.children) {
        if (child.userData.water) {
          child.material.opacity = 0.68 + (Math.sin(this.elapsed * 4.5 + child.position.z) + 1) * 0.08;
        }
      }

      if (segment.group.position.z > 38) {
        const minZ = Math.min(...this.segments.map((s) => s.group.position.z));
        segment.group.position.z = minZ - SEGMENT_LENGTH;
        segment.index += SEGMENT_COUNT;
        this.populateSegment(segment, run.distance + 100 + Math.abs(segment.group.position.z));
      }

      for (const entity of segment.entities) {
        if (entity.hit) continue;

        if (entity.kind === 'animal') {
          // Running animals charge forward (+Z) toward the hero!
          entity.localZ += entity.runSpeed * dt;
          entity.mesh.position.z = entity.localZ;
          this.animateAnimal(entity, dt);

          const worldZ = segment.group.position.z + entity.localZ;
          if (!entity.sounded && worldZ > -22 && worldZ < -14) {
            entity.sounded = true;
            if (this.callbacks.onAnimal) this.callbacks.onAnimal(entity.id);
          }

          if (Math.abs(worldZ) < 1.2 && Math.abs(entity.mesh.position.x - this.lanePosition) < 1.1) {
            const jumpedOver = this.jumpTime > 0.08 && this.player.position.y > 0.85;
            if (!jumpedOver) {
              entity.hit = true;
              if (this.callbacks.onCollision) this.callbacks.onCollision(`charging_${entity.id}`);
            } else {
              entity.hit = true;
              if (this.callbacks.onAvoid) this.callbacks.onAvoid(entity.id);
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
          this.animatePickup(entity, dt);
          const magnet = isPowerUpActive(run, 'magnet') || isPowerUpActive(run, 'gemBonus');
          const characterGemPull = this.characterId === 'mira' && entity.id === 'gem';
          const xGap = Math.abs(entity.mesh.position.x - this.lanePosition);

          if (
            (magnet || characterGemPull) &&
            dz < 9.5 &&
            (xGap < (characterGemPull ? 4.4 : 3.8) || (entity.id === 'gem' && isPowerUpActive(run, 'gemBonus')))
          ) {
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

  animateAnimal(entity, dt) {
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

  animatePickup(entity, dt) {
    const t = this.elapsed + entity.phase;
    entity.mesh.rotation.y += dt * (entity.id === 'coin' ? 3.8 : 2.2);
    entity.mesh.position.y = Math.sin(t * 3.4) * 0.12;
  }

  // =========================================================================
  // 8. CHASING BHALU (BEAR) ANIMATION BEHIND HERO
  // =========================================================================
  updateGuardianBear(dt, run) {
    const chase = Math.min(1.1, run.distance / 12000);
    const targetZ = 4.25 - chase - this.danger * 1.25;
    this.guardian.position.z = THREE.MathUtils.damp(this.guardian.position.z, targetZ, 3.0, dt);
    // Bear tracks hero's lane closely!
    this.guardian.position.x = THREE.MathUtils.damp(
      this.guardian.position.x,
      this.lanePosition * 0.82 + Math.sin(this.elapsed * 2.2) * 0.22,
      4.5,
      dt
    );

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

  // =========================================================================
  // 9. CONTINUOUS SUBAH -> DIN -> SHAAM -> RAAT LIGHTING & SKY CYCLE
  // =========================================================================
  updateDayNightCycle(dt, run) {
    // Full 24-hour cycle repeats smoothly every 1600m
    const cycleFloat = ((run.distance % 1600) / 1600) * DAY_CYCLE.length;
    const idxA = Math.floor(cycleFloat) % DAY_CYCLE.length;
    const idxB = (idxA + 1) % DAY_CYCLE.length;
    const alpha = cycleFloat - Math.floor(cycleFloat);

    const a = DAY_CYCLE[idxA];
    const b = DAY_CYCLE[idxB];

    const skyCol = new THREE.Color(a.sky).lerp(new THREE.Color(b.sky), alpha);
    const fogCol = new THREE.Color(a.fog).lerp(new THREE.Color(b.fog), alpha);
    const hemiSky = new THREE.Color(a.hemiSky).lerp(new THREE.Color(b.hemiSky), alpha);
    const hemiGnd = new THREE.Color(a.hemiGround).lerp(new THREE.Color(b.hemiGround), alpha);
    const sunCol = new THREE.Color(a.sunColor).lerp(new THREE.Color(b.sunColor), alpha);

    this.scene.background.copy(skyCol);
    this.scene.fog.color.copy(fogCol);
    this.ambient.color.copy(hemiSky);
    this.ambient.groundColor.copy(hemiGnd);
    this.ambient.intensity = THREE.MathUtils.lerp(a.hemiInt, b.hemiInt, alpha);

    this.sun.color.copy(sunCol);
    this.sun.intensity = THREE.MathUtils.lerp(a.sunInt, b.sunInt, alpha);
    this.sun.position.set(
      THREE.MathUtils.lerp(a.sunPos[0], b.sunPos[0], alpha),
      THREE.MathUtils.lerp(a.sunPos[1], b.sunPos[1], alpha),
      THREE.MathUtils.lerp(a.sunPos[2], b.sunPos[2], alpha)
    );

    if (this.starMat) {
      this.starMat.opacity = THREE.MathUtils.lerp(a.starsOpacity, b.starsOpacity, alpha);
    }
    if (this.moonMesh) {
      this.moonMesh.visible = a.moonVisible || b.moonVisible;
    }

    const baseTorch = THREE.MathUtils.lerp(a.torchInt, b.torchInt, alpha);
    for (const light of this.torchLights) {
      light.intensity = baseTorch > 0.05 ? baseTorch + Math.sin(this.elapsed * 14 + light.position.x) * 0.28 : 0;
    }

    // Drift clouds & floating fireflies/pollen
    for (const cloud of this.clouds) {
      cloud.position.x += dt * 0.35;
      if (cloud.position.x > 26) cloud.position.x = -26;
    }

    if (this.weatherPoints && !this.reducedMotion) {
      const pos = this.weatherPoints.geometry.attributes.position;
      const isNight = a.id === 'night' || b.id === 'night';
      this.weatherMat.color.setHex(isNight ? 0xffe875 : 0xd1fae5);
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + Math.sin(this.elapsed * 2 + i) * dt * 0.7;
        let z = pos.getZ(i) + dt * 4.5;
        if (z > 8) z = -60;
        if (y < 0.5) y = 14;
        pos.setY(i, y);
        pos.setZ(i, z);
      }
      pos.needsUpdate = true;
    }
  }

  spawnBurst(entity, segment) {
    const palette =
      entity.id === 'gem'
        ? ['#2dd4bf', '#ccfbf1']
        : entity.id === 'power'
        ? ['#34d399', '#ffe875']
        : ['#facc15', '#fef08a'];
    const group = new THREE.Group();
    group.position.set(
      entity.mesh.position.x,
      entity.mesh.position.y + 1,
      segment.group.position.z + entity.localZ
    );
    this.effectsRoot.add(group);
    const dots = [];
    for (let i = 0; i < 7; i++) {
      const mat = this.material(palette[i % palette.length], {
        emissive: palette[i % palette.length],
        emissiveIntensity: 0.75,
      });
      const dot = this.sphere(0.075 + Math.random() * 0.03, mat, group, 0, 0, 0, 6, 5);
      const angle = (i / 7) * Math.PI * 2;
      dots.push({
        mesh: dot,
        vx: Math.cos(angle) * (1.3 + Math.random()),
        vy: 0.9 + Math.random() * 1.5,
        vz: Math.sin(angle) * (1.3 + Math.random()),
      });
    }
    this.particles.push({ group, dots, life: 0.45, maxLife: 0.45 });
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i];
      particle.life -= dt;
      for (const dot of particle.dots) {
        dot.mesh.position.x += dot.vx * dt;
        dot.mesh.position.y += dot.vy * dt;
        dot.mesh.position.z += dot.vz * dt;
        dot.vy -= 3.8 * dt;
        dot.mesh.scale.setScalar(Math.max(0.05, particle.life / particle.maxLife));
      }
      if (particle.life <= 0) {
        this.effectsRoot.remove(particle.group);
        this.particles.splice(i, 1);
      }
    }
  }

  setDanger(value) {
    this.danger = THREE.MathUtils.clamp(value, 0, 1);
  }

  startFall() {
    this.falling = true;
    this.fallElapsed = 0;
  }

  stopFall() {
    this.falling = false;
    this.fallElapsed = 0;
    if (this.player) {
      this.player.rotation.set(0, 0, 0);
      this.player.position.y = 0;
    }
    if (this.flipPivot) {
      this.flipPivot.rotation.set(0, 0, 0);
      this.flipPivot.scale.set(1, 1, 1);
      this.flipPivot.position.set(0, 1.05, 0);
    }
    if (this.guardian) {
      this.guardian.position.z = 4.3;
    }
  }

  updateFall(dt) {
    if (!this.falling) return;
    this.fallElapsed += dt;
    const t = Math.min(1, this.fallElapsed / 0.5);
    this.player.rotation.z = THREE.MathUtils.lerp(0, -1.05, t);
    this.player.position.y = THREE.MathUtils.lerp(0, -0.38, t);
    if (this.flipPivot) this.flipPivot.rotation.x = THREE.MathUtils.lerp(0, 0.65, t);
    // Bear pounces right up behind the fallen hero!
    this.guardian.position.z = THREE.MathUtils.lerp(4.3, 1.35, t);
    if (this.bearBones?.jaw) this.bearBones.jaw.rotation.x = 0.55;
  }

  resize() {
    if (!this.renderer) return;
    const w = Math.max(1, this.host.clientWidth || window.innerWidth);
    const h = Math.max(1, this.host.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 70 : 60;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  onResize = () => this.resize();

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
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
