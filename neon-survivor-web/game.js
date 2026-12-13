/* ============================================================================
   NEON SURVIVOR  v2.0
   俯视角霓虹竞技场射击 —— 单文件零依赖，双击 index.html 即玩

   操作：WASD 移动 / 鼠标瞄准 / 左键或空格开火 / SHIFT 冲刺
         ESC 或 P 暂停 / R 重开 / M 静音 / [ ] 音量 / F 全屏
   ========================================================================= */

(function () {
  "use strict";

  /* ============================== 配置 ============================== */

  const CFG = {
    arena: 2000,           // 竞技场半径（世界单位）
    playerSpeed: 780,
    playerR: 46,
    playerHp: 100,

    fireInterval: 0.12,
    bulletSpeed: 3400,
    bulletLife: 1.1,
    bulletDamage: 30,
    bulletRadius: 9,

    dashSpeed: 2600,
    dashTime: 0.14,
    dashCooldown: 1.35,
    dashInvuln: 0.24,
    dashDamage: 20,

    hurtCooldown: 0.62,    // 受伤后的无敌帧
    comboWindow: 2.6,      // 连击窗口（秒）
    comboStep: 4,          // 每 4 连击 +1 倍率
    comboMax: 8,

    maxEnemies: 60,
    maxParticles: 620,
    waveBreak: 2.2,        // 清波后的休整时间
    pickupEvery: 12,       // 每 N 杀掉一个道具
    overdriveTime: 8,      // 强化持续时间
    bossEvery: 5,          // 每 5 波一个 Boss
    lowHp: 30
  };

  const COL = {
    player: "#12e4ff",
    gun: "#e9fbff",
    enemy: "#ff1f8f",
    brute: "#ff6a10",
    splitter: "#b14dff",
    shooter: "#19ffb3",
    boss: "#ff2b4e",
    shield: "#6fd8ff",
    bullet: "#8dff4d",
    foeBullet: "#ff4d6d",
    heal: "#26ff77",
    overdrive: "#ffd23f",
    floor: "#07101f",
    grid: "#0d3446",
    text: "#cfe9ff",
    white: "#ffffff"
  };

  const MONO = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

  const ENEMY = {
    normal:   { hp: 30,  r: 46,  speed: 240, dmg: 12, score: 10,  color: COL.enemy,    spin: 2.4, scale: 1.00 },
    brute:    { hp: 120, r: 74,  speed: 150, dmg: 22, score: 35,  color: COL.brute,    spin: 1.1, scale: 1.15 },
    splitter: { hp: 60,  r: 56,  speed: 215, dmg: 16, score: 20,  color: COL.splitter, spin: 1.7, scale: 1.00 },
    shooter:  { hp: 45,  r: 50,  speed: 180, dmg: 10, score: 25,  color: COL.shooter,  spin: 0.7, scale: 1.00 },
    boss:     { hp: 780, r: 132, speed: 105, dmg: 22, score: 250, color: COL.boss,     spin: 0.5, scale: 1.00 }
  };

  /* ============================== 武器 / 天赋 ============================== */

  const WEAPONS = {
    rifle: {
      name: "脉冲步枪", desc: "均衡的单发武器", color: COL.bullet,
      interval: 0.12, damage: 30, count: 1, spread: 0, speed: 3400, pierce: 0, size: 9
    },
    shotgun: {
      name: "散射霰弹", desc: "5 发扇面，近战爆发", color: COL.overdrive,
      interval: 0.34, damage: 15, count: 5, spread: 0.36, speed: 2700, pierce: 0, size: 7
    },
    rail: {
      name: "磁轨炮", desc: "高伤 + 穿透 3 个敌人", color: COL.player,
      interval: 0.44, damage: 62, count: 1, spread: 0, speed: 5200, pierce: 3, size: 12
    },
    smg: {
      name: "蜂群冲锋枪", desc: "极快射速，单发伤害低", color: "#9dff4d",
      interval: 0.075, damage: 8, count: 1, spread: 0.03, speed: 2500, pierce: 0, size: 6
    },
    dual: {
      name: "双持脉冲", desc: "一次两发，轻微散布", color: "#4dd2ff",
      interval: 0.16, damage: 13, count: 2, spread: 0.05, speed: 3000, pierce: 0, size: 7
    },
    laser: {
      name: "聚变激光", desc: "高速穿透 4 个敌人", color: "#ff4dff",
      interval: 0.26, damage: 40, count: 1, spread: 0, speed: 6000, pierce: 4, size: 5
    }
  };

  // 再高的射速/弹道也不能让子弹无限堆积（性能保险）
  const MAX_BULLETS = 520;

  /**
   * max: 0 表示无限叠加（后期不会"没得选"）
   * 机制类天赋（燃烧/减速/爆裂/护盾/磁力）会改变玩法，而不只是数字
   */
  const TALENTS = [
    { id: "damage",    name: "过载弹芯", desc: "伤害 +18%",                    max: 0, color: COL.enemy },
    { id: "rate",      name: "超频回路", desc: "射速 +12%",                    max: 12, color: COL.bullet },
    { id: "speed",     name: "轻盈骨架", desc: "移动速度 +10%",                max: 12, color: COL.player },
    { id: "hp",        name: "装甲板",   desc: "最大生命 +25 并回复 25",      max: 0, color: COL.heal },
    { id: "dash",      name: "相位引擎", desc: "冲刺冷却 ×0.8",                max: 8, color: COL.player },
    { id: "crit",      name: "弱点打击", desc: "暴击率 +15%（最高 90%）",       max: 6, color: COL.overdrive },
    { id: "pierce",    name: "穿甲弹",   desc: "子弹多穿透 1 个敌人",         max: 5, color: COL.player },
    { id: "multishot", name: "分裂弹道", desc: "+1 条弹道（单发 -8%）",        max: 6, color: COL.splitter },
    { id: "leech",     name: "吸血涂层", desc: "每次击杀回复 2 点生命",       max: 0, color: COL.heal },
    { id: "combo",     name: "连锁反应", desc: "连击窗口 +0.6 秒",            max: 0, color: COL.overdrive },

    { id: "burn",      name: "灼烧弹",   desc: "命中附加 3 秒燃烧",            max: 5, color: "#ff7a1a" },
    { id: "slow",      name: "减速弹",   desc: "命中减速 30%，持续 1.5s",      max: 4, color: "#7fc8ff" },
    { id: "explode",   name: "爆裂核心", desc: "命中产生小范围爆炸",           max: 5, color: "#ffb02e" },
    { id: "shield",    name: "力场发生器", desc: "每 20 秒生成 1 层护盾",      max: 3, color: "#6fd8ff" },
    { id: "magnet",    name: "磁力拾取", desc: "拾取范围大幅提升并吸附道具",   max: 3, color: "#26ff77" },
    { id: "critdmg",   name: "致命暴击", desc: "暴击伤害 +0.6 倍",             max: 5, color: "#ff4f9a" }
  ];

  /* 只用于世界生成与天赋抽取的确定性随机数（每日挑战靠它复现） */
  const RNG = {
    state: 1,
    seed: function (value) {
      this.state = ((value >>> 0) || 1) >>> 0;
    },
    next: function () {
      this.state = (this.state + 0x6D2B79F5) >>> 0;
      let t = this.state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    range: function (a, b) {
      return a + this.next() * (b - a);
    },
    int: function (n) {
      return Math.floor(this.next() * n);
    }
  };

  /* ============================== 工具 ============================== */

  const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
  const rand = (a, b) => a + Math.random() * (b - a);

  function dist2(ax, ay, bx, by) {
    const dx = ax - bx;
    const dy = ay - by;
    return dx * dx + dy * dy;
  }

  const rgbCache = new Map();

  function hexToRgb(hex) {
    let cached = rgbCache.get(hex);
    if (cached) return cached;
    let h = hex.replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    cached = { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    rgbCache.set(hex, cached);
    return cached;
  }

  function rgba(hex, alpha) {
    const c = hexToRgb(hex);
    return "rgba(" + c.r + "," + c.g + "," + c.b + "," + alpha + ")";
  }

  function pad(n, width) {
    return String(n).padStart(width, "0");
  }

  /* ============================== DOM ============================== */

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const selftestEl = document.getElementById("selftest");

  /* ============================== 音效（WebAudio 合成） ============================== */

  const Sound = {
    ac: null,
    master: null,
    muted: false,
    volume: 0.7,
    failed: false,

    init: function () {
      if (this.ac || this.failed) return;
      try {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) { this.failed = true; return; }
        this.ac = new Ctor();
        this.master = this.ac.createGain();
        this.applyVolume();
        this.master.connect(this.ac.destination);
      } catch (err) {
        this.failed = true;
      }
    },

    applyVolume: function () {
      if (!this.master) return;
      this.master.gain.value = this.muted ? 0 : this.volume * 0.26;
    },

    resume: function () {
      if (this.ac && this.ac.state === "suspended") {
        const p = this.ac.resume();
        if (p && p.catch) p.catch(function () {});
      }
    },

    setVolume: function (v) {
      this.volume = clamp(v, 0, 1);
      this.applyVolume();
      return this.volume;
    },

    toggleMute: function () {
      this.muted = !this.muted;
      this.applyVolume();
      return this.muted;
    },

    tone: function (freq, duration, type, volume, slideTo) {
      if (!this.ac || this.muted || this.volume <= 0) return;
      try {
        const t0 = this.ac.currentTime;
        const osc = this.ac.createOscillator();
        const gain = this.ac.createGain();
        osc.type = type || "square";
        osc.frequency.setValueAtTime(freq, t0);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + duration);
        const peak = Math.max(0.001, (volume || 0.15) * this.volume);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
        osc.connect(gain);
        gain.connect(this.master);
        osc.start(t0);
        osc.stop(t0 + duration + 0.03);
      } catch (err) {
        /* 音效失败绝不影响游戏 */
      }
    },

    shoot: function (boost) {
      this.tone(boost ? 900 : 680, 0.05, "square", 0.05, boost ? 320 : 240);
    },
    hit: function () { this.tone(300, 0.05, "sawtooth", 0.045, 170); },
    kill: function () {
      this.tone(230, 0.14, "sawtooth", 0.09, 70);
      this.tone(700, 0.07, "square", 0.04, 400);
    },
    bigKill: function () {
      this.tone(120, 0.5, "sawtooth", 0.16, 40);
      this.tone(300, 0.35, "square", 0.09, 60);
      this.tone(900, 0.2, "triangle", 0.06, 200);
    },
    hurt: function () {
      this.tone(130, 0.26, "sawtooth", 0.15, 48);
      this.tone(88, 0.22, "square", 0.08, 40);
    },
    heal: function () {
      this.tone(520, 0.09, "sine", 0.11, 760);
      this.tone(780, 0.12, "sine", 0.09, 1040);
    },
    pickup: function () {
      this.tone(660, 0.07, "triangle", 0.1, 880);
      this.tone(990, 0.1, "triangle", 0.08, 1320);
    },
    talent: function () {
      this.tone(520, 0.1, "sine", 0.08, 780);
      this.tone(780, 0.12, "sine", 0.07, 1040);
      this.tone(1040, 0.16, "sine", 0.05, 1560);
    },
    wave: function () {
      this.tone(440, 0.1, "square", 0.07, 660);
      this.tone(660, 0.14, "square", 0.06, 880);
    },
    waveClear: function () {
      this.tone(660, 0.12, "sine", 0.09, 880);
      this.tone(880, 0.18, "sine", 0.08, 1320);
    },
    boss: function () {
      this.tone(70, 1.1, "sawtooth", 0.18, 45);
      this.tone(150, 0.9, "square", 0.07, 90);
    },
    bossBurst: function () { this.tone(160, 0.22, "square", 0.07, 90); },
    bossCharge: function () { this.tone(90, 0.5, "sawtooth", 0.1, 240); },
    bossPhase: function () {
      this.tone(70, 0.8, "sawtooth", 0.16, 45);
      this.tone(180, 0.5, "square", 0.09, 90);
      this.tone(360, 0.3, "triangle", 0.06, 720);
    },
    explode: function () {
      this.tone(150, 0.22, "sawtooth", 0.1, 45);
      this.tone(90, 0.28, "square", 0.07, 35);
    },
    shieldBreak: function () {
      this.tone(880, 0.12, "triangle", 0.1, 1320);
      this.tone(1320, 0.16, "sine", 0.06, 1760);
    },
    dash: function () { this.tone(180, 0.15, "sine", 0.08, 820); },
    foeShot: function () { this.tone(420, 0.06, "triangle", 0.03, 260); },
    combo: function (level) {
      this.tone(420 + level * 55, 0.07, "triangle", 0.05, 640 + level * 55);
    },
    over: function () {
      this.tone(320, 0.5, "sawtooth", 0.13, 80);
      this.tone(160, 0.8, "square", 0.07, 40);
    },
    heartbeat: function () {
      this.tone(58, 0.14, "sine", 0.16, 40);
      this.tone(48, 0.16, "sine", 0.12, 36);
    }
  };

  /* ============================== 存档 ============================== */

  const Store = {
    get: function (key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : raw;
      } catch (err) {
        return fallback;
      }
    },
    set: function (key, value) {
      try {
        window.localStorage.setItem(key, String(value));
      } catch (err) {
        /* 隐私模式忽略 */
      }
    }
  };

  /* ============================== 视口 ============================== */

  const view = {
    w: 0, h: 0, dpr: 1, scale: 1,
    cam: { x: 0, y: 0 }
  };

  let bgGrad = null;
  let stars = [];

  function sx(x) { return view.w / 2 + (x - view.cam.x) * view.scale; }
  function sy(y) { return view.h / 2 + (y - view.cam.y) * view.scale; }
  function toWorldX(px) { return view.cam.x + (px - view.w / 2) / view.scale; }
  function toWorldY(py) { return view.cam.y + (py - view.h / 2) / view.scale; }

  function updateCamera(dt) {
    let local = G.players[G.localIndex] || G.player;
    // 认输后镜头交给还在场上的领先者
    if (local && local.surrendered && G.player && G.player !== local) local = G.player;
    if (!local) return;
    const halfW = view.w / (2 * view.scale);
    const halfH = view.h / (2 * view.scale);
    const boundX = Math.max(0, arenaR() - halfW);
    const boundY = Math.max(0, arenaR() - halfH);

    const targetX = clamp(local.x, -boundX, boundX);
    const targetY = clamp(local.y, -boundY, boundY);

    const k = 1 - Math.exp(-9 * dt);
    view.cam.x += (targetX - view.cam.x) * k;
    view.cam.y += (targetY - view.cam.y) * k;
  }

  function resize() {
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.w = window.innerWidth;
    view.h = window.innerHeight;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    canvas.style.width = view.w + "px";
    canvas.style.height = view.h + "px";

    // 跟随镜头：视野高度约 2100 世界单位，角色在屏幕上足够大
    view.scale = Math.min(view.w, view.h) / 2100;

    bgGrad = ctx.createRadialGradient(
      view.w / 2, view.h / 2, 80,
      view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.8
    );
    bgGrad.addColorStop(0, "#0a1020");
    bgGrad.addColorStop(1, "#03050a");

    makeStars();
  }

  function makeStars() {
    stars = [];
    const count = Math.min(180, Math.round((view.w * view.h) / 12000));
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random(),
        r: rand(0.6, 1.6),
        a: rand(0.12, 0.5),
        p: rand(0, Math.PI * 2)
      });
    }
  }

  /* ============================== 发光精灵（性能关键） ============================== */

  const glowCache = new Map();

  function glowSprite(color) {
    let sprite = glowCache.get(color);
    if (sprite) return sprite;

    const size = 128;
    sprite = document.createElement("canvas");
    sprite.width = size;
    sprite.height = size;
    const g = sprite.getContext("2d");
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, rgba(color, 1));
    grad.addColorStop(0.25, rgba(color, 0.55));
    grad.addColorStop(0.6, rgba(color, 0.13));
    grad.addColorStop(1, rgba(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);

    glowCache.set(color, sprite);
    return sprite;
  }

  function drawGlow(x, y, radius, color, alpha) {
    const sprite = glowSprite(color);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* ============================== 游戏状态 ============================== */

  const G = {
    state: "menu",        // menu | playing | talents | paused | dead
    time: 0,
    playTime: 0,
    deadTime: 0,

    mode: "normal",       // normal | daily
    seed: 0,
    dateKey: "",
    dailyBest: 0,
    cards: [],

    wave: 1,
    waveSpawned: 0,
    waveQuota: 0,
    waveBreak: 0,
    bossActive: false,
    boss: null,
    spawnTimer: 0,

    score: 0,
    kills: 0,
    best: 0,
    newBest: false,
    dropIndex: 0,

    combo: 0,
    comboTimer: 0,
    comboBest: 0,
    comboLevel: 1,

    shake: 0,
    flash: 0,
    hitstop: 0,
    lowHpTimer: 0,

    msg: "",
    msgTimer: 0,

    dashId: 0,
    nextId: 1,

    player: null,
    players: [],
    localIndex: 0,
    coop: false,
    lobbyMsg: "",
    lobbyMsgTimer: 0,
    lobbyMode: "list",     // list | host | waiting | ready
    difficulty: 2,
    panelOpen: false,
    localPaused: false,
    colorOpen: false,
    codexOpen: false,
    hostWait: false,
    notice: "",
    noticeTimer: 0,
    eventLog: [],
    versus: false,
    pvpScore: [0, 0, 0, 0],
    pvpTarget: 10,
    matchWinner: -1,
    surrenderArm: 0,
    vote: null,
    obstacles: [],
    upgradeButton: null,
    weaponsOwned: {},
    enemies: [],
    bullets: [],
    foeBullets: [],
    pickups: [],
    particles: [],
    texts: [],

    mouse: { x: 300, y: 0 },
    screen: { x: 0, y: 0 },
    screenAim: false,
    input: { up: false, down: false, left: false, right: false, firing: false }
  };

  /* ============================== 开局 / 结束 ============================== */

  function newPlayer(id, x, y) {
    return {
      id: id,
      x: x || 0,
      y: y || 0,
      vx: 0, vy: 0,
      hp: CFG.playerHp, maxHp: CFG.playerHp,
      aim: 0, cool: 0,
      dashCd: 0, dashTime: 0, dashVX: 0, dashVY: 0, invuln: 0,
      hurtCd: 0, overdrive: 0, shield: 0, shieldCd: 20,
      down: false, downTimer: 0, revive: 0,
      xp: 0, xpNeed: 50, level: 1, pending: 0, score: 0,
      name: "", color: "",
      talents: {}, weapon: "rifle", weaponsOwned: { rifle: true },
      aimX: 0, aimY: 0,
      input: { up: false, down: false, left: false, right: false, firing: false }
    };
  }

  function startRun() {
    if (!G.seed) G.seed = (Math.random() * 0xFFFFFFFF) >>> 0;
    RNG.seed(G.seed);

    G.time = 0;
    G.playTime = 0;
    G.deadTime = 0;
    G.wave = 1;
    G.waveSpawned = 0;
    G.waveQuota = 0;
    G.waveBreak = 0;
    G.bossActive = false;
    G.boss = null;
    G.spawnTimer = 0.8;
    G.score = 0;
    G.kills = 0;
    G.newBest = false;
    G.dropIndex = 0;
    G.combo = 0;
    G.comboTimer = 0;
    G.comboBest = 0;
    G.comboLevel = 1;
    G.shake = 0;
    G.flash = 0;
    G.hitstop = 0;
    G.lowHpTimer = 0;
    G.msg = "";
    G.msgTimer = 0;
    G.dashId = 0;
    G.nextId = 1;

    G.cards = [];
    G.versus = false;
    G.pvpScore = [0, 0, 0, 0];
    G.matchWinner = -1;
    G.coop = false;
    G.localPaused = false;
    G.panelOpen = false;
    G.colorOpen = false;
    G.obstacles.length = 0;

    G.player = newPlayer(0, 0, 0);
    G.players = [G.player];
    G.localIndex = 0;
    G.enemies.length = 0;
    G.bullets.length = 0;
    G.foeBullets.length = 0;
    G.pickups.length = 0;
    G.particles.length = 0;
    G.texts.length = 0;

    G.input.up = G.input.down = G.input.left = G.input.right = false;
    G.input.firing = false;

    G.state = "playing";
    startWave(1);
  }

  function todayKey() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return String(d.getFullYear()) + m + day;
  }

  function startGame(mode) {
    Sound.init();
    Sound.resume();

    G.mode = mode === "daily" ? "daily" : "normal";
    G.dateKey = todayKey();

    if (G.mode === "daily") {
      // 同一天 = 同一个种子 = 同一套敌人序列和天赋候选
      G.seed = parseInt(G.dateKey, 10) || 1;
      G.dailyBest = parseInt(Store.get("ns.daily." + G.dateKey, "0"), 10) || 0;
    } else {
      G.seed = (Math.random() * 0xFFFFFFFF) >>> 0;
    }

    startRun();
  }

  function gameOver() {
    const p = G.players[G.localIndex] || G.player;
    p.hp = 0;
    G.state = "dead";
    G.deadTime = 0;
    G.combo = 0;
    G.shake = 26;
    G.flash = 1;

    addBurst(p.x, p.y, COL.player, 44, 760, 9);
    addBurst(p.x, p.y, COL.white, 22, 420, 5);

    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      addBurst(e.x, e.y, e.color, 6, 300, 5);
    }
    G.enemies.length = 0;
    G.boss = null;
    G.bullets.length = 0;
    G.foeBullets.length = 0;

    Sound.over();

    if (G.mode === "daily") {
      if (G.score > G.dailyBest) {
        G.dailyBest = G.score;
        G.newBest = true;
        Store.set("ns.daily." + G.dateKey, G.dailyBest);
      }
    } else if (G.score > G.best) {
      G.best = G.score;
      G.newBest = true;
      Store.set("ns.best", G.best);
    }
  }

  /* ============================== 波次 ============================== */

  function startWave(n) {
    G.wave = n;
    G.waveSpawned = 0;
    G.bossActive = (n % CFG.bossEvery) === 0;
    const party = 1 + 0.45 * Math.max(0, G.players.length - 1);
    G.waveQuota = G.bossActive ? 1 : Math.round((8 + n * 3) * party);
    G.waveBreak = 0;
    G.spawnTimer = G.bossActive ? 1.4 : 0.8;
    G.msg = G.bossActive ? "WARNING  //  BOSS" : "WAVE " + n;
    G.msgTimer = 2;

    if (G.bossActive) Sound.boss();
    else Sound.wave();
  }

  function spawnInterval() {
    return Math.max(0.16, 0.62 - 0.03 * (G.wave - 1)) * difficultySpawnMul();
  }

  function pickEnemyType() {
    const w = G.wave;
    const r = RNG.next();
    if (w >= 6 && r < 0.20) return "shooter";
    if (w >= 4 && r < 0.42) return "splitter";
    if (w >= 3 && r < 0.62) return "brute";
    return "normal";
  }

  function spawnNext() {
    if (G.bossActive) {
      spawnBoss();
      return;
    }
    spawnEnemy(pickEnemyType(), null, null);
  }

  function spawnPoint() {
    const angle = RNG.range(0, Math.PI * 2);
    const radius = arenaR() + 260;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  }


  /** 对抗模式地图更大，避免一出生就贴脸 */
  function arenaR() {
    return CFG.arena * (G.versus ? 1.7 : 1);
  }

  function hpScale() {
    const w = G.wave - 1;
    const base = 1 + 0.07 * w + 0.0035 * w * w;
    return base * difficultyHpMul();
  }

  function difficultyHpMul() {
    return G.difficulty === 1 ? 0.8 : (G.difficulty === 3 ? 1.25 : 1);
  }

  function difficultySpawnMul() {
    return G.difficulty === 1 ? 1.15 : (G.difficulty === 3 ? 0.85 : 1);
  }

  function difficultySpeedMul() {
    return G.difficulty === 1 ? 0.95 : (G.difficulty === 3 ? 1.08 : 1);
  }

  function spawnEnemy(type, forceX, forceY) {
    if (G.enemies.length >= CFG.maxEnemies) return null;

    const def = ENEMY[type];
    const where = (forceX === null || forceX === undefined) ? spawnPoint() : { x: forceX, y: forceY };
    const hp = def.hp * hpScale();

    const e = {
      id: G.nextId++,
      type: type,
      x: where.x,
      y: where.y,
      targetId: (pickBalancedTarget(where.x, where.y) || { id: -1 }).id,
      r: def.r,
      speed: def.speed * difficultySpeedMul(),
      baseSpeed: def.speed * difficultySpeedMul(),
      dmg: def.dmg,
      score: def.score,
      color: def.color,
      hp: hp,
      maxHp: hp,
      rot: RNG.range(0, Math.PI * 2),
      spin: def.spin * (RNG.next() < 0.5 ? -1 : 1),
      scale: def.scale,
      hit: 1,
      fireCd: RNG.range(0.8, 1.8),
      strafe: RNG.next() < 0.5 ? -1 : 1,
      chargeCd: RNG.range(3, 6),
      chargeTime: 0,
      burstCd: 2.2,
      dashMark: -1,
      burn: 0,
      burnDps: 0,
      burnOwner: 0,
      slow: 0,
      slowFactor: 0,
      phase: 1,
      spiralCd: 0,
      spiralAngle: 0,
      summonCd: 8
    };

    G.enemies.push(e);
    return e;
  }

  function spawnBoss() {
    if (G.enemies.length >= CFG.maxEnemies) return;
    const where = spawnPoint();
    const boss = spawnEnemy("boss", where.x * 0.85, where.y * 0.85);
    if (!boss) return;

    // 血量随玩家 DPS 走，但前期保底值调低，避免第 5 波打不动
    const baseHp = 700 + G.wave * 80;
    const earlyMul = G.wave <= 5 ? 0.85 : 1;   // 第一只 Boss 再软一点
    boss.hp = Math.max(baseHp, teamDps() * 7.5) * earlyMul;
    boss.maxHp = boss.hp;
    boss.score = 250 + G.wave * 25;
    boss.burstCd = 2.4;
    boss.phase = 1;
    G.boss = boss;
    G.msg = "OVERSEER";
    G.msgTimer = 1.6;
    addBurst(boss.x, boss.y, COL.boss, 26, 520, 9);
    // 每个 Boss 必掉一个回血球，前期给一次容错
    spawnPickup("heal");
  }

  function spawnPickup(kind) {
    let type = kind;
    if (!type) {
      type = (G.dropIndex % 2 === 0) ? "heal" : "overdrive";
      G.dropIndex++;
    }
    const angle = RNG.range(0, Math.PI * 2);
    const radius = RNG.range(0, arenaR() - 420);
    G.pickups.push({
      kind: type,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      life: 22,
      t: RNG.range(0, 6)
    });
  }

  /* ============================== 天赋 / 属性 ============================== */

  function localPlayer() {
    return G.players[G.localIndex] || G.player;
  }

  function talentLevel(id, p) {
    const who = p || localPlayer();
    return (who && who.talents && who.talents[id]) || 0;
  }

  function currentWeapon(p) {
    const who = p || localPlayer();
    return WEAPONS[who && who.weapon] || WEAPONS.rifle;
  }

  function damageMultiplier(p) {
    return 1 + 0.18 * talentLevel("damage", p) - 0.08 * talentLevel("multishot", p);
  }

  function shotInterval(p) {
    p = p || localPlayer();
    const rate = 1 + 0.12 * talentLevel("rate", p);
    return Math.max(0.03, (currentWeapon(p).interval / rate) * (p.overdrive > 0 ? 0.78 : 1));
  }

  function moveSpeed(p) {
    const boost = p && p.overdrive > 0 ? 1.12 : 1;
    return CFG.playerSpeed * Math.min(2.2, 1 + 0.10 * talentLevel("speed", p)) * boost;
  }

  function dashCooldown(p) {
    return Math.max(0.3, CFG.dashCooldown * Math.pow(0.8, talentLevel("dash", p)));
  }

  function comboWindow(p) {
    return CFG.comboWindow + 0.6 * talentLevel("combo", p);
  }

  function bulletPierce(p) {
    return currentWeapon(p).pierce + talentLevel("pierce", p);
  }

  function critChance(p) {
    return Math.min(0.9, 0.15 * talentLevel("crit", p));
  }
  function critMultiplier(p) {
    return 2 + 0.6 * talentLevel("critdmg", p);
  }

  function burnDamagePerSecond(hitDamage, p) {
    const level = talentLevel("burn", p);
    return level > 0 ? hitDamage * (0.16 + 0.06 * (level - 1)) : 0;
  }

  function burnDuration(p) {
    return talentLevel("burn", p) > 0 ? 3 : 0;
  }

  function slowFactor(p) {
    return Math.min(0.7, 0.3 + 0.08 * (talentLevel("slow", p) - 1));
  }

  function slowDuration(p) {
    return talentLevel("slow", p) > 0 ? 1.5 : 0;
  }

  function explodeRadius(p) {
    const level = talentLevel("explode", p);
    return level > 0 ? 95 + 22 * (level - 1) : 0;
  }

  function explodeDamage(hitDamage) {
    return hitDamage * 0.4;
  }

  function shieldChargesMax(p) {
    return Math.min(3, talentLevel("shield", p));
  }

  function magnetRange(p) {
    const level = talentLevel("magnet", p);
    return level > 0 ? 110 + 130 * level : 110;
  }

  /** 估算玩家 DPS，用来给 Boss 定血量（否则后期 Boss 一秒就没了） */
  function playerDps(p) {
    p = p || localPlayer();
    const weapon = currentWeapon(p);
    const shots = weapon.count + talentLevel("multishot", p);
    const odMul = p.overdrive > 0 ? 1.35 : 1;
    const perHit = weapon.damage * damageMultiplier(p) * odMul * (1 + critChance(p) * (critMultiplier(p) - 1));
    return (perHit * shots) / Math.max(0.02, shotInterval(p));
  }

  /** 队伍总 DPS：双人合作时 Boss 血量按两人合力算 */
  function teamDps() {
    let total = 0;
    for (let i = 0; i < G.players.length; i++) {
      if (!G.players[i].down) total += playerDps(G.players[i]);
    }
    return total;
  }

  function rollCards(count, owner) {
    const p = owner || localPlayer();
    const pool = [];

    for (let i = 0; i < TALENTS.length; i++) {
      const talent = TALENTS[i];
      const level = talentLevel(talent.id, p);
      if (talent.max > 0 && level >= talent.max) continue;
      pool.push({
        kind: "talent", id: talent.id, name: talent.name, desc: talent.desc,
        level: level + 1, max: talent.max, color: talent.color
      });
    }

    // 武器卡只提供尚未解锁的武器；解锁后可用 X 随时切换
    const lockedWeapons = [];
    for (const key in WEAPONS) {
      if (!p.weaponsOwned[key]) lockedWeapons.push(key);
    }
    if (lockedWeapons.length > 0 && RNG.next() < 0.62) {
      const key = lockedWeapons[RNG.int(lockedWeapons.length)];
      const weapon = WEAPONS[key];
      pool.push({
        kind: "weapon", id: key, name: weapon.name, desc: weapon.desc,
        level: 1, max: 1, color: weapon.color
      });
    }

    for (let i = pool.length - 1; i > 0; i--) {
      const j = RNG.int(i + 1);
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }

    return pool.slice(0, count);
  }

  function openUpgradePanel() {
    const p = localPlayer();
    if (!p || p.pending <= 0 || G.panelOpen) return false;

    // 已经抽好的卡就沿用，不能反复打开就重抽
    if (G.cards.length === 0) {
      G.cards = rollCards(3, p);
      if (G.cards.length === 0) {
        p.pending = 0;
        return false;
      }
    }
    G.panelOpen = true;   // 面板是本地覆盖层，不再改 G.state（不然全队都被冻住）
    Sound.talent();
    return true;
  }

  function closeUpgradePanel() {
    if (!G.panelOpen) return;
    G.panelOpen = false;
  }

  function xpForLevel(level) {
    return 50 + (level - 1) * 30;
  }

  function awardXp(p, amount) {
    if (!p || p.down) return;
    p.xp += amount;
    while (p.xp >= p.xpNeed) {
      p.xp -= p.xpNeed;
      p.level += 1;
      p.xpNeed = xpForLevel(p.level);
      p.pending += 1;
      addText("LEVEL " + p.level, p.x, p.y - 72, COL.overdrive, 20);
      addBurst(p.x, p.y, COL.overdrive, 16, 360, 6);
      Sound.combo(4);
    }
  }

  function ownerPlayer(ownerId) {
    for (let i = 0; i < G.players.length; i++) {
      if (G.players[i].id === ownerId) return G.players[i];
    }
    return null;
  }

  function ownedWeapons(p) {
    const who = p || localPlayer();
    const list = [];
    for (const key in WEAPONS) {
      if (who.weaponsOwned[key]) list.push(key);
    }
    return list;
  }

  function switchWeapon() {
    const p = localPlayer();
    const list = ownedWeapons(p);
    if (list.length < 2) return;
    const idx = Math.max(0, list.indexOf(p.weapon));
    p.weapon = list[(idx + 1) % list.length];
    p.cool = Math.max(p.cool, 0.15);
    addText(WEAPONS[p.weapon].name, p.x, p.y - 34, WEAPONS[p.weapon].color, 16);
    Sound.pickup();
  }

  function applyTalent(card, owner) {
    const p = owner || localPlayer();
    if (card.kind === "weapon") {
      p.weapon = card.id;
      p.weaponsOwned[card.id] = true;
      addText("解锁 " + card.name, p.x, p.y - 90, card.color, 22);
    } else {
      const def = findTalentDef(card.id);
      const cur = talentLevel(card.id, p);
      const cap = def && def.max > 0 ? def.max : Infinity;
      const next = Math.min(cap, cur + 1);
      if (next <= cur) return;
      p.talents[card.id] = next;
      if (card.id === "hp") {
        p.maxHp += 25;
        p.hp = Math.min(p.maxHp, p.hp + 25);
      }
      if (card.id === "shield") {
        p.shieldCd = Math.min(p.shieldCd, 4);
      }
      addText(card.name, p.x, p.y - 90, card.color, 20);
    }
    Sound.pickup();
  }

  function findTalentDef(id) {
    for (let i = 0; i < TALENTS.length; i++) {
      if (TALENTS[i].id === id) return TALENTS[i];
    }
    return null;
  }

  function chooseTalent(index) {
    if (!G.panelOpen) return false;
    const card = G.cards[index];
    if (!card) return false;

    if (Net.serverSim) {
      // 本地只做展示，结算交给服务端
      wsSend({ t: "relay", d: { k: "pick", card: { kind: card.kind, id: card.id } } });
      G.cards = [];
      G.panelOpen = false;
      return true;
    }

    applyTalent(card, localPlayer());
    const p = localPlayer();
    if (p.pending > 0) p.pending -= 1;
    G.cards = [];
    G.panelOpen = false;
    return true;
  }

  /* ============================== 战斗 ============================== */

  function comboMult() {
    return Math.min(CFG.comboMax, 1 + Math.floor(G.combo / CFG.comboStep));
  }

  function fire(p) {
    if (!p || p.down || p.cool > 0) return;

    const weapon = currentWeapon(p);
    const od = p.overdrive > 0;
    p.cool = shotInterval(p);

    const shots = weapon.count + talentLevel("multishot", p);
    const spread = weapon.spread > 0 ? weapon.spread : (shots > 1 ? 0.12 * (shots - 1) : 0);
    const damage = weapon.damage * damageMultiplier(p) * (od ? 1.35 : 1);
    const pierce = bulletPierce(p);
    const isCrit = Math.random() < critChance(p);
    const muzzleX = p.x + Math.cos(p.aim) * 62;
    const muzzleY = p.y + Math.sin(p.aim) * 62;

    for (let i = 0; i < shots; i++) {
      if (G.bullets.length >= MAX_BULLETS) break;
      const offset = shots > 1 ? (i / (shots - 1) - 0.5) * spread : 0;
      const a = p.aim + offset;
      G.bullets.push({
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(a) * weapon.speed,
        vy: Math.sin(a) * weapon.speed,
        life: CFG.bulletLife,
        dmg: damage,
        pierce: pierce,
        hits: {},
        crit: isCrit,
        owner: p.id,
        r: weapon.size,
        color: weapon.color
      });
    }

    for (let i = 0; i < 3; i++) {
      const a = p.aim + rand(-0.25, 0.25);
      const speed = rand(240, 480);
      G.particles.push({
        x: p.x + Math.cos(p.aim) * 70,
        y: p.y + Math.sin(p.aim) * 70,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: 0.1, maxLife: 0.1,
        size: 4,
        color: weapon.color
      });
    }

    Sound.shoot(od || weapon.count > 1);
  }

  function tryDash(p) {
    if (!p) p = G.player;
    if (G.state !== "playing" || p.dashCd > 0 || p.down) return;

    let dx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
    let dy = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
    if (dx === 0 && dy === 0) {
      dx = Math.cos(p.aim);
      dy = Math.sin(p.aim);
    }
    const len = Math.hypot(dx, dy) || 1;

    p.dashVX = (dx / len) * CFG.dashSpeed;
    p.dashVY = (dy / len) * CFG.dashSpeed;
    p.dashTime = CFG.dashTime;
    p.dashCd = dashCooldown(p);
    p.invuln = CFG.dashInvuln;
    G.dashId++;
    G.shake = Math.min(26, G.shake + 5);
    Sound.dash();
  }

  function damagePlayer(p, amount, ownerId) {
    if (!p) p = G.player;
    if (G.state !== "playing" || p.invuln > 0 || p.hurtCd > 0 || p.down || p.dead) return;
    const isLocal = p === G.players[G.localIndex];

    if (p.shield > 0) {
      p.shield -= 1;
      p.hurtCd = 0.4;
      if (isLocal) G.shake = Math.min(24, G.shake + 6);
      addText("护盾抵挡", p.x, p.y - 46, COL.shield, 17);
      addBurst(p.x, p.y, COL.shield, 16, 340, 6);
      Sound.shieldBreak();
      return;
    }

    p.hp -= amount;
    p.hurtCd = CFG.hurtCooldown;
    if (isLocal) {
      G.shake = Math.min(30, G.shake + 12);
      G.flash = 1;
      Sound.hurt();
    }

    addText("-" + Math.round(amount), p.x, p.y - 40, COL.foeBullet, 18);

    if (p.hp <= 0) {
      p.hp = 0;

      if (G.versus) {
        // 对抗模式：不倒地，直接阵亡并在几秒后复活
        p.dead = true;
        p.respawn = 2.5;
        p.down = false;
        p.dashTime = 0;
        addBurst(p.x, p.y, COL.player, 30, 620, 8);
        G.shake = 26;

        const killer = ownerPlayer(ownerId);
        if (killer && killer !== p) {
          const k = G.players.indexOf(killer);
          const victim = G.players.indexOf(p);
          if (k >= 0) G.pvpScore[k] = (G.pvpScore[k] || 0) + 1;
          killer.score += 300;
          awardXp(killer, 40);
          G.score = localPlayer().score || 0;
          addText("P" + (k + 1) + " 击杀 P" + (victim + 1), p.x, p.y - 60, COL.overdrive, 18);
          Sound.hurt();
          if (G.pvpScore[k] >= G.pvpTarget) {
            G.matchWinner = k;
            G.state = "matchOver";
            Sound.over();
          }
        }
        return;
      }

      p.down = true;
      p.downTimer = 0;
      p.revive = 0;
      p.dashTime = 0;
      addBurst(p.x, p.y, COL.player, 30, 620, 8);
      G.shake = 26;

      let anyAlive = false;
      for (let i = 0; i < G.players.length; i++) {
        if (!G.players[i].down) { anyAlive = true; break; }
      }
      if (!anyAlive) gameOver();
    }
  }

  function damageEnemy(e, amount, ownerId) {
    e.hp -= amount;
    e.hit = 1;
    if (e.hp <= 0) killEnemy(e, ownerId);
  }

  function explodeAt(x, y, radius, damage, exclude, ownerId) {
    addBurst(x, y, COL.overdrive, 18, 460, 6);
    G.shake = Math.min(26, G.shake + 3);
    Sound.explode();
    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const other = G.enemies[i];
      if (!other || other === exclude) continue;
      if (dist2(x, y, other.x, other.y) < radius * radius) {
        damageEnemy(other, damage, ownerId);
      }
    }
  }

  function killEnemy(e, ownerId) {
    const idx = G.enemies.indexOf(e);
    if (idx < 0) return;
    G.enemies.splice(idx, 1);

    // 经验只给击杀者；合作时队友拿一半，对抗时谁也别想白拿
    const killer = ownerPlayer(ownerId) || nearestPlayer(e.x, e.y);
    if (killer) {
      const baseXp = e.type === "boss" ? 50 : (e.type === "brute" ? 8 : 4);
      awardXp(killer, baseXp);
      if (!G.versus) {
        for (let i = 0; i < G.players.length; i++) {
          const ally = G.players[i];
          if (ally !== killer && !ally.down) awardXp(ally, Math.round(baseXp * 0.5));
        }
      }
    }

    G.kills++;
    G.combo++;
    G.comboTimer = comboWindow();
    G.comboBest = Math.max(G.comboBest, G.combo);

    // 吸血看击杀者自己的天赋
    const leech = killer ? talentLevel("leech", killer) : 0;
    if (leech > 0 && !killer.down) {
      killer.hp = Math.min(killer.maxHp, killer.hp + 2 * leech);
    }

    const mult = comboMult();
    if (mult > G.comboLevel) {
      G.comboLevel = mult;
      Sound.combo(mult);
      addText("x" + mult, e.x, e.y - 50, COL.overdrive, 22);
    }

    const gained = Math.round(e.score * mult);
    if (G.versus) {
      // 对抗：分数记在击杀者头上
      if (killer) killer.score += gained;
      G.score = localPlayer().score || 0;
    } else {
      G.score += gained;
    }
    addText("+" + gained, e.x, e.y, e.color, 15 + mult);

    const isBoss = e.type === "boss";
    addBurst(e.x, e.y, e.color, isBoss ? 60 : (e.type === "brute" ? 24 : 14), isBoss ? 760 : 520, isBoss ? 11 : 7);

    if (isBoss) {
      G.boss = null;
      G.hitstop = 0.1;
      G.shake = 30;
      Sound.bigKill();
      G.msg = "BOSS  DOWN";
      G.msgTimer = 2.2;
      spawnPickup("heal");
      spawnPickup("overdrive");
    } else if (e.type === "shooter") {
      Sound.kill();
    } else {
      Sound.kill();
    }

    if (e.type === "splitter") {
      for (let i = 0; i < 2; i++) {
        const child = spawnEnemy("normal", e.x + rand(-40, 40), e.y + rand(-40, 40));
        if (child) {
          child.hp = 20;
          child.maxHp = 20;
          child.r = 32;
          child.scale = 0.7;
          child.speed = 250;
          child.baseSpeed = 250;
          child.score = 5;
          child.color = COL.splitter;
        }
      }
    }

    if (!isBoss) {
      if (G.kills % CFG.pickupEvery === 0) spawnPickup();
    }
  }

  function fireFoeBullet(x, y, ux, uy, speed, dmg, r) {
    G.foeBullets.push({
      x: x + ux * 44,
      y: y + uy * 44,
      vx: ux * speed,
      vy: uy * speed,
      r: r,
      dmg: dmg,
      life: 4.5
    });
  }

  /* ============================== 更新 ============================== */

  function update(dt) {
    // 单人打开升级面板时暂停；联机时面板只是本地覆盖层，世界继续跑
    if (G.panelOpen && !G.coop && !Net.role) return;
    G.time += dt;

    if (G.msgTimer > 0) G.msgTimer = Math.max(0, G.msgTimer - dt);

    // 选天赋时冻结玩法计时，但保留粒子/飘字动画
    if (G.state === "playing" || G.state === "dead") {
      G.playTime += dt;
      if (G.comboTimer > 0) {
        G.comboTimer -= dt;
        if (G.comboTimer <= 0) {
          G.combo = 0;
          G.comboLevel = 1;
        }
      }
    }

    if (Net.profileErrorTimer > 0) Net.profileErrorTimer = Math.max(0, Net.profileErrorTimer - dt);
    if (G.lobbyMsgTimer > 0) G.lobbyMsgTimer = Math.max(0, G.lobbyMsgTimer - dt);
    G.shake = Math.max(0, G.shake - dt * 45);
    G.flash = Math.max(0, G.flash - dt * 2.4);

    // 任一子系统都可能让玩家死亡（gameOver 会清空实体数组），
    // 所以每个子系统执行前都重新确认状态。
    if (G.state === "playing") updatePlayers(dt);
    if (G.state === "playing") updateBullets(dt);
    if (G.state === "playing") updateEnemies(dt);
    if (G.state === "playing") updateFoeBullets(dt);
    if (G.state === "playing") updatePickups(dt);
    if (G.state === "playing") updateWave(dt);
    if (G.state === "playing") updateLowHp(dt);

    if (G.state === "dead") {
      G.deadTime += dt;
      for (let i = 0; i < G.players.length; i++) {
        G.players[i].vx *= 0.92;
        G.players[i].vy *= 0.92;
      }
    }

    updateParticles(dt);
    updateTexts(dt);
  }

  /** 把本地输入写进本地玩家（远端玩家由网络消息写入） */
  function syncLocalInput() {
    const p = G.players[G.localIndex];
    if (!p) return;
    // 本地菜单/选卡打开时，自己的角色原地不动（世界照常跑）
    if (G.localPaused || G.panelOpen) {
      p.input.up = false;
      p.input.down = false;
      p.input.left = false;
      p.input.right = false;
      p.input.firing = false;
      return;
    }
    // 镜头会动，所以鼠标每帧从屏幕坐标重新换算成世界坐标
    if (G.screenAim) {
      G.mouse.x = toWorldX(G.screen.x);
      G.mouse.y = toWorldY(G.screen.y);
    }
    p.input.up = G.input.up;
    p.input.down = G.input.down;
    p.input.left = G.input.left;
    p.input.right = G.input.right;
    p.input.firing = G.input.firing;
    p.aimX = G.mouse.x;
    p.aimY = G.mouse.y;
  }

  function updatePlayers(dt) {
    syncLocalInput();
    for (let i = 0; i < G.players.length; i++) {
      updatePlayer(G.players[i], dt);
      if (G.state !== "playing") return;
    }
    updateRevives(dt);
  }

  /** 倒地队友靠近可被救起 */
  function updateRevives(dt) {
    if (G.versus) return;
    for (let i = 0; i < G.players.length; i++) {
      const downed = G.players[i];
      if (!downed.down) continue;
      downed.downTimer += dt;

      let rescuer = null;
      for (let j = 0; j < G.players.length; j++) {
        const other = G.players[j];
        if (other === downed || other.down) continue;
        if (dist2(other.x, other.y, downed.x, downed.y) < 130 * 130) { rescuer = other; break; }
      }

      if (rescuer) {
        downed.revive += dt;
        if (downed.revive >= 2) {
          downed.down = false;
          downed.revive = 0;
          downed.downTimer = 0;
          downed.hp = Math.round(downed.maxHp * 0.4);
          downed.invuln = 1.2;
          addText("复活", downed.x, downed.y - 60, COL.heal, 20);
          addBurst(downed.x, downed.y, COL.heal, 24, 420, 7);
          Sound.heal();
        }
      } else {
        downed.revive = Math.max(0, downed.revive - dt * 0.5);
      }
    }
  }

  function updatePlayer(p, dt) {
    if (p.surrendered) return;
    if (p.down) return;

    // 对抗模式：阵亡后倒计时复活
    if (p.dead) {
      p.respawn = Math.max(0, (p.respawn || 0) - dt);
      if (p.respawn <= 0) {
        const angle = rand(0, Math.PI * 2);
        p.x = Math.cos(angle) * arenaR() * 0.62;
        p.y = Math.sin(angle) * arenaR() * 0.62;
        p.dead = false;
        p.hp = p.maxHp;
        p.invuln = 1.5;
        p.hurtCd = 0;
        p.overdrive = 0;
        p.dashTime = 0;
        pushOutOfObstacles(p, CFG.playerR);
        addBurst(p.x, p.y, COL.player, 22, 460, 7);
      }
      return;
    }

    const ax = p.aimX - p.x;
    const ay = p.aimY - p.y;
    if (Math.hypot(ax, ay) > 16) p.aim = Math.atan2(ay, ax);

    p.cool = Math.max(0, p.cool - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.hurtCd = Math.max(0, p.hurtCd - dt);
    p.overdrive = Math.max(0, p.overdrive - dt);

    const shieldMax = shieldChargesMax(p);
    if (shieldMax > 0) {
      p.shieldCd -= dt;
      if (p.shieldCd <= 0) {
        p.shieldCd = 20;
        if (p.shield < shieldMax) {
          p.shield += 1;
          addText("力场 +1", p.x, p.y - 60, COL.shield, 16);
          addBurst(p.x, p.y, COL.shield, 10, 240, 5);
        }
      }
    }

    const limit = arenaR() - 90;

    if (p.dashTime > 0) {
      p.dashTime -= dt;
      p.x += p.dashVX * dt;
      p.y += p.dashVY * dt;
      p.vx = p.dashVX * 0.5;
      p.vy = p.dashVY * 0.5;

      if (Math.random() < 0.75) {
        G.particles.push({
          x: p.x, y: p.y,
          vx: rand(-120, 120), vy: rand(-120, 120),
          life: 0.3, maxLife: 0.3,
          size: 10,
          color: COL.player
        });
      }
    } else {
      const ix = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
      const iy = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
      const len = Math.hypot(ix, iy) || 1;
      const k = 1 - Math.exp(-14 * dt);
      const speed = moveSpeed(p);
      const tvx = (ix / len) * speed;
      const tvy = (iy / len) * speed;
      p.vx += (tvx - p.vx) * k;
      p.vy += (tvy - p.vy) * k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    p.x = clamp(p.x, -limit, limit);
    p.y = clamp(p.y, -limit, limit);
    pushOutOfObstacles(p, CFG.playerR);

    if (p.input.firing) fire(p);
  }

  function updateBullets(dt) {
    const p = G.player;
    // 性能保险：任何情况下都不让子弹列表无限增长
    if (G.bullets.length > MAX_BULLETS) {
      G.bullets.splice(0, G.bullets.length - MAX_BULLETS);
    }

    for (let i = G.bullets.length - 1; i >= 0; i--) {
      const b = G.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      let dead = b.life <= 0 || Math.abs(b.x) > arenaR() * 1.5 || Math.abs(b.y) > arenaR() * 1.5;
      if (!dead && hitsObstacle(b.x, b.y, b.r)) {
        addBurst(b.x, b.y, b.color || COL.bullet, 3, 200, 3);
        dead = true;
      }

      if (!dead) {
        for (let j = G.enemies.length - 1; j >= 0; j--) {
          const e = G.enemies[j];
          if (b.hits[e.id]) continue;
          const reach = e.r + b.r;
          if (dist2(b.x, b.y, e.x, e.y) < reach * reach) {
            b.hits[e.id] = true;
            const shooter = ownerPlayer(b.owner);
            const hurt = b.crit ? b.dmg * critMultiplier(shooter) : b.dmg;
            addBurst(b.x, b.y, b.color || COL.bullet, b.crit ? 7 : 3, 240, 4);
            damageEnemy(e, hurt, b.owner);
            if (b.crit) addText("CRIT " + Math.round(hurt), e.x, e.y - 26, COL.overdrive, 15);

            if (e.hp > 0) {
              if (talentLevel("burn", shooter) > 0) {
                e.burn = Math.max(e.burn, burnDuration(shooter));
                e.burnDps = Math.max(e.burnDps, burnDamagePerSecond(hurt, shooter));
                e.burnOwner = b.owner;
              }
              if (talentLevel("slow", shooter) > 0) {
                e.slow = Math.max(e.slow, slowDuration(shooter));
                e.slowFactor = slowFactor(shooter);
              }
            }

            if (explodeRadius(shooter) > 0) {
              explodeAt(e.x, e.y, explodeRadius(shooter), explodeDamage(hurt), e, b.owner);
            }

            Sound.hit();
            if (b.pierce > 0) b.pierce--;
            else dead = true;
            break;
          }
        }
      }

      // 对抗模式：玩家子弹也能打到玩家
      if (!dead && G.versus) {
        for (let pi = 0; pi < G.players.length; pi++) {
          const q = G.players[pi];
          if (q.id === b.owner || q.dead) continue;
          const reachP = CFG.playerR + b.r;
          if (dist2(b.x, b.y, q.x, q.y) < reachP * reachP) {
            const shooter = ownerPlayer(b.owner);
            const hurtP = (b.crit ? b.dmg * critMultiplier(shooter) : b.dmg) * 0.55;
            addBurst(b.x, b.y, COL.player, 8, 300, 5);
            damagePlayer(q, hurtP, b.owner);
            dead = true;
            break;
          }
        }
      }

      if (dead) G.bullets.splice(i, 1);
    }

    // 冲刺撞击伤害（每名玩家独立结算）
    for (let pi = 0; pi < G.players.length; pi++) {
      const dp = G.players[pi];
      if (dp.down || dp.dashTime <= 0) continue;
      for (let j = G.enemies.length - 1; j >= 0; j--) {
        const e = G.enemies[j];
        if (e.dashMark === G.dashId) continue;
        const reach = e.r + CFG.playerR;
        if (dist2(dp.x, dp.y, e.x, e.y) < reach * reach) {
          e.dashMark = G.dashId;
          addBurst(e.x, e.y, COL.player, 8, 380, 6);
          damageEnemy(e, CFG.dashDamage, dp.id);
          G.shake = Math.min(26, G.shake + 4);
        }
      }
    }
  }

  function clampEnemy(e) {
    e.x = clamp(e.x, -arenaR() + 120, arenaR() - 120);
    e.y = clamp(e.y, -arenaR() + 120, arenaR() - 120);
  }

  function nearestPlayer(x, y) {
    let best = null;
    let bestD = Infinity;
    for (let i = 0; i < G.players.length; i++) {
      const q = G.players[i];
      if (q.down || q.dead) continue;
      const d = dist2(x, y, q.x, q.y);
      if (d < bestD) { bestD = d; best = q; }
    }
    return best;
  }

  /* ---------------- 对抗场地障碍（四象限镜像，保证公平） ---------------- */

  function generateObstacles() {
    G.obstacles.length = 0;
    if (!G.versus) return;

    const R = arenaR();
    const quad = [];
    let attempts = 0;
    while (quad.length < 4 && attempts < 80) {
      attempts += 1;
      const w = RNG.range(R * 0.055, R * 0.095);
      const h = RNG.range(R * 0.04, R * 0.075);
      const x = RNG.range(R * 0.20, R * 0.62);
      const y = RNG.range(R * 0.20, R * 0.62);
      let bad = Math.hypot(x, y) > R * 0.78;
      if (!bad) {
        for (let i = 0; i < quad.length; i++) {
          const o = quad[i];
          if (Math.abs(o.x - x) < (o.w + w) / 2 + 70 &&
              Math.abs(o.y - y) < (o.h + h) / 2 + 70) { bad = true; break; }
        }
      }
      if (bad) continue;
      quad.push({ x: x, y: y, w: w, h: h });
    }

    for (let i = 0; i < quad.length; i++) {
      const o = quad[i];
      G.obstacles.push({ x: o.x, y: o.y, w: o.w, h: o.h });
      G.obstacles.push({ x: -o.x, y: o.y, w: o.w, h: o.h });
      G.obstacles.push({ x: o.x, y: -o.y, w: o.w, h: o.h });
      G.obstacles.push({ x: -o.x, y: -o.y, w: o.w, h: o.h });
    }
  }

  function pushOutOfObstacles(ent, radius) {
    if (!G.obstacles.length) return;
    for (let i = 0; i < G.obstacles.length; i++) {
      const b = G.obstacles[i];
      const hw = b.w / 2;
      const hh = b.h / 2;
      const nx = Math.max(b.x - hw, Math.min(ent.x, b.x + hw));
      const ny = Math.max(b.y - hh, Math.min(ent.y, b.y + hh));
      const dx = ent.x - nx;
      const dy = ent.y - ny;
      const d2 = dx * dx + dy * dy;
      if (d2 >= radius * radius) continue;

      if (d2 > 0.0001) {
        const d = Math.sqrt(d2);
        ent.x = nx + (dx / d) * radius;
        ent.y = ny + (dy / d) * radius;
      } else {
        const left = Math.abs(ent.x - (b.x - hw));
        const right = Math.abs(b.x + hw - ent.x);
        const top = Math.abs(ent.y - (b.y - hh));
        const bottom = Math.abs(b.y + hh - ent.y);
        const m = Math.min(left, right, top, bottom);
        if (m === left) ent.x = b.x - hw - radius;
        else if (m === right) ent.x = b.x + hw + radius;
        else if (m === top) ent.y = b.y - hh - radius;
        else ent.y = b.y + hh + radius;
      }
    }
  }

  function hitsObstacle(x, y, r) {
    if (!G.obstacles.length) return false;
    for (let i = 0; i < G.obstacles.length; i++) {
      const b = G.obstacles[i];
      if (Math.abs(x - b.x) < b.w / 2 + r && Math.abs(y - b.y) < b.h / 2 + r) return true;
    }
    return false;
  }

  /* ---------------- 刷怪目标均衡 ---------------- */

  function enemiesTargeting(id) {
    let n = 0;
    for (let i = 0; i < G.enemies.length; i++) {
      if (G.enemies[i].targetId === id) n += 1;
    }
    return n;
  }

  function pickBalancedTarget(x, y) {
    let best = null;
    let bestCount = Infinity;
    let bestDist = Infinity;
    for (let i = 0; i < G.players.length; i++) {
      const q = G.players[i];
      if (q.down || q.dead) continue;
      const count = enemiesTargeting(q.id);
      const d = dist2(x, y, q.x, q.y);
      // 先看“已经被几只怪盯上”，数量相同才比距离，保证分摊均匀
      if (count < bestCount || (count === bestCount && d < bestDist)) {
        bestCount = count;
        bestDist = d;
        best = q;
      }
    }
    return best;
  }

  function enemyTarget(e) {
    let t = null;
    for (let i = 0; i < G.players.length; i++) {
      if (G.players[i].id === e.targetId) { t = G.players[i]; break; }
    }
    if (t && !t.down && !t.dead) return t;
    t = pickBalancedTarget(e.x, e.y);
    e.targetId = t ? t.id : -1;
    return t;
  }

  function moveChase(e, dt) {
    const p = enemyTarget(e);
    if (!p) return;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    e.x += (dx / d) * e.speed * dt;
    e.y += (dy / d) * e.speed * dt;
  }

  function moveShooter(e, dt) {
    const p = enemyTarget(e);
    if (!p) return;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d;
    const uy = dy / d;

    let radial = 0;
    if (d < 520) radial = -1;
    else if (d > 820) radial = 1;

    e.x += (ux * radial * e.speed - uy * e.strafe * e.speed * 0.6) * dt;
    e.y += (uy * radial * e.speed + ux * e.strafe * e.speed * 0.6) * dt;
    clampEnemy(e);

    e.fireCd -= dt;
    if (e.fireCd <= 0) {
      e.fireCd = rand(1.7, 2.4);
      fireFoeBullet(e.x, e.y, ux, uy, 420, 14, 15);
      Sound.foeShot();
    }
  }

  function moveBoss(e, dt) {
    const p = enemyTarget(e);
    if (!p) return;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d;
    const uy = dy / d;

    // 三阶段：60% 进二阶段（螺旋弹幕 + 加速），30% 进三阶段（召唤 + 更快）
    const ratio = e.hp / e.maxHp;
    if (ratio < 0.55 && e.phase < 2) {
      e.phase = 2;
      G.shake = 24;
      G.msg = "OVERSEER  II";
      G.msgTimer = 1.6;
      addBurst(e.x, e.y, e.color, 34, 620, 9);
      Sound.bossPhase();
    }
    if (ratio < 0.28 && e.phase < 3) {
      e.phase = 3;
      G.shake = 28;
      G.msg = "OVERSEER  III";
      G.msgTimer = 1.6;
      addBurst(e.x, e.y, e.color, 44, 720, 10);
      Sound.bossPhase();
      for (let k = 0; k < 2; k++) {
        spawnEnemy("shooter", e.x + rand(-180, 180), e.y + rand(-180, 180));
      }
    }

    const speedMul = e.phase === 3 ? 1.35 : (e.phase === 2 ? 1.15 : 1);
    const boost = e.chargeTime > 0 ? 4.2 : 1;
    e.x += ux * e.speed * speedMul * boost * dt;
    e.y += uy * e.speed * speedMul * boost * dt;
    clampEnemy(e);

    e.chargeTime = Math.max(0, e.chargeTime - dt);
    e.chargeCd -= dt;
    if (e.chargeCd <= 0 && d < 1500) {
      e.chargeCd = e.phase >= 2 ? 5.5 : 7;
      e.chargeTime = 0.7;
      Sound.bossCharge();
    }

    // 环形弹幕
    e.burstCd -= dt;
    if (e.burstCd <= 0) {
      e.burstCd = e.phase === 1 ? 2.6 : (e.phase === 2 ? 2.1 : 1.8);
      const count = 10 + e.phase * 2;
      for (let k = 0; k < count; k++) {
        const a = (Math.PI * 2 * k) / count + e.rot;
        fireFoeBullet(e.x, e.y, Math.cos(a), Math.sin(a), 320 + e.phase * 20, 11, 16);
      }
      Sound.bossBurst();
    }

    // 二阶段起：双螺旋
    if (e.phase >= 2) {
      e.spiralCd -= dt;
      if (e.spiralCd <= 0) {
        e.spiralCd = 0.18;
        e.spiralAngle += 0.42;
        for (let k = 0; k < 2; k++) {
          const a = e.spiralAngle + k * Math.PI;
          fireFoeBullet(e.x, e.y, Math.cos(a), Math.sin(a), 300, 9, 12);
        }
      }
    }

    // 三阶段：召唤小怪
    if (e.phase >= 3) {
      e.summonCd -= dt;
      if (e.summonCd <= 0) {
        e.summonCd = 8;
        for (let k = 0; k < 2; k++) {
          spawnEnemy("normal", e.x + rand(-160, 160), e.y + rand(-160, 160));
        }
        addBurst(e.x, e.y, COL.enemy, 16, 380, 6);
      }
    }
  }

  function updateEnemies(dt) {
    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const e = G.enemies[i];
      if (!e) continue;

      e.rot += e.spin * dt;
      e.hit = Math.max(0, e.hit - dt * 6);

      if (G.state !== "playing") continue;

      // 燃烧 DoT
      if (e.burn > 0) {
        e.burn -= dt;
        e.hp -= e.burnDps * dt;
        if (e.hp <= 0) {
          killEnemy(e, e.burnOwner);
          continue;
        }
      }

      // 减速
      if (e.slow > 0) e.slow = Math.max(0, e.slow - dt);
      e.speed = e.baseSpeed * (e.slow > 0 ? 1 - e.slowFactor : 1);

      if (e.type === "shooter") moveShooter(e, dt);
      else if (e.type === "boss") moveBoss(e, dt);
      else moveChase(e, dt);

      pushOutOfObstacles(e, e.r * 0.9);

      // 撞到任意一名存活玩家
      const touch = e.r + CFG.playerR * 0.85;
      let hitPlayer = null;
      for (let j = 0; j < G.players.length; j++) {
        const q = G.players[j];
        if (q.down) continue;
        if (dist2(q.x, q.y, e.x, e.y) < touch * touch) { hitPlayer = q; break; }
      }
      if (hitPlayer) {
        const wasHurt = hitPlayer.hurtCd > 0 || hitPlayer.invuln > 0;
        damagePlayer(hitPlayer, e.dmg);
        if (G.state !== "playing") return;
        if (!wasHurt) {
          addBurst(e.x, e.y, e.color, 10, 380, 6);
          if (e.type !== "boss") {
            G.enemies.splice(i, 1);
            continue;
          }
          // Boss 撞击把玩家弹开
          const nx = hitPlayer.x - e.x;
          const ny = hitPlayer.y - e.y;
          const nl = Math.hypot(nx, ny) || 1;
          hitPlayer.x = clamp(hitPlayer.x + (nx / nl) * 90, -arenaR() + 90, arenaR() - 90);
          hitPlayer.y = clamp(hitPlayer.y + (ny / nl) * 90, -arenaR() + 90, arenaR() - 90);
        }
      }
    }
  }

  function updateFoeBullets(dt) {
    for (let i = G.foeBullets.length - 1; i >= 0; i--) {
      const b = G.foeBullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      let dead = b.life <= 0 || Math.abs(b.x) > arenaR() * 1.5 || Math.abs(b.y) > arenaR() * 1.5;
      if (!dead && hitsObstacle(b.x, b.y, b.r)) dead = true;

      if (!dead) {
        const reach = b.r + CFG.playerR * 0.8;
        for (let j = 0; j < G.players.length; j++) {
          const q = G.players[j];
          if (q.down || q.dead || q.invuln > 0 || q.hurtCd > 0) continue;
          if (dist2(b.x, b.y, q.x, q.y) < reach * reach) {
            damagePlayer(q, b.dmg);
            // gameOver() 会清空 G.foeBullets，此时不能继续遍历
            if (G.state !== "playing") return;
            dead = true;
            break;
          }
        }
      }

      if (dead) G.foeBullets.splice(i, 1);
    }
  }

  function updatePickups(dt) {
    for (let i = G.pickups.length - 1; i >= 0; i--) {
      const k = G.pickups[i];
      k.t += dt;
      k.life -= dt;

      if (k.life <= 0) {
        G.pickups.splice(i, 1);
        continue;
      }

      const p = nearestPlayer(k.x, k.y);
      if (!p) continue;

      const reach = magnetRange(p);
      const d2v = dist2(p.x, p.y, k.x, k.y);

      // 磁力：范围内道具被拉向玩家
      if (d2v < (reach * 2.5) * (reach * 2.5)) {
        const d = Math.sqrt(d2v) || 1;
        const pull = 620 * dt;
        k.x += ((p.x - k.x) / d) * pull;
        k.y += ((p.y - k.y) / d) * pull;
      }

      if (d2v < reach * reach) {
        if (k.kind === "heal") {
          p.hp = Math.min(p.maxHp, p.hp + 25);
          addText("+25 HP", k.x, k.y, COL.heal, 18);
          Sound.heal();
        } else {
          p.overdrive = CFG.overdriveTime;
          addText("OVERDRIVE", k.x, k.y, COL.overdrive, 20);
          Sound.pickup();
        }
        addBurst(k.x, k.y, k.kind === "heal" ? COL.heal : COL.overdrive, 16, 320, 5);
        G.pickups.splice(i, 1);
      }
    }
  }

  function updateWave(dt) {
    if (G.waveBreak > 0) {
      G.waveBreak -= dt;
      if (G.waveBreak <= 0) startWave(G.wave + 1);
      return;
    }

    if (G.waveSpawned < G.waveQuota) {
      G.spawnTimer -= dt;
      if (G.spawnTimer <= 0) {
        G.spawnTimer = spawnInterval();
        spawnNext();
        G.waveSpawned++;
      }
    } else if (G.enemies.length === 0) {
      const bonus = 50 * G.wave;
      G.score += bonus;
      G.msg = "WAVE CLEAR   +" + bonus;
      G.msgTimer = 2;
      Sound.waveClear();
      G.waveBreak = CFG.waveBreak;
      for (let i = 0; i < G.players.length; i++) {
        if (!G.versus) awardXp(G.players[i], 30 + G.wave * 6);
      }
    }
  }

  function updateLowHp(dt) {
    const p = G.player;
    if (p.hp > 0 && p.hp <= CFG.lowHp) {
      G.lowHpTimer -= dt;
      if (G.lowHpTimer <= 0) {
        G.lowHpTimer = 0.95;
        Sound.heartbeat();
      }
    } else {
      G.lowHpTimer = 0;
    }
  }

  function updateParticles(dt) {
    for (let i = G.particles.length - 1; i >= 0; i--) {
      const q = G.particles[i];
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vx *= 0.94;
      q.vy *= 0.94;
      q.life -= dt;
      if (q.life <= 0) G.particles.splice(i, 1);
    }
  }

  function updateTexts(dt) {
    for (let i = G.texts.length - 1; i >= 0; i--) {
      const t = G.texts[i];
      t.y += t.vy * dt;
      t.vy *= 0.92;
      t.life -= dt;
      if (t.life <= 0) G.texts.splice(i, 1);
    }
  }

  function addBurst(x, y, color, count, speed, size) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const v = speed * rand(0.35, 1.25);
      G.particles.push({
        x: x, y: y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: rand(0.35, 0.75),
        maxLife: 0.75,
        size: size * rand(0.6, 1.5),
        color: color
      });
    }
    if (G.particles.length > CFG.maxParticles) {
      G.particles.splice(0, G.particles.length - CFG.maxParticles);
    }
  }

  function addText(text, x, y, color, size) {
    G.texts.push({
      text: text, x: x, y: y,
      vy: -70, life: 0.85, maxLife: 0.85,
      color: color, size: size || 16
    });
    if (G.texts.length > 90) G.texts.shift();
  }

  /* ============================== 渲染 ============================== */

  function render() {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);

    ctx.fillStyle = bgGrad || "#03050a";
    ctx.fillRect(0, 0, view.w, view.h);
    drawStars();

    ctx.save();
    if (G.shake > 0.2) {
      ctx.translate(rand(-1, 1) * G.shake, rand(-1, 1) * G.shake);
    }

    drawArena();

    if (G.state !== "menu" && G.state !== "lobby") {
      drawPickups();
      drawFoeBullets();
      drawEnemies();
      drawBullets();
      drawPlayer();
      drawParticles();
      drawTexts();
    }

    ctx.restore();

    if (G.flash > 0) drawDamageFlash();
    drawLowHpVignette();

    if (G.state === "playing" || G.state === "paused" || G.panelOpen) drawHud();
    if (G.boss) drawBossBar(G.boss);
    drawOffscreenMarkers();
    drawMinimap();
    drawCrosshair();

    if (G.state === "menu") drawMenu();
    else if (G.state === "lobby") {      drawLobby();
      if (G.colorOpen) drawColorPicker();
    }
    else {
      if (G.panelOpen) drawTalents();
      else if (G.localPaused) drawPause();
      else if (G.state === "paused") drawPause();
      else if (G.state === "matchOver") drawMatchOver();
      else if (G.state === "dead") drawGameOver();
    }

    if (G.state === "menu" && G.codexOpen) drawCodex();

    if (G.hostWait) {
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,210,120,0.92)";
      ctx.font = "700 " + Math.round(clamp(view.h / 45, 16, 24)) + "px " + MONO;
      ctx.fillText("等待服务器响应…", view.w / 2, view.h * 0.08);
      ctx.textAlign = "left";
    }

    if (Net.reconnecting) {
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,150,150,0.95)";
      ctx.font = "700 " + Math.round(clamp(view.h / 45, 16, 24)) + "px " + MONO;
      ctx.fillText("连接断开，正在重连…", view.w / 2, view.h * 0.15);
      ctx.textAlign = "left";
    }

    // 有人加入/离开/房主顺延：所有界面（大厅、游戏、结算）都盖在最上层
    if (G.noticeTimer > 0 && G.notice) {
      ctx.textAlign = "center";
      const nx = view.w / 2;
      const ny = G.state === "lobby" ? view.h * 0.72 : view.h * 0.13;
      const nfs = Math.round(clamp(view.h / 42, 15, 24));
      ctx.font = "700 " + nfs + "px " + MONO;
      const tw = ctx.measureText(G.notice).width;
      ctx.fillStyle = "rgba(4,10,20,0.78)";
      ctx.fillRect(nx - tw / 2 - 16, ny - nfs - 6, tw + 32, nfs + 18);
      ctx.fillStyle = "rgba(150,235,255,0.98)";
      ctx.fillText(G.notice, nx, ny);
      ctx.textAlign = "left";
    }
  }

  /** 多人时右下角小地图：玩家、敌人、Boss 一眼可见（对抗模式尤其有用） */
  function drawMinimap() {
    if (!G.coop && !G.versus) return;
    if (G.state !== "playing" && G.state !== "paused") return;

    const size = Math.min(150, view.w * 0.17);
    const pad = 18;
    const x = view.w - size - pad;
    const y = view.h - size - pad;
    const R = arenaR();

    ctx.save();
    ctx.fillStyle = "rgba(4,8,16,0.74)";
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = "rgba(120,190,255,0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, size, size);

    ctx.beginPath();
    ctx.rect(x, y, size, size);
    ctx.clip();

    const half = size / 2;
    function mx(wx) { return x + half + (wx / R) * half; }
    function my(wy) { return y + half + (wy / R) * half; }

    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      const s = e.type === "boss" ? 5 : 2;
      ctx.fillStyle = rgba(e.color || COL.enemy, 0.85);
      ctx.fillRect(mx(e.x) - s / 2, my(e.y) - s / 2, s, s);
    }

    for (let i = 0; i < G.obstacles.length; i++) {
      const b = G.obstacles[i];
      ctx.fillStyle = "rgba(90,140,200,0.35)";
      ctx.fillRect(mx(b.x - b.w / 2), my(b.y - b.h / 2),
        Math.max(2, (b.w / R) * (size / 2)), Math.max(2, (b.h / R) * (size / 2)));
    }

    for (let i = 0; i < G.players.length; i++) {
      const p = G.players[i];
      if (p.dead) continue;
      ctx.fillStyle = i === G.localIndex ? COL.white : (p.color || PLAYER_COLORS[i % PLAYER_COLORS.length]);
      ctx.beginPath();
      ctx.arc(mx(p.x), my(p.y), 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawStars() {
    const t = G.time;
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const a = s.a * (0.6 + 0.4 * Math.sin(t * 0.8 + s.p));
      ctx.fillStyle = "rgba(180,220,255," + a.toFixed(3) + ")";
      ctx.fillRect(s.x * view.w, s.y * view.h, s.r, s.r);
    }
  }

  function drawArena() {
    const left = sx(-arenaR());
    const top = sy(-arenaR());
    const size = arenaR() * 2 * view.scale;

    ctx.fillStyle = COL.floor;
    ctx.fillRect(left, top, size, size);

    ctx.strokeStyle = COL.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -5; i <= 5; i++) {
      const o = i * 400;
      ctx.moveTo(sx(o), sy(-arenaR()));
      ctx.lineTo(sx(o), sy(arenaR()));
      ctx.moveTo(sx(-arenaR()), sy(o));
      ctx.lineTo(sx(arenaR()), sy(o));
    }
    ctx.stroke();

    // 对抗场地障碍（四象限镜像）
    for (let i = 0; i < G.obstacles.length; i++) {
      const b = G.obstacles[i];
      const x = sx(b.x - b.w / 2);
      const y = sy(b.y - b.h / 2);
      const w = b.w * view.scale;
      const h = b.h * view.scale;
      ctx.fillStyle = "rgba(16,26,42,0.96)";
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "rgba(120,190,255,0.45)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
      ctx.strokeStyle = "rgba(18,228,255,0.20)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 6, y + 6, Math.max(0, w - 12), Math.max(0, h - 12));
    }

    const pulse = 0.45 + 0.25 * Math.sin(G.time * 1.6);
    ctx.strokeStyle = rgba(COL.player, pulse.toFixed(3));
    ctx.lineWidth = 2;
    ctx.strokeRect(left, top, size, size);
  }

  const PLAYER_COLORS = [COL.player, "#ffb02e"];

  function drawPlayer() {
    for (let i = 0; i < G.players.length; i++) {
      drawOnePlayer(G.players[i], i);
    }
  }

  function drawOnePlayer(p, index) {
    if (!p || p.dead) return;
    const px = sx(p.x);
    const py = sy(p.y);
    const R = CFG.playerR * view.scale;
    const color = p.color || PLAYER_COLORS[index % PLAYER_COLORS.length];

    if (p.down) {
      // 倒地：半透明 + 救援进度环
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (p.revive > 0) {
        ctx.strokeStyle = COL.heal;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(px, py, R + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.revive / 2));
        ctx.stroke();
      }
      return;
    }

    drawGlow(px, py, R * 2.4, color, p.invuln > 0 ? 0.9 : 0.5);

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(p.aim);

    ctx.fillStyle = COL.gun;
    ctx.fillRect(R * 0.35, -R * 0.09, R * 0.95, R * 0.18);

    ctx.fillStyle = (G.state === "dead") ? "#4a5260" : color;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#031018";
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.15, 0, Math.PI * 2);
    ctx.fill();

    if (p.overdrive > 0) {
      ctx.strokeStyle = rgba(COL.overdrive, 0.8);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();

    // 本地玩家标记
    if (index === G.localIndex) {
      ctx.strokeStyle = rgba(COL.white, 0.55);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, R + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawEnemies() {
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      const px = sx(e.x);
      const py = sy(e.y);
      if (px < -80 || px > view.w + 80 || py < -80 || py > view.h + 80) continue;
      const size = e.r * view.scale * 1.12;
      const isBoss = e.type === "boss";

      drawGlow(px, py, size * (isBoss ? 2.4 : 1.5), e.color, isBoss ? 0.85 : 0.45);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(e.rot);

      const flash = clamp(e.hit, 0, 1) * 0.55;
      ctx.fillStyle = e.color;
      ctx.fillRect(-size / 2, -size / 2, size, size);
      if (flash > 0.02) {
        ctx.fillStyle = "rgba(255,255,255," + flash.toFixed(3) + ")";
        ctx.fillRect(-size / 2, -size / 2, size, size);
      }

      // 燃烧 / 减速状态
      if (e.burn > 0) {
        ctx.fillStyle = "rgba(255,122,26," + (0.22 + 0.18 * Math.sin(G.time * 18)).toFixed(3) + ")";
        ctx.fillRect(-size / 2, -size / 2, size, size);
      }
      if (e.slow > 0) {
        ctx.strokeStyle = "rgba(127,200,255,0.9)";
        ctx.lineWidth = 2;
        ctx.strokeRect(-size / 2 - 3, -size / 2 - 3, size + 6, size + 6);
      }

      if (isBoss) {
        // 内层反向旋转的芯 + 外圈，和普通小怪区分开
        ctx.rotate(-e.rot * 2.3);
        ctx.fillStyle = "#2a0310";
        ctx.fillRect(-size * 0.27, -size * 0.27, size * 0.54, size * 0.54);
        ctx.fillStyle = rgba(e.color, 0.95);
        ctx.fillRect(-size * 0.14, -size * 0.14, size * 0.28, size * 0.28);
        if (flash > 0.02) {
          ctx.fillStyle = "rgba(255,255,255," + flash.toFixed(3) + ")";
          ctx.fillRect(-size * 0.14, -size * 0.14, size * 0.28, size * 0.28);
        }
      } else {
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (isBoss) {
        // 阶段环：一阶段 1 圈，三阶段 3 圈
        for (let r = 0; r < e.phase; r++) {
          ctx.strokeStyle = rgba(e.color, 0.5 - r * 0.1);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, size * (0.85 + r * 0.16), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (isBoss) {
        // 血条在世界绘制之后统一画（见 render），避免被视口剔除
      } else if (e.hp < e.maxHp) {
        const w = size * 1.5;
        const h = 4;
        const bx = px - w / 2;
        const by = py - size * 0.8 - 10;
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        ctx.fillRect(bx, by, w, h);
        ctx.fillStyle = e.color;
        ctx.fillRect(bx, by, w * clamp(e.hp / e.maxHp, 0, 1), h);
      }
    }
  }

  function drawBossBar(boss) {
    const w = Math.min(680, view.w * 0.62);
    const h = 14;
    const x = (view.w - w) / 2;
    const y = 26;
    const pct = clamp(boss.hp / boss.maxHp, 0, 1);

    ctx.fillStyle = "rgba(6,10,20,0.85)";
    ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    ctx.fillStyle = "rgba(30,20,30,1)";
    ctx.fillRect(x, y, w, h);

    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, COL.boss);
    grad.addColorStop(1, COL.enemy);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w * pct, h);

    ctx.fillStyle = "rgba(255,220,230,0.9)";
    ctx.font = "700 14px " + MONO;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    const phase = boss.phase || 1;
    const title = phase === 3 ? "OVERSEER  III" : (phase === 2 ? "OVERSEER  II" : "OVERSEER");
    ctx.fillText(title + "   " + Math.ceil(boss.hp), view.w / 2, y + h + 18);

    // 阶段指示点
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < phase ? COL.boss : "rgba(120,40,60,0.5)";
      ctx.fillRect(x + w - 6 - i * 14, y - 12, 9, 5);
    }
    ctx.textAlign = "left";
  }

  function drawBullets() {
    for (let i = 0; i < G.bullets.length; i++) {
      const b = G.bullets[i];
      const px = sx(b.x);
      const py = sy(b.y);
      if (px < -40 || px > view.w + 40 || py < -40 || py > view.h + 40) continue;
      const r = Math.max(4, 11 * view.scale);
      drawGlow(px, py, r * 3.2, COL.bullet, 0.75);
      ctx.fillStyle = COL.bullet;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFoeBullets() {
    for (let i = 0; i < G.foeBullets.length; i++) {
      const b = G.foeBullets[i];
      const px = sx(b.x);
      const py = sy(b.y);
      if (px < -50 || px > view.w + 50 || py < -50 || py > view.h + 50) continue;
      const r = Math.max(4, b.r * view.scale * 1.5);
      drawGlow(px, py, r * 3.4, COL.foeBullet, 0.8);
      ctx.fillStyle = COL.foeBullet;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#2a0208";
      ctx.beginPath();
      ctx.arc(px, py, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPickups() {
    for (let i = 0; i < G.pickups.length; i++) {
      const k = G.pickups[i];
      const bob = Math.sin(k.t * 2.5) * 9;
      const px = sx(k.x);
      const py = sy(k.y + bob);
      if (px < -60 || px > view.w + 60 || py < -60 || py > view.h + 60) continue;
      const r = Math.max(9, 26 * view.scale * (1 + Math.sin(k.t * 5) * 0.12));
      const color = k.kind === "heal" ? COL.heal : COL.overdrive;
      const alpha = k.life < 4 ? (0.35 + 0.65 * Math.abs(Math.sin(k.life * 8))) : 1;

      drawGlow(px, py, r * 3, color, alpha * 0.8);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#04120a";
      ctx.font = "700 " + Math.round(Math.max(11, r * 1.2)) + "px " + MONO;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(k.kind === "heal" ? "+" : "»", px, py + 1);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  function drawParticles() {
    for (let i = 0; i < G.particles.length; i++) {
      const q = G.particles[i];
      const px = sx(q.x);
      const py = sy(q.y);
      if (px < -20 || px > view.w + 20 || py < -20 || py > view.h + 20) continue;
      const a = clamp(q.life / q.maxLife, 0, 1);
      ctx.globalAlpha = Math.min(1, a * 1.4);
      ctx.fillStyle = q.color;
      const s = Math.max(1, q.size * view.scale);
      ctx.fillRect(px - s / 2, py - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  function drawTexts() {
    ctx.textAlign = "center";
    for (let i = 0; i < G.texts.length; i++) {
      const t = G.texts[i];
      const px = sx(t.x);
      const py = sy(t.y);
      if (px < -8 || px > view.w + 8 || py < -8 || py > view.h + 8) continue;
      const a = clamp(t.life / t.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = t.color;
      ctx.font = "700 " + Math.round(t.size * clamp(view.scale * 4.2, 0.8, 1.5)) + "px " + MONO;
      ctx.fillText(t.text, px, py);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
  }

  function drawDamageFlash() {
    const a = Math.min(0.5, G.flash * 0.5);
    const grad = ctx.createRadialGradient(
      view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.25,
      view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.72
    );
    grad.addColorStop(0, "rgba(255,20,80,0)");
    grad.addColorStop(1, "rgba(255,20,80," + a.toFixed(3) + ")");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, view.w, view.h);
  }

  function drawLowHpVignette() {
    const p = G.player;
    if (!p || G.state !== "playing" || p.hp > CFG.lowHp) return;
    const intensity = (1 - p.hp / CFG.lowHp) * (0.55 + 0.45 * Math.sin(G.time * 5));
    const grad = ctx.createRadialGradient(
      view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.2,
      view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.7
    );
    grad.addColorStop(0, "rgba(255,0,40,0)");
    grad.addColorStop(1, "rgba(255,0,40," + (0.28 * intensity).toFixed(3) + ")");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, view.w, view.h);
  }

  /* ============================== HUD ============================== */

  /** 对抗认输：永久离场，剩最后一人时直接结算 */
  function surrenderPlayer(p) {
    if (!G.versus || G.state !== "playing" || !p || p.surrendered) return false;
    p.surrendered = true;
    p.hp = 0;
    p.dead = true;
    p.down = false;
    p.respawn = 0;
    addBurst(p.x, p.y, COL.player, 24, 520, 7);

    let remaining = -1;
    let aliveCount = 0;
    for (let i = 0; i < G.players.length; i++) {
      if (G.players[i].surrendered) continue;
      aliveCount += 1;
      remaining = i;
    }
    if (aliveCount <= 1) {
      if (aliveCount === 1) {
        G.matchWinner = remaining;
      } else {
        let best = 0;
        for (let i = 0; i < G.players.length; i++) {
          if ((G.players[i].score || 0) > (G.players[best].score || 0)) best = i;
        }
        G.matchWinner = best;
      }
      G.state = "matchOver";
      Sound.over();
    }
    return true;
  }

  function drawHud() {
    const hs = clamp(view.h / 900, 0.78, 1.3);
    // 认输观战时 G.player 指向领先者，HUD 仍显示自己的数据
    const p = G.players[G.localIndex] || G.player;
    if (!p) return;

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    // 分数（对抗模式显示自己的分数）
    const shownScore = (G.versus && p) ? (p.score || 0) : G.score;
    ctx.fillStyle = COL.text;
    ctx.font = "700 " + Math.round(36 * hs) + "px " + MONO;
    ctx.fillText(pad(shownScore, 6), 40, 58 * hs + 10);

    ctx.font = "600 " + Math.round(17 * hs) + "px " + MONO;
    ctx.fillStyle = "rgba(200,228,255,0.7)";
    const bestForMode = G.mode === "daily" ? G.dailyBest : G.best;
    ctx.fillText("WAVE " + G.wave + "   KILLS " + G.kills + "   BEST " + pad(bestForMode, 6), 42, 86 * hs + 10);

    // 对抗模式：右上角计分板
    if (G.versus) {
      ctx.textAlign = "right";
      ctx.font = "700 " + Math.round(16 * hs) + "px " + MONO;
      const sy0 = 58 * hs + 10;
      for (let i = 0; i < G.players.length; i++) {
        const q = G.players[i];
        const nm = q.name || ("P" + (i + 1));
        ctx.fillStyle = i === G.localIndex ? COL.player : "rgba(200,220,245,0.8)";
        ctx.fillText(nm + (q.surrendered ? "（认输）" : "") + "   " + (G.pvpScore[i] || 0) + " 杀   " + (q.score || 0), view.w - 40, sy0 + i * 22 * hs);
      }
      ctx.fillStyle = "rgba(160,185,215,0.75)";
      ctx.font = "600 " + Math.round(12 * hs) + "px " + MONO;
      ctx.fillText("先到 " + G.pvpTarget + " 杀", view.w - 40, sy0 + G.players.length * 22 * hs + 10 * hs);
      ctx.textAlign = "left";
    }

    const meNow = G.players[G.localIndex];
    if (G.versus && meNow && meNow.surrendered) {
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,200,140,0.95)";
      ctx.font = "700 " + Math.round(24 * hs) + "px " + MONO;
      ctx.fillText("你已认输，等待对局结束", view.w / 2, view.h * 0.52);
      ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
      ctx.fillStyle = "rgba(200,220,245,0.75)";
      ctx.fillText("Q 退出房间", view.w / 2, view.h * 0.52 + 26 * hs);
      ctx.textAlign = "left";
    } else if (G.versus && meNow && meNow.dead) {
      ctx.textAlign = "center";
      ctx.fillStyle = COL.foeBullet;
      ctx.font = "700 " + Math.round(24 * hs) + "px " + MONO;
      ctx.fillText("复活中 " + (meNow.respawn || 0).toFixed(1) + "s", view.w / 2, view.h * 0.52);
      ctx.textAlign = "left";
    }

    // 结束本局的投票提示
    if (G.vote) {
      const voted = (G.vote.yes || []).indexOf(Net.myId) >= 0;
      ctx.textAlign = "center";
      if (G.vote.all) {
        const left = Math.max(0, (G.vote.endsAt - Date.now()) / 1000);
        ctx.fillStyle = "rgba(255,220,140,0.96)";
        ctx.font = "700 " + Math.round(19 * hs) + "px " + MONO;
        ctx.fillText("全员同意，" + left.toFixed(1) + " 秒后结束本局", view.w / 2, view.h * 0.20);
        ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
        ctx.fillStyle = "rgba(200,220,245,0.85)";
        ctx.fillText("按 J 取消同意", view.w / 2, view.h * 0.20 + 26 * hs);
      } else {
        ctx.fillStyle = "rgba(255,220,140,0.96)";
        ctx.font = "700 " + Math.round(18 * hs) + "px " + MONO;
        ctx.fillText((G.vote.byName || "队友") + " 请求结束本局   " +
          (G.vote.yes || []).length + "/" + G.vote.total, view.w / 2, view.h * 0.20);
        ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
        ctx.fillStyle = "rgba(200,220,245,0.85)";
        ctx.fillText(voted ? "已同意，等待其他人…（J 取消同意）" : "K 同意   ·   J 拒绝",
          view.w / 2, view.h * 0.20 + 26 * hs);
      }
      ctx.textAlign = "left";
    }

    ctx.fillStyle = rgba(currentWeapon().color, 0.85);
    ctx.font = "600 " + Math.round(15 * hs) + "px " + MONO;
    const weaponHint = ownedWeapons().length > 1 ? "   ·   X 切换" : "";
    ctx.fillText(currentWeapon().name + weaponHint + (G.mode === "daily" ? "   ·   DAILY" : ""), 42, 86 * hs + 10 + 22 * hs);

    // 连击
    if (G.combo >= 2) {
      const mult = comboMult();
      const hue = mult >= 6 ? COL.boss : (mult >= 3 ? COL.overdrive : COL.player);
      ctx.fillStyle = hue;
      ctx.font = "800 " + Math.round(26 * hs) + "px " + MONO;
      ctx.fillText("COMBO " + G.combo + "   x" + mult, 42, 152 * hs + 10);

      const w = 180 * hs;
      const frac = clamp(G.comboTimer / comboWindow(), 0, 1);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(42, 162 * hs + 10, w, 4);
      ctx.fillStyle = hue;
      ctx.fillRect(42, 162 * hs + 10, w * frac, 4);
    }

    // 提示（开局 6 秒后淡出；Boss 血条占用顶部时让位）
    const hintA = clamp(1 - (G.playTime - 6) / 3, 0, 1);
    if (hintA > 0.01 && !G.boss) {
      ctx.globalAlpha = hintA;
      ctx.textAlign = "right";
      ctx.fillStyle = "rgba(150,175,205,0.65)";
      ctx.font = "600 " + Math.round(13 * hs) + "px " + MONO;
      ctx.fillText("WASD 移动 · 鼠标瞄准 · 左键/空格 开火 · SHIFT 冲刺 · ESC 暂停 · M 静音" +
        (Net.serverSim ? " · K 结束本局" : "") + (G.versus ? " · Y 认输" : ""), view.w - 40, 44 * hs);
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";
    }

    // 血条
    const barW = 300 * hs;
    const barH = 22 * hs;
    const bx = 40;
    const by = view.h - 74 * hs;

    // 经验条 + 升级按钮
    const xpY = by - 26 * hs;
    ctx.fillStyle = "rgba(4,8,16,0.9)";
    ctx.fillRect(bx - 4, xpY - 4, barW + 8, 10 * hs + 8);
    ctx.fillStyle = "rgba(22,28,40,1)";
    ctx.fillRect(bx, xpY, barW, 8 * hs);
    ctx.fillStyle = "#7fe3ff";
    ctx.fillRect(bx, xpY, barW * clamp(p.xp / p.xpNeed, 0, 1), 8 * hs);
    ctx.fillStyle = "rgba(180,205,235,0.8)";
    ctx.font = "600 " + Math.round(11 * hs) + "px " + MONO;
    ctx.fillText("LV " + p.level + "   " + Math.floor(p.xp) + " / " + p.xpNeed, bx, xpY - 8 * hs);

    G.upgradeButton = null;
    if (p.pending > 0) {
      const bw = 86 * hs;
      const bh = 22 * hs;
      const ux = bx + barW + 14 * hs;
      const uy = xpY - 12 * hs;
      const pulse = 0.65 + 0.35 * Math.sin(G.time * 6);
      ctx.fillStyle = "rgba(255,210,63," + (0.18 + 0.12 * pulse).toFixed(3) + ")";
      ctx.fillRect(ux, uy, bw, bh);
      ctx.strokeStyle = rgba(COL.overdrive, 0.9);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(ux, uy, bw, bh);
      ctx.fillStyle = COL.overdrive;
      ctx.font = "700 " + Math.round(12 * hs) + "px " + MONO;
      ctx.fillText("升级 V ×" + p.pending, ux + 8, uy + 15 * hs);
      G.upgradeButton = { x: ux, y: uy, w: bw, h: bh };
    }

    ctx.fillStyle = "rgba(4,8,16,0.9)";
    ctx.fillRect(bx - 4, by - 4, barW + 8, barH + 8);
    ctx.fillStyle = "rgba(22,28,40,1)";
    ctx.fillRect(bx, by, barW, barH);

    const pct = clamp(p.hp / p.maxHp, 0, 1);
    const hue = 130 * pct;
    ctx.fillStyle = "hsl(" + hue + ",100%,52%)";
    ctx.fillRect(bx, by, barW * pct, barH);

    ctx.fillStyle = "#04121a";
    ctx.font = "700 " + Math.round(14 * hs) + "px " + MONO;
    ctx.fillText("HP " + Math.ceil(p.hp) + " / " + p.maxHp, bx + 12, by + 15 * hs);

    // 力场护盾
    for (let i = 0; i < p.shield; i++) {
      ctx.fillStyle = COL.shield;
      ctx.fillRect(bx + barW - 16 - i * 18, by + 5, 11, barH - 10);
    }

    // 冲刺条
    const dy = by + barH + 9 * hs;
    const dashPct = 1 - p.dashCd / CFG.dashCooldown;
    ctx.fillStyle = "rgba(22,28,40,1)";
    ctx.fillRect(bx, dy, barW, 5 * hs);
    ctx.fillStyle = dashPct >= 1 ? COL.player : rgba(COL.player, 0.4);
    ctx.fillRect(bx, dy, barW * clamp(dashPct, 0, 1), 5 * hs);

    ctx.fillStyle = "rgba(150,175,205,0.55)";
    ctx.font = "600 " + Math.round(11 * hs) + "px " + MONO;
    ctx.fillText("SHIFT DASH", bx + barW + 10, dy + 5 * hs);

    // 强化剩余时间
    if (p.overdrive > 0) {
      ctx.fillStyle = COL.overdrive;
      ctx.font = "700 " + Math.round(15 * hs) + "px " + MONO;
      ctx.fillText("OVERDRIVE " + p.overdrive.toFixed(1) + "s", bx, dy + 26 * hs);
    }

    // 合作模式：队友状态
    if (G.players.length > 1) {
      let row = 0;
      for (let i = 0; i < G.players.length; i++) {
        if (i === G.localIndex) continue;
        const mate = G.players[i];
        const mw = 240 * hs;
        const mh = 14 * hs;
        const mx = 40;
        const my = by - 30 * hs - row * (mh + 12 * hs);
        row++;
        ctx.fillStyle = "rgba(4,8,16,0.9)";
        ctx.fillRect(mx - 3, my - 3, mw + 6, mh + 6);
        ctx.fillStyle = "rgba(22,28,40,1)";
        ctx.fillRect(mx, my, mw, mh);
        const pctM = mate.down ? 0 : clamp(mate.hp / mate.maxHp, 0, 1);
        ctx.fillStyle = mate.down ? COL.foeBullet : (mate.color || PLAYER_COLORS[i % PLAYER_COLORS.length]);
        ctx.fillRect(mx, my, mw * pctM, mh);
        ctx.fillStyle = mate.down ? "#ffd0d8" : "#cfe9ff";
        ctx.font = "600 " + Math.round(12 * hs) + "px " + MONO;
        const label = mate.down
          ? ("队友倒地  " + Math.max(0, 2 - mate.revive).toFixed(1) + "s")
          : ("P" + (i + 1) + "  HP " + Math.ceil(mate.hp));
        ctx.fillText(label, mx + 8, my + 11 * hs);
      }
    }

    // 中央消息
    if (G.msgTimer > 0 && G.msg) {
      const a = Math.min(1, G.msgTimer * 1.6);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = "center";
      ctx.fillStyle = G.bossActive ? COL.boss : COL.player;
      ctx.font = "800 " + Math.round(46 * hs) + "px " + MONO;
      ctx.fillText(G.msg, view.w / 2, view.h * 0.17);
      ctx.restore();
      ctx.textAlign = "left";
    }
  }

  function wrapText(text, x, y, maxWidth, lineHeight) {
    let line = "";
    let yy = y;
    for (let i = 0; i < text.length; i++) {
      const test = line + text[i];
      if (line.length > 0 && ctx.measureText(test).width > maxWidth) {
        ctx.fillText(line, x, yy);
        line = text[i];
        yy += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, yy);
  }

  function drawTalents() {
    ctx.fillStyle = "rgba(3,6,14,0.8)";
    ctx.fillRect(0, 0, view.w, view.h);

    const hs = clamp(view.h / 900, 0.8, 1.25);
    const cx = view.w / 2;
    const titleY = view.h * 0.15;

    ctx.textAlign = "center";
    ctx.fillStyle = COL.player;
    ctx.font = "800 " + Math.round(46 * hs) + "px " + MONO;
    ctx.fillText("选择一项强化", cx, titleY);

    ctx.fillStyle = "rgba(180,205,235,0.75)";
    ctx.font = "600 " + Math.round(15 * hs) + "px " + MONO;
    ctx.fillText("按 1 / 2 / 3 或点击卡片   ·   ESC 暂不选择", cx, titleY + 34 * hs);

    const count = G.cards.length;
    const gap = 22;
    const cardW = Math.min(310, (view.w - 140 - gap * (count - 1)) / count);
    const cardH = Math.min(268, view.h * 0.4);
    const totalW = cardW * count + gap * (count - 1);
    const startX = cx - totalW / 2;
    const cardY = view.h * 0.44 - cardH / 2;

    for (let i = 0; i < count; i++) {
      const card = G.cards[i];
      const x = startX + i * (cardW + gap);

      card.x = x;
      card.y = cardY;
      card.w = cardW;
      card.h = cardH;

      const hover = G.screen.x >= x && G.screen.x <= x + cardW &&
                    G.screen.y >= cardY && G.screen.y <= cardY + cardH;

      ctx.fillStyle = hover ? "rgba(18,30,48,0.98)" : "rgba(8,14,26,0.95)";
      ctx.fillRect(x, cardY, cardW, cardH);
      ctx.strokeStyle = hover ? card.color : rgba(card.color, 0.45);
      ctx.lineWidth = hover ? 3 : 1.5;
      ctx.strokeRect(x, cardY, cardW, cardH);
      ctx.fillStyle = card.color;
      ctx.fillRect(x, cardY, cardW, 5);

      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(160,190,220,0.6)";
      ctx.font = "700 " + Math.round(13 * hs) + "px " + MONO;
      ctx.fillText("0" + (i + 1), x + 18, cardY + 34 * hs);

      ctx.fillStyle = "#eaf4ff";
      ctx.font = "800 " + Math.round(25 * hs) + "px " + MONO;
      ctx.fillText(card.name, x + 18, cardY + 76 * hs);

      ctx.fillStyle = "rgba(190,210,235,0.85)";
      ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
      wrapText(card.desc, x + 18, cardY + 112 * hs, cardW - 36, 20 * hs);

      ctx.fillStyle = rgba(card.color, 0.95);
      ctx.font = "700 " + Math.round(13 * hs) + "px " + MONO;
      const owned = Math.max(0, card.level - 1);
      const footer = card.kind === "weapon"
        ? "解锁武器（X 切换）"
        : (card.max > 0
          ? ("已有 " + owned + " / " + card.max + " 层")
          : ("已有 " + owned + " 层 · 可继续叠加"));
      ctx.fillText(footer, x + 18, cardY + cardH - 20 * hs);
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(150,175,205,0.6)";
    ctx.font = "600 " + Math.round(13 * hs) + "px " + MONO;
    ctx.fillText("当前武器：" + currentWeapon().name, cx, cardY + cardH + 34 * hs);
    ctx.textAlign = "left";
  }

  function drawOffscreenMarkers() {
    const cx = view.w / 2;
    const cy = view.h / 2;
    const margin = 34;
    let drawn = 0;

    for (let i = 0; i < G.enemies.length && drawn < 12; i++) {
      const e = G.enemies[i];
      const px = sx(e.x);
      const py = sy(e.y);
      if (px > margin && px < view.w - margin && py > margin && py < view.h - margin) continue;

      const dx = px - cx;
      const dy = py - cy;
      const angle = Math.atan2(dy, dx);
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const rx = (view.w / 2 - margin) / Math.max(0.001, Math.abs(cosA));
      const ry = (view.h / 2 - margin) / Math.max(0.001, Math.abs(sinA));
      const dist = Math.min(rx, ry);
      const mx = cx + cosA * dist;
      const my = cy + sinA * dist;

      const isBoss = e.type === "boss";
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(angle);
      ctx.globalAlpha = isBoss ? 1 : 0.6;
      ctx.fillStyle = isBoss ? COL.boss : e.color;
      const s = isBoss ? 16 : 8;
      ctx.beginPath();
      ctx.moveTo(s, 0);
      ctx.lineTo(-s * 0.55, s * 0.75);
      ctx.lineTo(-s * 0.55, -s * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      drawn++;
    }
    ctx.globalAlpha = 1;
  }

  function drawCrosshair() {
    const mx = G.screenAim ? G.screen.x : sx(G.mouse.x);
    const my = G.screenAim ? G.screen.y : sy(G.mouse.y);
    ctx.strokeStyle = COL.player;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx - 18, my); ctx.lineTo(mx - 7, my);
    ctx.moveTo(mx + 7, my); ctx.lineTo(mx + 18, my);
    ctx.moveTo(mx, my - 18); ctx.lineTo(mx, my - 7);
    ctx.moveTo(mx, my + 7); ctx.lineTo(mx, my + 18);
    ctx.stroke();
    ctx.fillStyle = rgba(COL.player, 0.9);
    ctx.fillRect(mx - 1, my - 1, 2, 2);
  }

  /* ============================== 菜单 / 暂停 / 结算 ============================== */

  function drawColorPicker() {
    ctx.fillStyle = "rgba(3,6,14,0.86)";
    ctx.fillRect(0, 0, view.w, view.h);

    const cols = 6;
    const size = Math.min(58, view.w / 14);
    const gap = 14;
    const rows = Math.ceil(PALETTE.length / cols);
    const w = cols * (size + gap) - gap;
    const h = rows * (size + gap) - gap;
    const x0 = (view.w - w) / 2;
    const y0 = (view.h - h) / 2;

    const mine = myRoster();
    G.colorRects = [];

    for (let i = 0; i < PALETTE.length; i++) {
      const cx = x0 + (i % cols) * (size + gap);
      const cy = y0 + Math.floor(i / cols) * (size + gap);
      G.colorRects.push({ x: cx, y: cy, w: size, h: size, i: i });

      const other = Net.roster.some(function (m) { return m.color === i && m.id !== Net.myId; });
      ctx.globalAlpha = other ? 0.22 : 1;
      ctx.fillStyle = PALETTE[i];
      ctx.fillRect(cx, cy, size, size);
      ctx.globalAlpha = 1;

      if (other) {
        ctx.strokeStyle = "rgba(10,14,22,0.85)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx + 10, cy + 10);
        ctx.lineTo(cx + size - 10, cy + size - 10);
        ctx.moveTo(cx + size - 10, cy + 10);
        ctx.lineTo(cx + 10, cy + size - 10);
        ctx.stroke();
      }

      if (mine && mine.color === i) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3;
        ctx.strokeRect(cx - 3, cy - 3, size + 6, size + 6);
      }
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#e8f4ff";
    ctx.font = "700 " + Math.round(clamp(view.h / 45, 18, 26)) + "px " + MONO;
    ctx.fillText("选择颜色", view.w / 2, y0 - 28);
    ctx.fillStyle = "rgba(170,195,225,0.8)";
    ctx.font = "600 " + Math.round(clamp(view.h / 65, 13, 17)) + "px " + MONO;
    ctx.fillText("已被占用的颜色不能选 · ESC 关闭", view.w / 2, y0 + h + 34);
    ctx.textAlign = "left";
  }

  function ifaceLabel(name) {
    if (/radmin/i.test(name || "")) return "Radmin VPN";
    if (/tailscale|zerotier|hamachi|wireguard|vpn/i.test(name || "")) return "VPN";
    return "局域网";
  }

  /** 大厅里要展示的联机地址（跳过 169.254，最多 3 条） */
  function joinTargets() {
    const list = (Net.ipInfo && Net.ipInfo.length)
      ? Net.ipInfo
      : (Net.ips || []).map(function (ip) { return { ip: ip, name: "" }; });
    return list.filter(function (t) {
      return t.ip && t.ip.indexOf("169.254.") !== 0 && t.ip !== "127.0.0.1";
    }).slice(0, 3);
  }

  function joinUrlFor(target) {
    return "http://" + target.ip + ":" + Net.port + "/?lan=1";
  }

  function drawLobby() {
    ctx.fillStyle = "rgba(3,6,14,0.88)";
    ctx.fillRect(0, 0, view.w, view.h);

    const cx = view.w / 2;
    const hs = clamp(view.h / 900, 0.8, 1.2);
    ctx.textAlign = "center";
    ctx.fillStyle = COL.player;
    ctx.font = "800 " + Math.round(52 * hs) + "px " + MONO;
    ctx.fillText("局域网合作", cx, view.h * 0.13);

    ctx.font = "600 " + Math.round(15 * hs) + "px " + MONO;
    ctx.fillStyle = "rgba(180,205,235,0.8)";
    const hostText = (typeof location !== "undefined" && location.host) ? location.host : "127.0.0.1:8080";
    ctx.fillText(Net.status === "online" ? ("服务器 " + hostText) : (Net.message || "连接中…"), cx, view.h * 0.13 + 32 * hs);

    const targets = joinTargets();
    const primary = targets.length ? targets[0] : { ip: "127.0.0.1", name: "" };
    const joinUrl = joinUrlFor(primary);

    if (G.lobbyMode === "list") {
      const rooms = Net.rooms || [];
      if (rooms.length === 0) {
        ctx.fillStyle = "rgba(160,185,215,0.7)";
        ctx.font = "600 " + Math.round(16 * hs) + "px " + MONO;
        ctx.fillText("暂无房间 · 按 C 创建", cx, view.h * 0.33);
      } else {
        ctx.font = "600 " + Math.round(16 * hs) + "px " + MONO;
        const startY = view.h * 0.27;
        for (let i = 0; i < Math.min(rooms.length, 8); i++) {
          const r = rooms[i];
          const y = startY + i * 34 * hs;
          ctx.textAlign = "left";
          ctx.fillStyle = r.started ? "rgba(255,210,120,0.85)" : "rgba(200,228,255,0.92)";
          ctx.fillText(
            (i + 1) + ".  " + r.name + "    " + r.players + "/" + r.maxPlayers +
            "    " + (r.mode === "versus" ? "对抗" : "合作") +
            "   难度 " + difficultyName(r.difficulty) +
            (r.hostName ? "   房主 " + r.hostName : "") +
            (r.started ? "   进行中" : "   等待中") +
            (r.allowLate ? "  · 可中途加入" : ""),
            cx - 340 * hs, y
          );
          ctx.textAlign = "center";
        }
      }
      ctx.fillStyle = "rgba(160,185,215,0.75)";
      ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
      ctx.fillText("C 创建房间   ·   数字键加入   ·   ESC 返回主菜单", cx, view.h * 0.84);

      ctx.fillStyle = "rgba(255,210,120,0.7)";
      ctx.font = "600 " + Math.round(12.5 * hs) + "px " + MONO;
      ctx.fillText("异地联机：打开房主给的地址（含 VPN 地址），不要双方都开启动器",
        cx, view.h * 0.89);
    } else if (G.lobbyMode === "host") {
      const r = Net.room || {};
      const y = view.h * 0.30;
      ctx.fillStyle = "#eaf4ff";
      ctx.font = "700 " + Math.round(22 * hs) + "px " + MONO;
      ctx.fillText("房间「" + (r.name || "NEON 房间") + "」  #" + (r.id || "?") + "   人数 " + (r.players || 1) + "/" + Net.settings.maxPlayers, cx, y);
      ctx.fillStyle = "rgba(160,185,215,0.7)";
      ctx.font = "600 " + Math.round(13 * hs) + "px " + MONO;
      ctx.fillText("N 改房名", cx, y - 24 * hs);
      ctx.fillStyle = "rgba(200,228,255,0.85)";
      ctx.font = "600 " + Math.round(17 * hs) + "px " + MONO;
      ctx.fillText("模式：" + (Net.settings.mode === "versus" ? "对抗（互相伤害）" : "合作（一起刷怪）") + "   （M 切换）", cx, y + 46 * hs);
      ctx.fillText("难度：" + difficultyName(Net.settings.difficulty) + "   （1 轻松 / 2 标准 / 3 硬核）", cx, y + 80 * hs);
      ctx.fillText("人数上限：" + Net.settings.maxPlayers + "   （4 减 / 5 加）", cx, y + 114 * hs);
      ctx.fillText("中途加入：" + (Net.settings.allowLate ? "允许" : "禁止") + "   （G 切换）", cx, y + 148 * hs);

      ctx.fillStyle = COL.overdrive;
      ctx.font = "700 " + Math.round(20 * hs) + "px " + MONO;
      ctx.fillText("Enter 开始游戏   ·   ESC 解散房间", cx, y + 206 * hs);

      ctx.fillStyle = rgba(COL.heal, 0.9);
      ctx.font = "600 " + Math.round(15 * hs) + "px " + MONO;
      ctx.fillText("队友打开：" + joinUrl, cx, y + 250 * hs);

      let extra = 0;
      for (let i = 1; i < targets.length; i++) {
        extra += 1;
        ctx.fillStyle = "rgba(160,220,255,0.85)";
        ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
        ctx.fillText("或 " + joinUrlFor(targets[i]) + "  （" + ifaceLabel(targets[i].name) + "）",
          cx, y + (250 + extra * 22) * hs);
      }

      ctx.fillStyle = "rgba(255,210,120,0.8)";
      ctx.font = "600 " + Math.round(12.5 * hs) + "px " + MONO;
      ctx.fillText("同一局域网 / 同一 VPN 才能连；连不上先放行防火墙 TCP " + Net.port,
        cx, y + (272 + extra * 22) * hs);

      ctx.fillStyle = "rgba(160,185,215,0.8)";
      ctx.font = "600 " + Math.round(13 * hs) + "px " + MONO;
      ctx.fillText("M 模式 · N 房名 · G 中途加入 · 4/5 人数 · Enter 开始",
        cx, y + (296 + extra * 22) * hs);
    } else {
      const r = Net.room || {};
      ctx.fillStyle = "rgba(200,228,255,0.85)";
      ctx.font = "600 " + Math.round(18 * hs) + "px " + MONO;
      ctx.fillText("已加入「" + (r.name || "NEON 房间") + "」  #" + (r.id || "?"), cx, view.h * 0.34);
      ctx.fillText("模式 " + (r.mode === "versus" ? "对抗" : "合作") +
        "   难度 " + difficultyName(r.difficulty || 2) +
        "   人数 " + (r.players || 1) + "/" + (r.maxPlayers || 2), cx, view.h * 0.34 + 34 * hs);
      ctx.fillText("中途加入 " + (r.allowLate ? "允许" : "禁止"), cx, view.h * 0.34 + 64 * hs);

      ctx.fillStyle = COL.overdrive;
      ctx.fillText("等待房主开始…", cx, view.h * 0.40 + 42 * hs);

      ctx.fillStyle = rgba(COL.heal, 0.9);
      ctx.font = "600 " + Math.round(15 * hs) + "px " + MONO;
      ctx.fillText("房间地址：" + joinUrl, cx, view.h * 0.40 + 84 * hs);

      for (let i = 1; i < targets.length; i++) {
        ctx.fillStyle = "rgba(160,220,255,0.8)";
        ctx.font = "600 " + Math.round(13.5 * hs) + "px " + MONO;
        ctx.fillText("或 " + joinUrlFor(targets[i]) + "  （" + ifaceLabel(targets[i].name) + "）",
          cx, view.h * 0.40 + (106 + (i - 1) * 20) * hs);
      }

      ctx.fillStyle = "rgba(160,185,215,0.75)";
      ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
      ctx.fillText("ESC 离开房间", cx, view.h * 0.82);
    }

    if (G.lobbyMode !== "list" && Net.roster.length > 0) {
      const rx = view.w - 320 * hs;
      let ry = view.h * 0.30;
      ctx.textAlign = "left";
      ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
      ctx.fillStyle = "rgba(160,185,215,0.85)";
      ctx.fillText("房间成员", rx, ry - 20 * hs);
      for (let i = 0; i < Net.roster.length; i++) {
        const m = Net.roster[i];
        const y = ry + i * 26 * hs;
        ctx.fillStyle = PALETTE[m.color % PALETTE.length];
        ctx.fillRect(rx, y, 14 * hs, 14 * hs);
        ctx.fillStyle = m.id === Net.myId ? COL.player : "rgba(220,235,255,0.9)";
        ctx.fillText(m.name + (m.host ? "（房主）" : "") + (m.id === Net.myId ? "  ←你" : ""), rx + 22 * hs, y + 12 * hs);
      }
      ctx.fillStyle = "rgba(160,185,215,0.7)";
      ctx.fillText("P 改名   ·   C 换色", rx, ry + Net.roster.length * 26 * hs + 16 * hs);
      ctx.textAlign = "center";
    }

    if (Net.profileErrorTimer > 0) {
      ctx.fillStyle = "#ff7a90";
      ctx.font = "700 " + Math.round(15 * hs) + "px " + MONO;
      ctx.fillText(Net.profileError, cx, view.h * 0.90);
    }

    if (G.lobbyMsgTimer > 0 && G.lobbyMsg) {
      ctx.fillStyle = "rgba(255,210,120,0.95)";
      ctx.font = "700 " + Math.round(15 * hs) + "px " + MONO;
      ctx.fillText(G.lobbyMsg, cx, view.h * 0.86);
    }

    if (G.eventLog.length) {
      const ex = view.w - 320 * hs;
      const ey = view.h * 0.62;
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(160,185,215,0.65)";
      ctx.font = "600 " + Math.round(13 * hs) + "px " + MONO;
      ctx.fillText("房间动态", ex, ey);
      for (let i = 0; i < G.eventLog.length; i++) {
        ctx.fillStyle = "rgba(170,220,255,0.82)";
        ctx.fillText(G.eventLog[i], ex, ey + (i + 1) * 20 * hs);
      }
    }

    ctx.textAlign = "left";
  }

  function drawCodex() {
    ctx.fillStyle = "rgba(3,6,14,1)";
    ctx.fillRect(0, 0, view.w, view.h);

    const cx = view.w / 2;
    const hs = clamp(view.h / 900, 0.72, 1.05);

    ctx.textAlign = "center";
    ctx.fillStyle = COL.player;
    ctx.font = "800 " + Math.round(52 * hs) + "px " + MONO;
    ctx.fillText("图鉴", cx, view.h * 0.10);

    ctx.textAlign = "left";
    ctx.fillStyle = COL.overdrive;
    ctx.font = "700 " + Math.round(18 * hs) + "px " + MONO;
    ctx.fillText("武器", view.w * 0.07, view.h * 0.185);

    ctx.font = "600 " + Math.round(13 * hs) + "px " + MONO;
    const keys = [];
    for (const k in WEAPONS) keys.push(k);
    for (let i = 0; i < keys.length; i++) {
      const w = WEAPONS[keys[i]];
      const y = view.h * 0.185 + (i + 1) * 26 * hs;
      ctx.fillStyle = w.color;
      ctx.fillText(w.name, view.w * 0.07, y);
      ctx.fillStyle = "rgba(200,220,245,0.8)";
      ctx.fillText("伤害 " + w.damage + " ×" + w.count + "   间隔 " + w.interval + "s   穿透 " + w.pierce + "   " + w.desc,
        view.w * 0.07 + 110 * hs, y);
    }

    ctx.fillStyle = COL.overdrive;
    ctx.font = "700 " + Math.round(18 * hs) + "px " + MONO;
    ctx.fillText("天赋", view.w * 0.07, view.h * 0.395);

    ctx.font = "600 " + Math.round(12.5 * hs) + "px " + MONO;
    const perCol = Math.ceil(TALENTS.length / 2);
    for (let i = 0; i < TALENTS.length; i++) {
      const t = TALENTS[i];
      const col = Math.floor(i / perCol);
      const row = i % perCol;
      const x = view.w * 0.07 + col * view.w * 0.47;
      const y = view.h * 0.395 + (row + 1) * 22 * hs;
      ctx.fillStyle = t.color;
      ctx.fillText(t.name, x, y);
      ctx.fillStyle = "rgba(200,220,245,0.78)";
      ctx.fillText(t.desc + (t.max > 0 ? "  [上限 " + t.max + "]" : "  [无上限]"),
        x + 96 * hs, y);
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(160,185,215,0.7)";
    ctx.font = "600 " + Math.round(14 * hs) + "px " + MONO;
    ctx.fillText("T / ESC 关闭", cx, view.h * 0.95);
    ctx.textAlign = "left";
  }

  function drawMenu() {
    ctx.fillStyle = "rgba(3,6,14,0.74)";
    ctx.fillRect(0, 0, view.w, view.h);

    const cx = view.w / 2;
    const titleSize = Math.min(94, view.w / 11, view.h / 8);
    const cy = view.h / 2 - view.h * 0.14;

    ctx.textAlign = "center";

    ctx.fillStyle = COL.player;
    ctx.font = "800 " + Math.round(titleSize) + "px " + MONO;
    ctx.fillText("NEON", cx, cy);

    ctx.fillStyle = COL.enemy;
    ctx.fillText("SURVIVOR", cx, cy + titleSize * 1.04);

    ctx.fillStyle = "rgba(205,225,250,0.78)";
    ctx.font = "600 " + Math.round(clamp(view.h / 60, 14, 22)) + "px " + MONO;
    ctx.fillText("在霓虹竞技场里活下来", cx, cy + titleSize * 1.68);

    const line = Math.round(clamp(view.h / 62, 13, 19));
    ctx.font = "600 " + line + "px " + MONO;
    ctx.fillStyle = "rgba(160,185,215,0.82)";
    ctx.fillText("WASD 移动   ·   鼠标瞄准   ·   左键 / 空格 开火   ·   SHIFT 冲刺", cx, cy + titleSize * 2.45);
    ctx.fillText("ESC 暂停   ·   R 重开   ·   M 静音   ·   [ ] 音量   ·   F 全屏", cx, cy + titleSize * 2.45 + line * 1.7);
    ctx.fillStyle = COL.text;
    ctx.font = "700 " + Math.round(line * 1.35) + "px " + MONO;
    ctx.fillText("BEST  " + pad(G.best, 6), cx, cy + titleSize * 3.05);

    ctx.fillStyle = "rgba(160,185,215,0.85)";
    ctx.font = "600 " + Math.round(line * 0.95) + "px " + MONO;
    ctx.fillText("今日挑战 BEST  " + pad(G.dailyBest, 6) + "   （" + G.dateKey + " 固定种子）", cx, cy + titleSize * 3.05 + line * 1.6);

    if (Sound.muted) {
      ctx.fillStyle = "rgba(255,120,150,0.8)";
      ctx.font = "600 " + line + "px " + MONO;
      ctx.fillText("SOUND OFF", cx, cy + titleSize * 3.05 + line * 3.1);
    }

    const blink = 0.55 + 0.45 * Math.sin(G.time * 3);
    ctx.globalAlpha = blink;
    ctx.fillStyle = COL.white;
    ctx.font = "700 " + Math.round(line * 1.5) + "px " + MONO;
    ctx.fillText("空格 / Enter：标准模式", cx, cy + titleSize * 4.15);
    ctx.globalAlpha = 1;

    ctx.fillStyle = rgba(COL.overdrive, 0.9);
    ctx.font = "700 " + Math.round(line * 1.25) + "px " + MONO;
    ctx.fillText("按 D：每日挑战（所有人同一套敌人与天赋）", cx, cy + titleSize * 4.15 + line * 1.9);

    ctx.fillStyle = rgba(COL.heal, 0.9);
    ctx.fillText("按 L：局域网联机", cx, cy + titleSize * 4.15 + line * 3.3);

    ctx.fillStyle = rgba(COL.text, 0.75);
    ctx.fillText("按 T：天赋 / 武器图鉴", cx, cy + titleSize * 4.15 + line * 4.6);

    ctx.textAlign = "left";
  }

  function talentSummary() {
    const parts = [];
    for (let i = 0; i < TALENTS.length; i++) {
      const level = talentLevel(TALENTS[i].id);
      if (level > 0) parts.push(TALENTS[i].name + " " + level);
    }
    return parts.length ? parts.join("  ·  ") : "尚无天赋";
  }

  function drawPause() {
    ctx.fillStyle = "rgba(3,6,14,0.74)";
    ctx.fillRect(0, 0, view.w, view.h);

    const cx = view.w / 2;
    const cy = view.h / 2;

    ctx.textAlign = "center";
    ctx.fillStyle = COL.player;
    ctx.font = "800 " + Math.round(Math.min(72, view.w / 14)) + "px " + MONO;
    ctx.fillText("PAUSED", cx, cy - 60);

    ctx.fillStyle = "rgba(210,230,250,0.85)";
    ctx.font = "600 " + Math.round(clamp(view.h / 60, 14, 21)) + "px " + MONO;
    if (G.coop) {
      ctx.fillText("ESC / P 继续（世界仍在进行）      Q 离开房间", cx, cy + 10);
    } else {
      ctx.fillText("ESC / P 继续      R 重新开始      Q 退出到主菜单", cx, cy + 10);
    }
    ctx.fillText("音量 " + Math.round(Sound.volume * 100) + "%   （[ ] 调整）", cx, cy + 44);

    ctx.fillStyle = rgba(currentWeapon().color, 0.95);
    ctx.font = "700 " + Math.round(clamp(view.h / 62, 13, 19)) + "px " + MONO;
    ctx.fillText("武器：" + currentWeapon().name + "    种子 " + G.seed + (G.mode === "daily" ? "（每日挑战）" : ""), cx, cy + 92);

    ctx.fillStyle = "rgba(190,210,235,0.8)";
    ctx.fillText(talentSummary(), cx, cy + 126);
    ctx.textAlign = "left";
  }

  function drawMatchOver() {
    ctx.fillStyle = "rgba(2,4,10,0.8)";
    ctx.fillRect(0, 0, view.w, view.h);

    const cx = view.w / 2;
    const cy = view.h / 2;
    const big = Math.min(76, view.w / 15);

    ctx.textAlign = "center";
    ctx.fillStyle = COL.overdrive;
    ctx.font = "800 " + Math.round(big) + "px " + MONO;
    ctx.fillText("P" + (G.matchWinner + 1) + " WINS", cx, cy - big * 0.4);

    ctx.fillStyle = "#e8f4ff";
    ctx.font = "700 " + Math.round(big * 0.34) + "px " + MONO;
    for (let i = 0; i < G.players.length; i++) {
      const y = cy + big * 0.5 + i * big * 0.46;
      ctx.fillStyle = i === G.matchWinner ? COL.player : "rgba(200,220,245,0.8)";
      ctx.fillText((G.players[i].name || ("P" + (i + 1))) + "   " + (G.pvpScore[i] || 0) + " KILLS   " + (G.players[i].score || 0) + " PTS", cx, y);
    }

    ctx.fillStyle = COL.white;
    ctx.font = "700 " + Math.round(big * 0.28) + "px " + MONO;
    if (Net.role === "host") ctx.fillText("按 R 重开对抗局   ·   Q 离开房间", cx, cy + big * 2.2);
    else if (Net.role === "guest") ctx.fillText("等待房主按 R 重开   ·   Q 离开房间", cx, cy + big * 2.2);
    else ctx.fillText("按 R 重开", cx, cy + big * 2.2);
    ctx.textAlign = "left";
  }

  function drawGameOver() {
    ctx.fillStyle = "rgba(2,4,10,0.74)";
    ctx.fillRect(0, 0, view.w, view.h);

    const cx = view.w / 2;
    const cy = view.h / 2 - view.h * 0.11;
    const big = Math.min(80, view.w / 14);

    ctx.textAlign = "center";
    ctx.fillStyle = COL.enemy;
    ctx.font = "800 " + Math.round(big) + "px " + MONO;
    ctx.fillText("GAME OVER", cx, cy);

    ctx.fillStyle = "#e8f4ff";
    ctx.font = "700 " + Math.round(big * 0.56) + "px " + MONO;
    ctx.fillText("SCORE " + G.score, cx, cy + big * 1.15);

    ctx.fillStyle = "rgba(200,220,245,0.8)";
    ctx.font = "600 " + Math.round(big * 0.3) + "px " + MONO;
    ctx.fillText("WAVE " + G.wave + "     KILLS " + G.kills + "     BEST COMBO x" + Math.max(1, comboMultOf(G.comboBest)), cx, cy + big * 1.72);

    if (G.newBest) {
      ctx.fillStyle = COL.heal;
      ctx.font = "700 " + Math.round(big * 0.3) + "px " + MONO;
      ctx.fillText("NEW BEST!", cx, cy + big * 2.2);
    } else {
      ctx.fillStyle = "rgba(150,175,205,0.6)";
      ctx.font = "600 " + Math.round(big * 0.24) + "px " + MONO;
      ctx.fillText(G.mode === "daily" ? ("DAILY BEST " + pad(G.dailyBest, 6)) : ("BEST " + pad(G.best, 6)), cx, cy + big * 2.2);
    }

    const blink = 0.55 + 0.45 * Math.sin(G.time * 4);
    ctx.globalAlpha = blink;
    ctx.fillStyle = COL.player;
    ctx.font = "700 " + Math.round(big * 0.32) + "px " + MONO;
    if (Net.role === "host") {
      ctx.fillText("R 重开合作局   ·   Q 离开房间", cx, cy + big * 2.9);
    } else if (Net.role === "guest") {
      ctx.fillText("等待房主按 R 重开   ·   Q 离开房间", cx, cy + big * 2.9);
    } else {
      ctx.fillText("PRESS  R  TO  RESTART", cx, cy + big * 2.9);
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = "rgba(170,195,225,0.7)";
    ctx.font = "600 " + Math.round(big * 0.22) + "px " + MONO;
    if (Net.role) {
      ctx.fillText("", cx, cy + big * 3.35);
    } else {
      ctx.fillText("ESC 返回主菜单（可切换标准 / 每日挑战）", cx, cy + big * 3.35);
    }
    ctx.textAlign = "left";
  }

  function comboMultOf(combo) {
    return Math.min(CFG.comboMax, 1 + Math.floor(combo / CFG.comboStep));
  }

  /* ============================== 联机（LAN / 主机权威） ============================== */

  const Net = {
    ws: null,
    role: null,          // null | "host" | "guest"
    myId: 0,
    room: null,
    serverSim: false,   // 服务端权威模式：客户端只发输入、渲染快照
    reconnecting: false,
    pendingRoom: 0,
    rooms: [],
    settings: { difficulty: 2, maxPlayers: 2, allowLate: true, mode: "coop" },
    seats: {},           // peerId -> player slot
    remoteInput: {},     // slot -> input
    lastStateAt: 0,
    status: "idle",      // idle | connecting | online | error
    message: "",
    ips: [],
    ipInfo: [],
    port: 8080,
    autoHost: false,
    autoJoin: false,
    creating: false,
    roster: [],
    profile: { name: "", color: -1 },
    profileError: "",
    profileErrorTimer: 0
  };

  const NET_PROTO = 2;   // 与 tools/server.js 的 PROTO 对应

  const PALETTE = [    "#12e4ff", "#ffb02e", "#ff4d6d", "#7cff6b",
    "#b388ff", "#ffe066", "#4dd2ff", "#ff8fab",
    "#9dff4d", "#ff6b35", "#00e0b8", "#ff4dff"
  ];

  function myRoster() {
    for (let i = 0; i < Net.roster.length; i++) {
      if (Net.roster[i].id === Net.myId) return Net.roster[i];
    }
    return null;
  }

  function setProfile(patch) {
    if (!Net.ws || Net.ws.readyState !== 1 || !Net.room) return;
    wsSend({ t: "profile", name: patch.name, color: patch.color });
  }

  /** 把服务端名单同步到玩家对象（颜色/名字） */
  function syncRosterToPlayers() {
    if (Net.role !== "host") return;
    for (let i = 0; i < Net.roster.length; i++) {
      const m = Net.roster[i];
      const slot = m.id === Net.myId ? 0 : Net.seats[m.id];
      if (slot === undefined) continue;
      const p = G.players[slot];
      if (!p) continue;
      p.name = m.name;
      p.color = PALETTE[m.color % PALETTE.length];
    }
  }

  function wsUrl() {
    if (location.protocol === "http:" || location.protocol === "https:") {
      return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";
    }
    return "ws://127.0.0.1:8787/ws";
  }

  function connectNet() {
    if (Net.ws && Net.ws.readyState === 1) return;
    Net.status = "connecting";
    Net.message = "连接服务器…";
    // 新连接拿到的是新列表，先清掉上一次会话的旧房间，避免按数字键加到已删除的房间
    Net.rooms = [];
    let ws;
    try {
      ws = new WebSocket(wsUrl());
    } catch (err) {
      Net.status = "error";
      Net.message = "无法连接服务器，请先运行 tools/server.js";
      return;
    }
    Net.ws = ws;

    ws.onopen = function () {
      Net.status = "online";
      wsSend({ t: "client", proto: NET_PROTO });
      wsSend({ t: "rooms" });
    };
    ws.onerror = function () {
      Net.status = "error";
      Net.message = "服务器连接失败";
    };
    ws.onclose = function () {
      Net.serverSim = false;
      if (Net.role) {
        Net.status = "error";
        Net.message = "与服务器断开";
        Net.role = null;
      }
      // 房间还在但连接断了：自动尝试重连，房间本身不会因此停下
      if (Net.room && Net.room.id && !Net.reconnecting) {
        Net.pendingRoom = Net.room.id;
        Net.reconnecting = true;
        Net.reconnectTries = 0;
        G.msg = "连接断开，正在重连…";
        G.msgTimer = 3;
        setTimeout(function () { connectNet(); }, 700);
      } else if (Net.reconnecting) {
        Net.reconnectTries = (Net.reconnectTries || 0) + 1;
        if (Net.reconnectTries > 5) {
          Net.reconnecting = false;
          Net.pendingRoom = 0;
          resetWorld();
          G.msg = "重连失败，已回到主菜单";
          G.msgTimer = 4;
          return;
        }
        setTimeout(function () { connectNet(); }, 900);
      }
    };
    ws.onmessage = function (ev) {
      let msg = null;
      try { msg = JSON.parse(ev.data); } catch (err) { return; }
      handleNet(msg);
    };
  }

  function wsSend(obj) {
    if (!Net.ws || Net.ws.readyState !== 1) return;
    try { Net.ws.send(JSON.stringify(obj)); } catch (err) { /* ignore */ }
  }

  function handleNet(msg) {
    if (!msg) return;

    if (msg.t === "hello") {
      Net.myId = msg.you;
      Net.ips = msg.ips || [];
      Net.ipInfo = msg.ipInfo || [];
      Net.port = msg.port || 8080;
      if (msg.proto !== NET_PROTO) {
        // 旧服务进程 + 新页面（或反过来）：直接提示，不要带着错配的协议玩
        Net.room = null;
        Net.reconnecting = false;
        G.msg = "服务器版本不匹配：请关闭 NEON SURVIVOR LAN 窗口后重新启动";
        G.msgTimer = 8;
        G.lobbyMsg = G.msg;
        G.lobbyMsgTimer = 8;
        try { Net.ws.close(); } catch (err) { /* ignore */ }
        return;
      }
      Net.serverSim = true;
      if (Net.reconnecting && Net.pendingRoom) {
        wsSend({ t: "join", room: Net.pendingRoom });
      }
      return;
    }

    if (msg.t === "seat") {
      G.localIndex = Number(msg.slot) || 0;
      return;
    }

    if (msg.t === "state") {
      Net.lastStateAt = Date.now();
      applyState(msg.d);
      return;
    }

    if (msg.t === "roster") {
      Net.roster = msg.members || [];
      const mine = myRoster();
      if (mine) {
        Net.profile = { name: mine.name, color: mine.color };
        Store.set("ns.playerName", mine.name);
        Store.set("ns.playerColor", mine.color);
      }
      syncRosterToPlayers();
      return;
    }

    if (msg.t === "profileError") {
      Net.profileError = msg.msg || "改名失败";
      Net.profileErrorTimer = 3;
      return;
    }

    if (msg.t === "rooms") {      Net.rooms = msg.list || [];

      // 从启动器进来时全自动：房主建房，或唯一的房间直接加入
      if (Net.autoHost && !Net.role && !Net.creating) {
        Net.creating = true;
        wsSend({
          t: "create", name: "房主",
          difficulty: Net.settings.difficulty,
          maxPlayers: Net.settings.maxPlayers,
          allowLate: Net.settings.allowLate
        });
      } else if (Net.autoJoin && !Net.role) {
        const open = Net.rooms.filter(function (r) {
          return !r.started && r.players < r.maxPlayers;
        });
        if (open.length === 1) wsSend({ t: "join", room: open[0].id });
      }
      return;
    }

    if (msg.t === "created") {
      Net.role = "host";
      Net.room = msg.room;
      Net.myId = msg.you;
      G.lobbyMode = "host";
      return;
    }

    if (msg.t === "joined") {
      Net.role = "guest";
      Net.room = msg.room;
      Net.myId = msg.you;
      Net.reconnecting = false;
      Net.pendingRoom = 0;
      G.lobbyMode = "waiting";
      // 带上本地记住的名字/颜色，服务端会做唯一性校验
      const savedName = Store.get("ns.playerName", "");
      const savedColor = parseInt(Store.get("ns.playerColor", "-1"), 10);
      if (savedName || (isFinite(savedColor) && savedColor >= 0)) {
        wsSend({
          t: "profile",
          name: savedName || undefined,
          color: isFinite(savedColor) && savedColor >= 0 ? savedColor : undefined
        });
      }
      return;
    }

    if (msg.t === "peerJoin") {
      if (msg.room) Net.room = msg.room;
      G.notice = (msg.name || "队友") + " 加入了房间";
      G.noticeTimer = 4;
      pushEvent(G.notice);
      Sound.pickup();
      return;
    }

    if (msg.t === "peerLeave") {
      if (msg.room) Net.room = msg.room;
      G.notice = (msg.name || "队友") + " 离开了房间";
      G.noticeTimer = 4;
      pushEvent(G.notice);
      return;
    }

    if (msg.t === "settings" && Net.room) {
      Net.room = msg.room;
      Net.settings = {
        difficulty: msg.room.difficulty,
        maxPlayers: msg.room.maxPlayers,
        allowLate: msg.room.allowLate,
        mode: msg.room.mode || "coop"
      };
      return;
    }

    if (msg.t === "started") {
      Net.room = msg.room;
      Sound.init();
      Sound.resume();
      if (msg.room) {
        Net.settings = {
          difficulty: msg.room.difficulty,
          maxPlayers: msg.room.maxPlayers,
          allowLate: msg.room.allowLate,
          mode: msg.room.mode || "coop"
        };
      }
      G.lobbyMode = "waiting";
      G.state = "playing";
      G.localPaused = false;
      G.panelOpen = false;
      G.obstacles = [];   // 新一局先清空，服务端随后会发本局布局
      G.lobbyMsg = "房主已开始，等待第一帧…";
      G.lobbyMsgTimer = 3;
      return;
    }

    if (msg.t === "relay" && msg.d) {
      handleRelay(msg.from, msg.d);
      return;
    }

    if (msg.t === "error") {
      G.lobbyMsg = msg.msg || "服务器返回错误";
      G.lobbyMsgTimer = 4;
      if (Net.reconnecting) {
        Net.reconnecting = false;
        Net.pendingRoom = 0;
        if (G.state !== "playing") {
          resetWorld();
          G.msg = "房间已关闭";
          G.msgTimer = 3;
        }
      }
      return;
    }

    if (msg.t === "hostChanged") {
      if (msg.room) Net.room = msg.room;
      if (msg.host === Net.myId) {
        // 服务端权威：房主只是大厅管理员，模拟不需要接手
        Net.role = "host";
        G.notice = "你成为房主（大厅管理员）";
        G.noticeTimer = 4;
        pushEvent(G.notice);
      } else {
        G.notice = "房主掉线，已顺延给队友";
        G.noticeTimer = 4;
        pushEvent(G.notice);
      }
      return;
    }

    if (msg.t === "vote") {
      const all = !!msg.all;
      const prevAll = !!(G.vote && G.vote.all);
      G.vote = {
        by: msg.by,
        byName: msg.byName,
        yes: msg.yes || [],
        total: msg.total || 0,
        all: all,
        endsAt: all ? Date.now() + (msg.remainMs || 0) : 0
      };
      if (all) {
        G.notice = "全员同意，5 秒后结束本局（按 J 取消同意）";
      } else if (prevAll) {
        G.notice = "有人取消了同意，结束倒计时已取消";
      } else {
        G.notice = (msg.byName || "队友") + " 请求结束本局（K 同意 / J 拒绝）";
      }
      G.noticeTimer = 4;
      return;
    }

    if (msg.t === "voteFail") {
      G.vote = null;
      G.notice = msg.msg || "结束请求已被拒绝";
      G.noticeTimer = 3.5;
      return;
    }

    if (msg.t === "backToLobby") {
      enterLobbyFromGame(msg.room);
      return;
    }

    if (msg.t === "surrender") {
      G.notice = (msg.name || "玩家") + " 认输了";
      G.noticeTimer = 4;
      return;
    }

    if (msg.t === "closed") {
      Net.role = null;
      Net.room = null;
      Net.serverSim = false;
      resetWorld();
      G.msg = "房间已关闭";
      G.msgTimer = 3;
    }
  }

  function startCoopRun() {
    const seats = Object.assign({}, Net.seats);
    startRun();
    G.difficulty = Net.settings.difficulty || 2;
    G.versus = Net.settings.mode === "versus";
    G.players = [G.players[0]];
    Object.keys(seats).forEach(function (peerId) {
      const slot = seats[peerId];
      while (G.players.length <= slot) {
        G.players.push(newPlayer(G.players.length, 0, 0));
      }
      Net.remoteInput[slot] = G.players[slot].input;
    });

    if (G.versus) {
      G.pvpScore = [0, 0, 0, 0];
      G.matchWinner = -1;
      generateObstacles();
      for (let i = 0; i < G.players.length; i++) {
        const q = G.players[i];
        const angle = (i / Math.max(1, G.players.length)) * Math.PI * 2;
        q.x = Math.cos(angle) * arenaR() * 0.62;
        q.y = Math.sin(angle) * arenaR() * 0.62;
        q.maxHp = Math.round(CFG.playerHp * 2.4);
        q.hp = q.maxHp;
        q.dead = false;
        q.respawn = 0;
        pushOutOfObstacles(q, CFG.playerR);
      }
      wsSend({ t: "relay", d: { k: "arena", obs: G.obstacles } });
    }

    Net.role = "host";
    G.localIndex = 0;
    G.state = "playing";
    G.coop = true;
    G.msg = (G.versus ? "对抗开始" : "合作开始") + " · 难度 " + difficultyName(G.difficulty);
    G.msgTimer = 3;
    // 重开时把座位再发一遍，客人不用做任何事就能进新一局
    Object.keys(seats).forEach(function (peerId) {
      wsSend({ t: "relay", d: { k: "seat", id: Number(peerId), slot: seats[peerId] } });
    });
    syncRosterToPlayers();
  }

  function difficultyName(d) {
    return d === 1 ? "轻松" : (d === 3 ? "硬核" : "标准");
  }

  function handleRelay(from, d) {
    if (!d || !d.k) return;

    if (d.k === "seat" && d.id === Net.myId) {
      G.localIndex = d.slot;
      return;
    }

    if (d.k === "i" && Net.role === "host") {
      const slot = Net.seats[from];
      if (slot === undefined || !G.players[slot]) return;
      const inp = G.players[slot].input;
      inp.up = !!d.i.up;
      inp.down = !!d.i.down;
      inp.left = !!d.i.left;
      inp.right = !!d.i.right;
      inp.firing = !!d.i.firing;
      G.players[slot].aimX = d.i.aimX;
      G.players[slot].aimY = d.i.aimY;
      if (d.i.dash) tryDash(G.players[slot]);
      Net.lastStateAt = Date.now();
      return;
    }

    if (d.k === "arena") {
      G.obstacles = Array.isArray(d.obs) ? d.obs : [];
      return;
    }

    if (d.k === "pick" && Net.role === "host") {
      const slot = Net.seats[from];
      const target = slot === undefined ? null : G.players[slot];
      if (!target || target.pending <= 0 || !d.card) return;

      if (d.card.kind === "weapon") {
        const weapon = WEAPONS[d.card.id];
        if (!weapon || target.weaponsOwned[d.card.id]) return;
        applyTalent({ kind: "weapon", id: d.card.id, name: weapon.name, color: weapon.color }, target);
      } else {
        const def = findTalentDef(d.card.id);
        if (!def) return;
        if (def.max > 0 && talentLevel(def.id, target) >= def.max) return;
        applyTalent({ kind: "talent", id: def.id, name: def.name, color: def.color }, target);
      }
      target.pending -= 1;
      return;
    }

    if (d.k === "s" && Net.role === "guest") {
      Net.lastStateAt = Date.now();
      applyState(d.s);
      return;
    }
  }

  /** 清场回主菜单：不调用 startRun()，否则会顺手开出一局新游戏 */
  function pushEvent(text) {
    G.eventLog.unshift(text);
    if (G.eventLog.length > 4) G.eventLog.length = 4;
  }

  /** 结束本局投票通过后：清空世界，回到同一间房的大厅 */
  function enterLobbyFromGame(room) {
    if (room) Net.room = room;
    G.vote = null;
    G.localPaused = false;
    G.panelOpen = false;
    G.cards = [];
    G.enemies.length = 0;
    G.bullets.length = 0;
    G.foeBullets.length = 0;
    G.pickups.length = 0;
    G.particles.length = 0;
    G.texts.length = 0;
    G.boss = null;
    G.obstacles = [];
    G.versus = false;
    G.pvpScore = [0, 0, 0, 0];
    G.matchWinner = -1;
    G.surrenderArm = 0;
    G.coop = false;
    G.state = "lobby";
    G.lobbyMode = Net.role === "host" ? "host" : "waiting";
    G.player = newPlayer(0, 0, 0);
    G.players = [G.player];
    G.localIndex = 0;
    G.input.up = false;
    G.input.down = false;
    G.input.left = false;
    G.input.right = false;
    G.input.firing = false;
    G.notice = "已回到房间";
    G.noticeTimer = 3;
  }

  function resetWorld() {
    G.eventLog = [];
    G.notice = "";
    G.noticeTimer = 0;
    G.obstacles = [];
    G.versus = false;
    G.pvpScore = [0, 0, 0, 0];
    G.matchWinner = -1;
    G.enemies.length = 0;
    G.bullets.length = 0;
    G.foeBullets.length = 0;
    G.pickups.length = 0;
    G.particles.length = 0;
    G.texts.length = 0;
    G.cards = [];
    G.panelOpen = false;
    G.localPaused = false;
    G.coop = false;
    G.boss = null;
    G.obstacles = [];
    G.player = newPlayer(0, 0, 0);
    G.players = [G.player];
    G.localIndex = 0;
    G.state = "menu";
  }

  function leaveNet() {
    // 关键：离开房间要把 socket 也关掉。否则下次按 L 会复用这条没有
    // hello/handshake 的连接，客户端再也收不到 state，表现就是"动不了、不刷怪"。
    if (Net.ws && Net.ws.readyState === 1) wsSend({ t: "leave" });
    Net.role = null;
    Net.room = null;
    Net.reconnecting = false;
    Net.pendingRoom = 0;
    const oldWs = Net.ws;
    Net.ws = null;
    Net.serverSim = false;
    if (oldWs) {
      try { oldWs.close(); } catch (err) { /* ignore */ }
    }
    Net.seats = {};
    Net.remoteInput = {};
    resetWorld();
  }

  function sendGuestInput() {
    if (!Net.serverSim || !Net.ws || Net.ws.readyState !== 1) return;
    const p = G.players[G.localIndex] || G.player;
    if (p && p.surrendered) return;
    let ax = G.mouse.x;
    let ay = G.mouse.y;
    if (G.screenAim) { ax = toWorldX(G.screen.x); ay = toWorldY(G.screen.y); }
    wsSend({
      t: "relay",
      d: {
        k: "i",
        i: {
          up: !!G.input.up, down: !!G.input.down,
          left: !!G.input.left, right: !!G.input.right,
          firing: !!G.input.firing,
          aimX: Math.round(ax * 10) / 10,
          aimY: Math.round(ay * 10) / 10,
          dash: Net.dashQueued
        }
      }
    });
    Net.dashQueued = false;
  }

  /** 把当前世界压成一份快照（服务端权威模式也复用这个格式） */  function buildSnapshot() {
    return {
      s: G.state,
      w: G.wave, sc: G.score, k: G.kills,
      c: G.combo, ct: Math.round(G.comboTimer * 100) / 100, cb: G.comboBest,
      msg: G.msg, mt: Math.round(G.msgTimer * 100) / 100,
      wp: null, owned: null, tal: null,
      p: G.players.map(function (q) {
        return [
          Math.round(q.x), Math.round(q.y), Math.round(q.hp), Math.round(q.maxHp),
          Math.round(q.aim * 100) / 100, q.down ? 1 : 0,
          Math.round(q.revive * 100) / 100, q.shield,
          Math.round(q.overdrive * 10) / 10, q.invuln > 0 ? 1 : 0,
          q.level, Math.round(q.xp), q.xpNeed, q.pending,
          q.talents, q.weapon, q.weaponsOwned, q.score || 0, q.name || "", q.color || "",
          q.surrendered ? 1 : 0
        ];
      }),
      e: G.enemies.map(function (e) {
        return [
          e.id, e.type, Math.round(e.x), Math.round(e.y),
          Math.round(e.hp), Math.round(e.maxHp),
          Math.round(e.rot * 100) / 100, Math.round(e.hit * 100) / 100,
          Math.round(e.burn * 10) / 10, Math.round(e.slow * 10) / 10,
          e.phase || 1, e.r, e.color, e.scale
        ];
      }),
      b: G.bullets.map(function (b) {
        return [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.color || COL.bullet, b.r];
      }),
      fb: G.foeBullets.map(function (b) { return [Math.round(b.x), Math.round(b.y), b.r]; }),
      pk: G.pickups.map(function (k) {
        return [k.kind, Math.round(k.x), Math.round(k.y), Math.round(k.t * 10) / 10, Math.round(k.life)];
      }),
      boss: G.boss ? G.boss.id : 0,
      vs: G.versus ? 1 : 0, ps: G.pvpScore, mw: G.matchWinner
    };
  }

  function sendState() {
    if (Net.serverSim) return;   // 服务端权威模式下客户端不再广播状态
    if (Net.role !== "host" || !Net.ws || Net.ws.readyState !== 1) return;
    wsSend({ t: "relay", d: { k: "s", s: buildSnapshot() } });
  }

  function applyState(d) {
    if (!d) return;

    // 用来在客户端本地补上受伤闪红（闪红是表现层，不进快照）
    const prevLocal = G.players[G.localIndex];
    const prevHp = prevLocal ? prevLocal.hp : null;
    const prevDown = prevLocal ? prevLocal.down : false;
    const prevBullets = G.bullets.length;
    const prevFoeBullets = G.foeBullets.length;
    const prevEnemies = G.enemies.length;
    const prevPickups = G.pickups.length;
    const prevBossId = G.boss ? G.boss.id : 0;
    const prevBossPhase = G.boss ? (G.boss.phase || 1) : 0;
    const prevState = G.state;

    // 客人的升级面板开着时，不要被服务器的 playing 快照顶掉
    if (!(Net.serverSim && G.panelOpen && d.s === "playing")) {
      if (G.state === "dead" && d.s === "playing") {
        // 房主重开：客人直接回到游戏，别被本地菜单挡住
        G.panelOpen = false;
        G.localPaused = false;
      }
      G.state = d.s;
    }
    G.wave = d.w;
    G.score = d.sc;
    G.kills = d.k;
    G.combo = d.c;
    G.comboTimer = d.ct;
    G.comboBest = d.cb;
    G.msg = d.msg || "";
    G.msgTimer = d.mt || 0;
    G.versus = !!d.vs;
    if (d.ps) G.pvpScore = d.ps;
    G.matchWinner = d.mw === undefined ? -1 : d.mw;

    const prevPlayersRender = G.players;
    const players = [];
    for (let i = 0; i < d.p.length; i++) {
      const a = d.p[i];
      const q = newPlayer(i, a[0], a[1]);
      const oldP = prevPlayersRender[i];
      if (oldP && isFinite(oldP.x) && isFinite(oldP.y)) {
        q.x = oldP.x;
        q.y = oldP.y;
      }
      q.tx = a[0];
      q.ty = a[1];
      q.hp = a[2];
      q.maxHp = a[3];
      q.aim = a[4];
      q.down = !!a[5];
      q.revive = a[6];
      q.shield = a[7];
      q.overdrive = a[8];
      q.invuln = a[9];
      q.level = a[10];
      q.xp = a[11];
      q.xpNeed = a[12];
      q.pending = a[13];
      q.talents = a[14] || {};
      q.weapon = a[15] || "rifle";
      q.weaponsOwned = a[16] || { rifle: true };
      q.score = a[17] || 0;
      q.name = a[18] || "";
      q.color = a[19] || "";
      q.surrendered = !!a[20];
      players.push(q);
    }
    G.players = players;
    G.player = players[G.localIndex] || players[0];
    if (G.player && G.player.surrendered) {
      // 认输后镜头跟随还在场上、分数最高的人
      let leader = null;
      for (let i = 0; i < players.length; i++) {
        if (players[i].surrendered) continue;
        if (!leader || (players[i].score || 0) > (leader.score || 0)) leader = players[i];
      }
      if (leader) G.player = leader;
    }
    G.coop = players.length > 1;

    const me = G.player;
    if (me && prevHp !== null && !prevDown) {
      if (me.down) {
        G.flash = 1;
        G.shake = Math.min(30, G.shake + 16);
        Sound.hurt();
      } else if (me.hp < prevHp - 0.5) {
        G.flash = Math.max(G.flash, 0.8);
        G.shake = Math.min(24, G.shake + 8);
        Sound.hurt();
      }
    }

    // 服务端权威：声音由快照变化推断（模拟不跑在本地）
    const nowMs = Date.now();
    if (G.bullets.length > prevBullets && nowMs - (Net.lastSfxAt || 0) > 55) {
      Net.lastSfxAt = nowMs;
      Sound.shoot(false);
    }
    if (G.foeBullets.length > prevFoeBullets) Sound.foeShot();
    if (G.enemies.length < prevEnemies) {
      Sound.hit();
      if (prevEnemies - G.enemies.length >= 3) Sound.bigKill();
    }
    if (G.pickups.length < prevPickups) Sound.pickup();
    if (!prevBossId && G.boss) Sound.boss();
    if (prevBossPhase && G.boss && G.boss.phase > prevBossPhase) Sound.bossPhase();
    if (prevState !== "dead" && G.state === "dead") Sound.over();
    if (prevState !== "matchOver" && G.state === "matchOver") Sound.over();

    const prevEnemiesById = {};
    for (let i = 0; i < prevEnemies.length; i++) prevEnemiesById[prevEnemies[i].id] = prevEnemies[i];

    G.enemies = d.e.map(function (a) {
      const oldE = prevEnemiesById[a[0]];
      return {
        id: a[0], type: a[1],
        x: oldE && isFinite(oldE.x) ? oldE.x : a[2],
        y: oldE && isFinite(oldE.y) ? oldE.y : a[3],
        tx: a[2], ty: a[3],
        hp: a[4], maxHp: a[5], rot: a[6], hit: a[7],
        burn: a[8], slow: a[9], phase: a[10],
        r: a[11], color: a[12], scale: a[13]
      };
    });

    G.bullets = d.b.map(function (a) {
      return { x: a[0], y: a[1], vx: a[2], vy: a[3], color: a[4], r: a[5] };
    });

    G.foeBullets = d.fb.map(function (a) { return { x: a[0], y: a[1], r: a[2] }; });

    G.pickups = d.pk.map(function (a) {
      return { kind: a[0], x: a[1], y: a[2], t: a[3], life: a[4] };
    });

    G.boss = null;
    if (d.boss) {
      for (let i = 0; i < G.enemies.length; i++) {
        if (G.enemies[i].id === d.boss) { G.boss = G.enemies[i]; break; }
      }
    }

    if (G.state === "playing" && G.lobbyMode !== "ready") G.lobbyMode = "ready";
  }

  /* ============================== 输入 ============================== */

  function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        const p = document.documentElement.requestFullscreen();
        if (p && p.catch) p.catch(function () {});
      } else {
        const p = document.exitFullscreen();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (err) {
      /* 某些环境不允许全屏 */
    }
  }

  let textInput = null;
  let textSubmit = null;
  let textMax = 16;

  function ensureTextInput() {
    if (textInput || typeof document === "undefined") return;
    const el = document.createElement("input");
    el.type = "text";
    el.style.position = "fixed";
    el.style.left = "50%";
    el.style.top = "50%";
    el.style.transform = "translate(-50%, -50%)";
    el.style.padding = "12px 18px";
    el.style.font = "16px monospace";
    el.style.textAlign = "center";
    el.style.background = "rgba(6,12,22,0.96)";
    el.style.color = "#e8f4ff";
    el.style.border = "2px solid #12e4ff";
    el.style.outline = "none";
    el.style.zIndex = "50";
    el.style.display = "none";
    el.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        const value = String(el.value || "").trim().slice(0, textMax);
        el.style.display = "none";
        el.blur();
        if (value && textSubmit) textSubmit(value);
        ev.preventDefault();
      } else if (ev.key === "Escape") {
        el.style.display = "none";
        el.blur();
        ev.preventDefault();
      }
      ev.stopPropagation();
    });
    document.body.appendChild(el);
    textInput = el;
  }

  function openTextInput(initial, max, onSubmit) {
    ensureTextInput();
    if (!textInput) return;
    textMax = max || 16;
    textInput.maxLength = textMax;
    textSubmit = onSubmit;
    textInput.value = initial || "";
    textInput.style.display = "block";
    textInput.focus();
    textInput.select();
  }

  function openRenameInput() {
    openTextInput((Net.room && Net.room.name) || "", 16, function (value) {
      wsSend({ t: "rename", name: value });
    });
  }

  function openPlayerNameInput() {
    const mine = myRoster();
    openTextInput(mine ? mine.name : "", 12, function (value) {
      setProfile({ name: value });
    });
  }

  window.addEventListener("keydown", function (e) {
    if (textInput && document.activeElement === textInput) return;
    const c = e.code;

    if (G.state === "menu") {
      if (c === "Escape" && G.codexOpen) { G.codexOpen = false; return; }
      if (c === "KeyT" && !e.repeat) { G.codexOpen = !G.codexOpen; return; }
      if (G.codexOpen) return;
      if (c === "Space" || c === "Enter" || c === "NumpadEnter") {
        startGame();
        e.preventDefault();
        return;
      }
      if (c === "KeyD" && !e.repeat) {
        startGame("daily");
        return;
      }
      if (c === "KeyL" && !e.repeat) {
        G.state = "lobby";
        G.lobbyMode = "list";
        G.lobbyMsg = "";
        G.lobbyMsgTimer = 0;
        connectNet();
        return;
      }
    }

    if (G.state === "lobby") {
      if (G.colorOpen) {
        if (c === "Escape") G.colorOpen = false;
        return;
      }
      if (c === "Escape" && !e.repeat) { leaveNet(); return; }

      if (G.lobbyMode !== "list") {
        if (c === "KeyP" && !e.repeat) { openPlayerNameInput(); return; }
        if (c === "KeyC" && !e.repeat) { G.colorOpen = true; return; }
      }

      if (G.lobbyMode === "list") {
        if (c === "KeyC" && !e.repeat) {
          wsSend({
            t: "create", name: "NEON 房间",
            player: Net.profile.name || undefined,
            difficulty: Net.settings.difficulty,
            maxPlayers: Net.settings.maxPlayers,
            allowLate: Net.settings.allowLate,
            mode: Net.settings.mode
          });
          return;
        }
        if (c.length === 6 && c.slice(0, 5) === "Digit") {
          const idx = Number(c.charAt(5)) - 1;
          const room = (Net.rooms || [])[idx];
          if (room) wsSend({ t: "join", room: room.id });
        }
        return;
      }

      if (G.lobbyMode === "host") {
        if (c === "Digit1") Net.settings.difficulty = 1;
        else if (c === "Digit2") Net.settings.difficulty = 2;
        else if (c === "Digit3") Net.settings.difficulty = 3;
        else if (c === "Digit4") Net.settings.maxPlayers = Math.max(2, Net.settings.maxPlayers - 1);
        else if (c === "Digit5") Net.settings.maxPlayers = Math.min(4, Net.settings.maxPlayers + 1);
        else if (c === "KeyG" && !e.repeat) Net.settings.allowLate = !Net.settings.allowLate;
        else if (c === "KeyM" && !e.repeat) {
          Net.settings.mode = Net.settings.mode === "versus" ? "coop" : "versus";
          if (Net.settings.mode === "versus" && Net.roster.length < 2) {
            G.lobbyMsg = "对抗模式至少需要 2 人才能开始";
            G.lobbyMsgTimer = 4;
          }
        }
        else if (c === "KeyN" && !e.repeat) { openRenameInput(); return; }
        else if (c === "Enter" || c === "NumpadEnter") {
          if (Net.settings.mode === "versus" && Net.roster.length < 2) {
            G.lobbyMsg = "对抗模式至少需要 2 人才能开始";
            G.lobbyMsgTimer = 4;
            return;
          }
          wsSend({ t: "start" });
          return;
        }
        else return;

        wsSend({
          t: "settings",
          difficulty: Net.settings.difficulty,
          maxPlayers: Net.settings.maxPlayers,
          allowLate: Net.settings.allowLate,
          mode: Net.settings.mode
        });
        return;
      }

      return;
    }


    if (G.panelOpen) {
      if (c === "Digit1" || c === "Numpad1") { chooseTalent(0); return; }
      if (c === "Digit2" || c === "Numpad2") { chooseTalent(1); return; }
      if (c === "Digit3" || c === "Numpad3") { chooseTalent(2); return; }
      if (c === "Space") { e.preventDefault(); return; }
    }

    if (c === "KeyM" && !e.repeat) {
      Sound.toggleMute();
      Store.set("ns.muted", Sound.muted ? 1 : 0);
      return;
    }

    if (c === "BracketLeft" && !e.repeat) {
      Sound.setVolume(Sound.volume - 0.1);
      Store.set("ns.volume", Math.round(Sound.volume * 100));
      return;
    }

    if (c === "BracketRight" && !e.repeat) {
      Sound.setVolume(Sound.volume + 0.1);
      Store.set("ns.volume", Math.round(Sound.volume * 100));
      return;
    }

    if (c === "KeyF" && !e.repeat) {
      toggleFullscreen();
      return;
    }

    if (Net.serverSim && G.state === "playing" && !G.panelOpen && !G.localPaused) {
      if (c === "KeyY" && !e.repeat && G.versus) {
        const meNow = G.players[G.localIndex];
        if (meNow && !meNow.surrendered) {
          if (G.surrenderArm > 0) {
            wsSend({ t: "surrender" });
            G.surrenderArm = 0;
          } else {
            G.surrenderArm = 3;
            G.notice = "再按一次 Y 确认认输";
            G.noticeTimer = 3;
          }
        }
        return;
      }
      if (c === "KeyK" && !e.repeat) { wsSend({ t: "endVote" }); return; }
      if (c === "KeyJ" && !e.repeat) {
        if (G.vote) wsSend({ t: "endVoteNo" });
        return;
      }
    }

    if (c === "Escape" || c === "KeyP") {
      if (G.panelOpen) { closeUpgradePanel(); return; }

      if (G.coop || Net.role) {
        // 联机时暂停只是本地菜单，世界继续跑（房主/客人一视同仁）
        G.localPaused = !G.localPaused;
        G.cards = [];
        return;
      }

      if (G.state === "playing") G.state = "paused";
      else if (G.state === "paused") G.state = "playing";
      else if (G.state === "dead") { resetWorld(); }
      return;
    }

    if (c === "KeyV" && !e.repeat && G.state === "playing" && !G.localPaused) {
      openUpgradePanel();
      return;
    }

    if (c === "KeyX" && !e.repeat && G.state === "playing" && !G.localPaused) {
      switchWeapon();
      return;
    }

    if (c === "KeyQ" && !e.repeat &&
        (G.localPaused || G.panelOpen || G.state === "paused" || G.state === "dead" ||
         G.state === "matchOver" || ((Net.role || Net.room) && G.state === "playing"))) {
      if (Net.role || Net.room) { leaveNet(); return; }
      resetWorld();
      return;
    }

    if (c === "KeyR" && !e.repeat) {
      if (Net.serverSim) {
        if (Net.role === "guest") {
          G.msg = "等待房主按 R 重开";
          G.msgTimer = 2;
          return;
        }
        // 联机时只有结算界面才能重开，重开由服务端执行
        if (Net.role === "host" && (G.state === "dead" || G.state === "matchOver")) {
          wsSend({ t: "restart" });
        }
        return;
      }
      if (G.state === "playing" || G.state === "paused" || G.state === "dead" ||
          G.state === "matchOver") startGame(G.mode);
      return;
    }

    if (c === "ShiftLeft" || c === "ShiftRight") {
      if (!e.repeat) tryDash(G.players[G.localIndex]);
      return;
    }

    if (c === "KeyW" || c === "ArrowUp") G.input.up = true;
    else if (c === "KeyS" || c === "ArrowDown") G.input.down = true;
    else if (c === "KeyA" || c === "ArrowLeft") G.input.left = true;
    else if (c === "KeyD" || c === "ArrowRight") G.input.right = true;
    else if (c === "Space") { G.input.firing = true; e.preventDefault(); }

    if (c === "ArrowUp" || c === "ArrowDown" || c === "ArrowLeft" || c === "ArrowRight") e.preventDefault();
  });

  window.addEventListener("keyup", function (e) {
    const c = e.code;
    if (c === "KeyW" || c === "ArrowUp") G.input.up = false;
    else if (c === "KeyS" || c === "ArrowDown") G.input.down = false;
    else if (c === "KeyA" || c === "ArrowLeft") G.input.left = false;
    else if (c === "KeyD" || c === "ArrowRight") G.input.right = false;
    else if (c === "Space") G.input.firing = false;
  });

  window.addEventListener("blur", function () {
    G.input.up = G.input.down = G.input.left = G.input.right = false;
    G.input.firing = false;
    // 联机时失焦只弹本地菜单，不能冻结别人的世界
    if (G.coop || Net.role) G.localPaused = true;
    else if (G.state === "playing") G.state = "paused";
  });

  // 浏览器会冻结后台标签页的 requestAnimationFrame：
  // 服务端权威下只影响自己这台机器（不再影响房间），回到前台自动恢复

  canvas.addEventListener("mousemove", function (e) {
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    G.screen.x = px;
    G.screen.y = py;
    G.screenAim = true;
    G.mouse.x = toWorldX(px);
    G.mouse.y = toWorldY(py);
  });

  canvas.addEventListener("mousedown", function (e) {
    if (e.button !== 0) return;

    if (G.state === "lobby" && G.colorOpen) {
      const rects = G.colorRects || [];
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (G.screen.x >= r.x && G.screen.x <= r.x + r.w &&
            G.screen.y >= r.y && G.screen.y <= r.y + r.h) {
          const other = Net.roster.some(function (m) { return m.color === r.i && m.id !== Net.myId; });
          if (!other) {
            setProfile({ color: r.i });
            G.colorOpen = false;
          }
          return;
        }
      }
      return;
    }

    if (G.state === "menu") { return; }

    if (G.panelOpen) {
      for (let i = 0; i < G.cards.length; i++) {
        const card = G.cards[i];
        if (!card.w) continue;
        if (G.screen.x >= card.x && G.screen.x <= card.x + card.w &&
            G.screen.y >= card.y && G.screen.y <= card.y + card.h) {
          chooseTalent(i);
          return;
        }
      }
      return;
    }

    if (G.state === "paused") { G.state = "playing"; return; }
    if (G.state === "dead") {
      if (G.deadTime > 0.7) startGame(G.mode);
      return;
    }

    if (G.upgradeButton) {
      const b = G.upgradeButton;
      if (G.screen.x >= b.x && G.screen.x <= b.x + b.w &&
          G.screen.y >= b.y && G.screen.y <= b.y + b.h) {
        openUpgradePanel();
        return;
      }
    }

    G.input.firing = true;
  });

  window.addEventListener("mouseup", function (e) {
    if (e.button === 0) G.input.firing = false;
  });

  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  window.addEventListener("resize", resize);

  /* ============================== 主循环 ============================== */

  let lastTime = 0;

  function frame(now) {
    if (!lastTime) lastTime = now;
    const raw = (now - lastTime) / 1000;
    lastTime = now;
    const clamped = Math.min(raw, 0.05);

    let dt = clamped;
    if (G.hitstop > 0) {
      G.hitstop -= clamped;
      dt = clamped * 0.25;
    }
    // 进出房间/掉线提示在所有状态下都要倒计时
    if (G.noticeTimer > 0) G.noticeTimer = Math.max(0, G.noticeTimer - clamped);
    if (G.surrenderArm > 0) G.surrenderArm = Math.max(0, G.surrenderArm - clamped);

    try {
      if (Net.serverSim) {
        // 服务端权威：客户端只发输入、渲染快照，不跑模拟
        G.hostWait = G.state === "playing" && Net.lastStateAt > 0 &&
          (Date.now() - Net.lastStateAt > 1500);
        if (G.localPaused || G.panelOpen) {
          G.input.up = false;
          G.input.down = false;
          G.input.left = false;
          G.input.right = false;
          G.input.firing = false;
        }
        sendGuestInput();
        G.time += dt;
        // 表现层衰减由本机负责（快照里没有 flash/shake）
        G.flash = Math.max(0, G.flash - dt * 2.4);
        if (Net.profileErrorTimer > 0) Net.profileErrorTimer = Math.max(0, Net.profileErrorTimer - dt);
        if (G.lobbyMsgTimer > 0) G.lobbyMsgTimer = Math.max(0, G.lobbyMsgTimer - dt);
        G.shake = Math.max(0, G.shake - dt * 45);

        // 快照插值：服务端 60Hz，本机 60fps 渲染，向目标位置平滑收敛
        const k = 1 - Math.exp(-26 * dt);
        for (let i = 0; i < G.players.length; i++) {
          const q = G.players[i];
          if (q.tx === undefined) continue;
          const dx = q.tx - q.x;
          const dy = q.ty - q.y;
          if (Math.abs(dx) + Math.abs(dy) > 500) {
            q.x = q.tx;
            q.y = q.ty;
          } else {
            q.x += dx * k;
            q.y += dy * k;
          }
        }
        for (let i = 0; i < G.enemies.length; i++) {
          const en = G.enemies[i];
          if (en.tx === undefined) continue;
          const dx = en.tx - en.x;
          const dy = en.ty - en.y;
          if (Math.abs(dx) + Math.abs(dy) > 800) {
            en.x = en.tx;
            en.y = en.ty;
          } else {
            en.x += dx * k;
            en.y += dy * k;
          }
        }

        if (G.state === "playing" && Net.lastStateAt && Date.now() - Net.lastStateAt > 4000) {
          G.msg = "与服务器的连接中断";
          G.msgTimer = 2;
        }
        updateCamera(dt);
        render();
      } else {
        if (G.state === "playing" || G.state === "dead") update(dt);
        else G.time += dt;

        updateCamera(dt);
        render();

        if (Net.role === "host" && G.state !== "lobby") sendState();
      }
    } catch (err) {
      showFatal(err);
      return;
    }

    requestAnimationFrame(frame);
  }

  function showFatal(err) {
    const message = String(err && err.stack ? err.stack : err);
    try { window.__fatal = message; } catch (e) { /* ignore */ }
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = "#12040a";
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.fillStyle = "#ff1f8f";
    ctx.font = "700 20px " + MONO;
    ctx.textAlign = "left";
    ctx.fillText("RUNTIME ERROR", 40, 60);
    ctx.fillStyle = "#ffe9f3";
    ctx.font = "14px " + MONO;
    message.split("\n").slice(0, 6).forEach(function (line, i) {
      ctx.fillText(line, 40, 96 + i * 22);
    });
    selftestEl.textContent = "JS-ERROR: " + message;
    selftestEl.className = "visible fail";
    document.title = "JS-ERROR";
  }

  /* ============================== 自检 ============================== */

  function allFinite() {
    const p = G.player;
    if (!p || !isFinite(p.x) || !isFinite(p.y) || !isFinite(p.hp)) return false;
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (!isFinite(e.x) || !isFinite(e.y) || !isFinite(e.hp)) return false;
    }
    for (let i = 0; i < G.bullets.length; i++) {
      if (!isFinite(G.bullets[i].x) || !isFinite(G.bullets[i].vx)) return false;
    }
    for (let i = 0; i < G.foeBullets.length; i++) {
      if (!isFinite(G.foeBullets[i].x)) return false;
    }
    return true;
  }

  function simulate(ticks) {
    const res = {
      frames: 0, kills: 0, waves: 1, maxCombo: 0, maxEnemies: 0,
      bossKilled: false, bossHp: 0, bossSeen: false, died: false
    };
    const startKills = G.kills;
    let bossRef = null;

    for (let i = 0; i < ticks; i++) {
      // 有升级机会时开面板并选第一张（模拟玩家）
      const self = G.players[G.localIndex];
      if (G.state === "playing" && self && self.pending > 0) openUpgradePanel();
      if (G.panelOpen) chooseTalent(0);

      let best = null;
      let bestD = Infinity;
      for (let k = 0; k < G.enemies.length; k++) {
        const e = G.enemies[k];
        const d = dist2(e.x, e.y, G.player.x, G.player.y);
        if (d < bestD) { bestD = d; best = e; }
      }

      if (best) { G.mouse.x = best.x; G.mouse.y = best.y; }
      else { G.mouse.x = G.player.x + 400; G.mouse.y = G.player.y; }

      G.input.up = G.input.down = G.input.left = G.input.right = false;
      if (best && Math.sqrt(bestD) < 460) {
        const dx = G.player.x - best.x;
        const dy = G.player.y - best.y;
        if (Math.abs(dx) > Math.abs(dy)) {
          if (dx > 0) G.input.right = true; else G.input.left = true;
        } else {
          if (dy > 0) G.input.down = true; else G.input.up = true;
        }
      }

      G.input.firing = true;
      if (i % 90 === 0) tryDash();

      update(1 / 60);

      res.frames++;
      res.maxCombo = Math.max(res.maxCombo, G.combo);
      res.maxEnemies = Math.max(res.maxEnemies, G.enemies.length);
      res.waves = Math.max(res.waves, G.wave);

      if (G.boss) { bossRef = G.boss; res.bossSeen = true; }

      if (G.state === "dead") { res.died = true; break; }
    }

    res.kills = G.kills - startKills;
    if (bossRef) {
      res.bossHp = Math.round(bossRef.hp);
      res.bossKilled = G.enemies.indexOf(bossRef) < 0 || bossRef.hp <= 0;
    }
    return res;
  }

  function runSelfTest() {
    const out = { ok: false, checks: {}, scenarios: {}, errors: [] };
    try {
      startRun();
      const normal = simulate(2400);
      out.scenarios.normal = normal;

      startRun();
      G.player.hp = 100000;          // 测试专用：避免 Boss 战因运气失败
      G.player.maxHp = 100000;
      startWave(5);
      const bossFight = simulate(2400);
      out.scenarios.boss = bossFight;

      const finite = allFinite();
      out.scenarios.finite = finite;

      out.checks.normalKills = normal.kills >= 10;
      out.checks.waves = normal.waves >= 2;
      out.checks.combo = normal.maxCombo >= 2;
      out.checks.bossSeen = bossFight.bossSeen;
      out.checks.bossKilled = bossFight.bossKilled;
      out.checks.finite = finite;

      out.ok = out.checks.normalKills && out.checks.waves && out.checks.combo &&
               out.checks.bossSeen && out.checks.bossKilled && out.checks.finite;
    } catch (err) {
      out.ok = false;
      out.errors.push(String(err && err.stack ? err.stack : err));
    }

    // 渲染一次，确保绘制路径也不抛异常
    try {
      render();
    } catch (err2) {
      out.ok = false;
      out.errors.push("render: " + String(err2 && err2.stack ? err2.stack : err2));
    }

    return out;
  }

  /* ============================== 启动 ============================== */

  window.addEventListener("error", function (e) {
    selftestEl.textContent = "JS-ERROR: " + e.message;
    selftestEl.className = "visible fail";
    document.title = "JS-ERROR";
  });

  G.best = parseInt(Store.get("ns.best", "0"), 10) || 0;
  G.dateKey = todayKey();
  G.dailyBest = parseInt(Store.get("ns.daily." + G.dateKey, "0"), 10) || 0;
  Sound.muted = Store.get("ns.muted", "0") === "1";

  const storedVolume = parseInt(Store.get("ns.volume", "70"), 10);
  Sound.volume = clamp(isFinite(storedVolume) ? storedVolume : 70, 0, 100) / 100;

  resize();
  startRun();
  G.state = "menu";

  // 启动器会带 ?lan=1（房主再加 &host=1）：直接进大厅并自动连接/建房
  const bootParams = (typeof location !== "undefined" && location.search) ? location.search : "";
  if (bootParams.indexOf("lan=1") >= 0) {
    Net.autoHost = bootParams.indexOf("host=1") >= 0;
    Net.autoJoin = !Net.autoHost;
    G.state = "lobby";
    G.lobbyMode = "list";
    connectNet();
  }

  window.NeonSurvivor = {
    G: G,
    CFG: CFG,
    Sound: Sound,
    startRun: startRun,
    startGame: startGame,
    startWave: startWave,
    gameOver: gameOver,
    tryDash: tryDash,
    chooseTalent: chooseTalent,
    applyTalent: applyTalent,
    openUpgradePanel: openUpgradePanel,
    closeUpgradePanel: closeUpgradePanel,
    awardXp: awardXp,
    rollCards: rollCards,
    currentWeapon: currentWeapon,
    talentLevel: talentLevel,
    spawnEnemy: spawnEnemy,
    spawnPickup: spawnPickup,
    damagePlayer: damagePlayer,
    Net: Net,
    playerDps: playerDps,
    damageEnemy: damageEnemy,
    buildSnapshot: buildSnapshot,
    TALENTS: TALENTS,
    WEAPONS: WEAPONS,
    findTalentDef: findTalentDef,
    newPlayer: newPlayer,
    startCoopRun: startCoopRun,
    surrenderPlayer: surrenderPlayer,
    syncRosterToPlayers: syncRosterToPlayers,
    update: update,
    render: render,
    selfTest: runSelfTest
  };

  if (typeof location !== "undefined" && location.search.indexOf("selftest") >= 0) {
    const result = runSelfTest();
    selftestEl.className = result.ok ? "visible" : "visible fail";
    selftestEl.textContent = (result.ok ? "SELFTEST-OK " : "SELFTEST-FAIL ") + JSON.stringify(result, null, 2);
    document.title = result.ok ? "SELFTEST-OK" : "SELFTEST-FAIL";
    render();
  } else {
    requestAnimationFrame(frame);
  }
})();
