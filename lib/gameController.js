import { JungleScene } from './scene.js';
import { AudioManager } from './audio.js';
import {
  DEFAULT_SAVE,
  SAVE_KEY,
  CHARACTERS,
  POWERUPS,
  UPGRADE_DEFS,
  DAILY_REWARD_CYCLE,
  sanitizeSave,
  loadSave,
  persistSave,
  createRun,
  scoreRun,
  applyCollection,
  getRunSpeed,
  buyUpgrade,
  buyCharacter,
  selectCharacter,
  getUpgradeCost,
  claimDailyReward,
  getDailyMissions,
  getWeeklyMissions,
  updateMissionProgress,
  getRunObjectiveProgress,
  canRevive,
  activatePowerUp,
  isPowerUpActive,
  randomChestReward,
  localDateKey,
} from './core.js';

const MODE_DEFS = [
  { id: 'classic', name: 'CLASSIC ENDLESS', icon: '🏃', desc: 'Run as far as you can. The jungle never ends.', badge: 'ENDLESS' },
  { id: 'challenge', name: 'CHALLENGE MODE', icon: '🎯', desc: 'Complete a rotating objective during your run.', badge: 'OBJECTIVE' },
  { id: 'treasure', name: 'TREASURE HUNT', icon: '🗝️', desc: 'More chests, gems and ancient rewards.', badge: 'LOOT BONUS' },
  { id: 'timeTrial', name: 'TIME TRIAL', icon: '⏱️', desc: 'Collect the highest score before 90 seconds run out.', badge: '90 SECONDS' },
  { id: 'daily', name: 'DAILY CHALLENGE', icon: '📅', desc: 'Take on today’s special jungle objective.', badge: 'DAILY' },
  { id: 'event', name: 'EVENT RUN', icon: '🏵️', desc: 'Explore changing biomes and earn extra tokens.', badge: 'TOKEN BONUS' },
];

const ACHIEVEMENTS = [
  { id: 'firstRun', title: 'First Run', icon: '👣', desc: 'Complete your first run.', type: 'runs', target: 1, reward: { coins: 100 } },
  { id: 'coinCollector', title: 'Coin Collector', icon: '🪙', desc: 'Collect 500 coins across all runs.', type: 'coins', target: 500, reward: { coins: 250 } },
  { id: 'treasureHunter', title: 'Treasure Hunter', icon: '🗝️', desc: 'Collect 10 magic gems.', type: 'gems', target: 10, reward: { tokens: 2 } },
  { id: 'distanceRunner', title: 'Long Distance Runner', icon: '🛣️', desc: 'Travel 5,000 metres in your best run.', type: 'bestDistance', target: 5000, reward: { gems: 5 } },
  { id: 'jumpMaster', title: 'Jump Master', icon: '🪽', desc: 'Jump 100 times.', type: 'jumps', target: 100, reward: { coins: 300 } },
  { id: 'slideMaster', title: 'Slide Master', icon: '🛝', desc: 'Slide 100 times.', type: 'slides', target: 100, reward: { coins: 300 } },
  { id: 'powerExpert', title: 'Power-Up Expert', icon: '⚡', desc: 'Activate 50 power-ups.', type: 'powerUps', target: 50, reward: { gems: 6 } },
  { id: 'gemCollector', title: 'Gem Collector', icon: '💎', desc: 'Collect 50 gems.', type: 'gems', target: 50, reward: { tokens: 5 } },
  { id: 'survivalExpert', title: 'Survival Expert', icon: '🛡️', desc: 'Reach 10,000 metres in one run.', type: 'bestDistance', target: 10000, reward: { gems: 12 } },
  { id: 'millionaire', title: 'Millionaire Collector', icon: '👑', desc: 'Collect 10,000 coins in total.', type: 'coins', target: 10000, reward: { tokens: 10 } },
];

const POWERUP_PRICES = {
  magnet: { currency: 'coins', price: 220 },
  speed: { currency: 'coins', price: 260 },
  shield: { currency: 'coins', price: 300 },
  megaJump: { currency: 'coins', price: 220 },
  multiplier: { currency: 'coins', price: 340 },
  gemBonus: { currency: 'gems', price: 7 },
  invincible: { currency: 'gems', price: 12 },
  score: { currency: 'coins', price: 300 },
  headStart: { currency: 'coins', price: 450 },
  resurrection: { currency: 'gems', price: 18 },
};

const today = () => localDateKey(new Date());
const number = (value) => Math.floor(Number(value) || 0).toLocaleString('en-IN');
const escapeHTML = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export class JungleGameController {
  constructor() {
    this.save = loadSave();
    this.run = null;
    this.scene = null;
    this.audio = new AudioManager(this.save.settings);
    this.paused = false;
    this.currentMode = 'classic';
    this.resumeAfterModal = false;
    this.toastTimer = null;
    this.crashTimer = null;
    this.lastFrame = 0;
    this.animationId = 0;
    this.lastTapAt = 0;
    this.pointerStart = null;
    this.shopTab = 'powerups';
    this.missionTab = 'daily';
    this.sceneReady = false;
    this.destroyed = false;
  }

  $(id) {
    return document.getElementById(id);
  }

  async init() {
    this.normalizeMissionDates();
    this.updateWallet();
    this.bindInput();
    await this.initScene();
    this.animationId = requestAnimationFrame(this.updateFrame);
    this.persist();
  }

  normalizeMissionDates() {
    const day = today();
    if (this.save.dailyMissionDate !== day) {
      this.save.dailyMissionDate = day;
      this.save.dailyMissionProgress = {};
    }
    const week = getWeeklyMissions().week;
    if (this.save.weeklyMissionWeek !== week) {
      this.save.weeklyMissionWeek = week;
      this.save.weeklyMissionProgress = {};
    }
    this.save = sanitizeSave(this.save);
    this.save.dailyMissionDate = day;
    this.save.weeklyMissionWeek = week;
  }

  persist() {
    const ok = persistSave(this.save);
    if (!ok) this.toast('Save unavailable — browser storage may be full.');
    this.updateWallet();
    return ok;
  }

  updateWallet() {
    const set = (id, txt) => {
      const el = this.$(id);
      if (el) el.textContent = txt;
    };
    set('walletCoins', number(this.save.coins));
    set('walletGems', number(this.save.gems));
    set('walletTokens', number(this.save.tokens));
    set('homeBestDistance', `${number(this.save.bestDistance)} m`);
    set('homeBestScore', number(this.save.bestScore));
    set('homeTotalDistance', `${number(this.save.totalDistance)} m`);
    set('homeTotalRuns', number(this.save.totalRuns));
  }

  vibrate(pattern = 10) {
    if (this.save.settings.vibration && typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(pattern);
    }
  }

  toast(message) {
    const el = this.$('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
  }

  setHome() {
    this.run = null;
    this.paused = false;
    this.resumeAfterModal = false;
    this.$('modalLayer')?.classList.add('hidden');
    this.$('topbar')?.classList.remove('hidden');
    this.$('homeScreen')?.classList.remove('hidden');
    this.$('gameHud')?.classList.add('hidden');
    this.$('mobileControls')?.classList.add('hidden');
    this.updateWallet();
    this.audio.applySettings(this.save.settings);
    this.scene?.resize();
  }

  showModal(content, pauseGameplay = true) {
    if (pauseGameplay && this.run && !this.run.gameOver && !this.paused) {
      this.paused = true;
      this.resumeAfterModal = true;
    }
    const mc = this.$('modalContent');
    if (mc) mc.innerHTML = content;
    this.$('modalLayer')?.classList.remove('hidden');
  }

  closeModal() {
    this.$('modalLayer')?.classList.add('hidden');
    if (this.resumeAfterModal && this.run && !this.run.gameOver) {
      this.paused = false;
    }
    this.resumeAfterModal = false;
  }

  heading(title, subtitle = '') {
    return `<div class="modal-heading"><div><h2>${title}</h2><p>${subtitle}</p></div><div class="modal-balance"><span class="balance-chip">🪙 ${number(this.save.coins)}</span><span class="balance-chip">💎 ${number(this.save.gems)}</span><span class="balance-chip">🏵️ ${number(this.save.tokens)}</span></div></div>`;
  }

  openModes() {
    const cards = MODE_DEFS.map(
      (mode) => `
      <div class="game-card ${mode.id === this.currentMode ? 'featured' : ''}">
        <div class="card-top"><span class="card-icon">${mode.icon}</span><span class="card-badge">${mode.badge}</span></div>
        <h3>${mode.name}</h3><p>${mode.desc}</p>
        <div class="card-bottom"><span class="card-price">${mode.id === 'classic' ? 'NO LIMIT' : mode.id === 'timeTrial' ? '01:30' : 'FREE PLAY'}</span><button class="small-btn" data-action="start-mode" data-mode="${mode.id}">PLAY</button></div>
      </div>`
    ).join('');
    this.showModal(
      `${this.heading('CHOOSE YOUR <span>RUN</span>', 'Every run is different. Classic mode has no final level or distance cap.')}<div class="card-grid">${cards}</div>`
    );
  }

  characterEmoji(id) {
    return ({ trailblazer: '🧭', mira: '🌺', ravi: '🏹', nyx: '🌑', tala: '🌊', leo: '☀️', zara: '🔮', atlas: '🗿' })[id] || '🧑🏽‍🚀';
  }

  openCharacters() {
    const cards = CHARACTERS.map((character) => {
      const owned = this.save.unlockedCharacters.includes(character.id);
      const selected = this.save.selectedCharacter === character.id;
      const price = character.currency === 'gems' ? `💎 ${character.price}` : `🪙 ${number(character.price)}`;
      const action = owned ? 'select-character' : 'buy-character';
      const button = selected
        ? '<button class="small-btn ghost" disabled>SELECTED</button>'
        : owned
        ? `<button class="small-btn" data-action="${action}" data-id="${character.id}">SELECT</button>`
        : `<button class="small-btn" data-action="${action}" data-id="${character.id}">UNLOCK</button>`;
      return `<div class="game-card character-card ${selected ? 'featured' : ''}">
        <div class="character-art"><span class="person">${this.characterEmoji(character.id)}</span></div>
        <div class="character-info"><div class="card-top"><span class="card-badge">${owned ? (selected ? 'ACTIVE HERO' : 'UNLOCKED') : 'LOCKED'}</span></div>
          <h3>${character.name} · ${character.title}</h3><p>${character.ability}</p>
          <div class="card-bottom"><span class="card-price">${owned ? 'OWNED' : price}</span>${button}</div>
        </div>
      </div>`;
    }).join('');
    this.showModal(
      `${this.heading('CHOOSE YOUR <span>HERO</span>', 'Eight original 3D bone-rigged adventurers. Each brings a unique passive perk.')}<div class="card-grid">${cards}</div>`
    );
  }

  openUpgrades() {
    const cards = Object.entries(UPGRADE_DEFS).map(([id, def]) => {
      const level = this.save.upgrades[id] || 1;
      const cost = getUpgradeCost(id, level);
      const maxed = cost === null;
      return `<div class="game-card ${maxed ? 'featured' : ''}">
        <div class="card-top"><span class="card-icon">${({ magnetDuration: '🧲', shieldDuration: '🛡️', speedDuration: '⚡', multiplierDuration: '✖️', megaJumpDuration: '🪽', startingBoost: '🚀', gemBonus: '💎', specialAbility: '✨' })[id]}</span><span class="card-badge">LEVEL ${level}/${def.max}</span></div>
        <h3>${def.name}</h3><p>${def.description}</p>
        <div class="progress-row"><div class="progress-track"><i style="width:${(level / def.max) * 100}%"></i></div><span class="progress-label">${level} / ${def.max}</span></div>
        <div class="card-bottom"><span class="card-price">${maxed ? 'MAX LEVEL' : `${def.currency === 'gems' ? '💎' : '🪙'} ${number(cost)}`}</span>
        <button class="small-btn" data-action="buy-upgrade" data-id="${id}" ${maxed ? 'disabled' : ''}>${maxed ? 'MAXED' : 'UPGRADE'}</button></div>
      </div>`;
    }).join('');
    this.showModal(
      `${this.heading('ABILITY <span>UPGRADES</span>', 'Improve 3D power-up duration, starting boost and your relic ability.')}<div class="card-grid">${cards}</div>`
    );
  }

  getShopItems(tab) {
    if (tab === 'powerups' || tab === 'all') {
      return Object.entries(POWERUPS).map(([id, item]) => ({
        id,
        category: 'powerups',
        name: item.name,
        icon: item.icon,
        desc: item.description,
        price: POWERUP_PRICES[id].price,
        currency: POWERUP_PRICES[id].currency,
        owned: this.save.boosters[id],
        button: 'BUY BOOSTER',
      }));
    }
    if (tab === 'chests') {
      return [
        {
          id: 'treasureChest',
          category: 'chests',
          name: 'Ancient Treasure Chest',
          icon: '🎁',
          desc: 'Open instantly for a random coin, gem, token or revive reward.',
          price: 450,
          currency: 'coins',
          owned: 0,
          button: 'OPEN CHEST',
        },
      ];
    }
    if (tab === 'skins') {
      return [
        { id: 'defaultOutfit', category: 'skins', name: 'Temple Scout Outfit', icon: '🧭', desc: 'The original adventurer look.', price: 0, currency: 'tokens', owned: true, button: 'EQUIP' },
        { id: 'fernOutfit', category: 'skins', name: 'Fern Guardian Outfit', icon: '🌿', desc: 'A moss-green explorer look for your selected hero.', price: 4, currency: 'tokens', owned: this.save.unlockedOutfits.includes('fern'), button: 'UNLOCK SKIN' },
        { id: 'sunsetOutfit', category: 'skins', name: 'Sunset Relic Outfit', icon: '🌅', desc: 'Warm sunset trim and a ceremonial sash.', price: 7, currency: 'tokens', owned: this.save.unlockedOutfits.includes('sunset'), button: 'UNLOCK SKIN' },
      ];
    }
    if (tab === 'special') {
      return [
        { id: 'reviveToken', category: 'special', name: 'Revive Token', icon: '💫', desc: 'Keep one extra chance to recover after a crash.', price: 12, currency: 'gems', owned: this.save.reviveTokens, button: 'BUY TOKEN' },
        { id: 'tokenBundle', category: 'special', name: 'Ancient Token Pair', icon: '🏵️', desc: 'Two event tokens for special rewards.', price: 10, currency: 'gems', owned: 0, button: 'BUY TOKENS' },
      ];
    }
    return [];
  }

  openShop(tab = this.shopTab) {
    this.shopTab = tab;
    const tabs = [
      ['powerups', 'POWER-UPS'],
      ['chests', 'CHESTS'],
      ['skins', 'SKINS'],
      ['special', 'SPECIAL'],
    ]
      .map(([id, label]) => `<button class="${tab === id ? 'active' : ''}" data-action="shop-tab" data-tab="${id}">${label}</button>`)
      .join('');

    const items = this.getShopItems(tab);
    const cards = items
      .map((item) => {
        const priceIcon = item.currency === 'gems' ? '💎' : item.currency === 'tokens' ? '🏵️' : '🪙';
        const ownedText =
          tab === 'powerups'
            ? `IN STOCK: ${number(item.owned)}`
            : tab === 'skins'
            ? item.owned
              ? 'OWNED'
              : 'COSMETIC'
            : tab === 'special' && item.id === 'reviveToken'
            ? `OWNED: ${item.owned}`
            : 'IN-GAME ITEM';
        const selectedOutfit =
          item.id === 'defaultOutfit'
            ? this.save.selectedOutfit === 'default'
            : item.id === 'fernOutfit'
            ? this.save.selectedOutfit === 'fern'
            : item.id === 'sunsetOutfit'
            ? this.save.selectedOutfit === 'sunset'
            : false;
        const action = item.category === 'skins' && item.owned ? 'select-outfit' : 'shop-buy';
        const buttonLabel = item.category === 'skins' && item.owned ? (selectedOutfit ? 'EQUIPPED' : 'EQUIP') : item.button;

        return `<div class="game-card">
          <div class="card-top"><span class="card-icon">${item.icon}</span><span class="card-badge">${ownedText}</span></div>
          <h3>${item.name}</h3><p>${item.desc}</p>
          <div class="card-bottom"><span class="card-price">${priceIcon} ${number(item.price)}</span>
          <button class="small-btn" data-action="${action}" data-id="${item.id}" ${selectedOutfit ? 'disabled' : ''}>${buttonLabel}</button></div>
        </div>`;
      })
      .join('');

    this.showModal(
      `${this.heading('JUNGLE <span>SHOP</span>', 'Spend earned in-game currency on 3D power-ups, outfits, and chests.')}<div class="modal-tabs">${tabs}</div><div class="card-grid">${cards}</div>`
    );
  }

  openMissions(tab = this.missionTab) {
    this.missionTab = tab;
    this.normalizeMissionDates();
    const daily = getDailyMissions();
    const weeklyInfo = getWeeklyMissions();
    const tabs = `<button class="${tab === 'daily' ? 'active' : ''}" data-action="mission-tab" data-tab="daily">DAILY · 3</button><button class="${tab === 'weekly' ? 'active' : ''}" data-action="mission-tab" data-tab="weekly">WEEKLY · 3</button>`;
    const list = tab === 'daily' ? daily : weeklyInfo.missions;
    const progressMap = tab === 'daily' ? this.save.dailyMissionProgress : this.save.weeklyMissionProgress;
    const prefix = tab === 'daily' ? this.save.dailyMissionDate : this.save.weeklyMissionWeek;

    const items = list
      .map((mission) => {
        const progress = Math.min(mission.target, progressMap[mission.id] || 0);
        const done = progress >= mission.target;
        const claimedKey = `${prefix}:${mission.id}`;
        const claimed = this.save.claimedMissionRewards.includes(claimedKey);
        const rewardText = Object.entries(mission.reward)
          .map(([key, value]) => `${key === 'coins' ? '🪙' : key === 'gems' ? '💎' : '🏵️'} ${value}`)
          .join(' ');
        return `<div class="mission-card">
          <div class="mission-icon">${({ coins: '🪙', distance: '🏃', jumps: '🪽', slides: '↘️', gems: '💎', powerUps: '⚡', singleRunCoins: '💰', singleRunDistance: '🛣️', tokens: '🏵️', runs: '🎮' })[mission.type] || '📜'}</div>
          <div class="mission-main"><h3>${mission.title}</h3><p>${mission.description}</p>
            <div class="progress-row"><div class="progress-track"><i style="width:${(progress / mission.target) * 100}%"></i></div><span class="progress-label">${number(progress)} / ${number(mission.target)}</span></div>
          </div><div class="mission-reward"><span>${rewardText}</span>${claimed ? '<small>CLAIMED ✓</small>' : done ? `<button class="small-btn" data-action="claim-mission" data-id="${mission.id}" data-period="${tab}">CLAIM</button>` : '<small>IN PROGRESS</small>'}</div>
        </div>`;
      })
      .join('');

    this.showModal(
      `${this.heading(tab === 'daily' ? 'DAILY <span>MISSIONS</span>' : 'WEEKLY <span>TRIALS</span>', tab === 'daily' ? 'Three new objectives rotate each local day.' : 'A fresh set of longer challenges begins every Monday.')}<div class="modal-tabs">${tabs}</div><div class="mission-list">${items}</div>`
    );
  }

  achievementProgress(def) {
    const map = {
      runs: this.save.totalRuns,
      coins: this.save.totalCoinsCollected,
      gems: this.save.totalGemsCollected,
      bestDistance: this.save.bestDistance,
      jumps: this.save.totalJumps,
      slides: this.save.totalSlides,
      powerUps: this.save.totalPowerUps,
    };
    return Math.min(def.target, map[def.type] || 0);
  }

  openAchievements() {
    const cards = ACHIEVEMENTS.map((item) => {
      const progress = this.achievementProgress(item);
      const unlocked = progress >= item.target;
      const claimed = Boolean(this.save.achievements[item.id]?.unlocked);
      const reward = Object.entries(item.reward)
        .map(([key, value]) => `${key === 'coins' ? '🪙' : key === 'gems' ? '💎' : '🏵️'} ${value}`)
        .join(' ');
      return `<div class="mission-card">
        <div class="mission-icon">${item.icon}</div><div class="mission-main"><h3>${item.title}</h3><p>${item.desc}</p>
        <div class="progress-row"><div class="progress-track"><i style="width:${(progress / item.target) * 100}%"></i></div><span class="progress-label">${number(progress)} / ${number(item.target)}</span></div></div>
        <div class="mission-reward"><span>${reward}</span><small>${claimed ? 'UNLOCKED ✓' : unlocked ? 'READY' : 'LOCKED'}</small></div>
      </div>`;
    }).join('');
    this.showModal(
      `${this.heading('HALL OF <span>LEGENDS</span>', 'Every achievement tracks real saved gameplay statistics.')}<div class="mission-list">${cards}</div>`
    );
  }

  openRewards() {
    const claimedToday = this.save.dailyClaimDate === today();
    const days = DAILY_REWARD_CYCLE.map((reward, index) => {
      const current = this.save.dailyStreak % 7 === index && !claimedToday;
      const already = claimedToday && (this.save.dailyStreak - 1 + 7) % 7 === index;
      return `<div class="reward-day ${current ? 'today' : ''} ${already ? 'claimed' : ''}"><span>${reward.icon}</span><b>DAY ${index + 1}</b><small>${reward.label}</small>${already ? '<small>CLAIMED ✓</small>' : current ? '<small>YOUR NEXT REWARD</small>' : ''}</div>`;
    }).join('');
    const action = claimedToday
      ? '<button class="secondary-btn" disabled>COME BACK TOMORROW</button>'
      : '<button class="primary-btn" data-action="claim-daily">CLAIM TODAY’S REWARD</button>';
    this.showModal(
      `${this.heading('DAILY <span>TREASURE TRAIL</span>', `Login streak: ${this.save.dailyStreak} day${this.save.dailyStreak === 1 ? '' : 's'}.`)}<div class="rewards-calendar">${days}</div><div class="modal-actions">${action}</div>`
    );
  }

  settingSwitch(id, title, subtitle, value) {
    return `<div class="setting-row"><div><b>${title}</b><small>${subtitle}</small></div><button class="switch ${value ? 'on' : ''}" data-action="toggle-setting" data-setting="${id}" aria-label="Toggle ${title}"><i></i></button></div>`;
  }

  openSettings() {
    const inRun = Boolean(this.run && !this.run.gameOver && !this.paused);
    if (inRun) {
      this.paused = true;
      this.resumeAfterModal = true;
    }
    const s = this.save.settings;
    this.showModal(
      `${this.heading('GAME <span>SETTINGS</span>', 'Tune continuous jungle music, sound effects and 3D quality.')}
      <div class="settings-list">
        ${this.settingSwitch('music', 'Continuous Jungle Music', 'Tribal drums, marimba & forest ambience.', s.music)}
        <div class="setting-row"><div><b>Music Volume</b><small>Background jungle music level</small></div><input type="range" min="0" max="1" step="0.05" value="${s.musicVolume}" data-setting="musicVolume"></div>
        ${this.settingSwitch('sound', 'Sound Effects', '360° flip laugh, bear roar, crying on crash, coins.', s.sound)}
        <div class="setting-row"><div><b>Sound Volume</b><small>Gameplay effect volume</small></div><input type="range" min="0" max="1" step="0.05" value="${s.soundVolume}" data-setting="soundVolume"></div>
        <div class="setting-row"><div><b>Graphics Quality</b><small>Adjust 3D shadows & resolution</small></div><select data-setting="quality"><option value="low" ${s.quality === 'low' ? 'selected' : ''}>Low</option><option value="medium" ${s.quality === 'medium' ? 'selected' : ''}>Medium</option><option value="high" ${s.quality === 'high' ? 'selected' : ''}>High</option></select></div>
        <div class="setting-row"><div><b>Camera Sensitivity</b><small>Swipe / lane response factor</small></div><input type="range" min="0.5" max="2" step="0.1" value="${s.sensitivity}" data-setting="sensitivity"></div>
        ${this.settingSwitch('vibration', 'Vibration', 'Short haptic feedback where supported.', s.vibration)}
        ${this.settingSwitch('performanceMode', 'Performance Mode', 'Lock 60 FPS on budget devices.', s.performanceMode)}
        <div class="setting-row"><div><b>Reset Game Data</b><small>Delete local progress from this browser only.</small></div><button class="small-btn danger-btn" data-action="confirm-reset">RESET</button></div>
      </div>`,
      false
    );
  }

  openResetConfirm() {
    this.showModal(
      `${this.heading('RESET <span>ALL DATA?</span>', 'This permanently deletes coins, gems, characters, upgrades and records.')}
      <div class="modal-actions"><button class="secondary-btn" data-action="close-modal">CANCEL</button><button class="primary-btn danger-btn" data-action="reset-data">DELETE LOCAL SAVE</button></div>`,
      false
    );
  }

  openHowTo() {
    this.showModal(
      `${this.heading('HOW TO <span>PLAY</span>', 'Outrun the giant bear, dodge charging jungle animals, and conquer changing roads.')}
      <div class="howto-grid">
        <div class="howto-item"><span class="howto-key">← / A</span><div><b>Move Left</b><small>Switch to the left lane.</small></div></div>
        <div class="howto-item"><span class="howto-key">→ / D</span><div><b>Move Right</b><small>Switch to the right lane.</small></div></div>
        <div class="howto-item"><span class="howto-key">↑ / W</span><div><b>360° Flip Jump</b><small>Leap over traps & charging animals.</small></div></div>
        <div class="howto-item"><span class="howto-key">↓ / S</span><div><b>Slide</b><small>Duck under branches and blades.</small></div></div>
        <div class="howto-item"><span class="howto-key">Ⅱ</span><div><b>Pause</b><small>Pause or restart your run.</small></div></div>
        <div class="howto-item"><span class="howto-key">✦ ✦</span><div><b>Double Tap</b><small>Activate a charged Relic Dash.</small></div></div>
      </div>`
    );
  }

  openPause() {
    this.paused = true;
    this.resumeAfterModal = true;
    this.showModal(
      `${this.heading('RUN <span>PAUSED</span>', 'The giant bear is right behind you!')}
      <div class="pause-options">
        <button class="primary-btn" data-action="resume">▶ RESUME RUN</button>
        <button class="secondary-btn" data-action="restart">↻ RESTART RUN</button>
        <button class="secondary-btn" data-action="settings">⚙ SETTINGS</button>
        <button class="secondary-btn" data-action="home">⌂ MAIN MENU</button>
      </div>`,
      false
    );
  }

  openGameOver(reason = 'The giant bear caught up with you!') {
    if (!this.run) return;
    const score = scoreRun({
      distance: this.run.distance,
      coins: this.run.coins,
      gems: this.run.gems,
      tokens: this.run.tokens,
      multiplier: this.run.scoreMultiplier || 1,
      bonus: this.run.bonusScore || 0,
    });
    const canTry = !this.run.noRevive && canRevive(this.run, 1);
    const tokenAvailable = this.save.reviveTokens > 0 || this.run.resurrectionBooster;
    const gemAvailable = this.save.gems >= 20;
    const reviveButtons = canTry
      ? `<div class="modal-actions">${tokenAvailable ? '<button class="primary-btn" data-action="revive-token">💫 USE REVIVE TOKEN</button>' : ''}${gemAvailable ? '<button class="secondary-btn" data-action="revive-gems">💎 REVIVE · 20 GEMS</button>' : ''}</div>`
      : '<div class="empty-note">No revives remaining in this run.</div>';

    this.showModal(
      `${this.heading('RUN <span>OVER</span>', escapeHTML(reason))}
      <div class="result-banner"><div class="result-emoji">🐻</div><h2>${number(score)}</h2><p>FINAL SCORE</p></div>
      <div class="result-stats">
        <div class="result-stat"><small>DISTANCE</small><b>${number(this.run.distance)} m</b></div>
        <div class="result-stat"><small>COINS</small><b>🪙 ${number(this.run.coins)}</b></div>
        <div class="result-stat"><small>GEMS</small><b>💎 ${number(this.run.gems)}</b></div>
        <div class="result-stat"><small>BEST DISTANCE</small><b>${number(this.save.bestDistance)} m</b></div>
        <div class="result-stat"><small>BEST SCORE</small><b>${number(this.save.bestScore)}</b></div>
        <div class="result-stat"><small>RUNS</small><b>${number(this.save.totalRuns)}</b></div>
      </div>
      <p class="result-best">${this.run.newDistanceRecord ? '✦ NEW DISTANCE RECORD ✦' : this.run.newScoreRecord ? '✦ NEW SCORE RECORD ✦' : 'MISSION PROGRESS SAVED'}</p>
      ${reviveButtons}
      <div class="modal-actions"><button class="primary-btn" data-action="restart">↻ PLAY AGAIN</button><button class="secondary-btn" data-action="home">⌂ MAIN MENU</button></div>`,
      false
    );
  }

  renderHud() {
    if (!this.run) return;
    const score = scoreRun({
      distance: this.run.distance,
      coins: this.run.coins,
      gems: this.run.gems,
      tokens: this.run.tokens,
      multiplier: this.run.scoreMultiplier || 1,
      bonus: this.run.bonusScore || 0,
    });
    this.run.score = score;

    const set = (id, txt) => {
      const el = this.$(id);
      if (el) el.textContent = txt;
    };
    set('hudScore', number(score));
    set('hudDistance', number(this.run.distance));
    set('runCoins', number(this.run.coins));
    set('runGems', number(this.run.gems));

    const charge = Math.round(this.run.specialCharge || 0);
    set('specialPercent', `${charge}%`);
    const meter = this.$('specialMeter');
    if (meter) meter.style.width = `${charge}%`;

    const specialBtn = document.querySelector('[data-control="special"]');
    if (specialBtn) {
      specialBtn.classList.toggle('ready-glow', charge >= 100);
    }

    const active = Object.entries(this.run.activePowerUps || {}).filter(
      ([id, until]) => until > Date.now() && POWERUPS[id]
    );
    const ap = this.$('activePowers');
    if (ap) {
      ap.innerHTML = active
        .map(([id, until]) => `<span class="power-chip" title="${POWERUPS[id].name}: ${Math.ceil((until - Date.now()) / 1000)}s">${POWERUPS[id].icon}</span>`)
        .join('');
    }

    const objective = this.run.objective;
    const objEl = this.$('modeObjective');
    if (objEl) {
      objEl.textContent = objective
        ? `${objective.label} · ${objective.done ? 'COMPLETE ✓' : `${number(objective.progress || 0)} / ${number(objective.target)}`}`
        : this.currentMode === 'timeTrial'
        ? `TIME ${Math.max(0, 90 - Math.floor(this.run.elapsed))}s`
        : MODE_DEFS.find((m) => m.id === this.currentMode)?.name || 'ENDLESS';
    }

    this.$('monsterWarning')?.classList.toggle(
      'show',
      Boolean(this.run.distance > 450 && Math.floor(this.run.distance / 450) % 2 === 1)
    );
  }

  awardReward(reward) {
    for (const [key, amount] of Object.entries(reward || {})) {
      if (key === 'coins' || key === 'gems' || key === 'tokens') this.save[key] += amount;
    }
  }

  updateMissionCounters() {
    if (!this.run) return;
    for (const mission of getDailyMissions()) {
      let delta = 0;
      if (mission.type === 'coins') delta = this.run.coins;
      else if (mission.type === 'distance') delta = this.run.distance;
      else if (mission.type === 'jumps') delta = this.run.jumps;
      else if (mission.type === 'slides') delta = this.run.slides;
      else if (mission.type === 'gems') delta = this.run.gems;
      else if (mission.type === 'powerUps') delta = this.run.powerUps;
      else if (mission.type === 'singleRunCoins') delta = this.run.coins;
      else if (mission.type === 'singleRunDistance') delta = this.run.distance;
      else if (mission.type === 'tokens') delta = this.run.tokens;

      const current = this.save.dailyMissionProgress[mission.id] || 0;
      if (mission.type === 'singleRunCoins' || mission.type === 'singleRunDistance') {
        this.save.dailyMissionProgress[mission.id] = Math.max(current, delta);
      } else {
        this.save.dailyMissionProgress[mission.id] = updateMissionProgress(
          { progress: current, target: mission.target },
          delta
        ).progress;
      }
    }

    const weekly = getWeeklyMissions();
    for (const mission of weekly.missions) {
      const delta =
        mission.type === 'distance'
          ? this.run.distance
          : mission.type === 'coins'
          ? this.run.coins
          : mission.type === 'runs'
          ? 1
          : 0;
      const current = this.save.weeklyMissionProgress[mission.id] || 0;
      this.save.weeklyMissionProgress[mission.id] = updateMissionProgress(
        { progress: current, target: mission.target },
        delta
      ).progress;
    }
  }

  checkAchievements() {
    for (const item of ACHIEVEMENTS) {
      const progress = this.achievementProgress(item);
      const wasUnlocked = this.save.achievements[item.id]?.unlocked === true;
      const unlocked = progress >= item.target;
      this.save.achievements[item.id] = { progress, unlocked: wasUnlocked || unlocked };
      if (unlocked && !wasUnlocked) {
        this.awardReward(item.reward);
        this.toast(`Achievement unlocked: ${item.title}`);
        this.audio.play('success');
      }
    }
  }

  finalizeRun(reason) {
    if (!this.run || this.run.resultSaved) return;
    this.run.resultSaved = true;
    const score = scoreRun({
      distance: this.run.distance,
      coins: this.run.coins,
      gems: this.run.gems,
      tokens: this.run.tokens,
      multiplier: this.run.scoreMultiplier || 1,
      bonus: this.run.bonusScore || 0,
    });
    this.run.score = score;
    this.save.totalRuns += 1;
    this.save.totalDistance += Math.floor(this.run.distance);
    this.run.newDistanceRecord = Math.floor(this.run.distance) > this.save.bestDistance;
    this.run.newScoreRecord = score > this.save.bestScore;
    this.save.bestDistance = Math.max(this.save.bestDistance, Math.floor(this.run.distance));
    this.save.bestScore = Math.max(this.save.bestScore, score);
    this.save.totalJumps += this.run.jumps;
    this.save.totalSlides += this.run.slides;
    this.save.totalPowerUps += this.run.powerUps;

    this.updateMissionCounters();
    this.checkAchievements();

    if (this.run.objective && this.run.objective.progress >= this.run.objective.target && !this.run.objective.rewarded) {
      this.run.objective.done = true;
      this.run.objective.rewarded = true;
      this.awardReward(this.run.objective.reward || { coins: 250 });
      this.toast('Challenge objective completed!');
    }

    this.run.gameOver = true;
    this.run.gameOverReason = reason;
    this.persist();
  }

  finishRun(reason) {
    if (!this.run || this.run.gameOver) return;
    this.finalizeRun(reason);
    this.run.gameOver = true;
    this.run.gameOverReason = reason;
    this.paused = true;
    this.openGameOver(reason);
  }

  updateObjective() {
    if (!this.run?.objective || this.run.objective.done) return;
    const progress = getRunObjectiveProgress(this.run, this.run.objective.type);
    if (progress !== null) this.run.objective.progress = progress;
    if (this.run.objective.progress >= this.run.objective.target && !this.run.objective.done) {
      this.run.objective.done = true;
      if (!this.run.objective.rewarded) {
        this.run.objective.rewarded = true;
        this.awardReward(this.run.objective.reward || { coins: 300 });
        this.persist();
        this.audio.play('success');
        this.toast('Objective complete! Bonus reward earned.');
      }
    }
  }

  handleCollect = (type, powerId) => {
    if (!this.run || this.run.gameOver) return;
    const multiplier = isPowerUpActive(this.run, 'multiplier');
    let result;
    if (type === 'coin' || type === 'gem' || type === 'token') {
      result = applyCollection(this.save, this.run, type, 1, { coinMultiplier: multiplier });
      this.audio.play(type);
      if (type === 'coin' && this.save.selectedCharacter === 'ravi' && !multiplier && this.run.coins % 5 === 0) {
        this.save.coins += 1;
      }
      if (type === 'gem') this.toast('Magic gem collected!');
      if (type === 'token') this.toast('Ancient token collected!');
    } else if (type === 'chest') {
      this.save.totalChestsOpened += 1;
      result = randomChestReward(this.save);
      this.audio.play('chest');
      this.toast(`Treasure found: +${result.amount} ${result.type}!`);
    } else if (type === 'power') {
      const picked = powerId || 'magnet';
      const activated = activatePowerUp(this.run, picked, Date.now(), this.save.upgrades);
      if (activated && picked === 'magnet' && this.save.selectedCharacter === 'tala') {
        this.run.activePowerUps.magnet += activated.duration * 100;
      }
      if (activated && picked === 'shield' && this.save.selectedCharacter === 'nyx') {
        this.run.activePowerUps.shield += activated.duration * 150;
      }
      this.run.powerUps += 1;
      this.audio.play('power');
      this.toast(`${POWERUPS[picked]?.name || 'Power-up'} activated!`);
    }
    if (['coin', 'gem', 'token', 'chest', 'power'].includes(type)) this.persist();
    this.vibrate(type === 'gem' || type === 'chest' ? 18 : 8);
    this.renderHud();
  };

  onCollision = (obstacleId) => {
    if (!this.run || this.run.gameOver) return;
    const now = Date.now();
    if (isPowerUpActive(this.run, 'invincible', now)) {
      this.run.obstaclesAvoided += 1;
      return;
    }
    if (isPowerUpActive(this.run, 'shield', now)) {
      delete this.run.activePowerUps.shield;
      this.run.shieldHits += 1;
      this.scene?.setDanger(0);
      this.audio.play('power');
      this.toast('Shield absorbed the hit!');
      return;
    }
    if (this.run.atlasShield) {
      this.run.atlasShield = false;
      this.scene?.setDanger(0);
      this.audio.play('power');
      this.toast('Atlas ability blocked the collision!');
      return;
    }

    this.audio.play('crash');
    this.vibrate([35, 25, 45]);

    if (!this.run.crashPending) {
      this.run.crashPending = true;
      const cleanName = obstacleId
        .replace(/^charging_/, 'charging ')
        .replace(/([A-Z])/g, ' $1')
        .toLowerCase();
      const reason = `You collided with a ${cleanName} and the bear caught you!`;
      this.scene?.startFall();
      clearTimeout(this.crashTimer);
      this.crashTimer = setTimeout(() => {
        if (this.run && this.run.crashPending && !this.run.gameOver) {
          this.run.crashPending = false;
          this.finishRun(reason);
        }
      }, 520);
    }
  };

  handleSpecial = () => {
    if (!this.run || this.run.gameOver) return;
    if ((this.run.specialCharge || 0) < 100) {
      this.toast('Relic Dash is still charging.');
      return;
    }
    this.run.specialCharge = 0;
    activatePowerUp(this.run, 'invincible', Date.now(), this.save.upgrades);
    this.run.activePowerUps.score = Date.now() + 3500;
    this.audio.play('power');
    this.toast('RELIC DASH! Invincible for a moment.');
    this.renderHud();
  };

  activateStartingBoosters() {
    const head = this.save.boosters.headStart || 0;
    if (head > 0) {
      this.save.boosters.headStart -= 1;
      this.run.distance += 120 + (this.save.upgrades.startingBoost - 1) * 80;
      this.toast('Head Start activated!');
    }
    if ((this.save.boosters.resurrection || 0) > 0) {
      this.save.boosters.resurrection -= 1;
      this.run.resurrectionBooster = true;
    }
    for (const id of ['magnet', 'shield', 'multiplier', 'megaJump', 'speed', 'score']) {
      if ((this.save.boosters[id] || 0) > 0) {
        this.save.boosters[id] -= 1;
        activatePowerUp(this.run, id, Date.now(), this.save.upgrades);
        this.toast(`${POWERUPS[id].name} booster equipped!`);
        break;
      }
    }
  }

  startRun(mode = 'classic') {
    if (!this.sceneReady || !this.scene) {
      this.toast('3D scene is still loading, please wait a moment.');
      return;
    }
    this.currentMode = mode;
    this.audio.start();
    this.audio.play('success');
    this.run = createRun(mode);
    this.run.specialCharge = 0;
    this.run.scoreMultiplier = this.save.selectedCharacter === 'leo' ? 1.1 : 1;
    this.run.atlasShield = this.save.selectedCharacter === 'atlas';
    if (this.save.selectedCharacter === 'zara') {
      this.run.gems += 1;
      this.save.gems += 1;
    }
    this.run.objective = null;
    if (mode === 'challenge') {
      this.run.objective = { type: 'distance', target: 1200, progress: 0, label: 'REACH 1,200 M', reward: { coins: 350, gems: 2 } };
    }
    if (mode === 'timeTrial') this.run.noRevive = true;
    if (mode === 'daily') {
      const mission = getDailyMissions()[0];
      this.run.objective = { type: mission.type, target: mission.target, progress: 0, label: `DAILY: ${mission.title.toUpperCase()}`, reward: { tokens: 2, coins: 200 } };
    }
    if (mode === 'event') {
      this.run.objective = { type: 'distance', target: 1800, progress: 0, label: 'EVENT TRAIL: REACH 1,800 M', reward: { tokens: 4, gems: 2 } };
    }

    this.activateStartingBoosters();
    this.scene?.setMode(mode);
    this.scene?.resetRun();
    if (this.scene && this.run) this.scene.update(0, this.run, 'idle');

    // Hide home topbar so it NEVER overlaps the in-game HUD
    this.$('topbar')?.classList.add('hidden');
    this.$('homeScreen')?.classList.add('hidden');
    this.$('modalLayer')?.classList.add('hidden');
    this.$('gameHud')?.classList.remove('hidden');
    this.$('mobileControls')?.classList.remove('hidden');
    this.paused = false;
    this.resumeAfterModal = false;
    this.$('monsterWarning')?.classList.remove('show');
    this.renderHud();
    this.updateWallet();
    this.persist();
  }

  revive(use) {
    if (!this.run || !this.run.gameOver || !canRevive(this.run, 1)) return;
    if (use === 'token') {
      if (this.run.resurrectionBooster) this.run.resurrectionBooster = false;
      else if (this.save.reviveTokens > 0) this.save.reviveTokens -= 1;
      else return this.toast('No revive tokens available.');
    } else if (use === 'gems') {
      if (this.save.gems < 20) return this.toast('You need 20 gems to revive.');
      this.save.gems -= 20;
    }
    this.run.revives += 1;
    this.run.gameOver = false;
    this.run.gameOverReason = '';
    this.run.activePowerUps.invincible = Date.now() + 5000;
    this.run.activePowerUps.shield = Date.now() + 3500;
    this.scene?.setDanger(0);
    this.scene?.stopFall();
    this.paused = false;
    this.$('topbar')?.classList.add('hidden');
    this.$('modalLayer')?.classList.add('hidden');
    this.$('gameHud')?.classList.remove('hidden');
    this.$('mobileControls')?.classList.remove('hidden');
    this.audio.play('revive');
    this.toast('Revived! Protection activated.');
    this.persist();
    this.renderHud();
  }

  buyBooster(id) {
    const item = POWERUP_PRICES[id];
    if (!item) return;
    if (this.save[item.currency] < item.price) return this.toast(`Not enough ${item.currency}.`);
    this.save[item.currency] -= item.price;
    this.save.boosters[id] = (this.save.boosters[id] || 0) + 1;
    this.audio.play('success');
    this.persist();
    this.openShop(this.shopTab);
    this.toast(`${POWERUPS[id].name} added to inventory.`);
  }

  buyShopItem(id) {
    if (id in POWERUP_PRICES) return this.buyBooster(id);
    if (id === 'treasureChest') {
      if (this.save.coins < 450) return this.toast('Not enough coins.');
      this.save.coins -= 450;
      const reward = randomChestReward(this.save);
      this.persist();
      this.openShop(this.shopTab);
      this.audio.play('chest');
      this.toast(`Chest opened: +${reward.amount} ${reward.type}!`);
      return;
    }
    if (id === 'reviveToken') {
      if (this.save.gems < 12) return this.toast('Not enough gems.');
      this.save.gems -= 12;
      this.save.reviveTokens += 1;
      this.persist();
      this.openShop(this.shopTab);
      this.toast('Revive token purchased.');
      return;
    }
    if (id === 'tokenBundle') {
      if (this.save.gems < 10) return this.toast('Not enough gems.');
      this.save.gems -= 10;
      this.save.tokens += 2;
      this.persist();
      this.openShop(this.shopTab);
      this.toast('Two ancient tokens added.');
      return;
    }
    if (id === 'fernOutfit' || id === 'sunsetOutfit') {
      const outfit = id === 'fernOutfit' ? 'fern' : 'sunset';
      const cost = id === 'fernOutfit' ? 4 : 7;
      if (this.save.unlockedOutfits.includes(outfit)) return this.toast('Already owned.');
      if (this.save.tokens < cost) return this.toast('Not enough ancient tokens.');
      this.save.tokens -= cost;
      this.save.unlockedOutfits.push(outfit);
      this.save.selectedOutfit = outfit;
      this.save.purchasedItems.push(id);
      this.scene?.setOutfit(outfit);
      this.persist();
      this.openShop(this.shopTab);
      this.toast('Outfit unlocked!');
    }
  }

  claimMission(id, period) {
    this.normalizeMissionDates();
    const isDaily = period === 'daily';
    const list = isDaily ? getDailyMissions() : getWeeklyMissions().missions;
    const mission = list.find((item) => item.id === id);
    if (!mission) return;
    const prefix = isDaily ? this.save.dailyMissionDate : this.save.weeklyMissionWeek;
    const key = `${prefix}:${mission.id}`;
    const map = isDaily ? this.save.dailyMissionProgress : this.save.weeklyMissionProgress;
    if ((map[mission.id] || 0) < mission.target) return this.toast('Mission not complete yet.');
    if (this.save.claimedMissionRewards.includes(key)) return this.toast('Already claimed.');
    this.awardReward(mission.reward);
    this.save.claimedMissionRewards.push(key);
    this.audio.play('success');
    this.persist();
    this.openMissions(period);
    this.toast('Mission reward claimed!');
  }

  handleAction(action, element) {
    switch (action) {
      case 'home':
        this.setHome();
        break;
      case 'play':
        this.startRun(this.currentMode);
        break;
      case 'modes':
        this.openModes();
        break;
      case 'characters':
        this.openCharacters();
        break;
      case 'shop':
        this.openShop();
        break;
      case 'upgrades':
        this.openUpgrades();
        break;
      case 'missions':
        this.openMissions();
        break;
      case 'achievements':
        this.openAchievements();
        break;
      case 'rewards':
        this.openRewards();
        break;
      case 'settings':
        if (this.run?.gameOver) this.openGameOver(this.run.gameOverReason || 'Run complete.');
        else this.openSettings();
        break;
      case 'howto':
        this.openHowTo();
        break;
      case 'close-modal':
        if (this.run?.gameOver) this.setHome();
        else this.closeModal();
        break;
      case 'start-mode':
        this.startRun(element.dataset.mode);
        break;
      case 'select-character':
        if (selectCharacter(this.save, element.dataset.id)) {
          this.scene?.setCharacter(this.save.selectedCharacter);
          this.scene?.setOutfit(this.save.selectedOutfit);
          this.persist();
          this.openCharacters();
          this.toast(`${CHARACTERS.find((c) => c.id === this.save.selectedCharacter).name} selected.`);
        }
        break;
      case 'buy-character': {
        const result = buyCharacter(this.save, element.dataset.id);
        if (!result.ok) this.toast(result.reason === 'funds' ? 'Not enough currency.' : 'Character unavailable.');
        else {
          this.persist();
          this.audio.play('success');
          this.openCharacters();
          this.toast(`${result.character.name} unlocked!`);
        }
        break;
      }
      case 'buy-upgrade': {
        const result = buyUpgrade(this.save, element.dataset.id);
        if (!result.ok) this.toast(result.reason === 'funds' ? 'Not enough currency.' : 'Maximum level reached.');
        else {
          this.persist();
          this.audio.play('success');
          this.openUpgrades();
          this.toast('Upgrade level increased!');
        }
        break;
      }
      case 'shop-tab':
        this.openShop(element.dataset.tab);
        break;
      case 'shop-buy':
        this.buyShopItem(element.dataset.id);
        break;
      case 'select-outfit': {
        const outfit =
          element.dataset.id === 'defaultOutfit' ? 'default' : element.dataset.id === 'fernOutfit' ? 'fern' : 'sunset';
        if (this.save.unlockedOutfits.includes(outfit)) {
          this.save.selectedOutfit = outfit;
          this.scene?.setOutfit(outfit);
          this.persist();
          this.openShop('skins');
          this.toast('Outfit equipped.');
        }
        break;
      }
      case 'mission-tab':
        this.openMissions(element.dataset.tab);
        break;
      case 'claim-mission':
        this.claimMission(element.dataset.id, element.dataset.period);
        break;
      case 'claim-daily': {
        const result = claimDailyReward(this.save, today());
        if (!result.ok) this.toast('Today’s reward already claimed.');
        else {
          this.persist();
          this.audio.play('chest');
          this.openRewards();
          this.toast(`${result.reward.label} claimed!`);
        }
        break;
      }
      case 'toggle-setting': {
        const key = element.dataset.setting;
        this.save.settings[key] = !this.save.settings[key];
        this.audio.applySettings(this.save.settings);
        this.persist();
        this.openSettings();
        break;
      }
      case 'confirm-reset':
        this.openResetConfirm();
        break;
      case 'reset-data': {
        try {
          window.localStorage.removeItem(SAVE_KEY);
        } catch {}
        this.save = sanitizeSave(DEFAULT_SAVE);
        this.normalizeMissionDates();
        this.persist();
        this.scene?.setCharacter(this.save.selectedCharacter);
        this.scene?.setOutfit(this.save.selectedOutfit);
        this.openSettings();
        this.toast('Local game data reset.');
        break;
      }
      case 'resume':
        this.closeModal();
        this.paused = false;
        break;
      case 'pause':
        this.openPause();
        break;
      case 'restart':
        this.startRun(this.currentMode);
        break;
      case 'revive-token':
        this.revive('token');
        break;
      case 'revive-gems':
        this.revive('gems');
        break;
      default:
        break;
    }
  }

  handleControl(control) {
    if (!this.run || this.run.gameOver || this.paused) return;
    if (control === 'left') this.scene?.moveLane(-1);
    if (control === 'right') this.scene?.moveLane(1);
    if (control === 'jump') this.scene?.jump();
    if (control === 'slide') this.scene?.slide();
    if (control === 'special') this.handleSpecial();
  }

  onDocClick = (event) => {
    const target = event.target.closest('[data-action]');
    if (target) {
      this.audio.start();
      this.audio.play('tap');
      this.handleAction(target.dataset.action, target);
      return;
    }
    const ctrl = event.target.closest('[data-control]');
    if (ctrl) {
      this.audio.start();
      this.handleControl(ctrl.dataset.control);
    }
  };

  onDocChange = (event) => {
    const target = event.target;
    if (!target.matches('[data-setting]')) return;
    const key = target.dataset.setting;
    if (key === 'quality' || key === 'language') this.save.settings[key] = target.value;
    else this.save.settings[key] = Number(target.value);
    this.audio.applySettings(this.save.settings);
    this.persist();
  };

  onKeyDown = (event) => {
    const key = event.key.toLowerCase();
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'escape'].includes(key)) {
      event.preventDefault();
    }
    if (key === 'escape') {
      if (!this.$('modalLayer')?.classList.contains('hidden')) {
        if (this.run?.gameOver) this.setHome();
        else this.closeModal();
      } else if (this.run && !this.run.gameOver && !this.paused) {
        this.openPause();
      }
      return;
    }
    if (!this.run || this.paused || this.run.gameOver) return;
    this.audio.start();
    if (key === 'arrowleft' || key === 'a') this.handleControl('left');
    else if (key === 'arrowright' || key === 'd') this.handleControl('right');
    else if (key === 'arrowup' || key === 'w' || key === ' ') this.handleControl('jump');
    else if (key === 'arrowdown' || key === 's') this.handleControl('slide');
  };

  onFullscreen = async () => {
    try {
      const shell = this.$('gameShell') || document.documentElement;
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        if (shell.requestFullscreen) await shell.requestFullscreen();
        else if (shell.webkitRequestFullscreen) shell.webkitRequestFullscreen();
      } else {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    } catch {
      this.toast('Fullscreen is not available in this browser.');
    } finally {
      this.scene?.resize();
      setTimeout(() => this.scene?.resize(), 160);
      setTimeout(() => this.scene?.resize(), 400);
    }
  };

  onPointerDown = (event) => {
    if (!this.run || this.paused || this.run.gameOver) return;
    this.audio.start();
    this.pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId, time: performance.now() };
  };

  onPointerUp = (event) => {
    if (!this.pointerStart || this.pointerStart.id !== event.pointerId) return;
    const dx = event.clientX - this.pointerStart.x;
    const dy = event.clientY - this.pointerStart.y;
    const distance = Math.hypot(dx, dy);
    const elapsed = performance.now() - this.pointerStart.time;
    this.pointerStart = null;
    const sensitivity = this.save.settings.sensitivity || 1;

    if (distance > 22 / sensitivity) {
      if (Math.abs(dx) > Math.abs(dy)) this.handleControl(dx > 0 ? 'right' : 'left');
      else this.handleControl(dy > 0 ? 'slide' : 'jump');
    } else {
      const now = performance.now();
      if (now - this.lastTapAt < 330 && elapsed < 240) {
        this.handleSpecial();
        this.lastTapAt = 0;
      } else {
        this.lastTapAt = now;
      }
    }
  };

  onPointerCancel = () => {
    this.pointerStart = null;
  };

  onVisibilityChange = () => {
    if (document.hidden && this.run && !this.run.gameOver && !this.paused) {
      this.openPause();
    }
  };

  onPageHide = () => this.persist();
  onPauseClick = () => this.openPause();

  bindInput() {
    document.addEventListener('click', this.onDocClick);
    document.addEventListener('change', this.onDocChange);
    document.addEventListener('keydown', this.onKeyDown, { passive: false });
    this.$('fullscreenBtn')?.addEventListener('click', this.onFullscreen);
    this.$('pauseBtn')?.addEventListener('click', this.onPauseClick);

    const world = this.$('world');
    if (world) {
      world.addEventListener('pointerdown', this.onPointerDown, { passive: true });
      world.addEventListener('pointerup', this.onPointerUp, { passive: true });
      world.addEventListener('pointercancel', this.onPointerCancel, { passive: true });
    }
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.onPageHide);
  }

  updateFrame = (time) => {
    if (this.destroyed) return;
    this.animationId = requestAnimationFrame(this.updateFrame);
    const dt = this.lastFrame ? Math.min(0.05, (time - this.lastFrame) / 1000) : 0;
    this.lastFrame = time;

    if (this.run && !this.paused && !this.run.gameOver) {
      if (this.run.crashPending) {
        this.scene?.update(dt, this.run, 'falling');
        return;
      }
      this.run.elapsed += dt;
      const base = getRunSpeed(this.run.distance);
      const speedBoost = isPowerUpActive(this.run, 'speed') ? 1.28 : 1;
      this.run.currentSpeed = base * speedBoost;
      this.run.distance += this.run.currentSpeed * dt;
      this.run.specialCharge = Math.min(100, (this.run.specialCharge || 0) + dt * 4.5);
      this.run.scoreMultiplier =
        (this.save.selectedCharacter === 'leo' ? 1.1 : 1) * (isPowerUpActive(this.run, 'score') ? 1.5 : 1);

      this.updateObjective();
      if (this.currentMode === 'timeTrial' && this.run.elapsed >= 90) {
        this.run.gameOver = true;
        this.run.resultSaved = false;
        this.finalizeRun('Time trial complete!');
        this.openGameOver('Time trial complete! Your 90-second run has ended.');
        this.paused = true;
      }
      if (this.scene) this.scene.update(dt, this.run, this.run.gameOver ? 'idle' : 'running');
      if (Math.floor(this.run.elapsed * 5) !== Math.floor((this.run.elapsed - dt) * 5)) {
        this.renderHud();
      }
    } else if (this.scene && this.sceneReady) {
      this.scene.update(dt, { distance: 0, currentSpeed: 18, activePowerUps: {} }, 'idle');
    }
  };

  async initScene() {
    const worldEl = this.$('world');
    const statusEl = this.$('loadingStatus');
    if (!worldEl) return;

    try {
      this.scene = new JungleScene(worldEl, this.save, {
        onCollect: this.handleCollect,
        onCollision: this.onCollision,
        onAvoid: () => {
          if (this.run) this.run.obstaclesAvoided += 1;
        },
        onAction: (action) => {
          if (!this.run) return;
          if (action === 'jump') this.run.jumps += 1;
          if (action === 'slide') this.run.slides += 1;
          this.audio.play(action);
        },
        onSpecial: this.handleSpecial,
        onBearRoar: () => {
          this.audio.play('bearRoar');
        },
        onAnimal: () => {
          if (this.animalSoundCooldown <= 0) {
            this.animalSoundCooldown = 2;
            this.audio.play('animal');
            setTimeout(() => {
              this.animalSoundCooldown = 0;
            }, 1800);
          }
        },
        onEnvironment: ({ timeLabel, roadLabel }) => {
          const tEl = this.$('timeBadge');
          const rEl = this.$('roadBadge');
          if (tEl) tEl.textContent = timeLabel;
          if (rEl) rEl.textContent = roadLabel;
        },
      });

      await this.scene.initAssets((pct) => {
        if (statusEl) statusEl.textContent = `Loading 3D GLB jungle models… ${pct}%`;
      });

      this.sceneReady = true;
      this.scene.resize();
      this.scene.update(0, { distance: 0, currentSpeed: 18, activePowerUps: {} }, 'idle');
      if (statusEl) statusEl.textContent = 'The jungle is ready.';
    } catch (error) {
      console.error('Jungle Rush 3D initialization failed:', error);
      if (statusEl) statusEl.textContent = '3D graphics could not start. Enable WebGL in browser.';
      this.toast('3D graphics unavailable. Enable WebGL or try another browser.');
    }

    setTimeout(() => this.$('loadingScreen')?.classList.add('done'), 550);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.animationId);
    clearTimeout(this.toastTimer);
    clearTimeout(this.crashTimer);

    document.removeEventListener('click', this.onDocClick);
    document.removeEventListener('change', this.onDocChange);
    document.removeEventListener('keydown', this.onKeyDown);
    this.$('fullscreenBtn')?.removeEventListener('click', this.onFullscreen);
    this.$('pauseBtn')?.removeEventListener('click', this.onPauseClick);

    const world = this.$('world');
    if (world) {
      world.removeEventListener('pointerdown', this.onPointerDown);
      world.removeEventListener('pointerup', this.onPointerUp);
      world.removeEventListener('pointercancel', this.onPointerCancel);
    }
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pagehide', this.onPageHide);

    this.scene?.dispose();
    this.audio?.dispose();
  }
}
