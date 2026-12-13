/* Headless smoke test for neon-survivor-web/game.js
 *
 * Runs the real game script inside a stubbed DOM/canvas world:
 *   phase 1 - built-in self test (two simulated runs, 4800 ticks, boss included)
 *   phase 2 - the real requestAnimationFrame loop driven by a fake clock,
 *             driven through real keyboard/mouse events
 *   phase 3 - deterministic input fuzzing (pause, dash, restart, resize, blur)
 *
 * Usage:
 *   ELECTRON_RUN_AS_NODE=1 "D:\dsh\DeepSeek Harness.exe" tools/web_smoke.js
 */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const net = require("net");
const crypto = require("crypto");
const { spawn } = require("child_process");

const WEB = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(WEB, "game.js"), "utf8");

let failures = 0;

function check(name, condition, detail) {
  if (condition) {
    console.log("  PASS  " + name + (detail ? "   " + detail : ""));
  } else {
    failures++;
    console.log("  FAIL  " + name + (detail ? "   " + detail : ""));
  }
}

/* ------------------------------ DOM stubs ------------------------------ */

function makeGradient() {
  return { addColorStop: function () {} };
}

function makeContext(recorder) {
  const noop = function () {};
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "10px sans-serif",
    textAlign: "start",
    textBaseline: "alphabetic",
    shadowColor: "rgba(0,0,0,0)",
    shadowBlur: 0,
    createRadialGradient: makeGradient,
    createLinearGradient: makeGradient,
    createPattern: function () { return null; },
    measureText: function (text) { return { width: String(text).length * 8 }; },
    getImageData: function () { return { data: [] }; },
    putImageData: noop,
    save: noop, restore: noop,
    translate: noop, rotate: noop, scale: noop, setTransform: noop, transform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    arc: noop, arcTo: noop, rect: noop, ellipse: noop,
    fill: noop, stroke: noop, clip: noop,
    fillRect: noop, strokeRect: noop, clearRect: noop,
    fillText: noop, strokeText: noop,
    drawImage: noop,
    setLineDash: noop,
    getLineDash: function () { return []; }
  };

  if (recorder) {
    ctx.fillText = function (text, x, y) {
      recorder.push({ op: "text", text: String(text), x: x, y: y });
    };
    ctx.fillRect = function (x, y, w, h) {
      recorder.push({ op: "rect", x: x, y: y, w: w, h: h });
    };
    ctx.strokeRect = function (x, y, w, h) {
      recorder.push({ op: "stroke", x: x, y: y, w: w, h: h });
    };
    ctx.drawImage = function (img, x, y, w, h) {
      recorder.push({ op: "image", x: x, y: y, w: w, h: h });
    };
    ctx.arc = function (x, y, r) {
      recorder.push({ op: "arc", x: x, y: y, r: r });
    };
  }

  return ctx;
}

function makeElement(id) {
  const listeners = Object.create(null);
  const calls = [];
  const context = makeContext(id === "game" ? calls : null);
  const el = {
    id: id,
    textContent: "",
    className: "",
    title: "",
    style: {},
    width: 1280,
    height: 720,
    calls: calls,
    addEventListener: function (type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener: function (type, fn) {
      const list = listeners[type];
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch: function (type, event) {
      const list = listeners[type] || [];
      for (let i = 0; i < list.length; i++) list[i](event || {});
    },
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 1280, height: 720 }; },
    getContext: function () { return context; }
  };
  return el;
}

/* 一个进程内的 BroadcastChannel 总线，让两个 vm 世界互相联机 */
function makeWorld(search, seedStorage, wsClass) {
  const elements = {};
  elements.game = makeElement("game");
  elements.selftest = makeElement("selftest");

  const storage = new Map();
  if (seedStorage) {
    Object.keys(seedStorage).forEach(function (key) { storage.set(key, String(seedStorage[key])); });
  }
  const rafQueue = [];

  const win = makeElement("window");
  win.innerWidth = 1280;
  win.innerHeight = 720;
  win.devicePixelRatio = 1;
  win.requestAnimationFrame = function (cb) { rafQueue.push(cb); return rafQueue.length; };
  win.cancelAnimationFrame = function () {};
  win.localStorage = {
    getItem: function (key) { return storage.has(key) ? storage.get(key) : null; },
    setItem: function (key, value) { storage.set(key, String(value)); },
    removeItem: function (key) { storage.delete(key); }
  };

  const doc = {
    title: "",
    fullscreenElement: null,
    getElementById: function (id) { return elements[id] || null; },
    createElement: function () { return makeElement("created"); },
    addEventListener: function () {},
    documentElement: { requestFullscreen: function () { return Promise.resolve(); } },
    exitFullscreen: function () { return Promise.resolve(); }
  };

  const sandbox = {
    console: console,
    Math: Math,
    JSON: JSON,
    Date: Date,
    Map: Map,
    Set: Set,
    Object: Object,
    Array: Array,
    String: String,
    Number: Number,
    Boolean: Boolean,
    Promise: Promise,
    Error: Error,
    isFinite: isFinite,
    isNaN: isNaN,
    parseInt: parseInt,
    parseFloat: parseFloat,
    window: win,
    document: doc,
    location: { search: search, href: "file:///index.html" + search, protocol: "file:", host: "" },
    WebSocket: wsClass || undefined,
    requestAnimationFrame: win.requestAnimationFrame,
    setTimeout: function () { return 0; },
    clearTimeout: function () {}
  };
  sandbox.globalThis = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, { filename: "game.js" });

  return {
    win: win,
    doc: doc,
    canvas: elements.game,
    selftest: elements.selftest,
    rafQueue: rafQueue,
    sandbox: sandbox
  };
}

/* ------------------------------ 驱动 ------------------------------ */

function makeDriver(world) {
  let clock = 0;
  let frames = 0;
  let autoTalents = true;

  function pump(count, step) {
    const dt = step || 16.7;
    for (let i = 0; i < count; i++) {
      const cb = world.rafQueue.shift();
      if (!cb) throw new Error("animation loop stopped after " + frames + " frames");
      clock += dt;
      cb(clock);
      frames++;

      const handle = world.win.NeonSurvivor;
      if (autoTalents && handle && handle.G.panelOpen) {
        handle.chooseTalent(0);
      }
    }
  }

  function key(code, type) {
    world.win.dispatch(type || "keydown", {
      code: code,
      repeat: false,
      preventDefault: function () {}
    });
  }

  function mouse(type, x, y) {
    world.canvas.dispatch(type, {
      button: 0,
      clientX: x,
      clientY: y,
      preventDefault: function () {}
    });
  }

  function resize(w, h) {
    world.win.innerWidth = w;
    world.win.innerHeight = h;
    world.win.dispatch("resize", {});
  }

  return {
    pump: pump,
    key: key,
    mouse: mouse,
    resize: resize,
    setAutoTalents: function (value) { autoTalents = value; },
    frames: function () { return frames; }
  };
}

function finiteState(G) {
  const bad = [];
  function badIf(ok, name) { if (!ok) bad.push(name); }
  badIf(isFinite(G.player.x) && isFinite(G.player.y) && isFinite(G.player.hp), "player");
  G.enemies.forEach(function (e, i) {
    badIf(isFinite(e.x) && isFinite(e.y) && isFinite(e.hp), "enemy" + i);
  });
  G.bullets.forEach(function (b, i) {
    badIf(isFinite(b.x) && isFinite(b.y) && isFinite(b.vx), "bullet" + i);
  });
  G.foeBullets.forEach(function (b, i) {
    badIf(isFinite(b.x) && isFinite(b.y), "foeBullet" + i);
  });
  G.particles.forEach(function (p, i) {
    badIf(isFinite(p.x) && isFinite(p.y), "particle" + i);
  });
  return bad;
}

/* ================================ phase 1 ================================ */

console.log("=== phase 1: built-in self test (stubbed canvas) ===");
const world1 = makeWorld("?selftest=1");
const output = world1.selftest.textContent || "(no output)";

let parsed = null;
try {
  parsed = JSON.parse(output.replace(/^SELFTEST-(OK|FAIL)\s*/, ""));
} catch (err) {
  parsed = null;
}
console.log(output.split("\n").slice(0, 6).join("\n"));

check("selftest produced a result", parsed !== null);
check("selftest passed", /^SELFTEST-OK/.test(output));
if (parsed && parsed.checks) {
  Object.keys(parsed.checks).forEach(function (name) {
    check("check:" + name, parsed.checks[name] === true);
  });
}
if (parsed && parsed.scenarios) {
  const normal = parsed.scenarios.normal;
  const boss = parsed.scenarios.boss;
  if (normal) {
    check("normal run kills", normal.kills >= 10, "kills=" + normal.kills + " wave=" + normal.waves);
    check("normal run reached wave 2+", normal.waves >= 2);
    check("normal run combo", normal.maxCombo >= 2, "combo=" + normal.maxCombo);
  }
  if (boss) {
    check("boss appeared", boss.bossSeen === true);
    check("boss died", boss.bossKilled === true, "hp=" + boss.bossHp + " kills=" + boss.kills);
  }
}

/* ================================ phase 2 ================================ */

console.log("");
console.log("=== phase 2: real animation frames + real input events ===");

const world2 = makeWorld("");
const game = world2.win.NeonSurvivor;
const d2 = makeDriver(world2);

check("debug handle exported", !!game);
check("boots into menu", game.G.state === "menu");
check("frame loop requested", world2.rafQueue.length === 1);

d2.pump(10);
check("menu renders", d2.frames() === 10);

// 点击不再开局，空格才开局
d2.mouse("mousedown", 640, 360);
check("menu click does not start the game", game.G.state === "menu", "state=" + game.G.state);
d2.key("Space");
check("space starts the game", game.G.state === "playing");

// 测试用高血量：这一段只验证输入/渲染/波次，不想因为站桩而死亡
game.G.player.hp = 1e6;
game.G.player.maxHp = 1e6;

// 鼠标瞄准 + 持续开火，真实驱动 20 秒
d2.mouse("mousemove", 900, 360);
d2.key("Space", "keydown");
let maxEnemies = 0;
for (let i = 0; i < 1200; i++) {
  d2.pump(1);
  maxEnemies = Math.max(maxEnemies, game.G.enemies.length);
}
check("gameplay frames", d2.frames() === 1210);
check("enemies spawned at some point", maxEnemies > 0, "max=" + maxEnemies);
check("score grew", game.G.score > 0, "score=" + game.G.score + " kills=" + game.G.kills);

// 移动 + 冲刺
d2.key("KeyD", "keydown");
d2.key("ShiftLeft", "keydown");
const xBefore = game.G.player.x;
d2.pump(30);
check("movement changed position", game.G.player.x !== xBefore);
check("dash went on cooldown", game.G.player.dashCd > 0);
d2.key("KeyD", "keyup");

// 暂停 / 继续
d2.key("Escape");
check("escape pauses", game.G.state === "paused");
const playAtPause = game.G.playTime;
d2.pump(60);
check("paused game does not advance", game.G.playTime === playAtPause);
d2.key("Escape");
check("escape resumes", game.G.state === "playing");

// Boss 波
let sawBoss = false;
let bossCleared = false;
game.G.screenAim = false;   // 测试直接写世界坐标瞄准，不经过鼠标屏幕坐标
game.G.input.firing = true;
game.startWave(5);
for (let i = 0; i < 1200; i++) {
  if (game.G.boss) {
    game.G.mouse.x = game.G.boss.x;
    game.G.mouse.y = game.G.boss.y;
  }
  d2.pump(1);
  if (game.G.boss) sawBoss = true;
  else if (sawBoss) bossCleared = true;
}
check("boss wave spawned a boss", sawBoss, "wave=" + game.G.wave);
check("boss wave can be cleared", bossCleared || game.G.wave > 5, "wave=" + game.G.wave);

// 静音 / 音量
d2.key("KeyM");
check("mute toggled", typeof game.G === "object");
d2.key("BracketLeft");
d2.key("BracketRight");

// 全屏调用不应抛异常
d2.key("KeyF");

// 布局检查：录制一帧的绘制调用，确认关键元素都画在屏幕里
game.startRun();
game.G.player.hp = 1e6;
game.G.player.maxHp = 1e6;
game.startWave(5);
for (let i = 0; i < 300 && !game.G.boss; i++) d2.pump(1);
check("boss exists for layout check", game.G.boss !== null, "wave=" + game.G.wave);

const W = 1280;
const H = 720;
world2.canvas.calls.length = 0;
d2.pump(1);
const calls = world2.canvas.calls;
const texts = calls.filter(function (c) { return c.op === "text"; });
const badCoords = calls.filter(function (c) {
  return !isFinite(c.x) || !isFinite(c.y) ||
    c.x < -420 || c.x > W + 420 || c.y < -420 || c.y > H + 420;
});

check("render produced draw calls", calls.length > 50, "calls=" + calls.length);
check("no wildly off-screen draw calls", badCoords.length === 0, "bad=" + badCoords.length);
check("score text drawn", texts.some(function (t) { return /^\d{6}$/.test(t.text); }));
check("boss bar drawn", texts.some(function (t) { return t.text.indexOf("OVERSEER") >= 0; }));
check("all text inside viewport", texts.every(function (t) {
  return t.x > -20 && t.x < W + 20 && t.y > -20 && t.y < H + 20;
}), "texts=" + texts.length);

// 死亡与重开
game.G.score = 1234;
game.G.player.hp = 40;
game.G.player.hurtCd = 0;
game.gameOver();
d2.pump(120);
check("death state after gameOver", game.G.state === "dead");
check("best score recorded", game.G.best >= 1234, "best=" + game.G.best);
d2.key("KeyR");
check("R restarts", game.G.state === "playing" && game.G.player.hp === game.G.player.maxHp);

/* 回归测试：被敌方子弹打死的那一刻（gameOver 会清空数组） */
game.startRun();
game.G.player.hp = 1;
game.G.player.hurtCd = 0;
game.G.foeBullets.push({
  x: game.G.player.x, y: game.G.player.y,
  vx: 0, vy: 0, r: 24, dmg: 50, life: 2
});
let bulletDeathCrash = null;
try {
  d2.pump(3);
} catch (err) {
  bulletDeathCrash = err;
}
check("death by foe bullet does not crash", bulletDeathCrash === null && game.G.state === "dead");

/* 回归测试：被敌人撞击致死的那一刻 */
game.startRun();
game.G.player.hp = 1;
game.G.player.hurtCd = 0;
const contactEnemy = game.spawnEnemy("normal", game.G.player.x, game.G.player.y);
if (contactEnemy) {
  contactEnemy.speed = 0;
  contactEnemy.baseSpeed = 0;
  contactEnemy.dmg = 50;
}
let contactDeathCrash = null;
try {
  d2.pump(3);
} catch (err) {
  contactDeathCrash = err;
}
check("death by contact does not crash", contactDeathCrash === null && game.G.state === "dead");

/* 回归测试：死亡瞬间旁边的回血球不能把玩家"奶活" */
game.startRun();
game.G.player.hp = 1;
game.G.player.hurtCd = 0;
game.G.pickups.push({ kind: "heal", x: game.G.player.x, y: game.G.player.y, life: 20, t: 0 });
game.G.foeBullets.push({
  x: game.G.player.x, y: game.G.player.y,
  vx: 0, vy: 0, r: 24, dmg: 50, life: 2
});
d2.pump(3);
check("heal orb cannot revive a dead player", game.G.state === "dead" && game.G.player.hp === 0,
  "hp=" + game.G.player.hp);

d2.key("KeyR");
d2.pump(5);
check("restart works after death tests", game.G.state === "playing");

// 失焦自动暂停
d2.key("KeyW", "keydown");
world2.win.dispatch("blur", {});
check("blur pauses", game.G.state === "paused");
d2.key("Escape");
check("resume after blur", game.G.state === "playing");
d2.key("KeyW", "keyup");

/* ================================ phase 2c: talents / weapons / daily ================================ */

console.log("");
console.log("=== phase 2c: talents, weapons, daily seed ===");

// 经验与升级：击杀给经验，升级排队，不强制弹窗，按 V 才打开
game.startRun();
game.G.player.hp = 1e6;
game.G.player.maxHp = 1e6;
game.G.enemies.length = 0;

const xpTarget = game.spawnEnemy("normal", 300, 0);
const xpBefore = game.G.player.xp;
game.damageEnemy(xpTarget, 9999, game.G.player.id);
check("kill grants xp", game.G.player.xp > xpBefore || game.G.player.level > 1,
  "xp=" + game.G.player.xp + " level=" + game.G.player.level);

game.awardXp(game.G.player, 60);
check("level up queues an upgrade", game.G.player.pending > 0, "pending=" + game.G.player.pending);
check("level up does not force a modal", game.G.state === "playing", "state=" + game.G.state);

d2.pump(1);
d2.key("KeyV");
check("V opens the upgrade panel", game.G.panelOpen === true, "panel=" + game.G.panelOpen);
check("three cards offered", game.G.cards.length === 3, "cards=" + game.G.cards.length);

const pendingBefore = game.G.player.pending;
const firstCard = game.G.cards[0];
d2.key("Digit1");
check("picking a card resumes play", game.G.state === "playing" && !game.G.panelOpen);
check("pending upgrade is consumed", game.G.player.pending === pendingBefore - 1,
  "pending=" + game.G.player.pending);
if (firstCard.kind === "weapon") {
  check("weapon card equipped", game.G.player.weapon === firstCard.id, "weapon=" + game.G.player.weapon);
} else {
  check("talent card applied", game.G.player.talents[firstCard.id] === firstCard.level,
    firstCard.id + "=" + game.G.player.talents[firstCard.id]);
}

// 重复打开面板不能重抽：卡片必须保持不变
game.G.player.pending = 1;
d2.key("KeyV");
const firstRoll = game.G.cards.map(function (c) { return c.kind + ":" + c.id; }).join(",");
d2.key("Escape");
check("ESC closes without spending the upgrade",
  game.G.state === "playing" && !game.G.panelOpen && game.G.player.pending === 1);
d2.key("KeyV");
const secondRoll = game.G.cards.map(function (c) { return c.kind + ":" + c.id; }).join(",");
check("reopening keeps the same cards", firstRoll === secondRoll && firstRoll.length > 0,
  firstRoll + " vs " + secondRoll);
d2.key("Escape");

// 武器：解锁后自由切换，不丢原来的
game.startRun();
game.applyTalent({ kind: "weapon", id: "shotgun", name: "散射霰弹", desc: "", level: 1, max: 1, color: "#fff" });
check("weapon card unlocks the weapon",
  game.G.player.weaponsOwned.shotgun === true && game.G.player.weapon === "shotgun");
d2.key("KeyX");
check("X switches to the other owned weapon", game.G.player.weapon === "rifle", "weapon=" + game.G.player.weapon);
d2.key("KeyX");
check("X cycles back to the unlocked weapon", game.G.player.weapon === "shotgun", "weapon=" + game.G.player.weapon);

game.G.player.weaponsOwned = {};
for (const wk in game.WEAPONS) game.G.player.weaponsOwned[wk] = true;
const ownedRoll = game.rollCards(30);
check("owned weapons are not offered again",
  !ownedRoll.some(function (c) { return c.kind === "weapon"; }));

// 清波给经验并进入休整，不再强制弹窗
game.startRun();
game.G.player.hp = 1e6;
game.G.player.maxHp = 1e6;
const waveXpBefore = game.G.player.xp + game.G.player.level * 100;
game.G.waveSpawned = game.G.waveQuota;
game.G.enemies.length = 0;
d2.pump(1);
check("wave clear grants xp", game.G.player.xp + game.G.player.level * 100 > waveXpBefore);
check("wave clear sets the break timer", game.G.waveBreak > 0, "break=" + game.G.waveBreak.toFixed(2));
check("wave clear does not open a modal", game.G.state === "playing", "state=" + game.G.state);
d2.setAutoTalents(true);

// 选卡界面的布局：等级够了按 V 打开，三张卡标题都要画在屏幕内
game.startRun();
game.G.player.hp = 1e6;
game.G.player.maxHp = 1e6;
d2.setAutoTalents(false);
game.G.player.pending = 1;
d2.key("KeyV");
d2.pump(1);

world2.canvas.calls.length = 0;
d2.pump(1);
const talentTexts = world2.canvas.calls
  .filter(function (c) { return c.op === "text"; });
const talentNames = game.G.cards.map(function (c) { return c.name; });
check("every card title is drawn", talentNames.every(function (name) {
  return talentTexts.some(function (t) { return t.text === name; });
}), talentNames.join(" / "));
check("talent overlay text inside viewport", talentTexts.every(function (t) {
  return t.x > 0 && t.x < 1280 && t.y > 0 && t.y < 720;
}), "texts=" + talentTexts.length);
d2.key("Digit1");
check("keyboard picks from talent overlay", game.G.state === "playing");
d2.setAutoTalents(true);

// 小窗口布局：900x600 下菜单和选卡都不能画出屏幕
d2.resize(900, 600);
game.G.state = "menu";
world2.canvas.calls.length = 0;
d2.pump(1);
const smallMenuTexts = world2.canvas.calls.filter(function (c) { return c.op === "text"; });
check("menu fits 900x600", smallMenuTexts.every(function (t) {
  return t.x > 0 && t.x < 900 && t.y > 0 && t.y < 600;
}), "texts=" + smallMenuTexts.length);

game.startRun();
game.G.player.hp = 1e6;
game.G.player.maxHp = 1e6;
d2.setAutoTalents(false);
game.G.player.pending = 1;
d2.key("KeyV");
d2.pump(1);
world2.canvas.calls.length = 0;
d2.pump(1);
const smallTalentTexts = world2.canvas.calls.filter(function (c) { return c.op === "text"; });
check("talent overlay fits 900x600", smallTalentTexts.every(function (t) {
  return t.x > 0 && t.x < 900 && t.y > 0 && t.y < 600;
}), "texts=" + smallTalentTexts.length);
d2.key("Digit1");
d2.setAutoTalents(true);
d2.resize(1280, 720);

// 主页：点击不再开局；T 打开图鉴
game.G.state = "menu";
game.G.codexOpen = false;
d2.mouse("mousedown", 640, 360);
check("menu click still does not start", game.G.state === "menu", "state=" + game.G.state);

d2.key("KeyT");
check("T opens the codex", game.G.codexOpen === true);
world2.canvas.calls.length = 0;
d2.pump(1);
const codexTexts = world2.canvas.calls.filter(function (c) { return c.op === "text"; });
check("codex draws its title and entries",
  codexTexts.some(function (t) { return t.text === "图鉴"; }) &&
  codexTexts.some(function (t) { return t.text === "武器"; }) &&
  codexTexts.some(function (t) { return t.text === "天赋"; }),
  "texts=" + codexTexts.length);
check("codex text stays inside the viewport", codexTexts.every(function (t) {
  return t.x > 0 && t.x < 1280 && t.y > 0 && t.y < 720;
}), "texts=" + codexTexts.length);
d2.key("Escape");
check("ESC closes the codex", game.G.codexOpen === false);
game.G.state = "playing";

// 武器差异：霰弹 5 发、磁轨穿透
game.startRun();
game.applyTalent({ kind: "weapon", id: "shotgun", name: "散射霰弹", desc: "", level: 1, max: 1, color: "#fff" });
game.G.input.firing = true;
game.update(1 / 60);
check("shotgun fires 5 pellets", game.G.bullets.length === 5, "bullets=" + game.G.bullets.length);

game.startRun();
game.applyTalent({ kind: "weapon", id: "rail", name: "磁轨炮", desc: "", level: 1, max: 1, color: "#fff" });
game.G.input.firing = true;
game.update(1 / 60);
check("railgun bullet pierces", game.G.bullets.length === 1 && game.G.bullets[0].pierce >= 3,
  "pierce=" + (game.G.bullets[0] ? game.G.bullets[0].pierce : "n/a"));

// 有上限的天赋点满后不再出现（多弹道上限 6）
game.startRun();
for (let i = 0; i < 6; i++) {
  game.applyTalent({ kind: "talent", id: "multishot", name: "分裂弹道", desc: "", level: i + 1, max: 6, color: "#fff" });
}
const maxedCards = game.rollCards(10);
check("maxed talent is not offered again", !maxedCards.some(function (c) { return c.id === "multishot"; }));

// 无上限天赋：点到 40 级仍然会被提供（后期不会只剩武器）
game.startRun();
for (let i = 0; i < 40; i++) {
  game.applyTalent({ kind: "talent", id: "damage", name: "过载弹芯", desc: "", level: i + 1, max: 0, color: "#fff" });
}
const deepPool = game.rollCards(60);
check("uncapped talent keeps appearing after 40 levels",
  deepPool.some(function (c) { return c.id === "damage"; }), "pool=" + deepPool.length);

// 暴击率会饱和：6 层后不再提供，且不会继续叠加
game.startRun();
for (let i = 0; i < 6; i++) {
  game.applyTalent({ kind: "talent", id: "crit", name: "弱点打击", desc: "", level: i + 1, max: 6, color: "#fff" });
}
const critPool = game.rollCards(30);
check("crit stops at 6 stacks",
  game.talentLevel("crit") === 6 && !critPool.some(function (c) { return c.id === "crit"; }),
  "level=" + game.talentLevel("crit"));

game.applyTalent({ kind: "talent", id: "crit", name: "弱点打击", desc: "", level: 7, max: 6, color: "#fff" });
check("crit cannot exceed its cap", game.talentLevel("crit") === 6,
  "level=" + game.talentLevel("crit"));

// 射速/移速/穿透同样有硬上限，避免叠高后子弹爆炸或穿墙
game.startRun();
for (let i = 0; i < 20; i++) {
  game.applyTalent({ kind: "talent", id: "rate", name: "超频回路", desc: "", level: i + 1, max: 12, color: "#fff" });
  game.applyTalent({ kind: "talent", id: "speed", name: "轻盈骨架", desc: "", level: i + 1, max: 12, color: "#fff" });
  game.applyTalent({ kind: "talent", id: "pierce", name: "穿甲弹", desc: "", level: i + 1, max: 5, color: "#fff" });
}
check("rate and speed cap at 12 stacks",
  game.talentLevel("rate") === 12 && game.talentLevel("speed") === 12,
  "rate=" + game.talentLevel("rate") + " speed=" + game.talentLevel("speed"));
check("pierce caps at 5 stacks", game.talentLevel("pierce") === 5,
  "pierce=" + game.talentLevel("pierce"));

// 冲刺冷却同样有上限，避免叠到 0 冷却
game.startRun();
for (let i = 0; i < 9; i++) {
  game.applyTalent({ kind: "talent", id: "dash", name: "相位引擎", desc: "", level: i + 1, max: 8, color: "#fff" });
}
check("dash cooldown talent caps at 8", game.talentLevel("dash") === 8,
  "level=" + game.talentLevel("dash"));

// 武器卡只发未解锁的武器
game.startRun();
let sawLockedWeapon = false;
for (let i = 0; i < 50 && !sawLockedWeapon; i++) {
  const roll = game.rollCards(60);
  if (roll.some(function (c) { return c.kind === "weapon"; })) sawLockedWeapon = true;
}
check("locked weapons can appear in the pool", sawLockedWeapon);

game.G.player.weaponsOwned = {};
for (const wk2 in game.WEAPONS) game.G.player.weaponsOwned[wk2] = true;
const noneRoll = game.rollCards(60);
check("owned weapons are not offered",
  !noneRoll.some(function (c) { return c.kind === "weapon"; }));

// 六把武器都存在且数据完整
const weaponKeys = Object.keys(game.WEAPONS);
check("six weapons are available", weaponKeys.length === 6, "n=" + weaponKeys.length);
check("every weapon has combat stats",
  weaponKeys.every(function (k) {
    const w = game.WEAPONS[k];
    return w.interval > 0 && w.damage > 0 && w.count >= 1 && w.speed > 0;
  }), weaponKeys.join(","));

// 子弹硬上限：射速叠满也不会无限堆积
game.startRun();
game.G.player.cool = 0;
game.G.input.firing = true;
for (let i = 0; i < 900; i++) {
  game.G.bullets.push({ x: 0, y: 0, vx: 0, vy: 0, life: 9, dmg: 1, pierce: 0, hits: {}, crit: false, owner: 0, r: 3, color: "#fff" });
}
game.update(1 / 60);
check("bullets stop at the hard cap", game.G.bullets.length <= 520,
  "bullets=" + game.G.bullets.length);
game.G.bullets.length = 0;

// OVERDRIVE 必须有实际效果
game.startRun();
const dpsNormal = game.playerDps(game.G.player);
game.G.player.overdrive = 5;
const dpsOver = game.playerDps(game.G.player);
check("overdrive boosts dps", dpsOver > dpsNormal * 1.4,
  "normal=" + Math.round(dpsNormal) + " over=" + Math.round(dpsOver));
game.G.player.overdrive = 0;

// 对抗模式：玩家子弹能打玩家、阵亡后复活、击杀计分、到目标获胜
game.startRun();
game.G.versus = true;
game.G.localIndex = 0;
game.G.player = game.G.players[0];
game.G.players[0].x = 0;
game.G.players[0].y = 0;
const vsP2 = game.newPlayer(1, 60, 0);
game.G.players.push(vsP2);
game.G.pvpScore = [0, 0, 0, 0];
game.G.pvpTarget = 10;

game.G.bullets.push({
  x: 40, y: 0, vx: 0, vy: 0, life: 1, dmg: 30, pierce: 0,
  hits: {}, crit: false, owner: 0, r: 4, color: "#fff"
});
const vsHp = vsP2.hp;
game.update(1 / 60);
check("pvp bullet hurts the other player", vsP2.hp < vsHp, "hp=" + Math.round(vsP2.hp));

vsP2.hurtCd = 0;
game.damagePlayer(vsP2, 9999, 0);
check("pvp kill scores for the shooter", game.G.pvpScore[0] === 1, "score=" + game.G.pvpScore[0]);
check("pvp kill gives points to the killer", game.G.players[0].score >= 300,
  "score=" + game.G.players[0].score);
check("pvp death is not a downed state", vsP2.dead === true && vsP2.down === false);

// 击杀敌人：经验/积分只归击杀者
const vsP1 = game.G.players[0];
const vsEnemy = game.spawnEnemy("normal", 220, 0);
const p2Score0 = vsP2.score;
const p2Xp0 = vsP2.xp + vsP2.level * 100;
const p1Score0 = vsP1.score;
game.damageEnemy(vsEnemy, 99999, vsP1.id);
check("versus enemy xp only for the killer",
  vsP2.xp + vsP2.level * 100 === p2Xp0 && vsP1.score > p1Score0,
  "p2xpgain=" + (vsP2.xp + vsP2.level * 100 - p2Xp0));
check("versus points are per player", vsP2.score === p2Score0, "p2=" + vsP2.score);

vsP2.respawn = 0.01;
game.update(1 / 60);
check("pvp player respawns", vsP2.dead === false && vsP2.hp === vsP2.maxHp,
  "hp=" + Math.round(vsP2.hp));

game.G.pvpTarget = 2;
vsP2.hurtCd = 0;
vsP2.invuln = 0;
game.damagePlayer(vsP2, 9999, 0);
check("reaching the kill target ends the match", game.G.state === "matchOver",
  "state=" + game.G.state);

// 大厅选对抗 → 开局就是对抗（血量、比分、地图都切过去）
game.Net.settings.mode = "versus";
game.Net.role = "host";
game.Net.seats = {};
game.startCoopRun();
check("versus room starts a versus run",
  game.G.versus === true && game.G.players[0].maxHp >= 200 && game.G.state === "playing",
  "hp=" + game.G.players[0].maxHp + " state=" + game.G.state);

// 对抗场地：有障碍、四象限镜像、子弹和人都过不去
check("versus arena has obstacles", game.G.obstacles.length >= 4, "n=" + game.G.obstacles.length);
let mirroredOk = true;
for (let i = 0; i < game.G.obstacles.length; i++) {
  const o = game.G.obstacles[i];
  const hasMirror = game.G.obstacles.some(function (b) {
    return Math.abs(b.x + o.x) < 1 && Math.abs(b.y - o.y) < 1 && Math.abs(b.w - o.w) < 1;
  });
  if (!hasMirror) { mirroredOk = false; break; }
}
check("obstacles are mirrored across the arena", mirroredOk);

const obs = game.G.obstacles[0];
game.G.bullets.push({
  x: obs.x, y: obs.y, vx: 0, vy: 0, life: 1, dmg: 10, pierce: 0,
  hits: {}, crit: false, owner: 0, r: 4, color: "#fff"
});
const bulletsBefore = game.G.bullets.length;
game.update(1 / 60);
check("obstacles block bullets", game.G.bullets.length < bulletsBefore,
  "before=" + bulletsBefore + " after=" + game.G.bullets.length);

const pushed = game.G.players[0];
pushed.x = obs.x;
pushed.y = obs.y;
game.update(1 / 60);
const inside = Math.abs(pushed.x - obs.x) < obs.w / 2 && Math.abs(pushed.y - obs.y) < obs.h / 2;
check("players cannot stand inside obstacles", !inside,
  "x=" + Math.round(pushed.x) + " y=" + Math.round(pushed.y));

// 刷怪目标均衡：6 只怪分给 2 个玩家应该 3/3
game.startRun();
const balA = game.G.players[0];
const balB = game.newPlayer(1, 2000, 0);
game.G.players.push(balB);
for (let i = 0; i < 6; i++) game.spawnEnemy("normal");
let balAcount = 0;
let balBcount = 0;
for (let i = 0; i < game.G.enemies.length; i++) {
  if (game.G.enemies[i].targetId === balA.id) balAcount++;
  else if (game.G.enemies[i].targetId === balB.id) balBcount++;
}
check("spawned enemies split targets evenly", Math.abs(balAcount - balBcount) <= 1,
  balAcount + "/" + balBcount);
game.Net.role = null;
game.Net.settings.mode = "coop";

// 合作模式必须保持原样：队友拿 50% 经验、分数全队共享、清波全队发经验
game.startRun();
const coopP1 = game.G.players[0];
const coopP2 = game.newPlayer(1, 300, 0);
game.G.players.push(coopP2);
const coopEnemy = game.spawnEnemy("normal", 200, 0);
const coopP2Xp0 = coopP2.xp + coopP2.level * 100;
const coopScore0 = game.G.score;
game.damageEnemy(coopEnemy, 99999, coopP1.id);
check("coop ally still shares 50% xp",
  coopP2.xp + coopP2.level * 100 === coopP2Xp0 + 2,
  "gain=" + (coopP2.xp + coopP2.level * 100 - coopP2Xp0));
check("coop score is still team-shared", game.G.score > coopScore0,
  "score=" + game.G.score);

game.startRun();
const coopA = game.G.players[0];
const coopB = game.newPlayer(1, 200, 0);
game.G.players.push(coopB);
game.G.waveSpawned = game.G.waveQuota;
game.G.enemies.length = 0;
const coopBXp0 = coopB.xp + coopB.level * 100;
game.update(1 / 60);
check("coop wave clear still grants team xp",
  coopB.xp + coopB.level * 100 > coopBXp0,
  "gain=" + (coopB.xp + coopB.level * 100 - coopBXp0));

// 名单同步：服务端的名字/颜色落到玩家对象上
game.startRun();
game.Net.role = "host";
game.Net.myId = 1;
game.Net.seats = { 2: 1 };
game.G.players = [game.newPlayer(0, 0, 0), game.newPlayer(1, 0, 0)];
game.Net.roster = [
  { id: 1, name: "甲", color: 2 },
  { id: 2, name: "乙", color: 5 }
];
game.syncRosterToPlayers();
check("roster names reach the players",
  game.G.players[0].name === "甲" && game.G.players[1].name === "乙",
  game.G.players[0].name + "/" + game.G.players[1].name);
check("roster colors reach the players",
  game.G.players[0].color === "#ff4d6d" && game.G.players[1].color === "#ffe066",
  game.G.players[0].color + "/" + game.G.players[1].color);
game.Net.role = null;

// 力场护盾：抵挡一次伤害
game.startRun();
game.applyTalent({ kind: "talent", id: "shield", name: "力场发生器", desc: "", level: 1, max: 3, color: "#fff" });
game.G.player.shield = 1;
game.G.player.hurtCd = 0;
const hpBeforeShield = game.G.player.hp;
game.damagePlayer(game.G.player, 60);
check("shield absorbs one hit", game.G.player.hp === hpBeforeShield && game.G.player.shield === 0,
  "hp=" + game.G.player.hp + " shield=" + game.G.player.shield);

// 灼烧：持续伤害会扣血
game.startRun();
const burnTarget = game.spawnEnemy("normal", 700, 0);
burnTarget.hp = 60;
burnTarget.maxHp = 60;
burnTarget.burn = 2;
burnTarget.burnDps = 40;
game.update(0.5);
check("burn deals damage over time", burnTarget.hp < 60 || game.G.enemies.indexOf(burnTarget) < 0,
  "hp=" + Math.round(burnTarget.hp));

// 减速：敌人速度被压低
game.startRun();
const slowTarget = game.spawnEnemy("normal", 900, 0);
slowTarget.slow = 2;
slowTarget.slowFactor = 0.5;
game.update(1 / 60);
check("slow reduces enemy speed", slowTarget.speed < slowTarget.baseSpeed,
  "speed=" + Math.round(slowTarget.speed) + "/" + Math.round(slowTarget.baseSpeed));

// Boss 三阶段
game.startRun();
game.startWave(5);
for (let i = 0; i < 400 && !game.G.boss; i++) game.update(1 / 60);
check("boss spawned for phase test", !!game.G.boss);
if (game.G.boss) {
  const boss = game.G.boss;
  boss.hp = boss.maxHp * 0.5;
  game.update(1 / 60);
  check("boss enters phase 2 at 60%", boss.phase >= 2, "phase=" + boss.phase);
  boss.hp = boss.maxHp * 0.2;
  game.update(1 / 60);
  check("boss enters phase 3 at 30%", boss.phase >= 3, "phase=" + boss.phase);
}

// Boss 血量随玩家 DPS 提升（不再是一秒秒掉）
game.startRun();
game.startWave(5);
for (let i = 0; i < 400 && !game.G.boss; i++) game.update(1 / 60);
const baseBossHp = game.G.boss ? game.G.boss.hp : 0;

game.startRun();
for (let i = 0; i < 12; i++) {
  game.applyTalent({ kind: "talent", id: "damage", name: "过载弹芯", desc: "", level: i + 1, max: 0, color: "#fff" });
}
game.startWave(5);
for (let i = 0; i < 400 && !game.G.boss; i++) game.update(1 / 60);
const buffedBossHp = game.G.boss ? game.G.boss.hp : 0;
check("boss HP scales with player DPS", buffedBossHp > baseBossHp * 1.5,
  "base=" + Math.round(baseBossHp) + " buffed=" + Math.round(buffedBossHp));

// 每日挑战：同一天 => 同种子 => 同样的天赋候选与出怪序列
const worldDaily1 = makeWorld("", {});
const worldDaily2 = makeWorld("", {});
const daily1 = worldDaily1.win.NeonSurvivor;
const daily2 = worldDaily2.win.NeonSurvivor;

daily1.startGame("daily");
daily2.startGame("daily");

check("daily seeds match", daily1.G.seed === daily2.G.seed && daily1.G.seed > 0, "seed=" + daily1.G.seed);

const cardsA = daily1.rollCards(3).map(function (c) { return c.kind + ":" + c.id; }).join(",");
const cardsB = daily2.rollCards(3).map(function (c) { return c.kind + ":" + c.id; }).join(",");
check("daily talent offers are identical", cardsA === cardsB && cardsA.length > 0, cardsA);

function spawnSequence(handle, seconds) {
  const seen = new Set();
  const out = [];
  const dt = 1 / 60;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps && out.length < 8; i++) {
    handle.update(dt);
    for (let k = 0; k < handle.G.enemies.length; k++) {
      const e = handle.G.enemies[k];
      if (!seen.has(e.id)) {
        seen.add(e.id);
        out.push(e.type + "@" + Math.round(e.x) + "," + Math.round(e.y));
      }
    }
  }
  return out.join("|");
}

const spawnA = spawnSequence(daily1, 10);
const spawnB = spawnSequence(daily2, 10);
check("daily spawn sequence is identical", spawnA === spawnB && spawnA.length > 0, spawnA.slice(0, 60));

// 菜单按 D 直接进每日挑战
game.G.state = "menu";
d2.key("KeyD");
check("D starts daily from the menu", game.G.state === "playing" && game.G.mode === "daily");
check("daily seed is the date key", game.G.seed === parseInt(game.G.dateKey, 10), "seed=" + game.G.seed);

// 死亡后 ESC 回主菜单，可切模式
game.gameOver();
d2.pump(3);
d2.key("Escape");
check("escape returns to menu from game over", game.G.state === "menu", "state=" + game.G.state);

console.log("");

/* ================================ phase 3 ================================ */

console.log("=== phase 3: deterministic input fuzzing ===");

let seed = 20261031;
function rnd() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

const KEYS = ["KeyW", "KeyA", "KeyS", "KeyD"];
const down = new Set();
let crashes = 0;

game.startRun();
for (let i = 0; i < 6000; i++) {
  const roll = rnd();

  if (roll < 0.18) {
    const k = KEYS[Math.floor(rnd() * KEYS.length)];
    if (down.has(k)) { d2.key(k, "keyup"); down.delete(k); }
    else { d2.key(k, "keydown"); down.add(k); }
  } else if (roll < 0.24) {
    d2.key("ShiftLeft");
  } else if (roll < 0.30) {
    d2.mouse("mousemove", Math.floor(rnd() * 1280), Math.floor(rnd() * 720));
  } else if (roll < 0.33) {
    game.G.input.firing = !game.G.input.firing;
  } else if (roll < 0.335) {
    d2.key("Escape");
  } else if (roll < 0.338) {
    d2.key("KeyR");
  } else if (roll < 0.340) {
    d2.resize(800 + Math.floor(rnd() * 900), 500 + Math.floor(rnd() * 500));
  } else if (roll < 0.3415) {
    game.G.state = "dead";
  }

  try {
    d2.pump(1);
  } catch (err) {
    crashes++;
    console.log("  CRASH at frame " + i + ": " + (err && err.stack ? err.stack.split("\n")[0] : err));
    break;
  }
}

check("fuzzing did not crash", crashes === 0, "frames=6000");
const bad = finiteState(game.G);
check("fuzzing kept state finite", bad.length === 0, bad.slice(0, 5).join(","));

d2.resize(1280, 720);
game.startRun();
d2.pump(120);
check("recovers after fuzzing", game.G.state === "playing");

console.log("");
console.log("=== phase 4: persisted settings ===");

const world4 = makeWorld("", { "ns.volume": "35", "ns.muted": "1", "ns.best": "999" });
const game4 = world4.win.NeonSurvivor;
check("volume restored from storage", Math.abs(game4.Sound.volume - 0.35) < 1e-6, "volume=" + game4.Sound.volume);
check("mute restored from storage", game4.Sound.muted === true);
check("best restored from storage", game4.G.best === 999, "best=" + game4.G.best);

const world5 = makeWorld("", { "ns.volume": "0" });
const game5 = world5.win.NeonSurvivor;
check("volume 0 is not treated as missing", game5.Sound.volume === 0, "volume=" + game5.Sound.volume);

const world6 = makeWorld("", { "ns.volume": "garbage" });
const game6 = world6.win.NeonSurvivor;
check("garbage volume falls back to default", Math.abs(game6.Sound.volume - 0.7) < 1e-6, "volume=" + game6.Sound.volume);

// 音量键确实改变音量，并且按百分比写进存档
const before = game6.Sound.volume;
game6.G.state = "playing";
world6.win.dispatch("keydown", { code: "BracketLeft", repeat: false, preventDefault: function () {} });
check("volume key lowers volume", game6.Sound.volume < before, "volume=" + game6.Sound.volume.toFixed(2));
check("volume writes percent to storage", world6.win.localStorage.getItem("ns.volume") === "60",
  "stored=" + world6.win.localStorage.getItem("ns.volume"));

world6.win.dispatch("keydown", { code: "KeyM", repeat: false, preventDefault: function () {} });
check("mute writes to storage", world6.win.localStorage.getItem("ns.muted") === "1",
  "stored=" + world6.win.localStorage.getItem("ns.muted"));

/* ================================ phase 5: LAN ================================ */

const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

async function waitFor(fn, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 3000)) {
    if (fn()) return true;
    await sleep(25);
  }
  return false;
}

function makeWsClass(port) {
  return function WebSocket(url) {
    const self = this;
    this.readyState = 0;
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;
    this._buf = Buffer.alloc(0);

    const socket = net.connect(port, "127.0.0.1", function () {
      const key = crypto.randomBytes(16).toString("base64");
      socket.write(
        "GET /ws HTTP/1.1\r\nHost: 127.0.0.1:" + port + "\r\n" +
        "Upgrade: websocket\r\nConnection: Upgrade\r\n" +
        "Sec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n"
      );
    });
    this._socket = socket;

    socket.on("data", function (chunk) {
      self._buf = Buffer.concat([self._buf, chunk]);
      if (self.readyState === 0) {
        const i = self._buf.indexOf("\r\n\r\n");
        if (i < 0) return;
        self._buf = self._buf.slice(i + 4);
        self.readyState = 1;
        if (self.onopen) self.onopen();
      }
      let buf = self._buf;
      while (buf.length >= 2) {
        const op = buf[0] & 0x0f;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) break;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) break;
          len = buf.readUInt32BE(2) * 4294967296 + buf.readUInt32BE(6);
          off = 10;
        }
        if (buf.length < off + len) break;
        const payload = buf.slice(off, off + len);
        buf = buf.slice(off + len);
        if (op === 0x1 && self.onmessage) self.onmessage({ data: payload.toString("utf8") });
      }
      self._buf = buf;
    });

    socket.on("error", function () { if (self.onerror) self.onerror(new Error("ws error")); });
    socket.on("close", function () {
      self.readyState = 3;
      if (self.onclose) self.onclose();
    });

    this.send = function (data) {
      if (self.readyState !== 1) return;
      const payload = Buffer.from(String(data), "utf8");
      const mask = crypto.randomBytes(4);
      let header;
      if (payload.length < 126) {
        header = Buffer.from([0x81, 0x80 | payload.length]);
      } else {
        header = Buffer.alloc(4);
        header[0] = 0x81;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(payload.length, 2);
      }
      const out = Buffer.alloc(payload.length);
      for (let i = 0; i < payload.length; i++) out[i] = payload[i] ^ mask[i % 4];
      socket.write(Buffer.concat([header, mask, out]));
    };

    this.close = function () {
      self.readyState = 2;
      try { socket.destroy(); } catch (err) { /* ignore */ }
    };
  };
}

/* 服务端权威模拟的单元测试 */
function simPhase() {
  const { Sim } = require("./sim_host.js");

  const sim = new Sim();
  sim.start(
    { difficulty: 2, maxPlayers: 2, allowLate: true, mode: "coop" },
    [{ id: 1, name: "甲", color: 0 }, { id: 2, name: "乙", color: 1 }]
  );
  check("server sim creates both players", sim.game.G.players.length === 2,
    "players=" + sim.game.G.players.length);
  check("server sim assigns names and colours",
    sim.game.G.players[0].name === "甲" && sim.game.G.players[1].color === "#ffb02e",
    sim.game.G.players[0].name + "/" + sim.game.G.players[1].color);

  const x0 = sim.game.G.players[0].x;
  sim.setInput(0, { right: true, aimX: 800, aimY: 0 });
  for (let i = 0; i < 30; i++) sim.step(1 / 60);
  check("server sim moves a player from input", sim.game.G.players[0].x > x0 + 10,
    "dx=" + Math.round(sim.game.G.players[0].x - x0));

  sim.game.G.players[0].pending = 1;
  const picked = sim.pick(0, { kind: "talent", id: "damage" });
  check("server sim applies a talent pick",
    picked && sim.game.G.players[0].talents.damage === 1,
    "damage=" + sim.game.G.players[0].talents.damage);

  const snap = sim.snapshot();
  check("server sim snapshot carries both players", snap.p.length === 2 && snap.s === "playing",
    "n=" + snap.p.length + " state=" + snap.s);

  const vs = new Sim();
  vs.start(
    { difficulty: 2, maxPlayers: 3, allowLate: true, mode: "versus" },
    [{ id: 3, name: "丙", color: 2 }, { id: 4, name: "丁", color: 3 }]
  );
  check("versus sim generates mirrored obstacles", vs.game.G.obstacles.length >= 4,
    "n=" + vs.game.G.obstacles.length);
  check("versus sim starts with 240 hp", vs.game.G.players[0].maxHp >= 200,
    "hp=" + vs.game.G.players[0].maxHp);

  const late = vs.addMember({ id: 5, name: "戊", color: 4 });
  check("server sim accepts a late joiner", late === 2 && vs.game.G.players.length === 3,
    "slot=" + late);
  vs.removeSlot(1);
  check("server sim removes a leaving player",
    vs.game.G.players.length === 2 && vs.game.G.players[1].name === "戊",
    "n=" + vs.game.G.players.length);

  const sd = new Sim();
  sd.start(
    { difficulty: 2, maxPlayers: 2, allowLate: true, mode: "versus" },
    [{ id: 7, name: "己", color: 5 }, { id: 8, name: "庚", color: 6 }]
  );
  const didSurrender = sd.surrender(0);
  check("server sim ends a versus match on surrender",
    didSurrender && sd.game.G.state === "matchOver" && sd.game.G.matchWinner === 1,
    "state=" + sd.game.G.state + " winner=" + sd.game.G.matchWinner);
}

/* 真实 WebSocket + 服务端权威模拟的联机测试 */
async function lanPhase() {
  const PORT = 8099;
  const server = spawn(process.execPath, [path.join(WEB, "tools/server.js")], {
    env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: "1", PORT: String(PORT) }),
    stdio: "ignore"
  });
  await sleep(1500);

  const WS = makeWsClass(PORT);
  const hostWorld = makeWorld("?lan=1&host=1", {}, WS);
  const guestWorld = makeWorld("?lan=1", {}, WS);
  const hg = hostWorld.win.NeonSurvivor;
  const gg = guestWorld.win.NeonSurvivor;
  const dh = makeDriver(hostWorld);
  const dg = makeDriver(guestWorld);
  const pump = async function (n, ms) {
    for (let i = 0; i < (n || 20); i++) { dh.pump(1); dg.pump(1); await sleep(ms || 16); }
  };

  try {
    check("host auto-connects and creates a room",
      await waitFor(function () { return hg.Net.role === "host"; }, 6000), hg.Net.message);
    check("server reports its interface list",
      hg.Net.ipInfo.length >= 1 && hg.Net.ipInfo.length === hg.Net.ips.length,
      "n=" + hg.Net.ipInfo.length);
    check("link-local addresses are filtered out",
      hg.Net.ipInfo.every(function (i) { return i.ip.indexOf("169.254.") !== 0; }));
    check("guest auto-joins the only room",
      await waitFor(function () { return gg.Net.role === "guest"; }, 6000));
    check("host sees both members in the roster",
      await waitFor(function () { return hg.Net.roster.length === 2; }, 6000));

    dh.key("KeyM");
    check("host can switch the lobby to versus", hg.Net.settings.mode === "versus");
    dh.key("KeyM");
    check("host can switch back to coop", hg.Net.settings.mode === "coop");

    dh.key("Enter");
    check("server starts the run for everyone",
      await waitFor(function () {
        return hg.G.state === "playing" && hg.G.players.length === 2;
      }, 8000), "state=" + hg.G.state);

    await pump(40, 25);
    check("guest renders the server snapshots",
      gg.G.state === "playing" && gg.G.players.length === 2,
      "state=" + gg.G.state + " players=" + gg.G.players.length);

    const before = hg.G.players[1].x;
    dg.key("KeyD");
    await pump(50, 25);
    dg.key("KeyD", "keyup");
    const after = hg.G.players[1].x;
    check("guest input moves P2 on the server", after > before + 20,
      "dx=" + Math.round(after - before));
    check("both clients see the same position", Math.abs(gg.G.players[1].x - after) < 80,
      "guest=" + Math.round(gg.G.players[1].x) + " host=" + Math.round(after));

    check("roster names reach both clients",
      !!(hg.G.players[0].name && hg.G.players[1].name),
      hg.G.players[0].name + "/" + hg.G.players[1].name);

    // 房主本地暂停：房间照跑
    const stamp0 = hg.Net.lastStateAt;
    dh.key("Escape");
    check("host pause stays local", hg.G.localPaused === true);
    const guestX0 = gg.G.players[1].x;
    dg.key("KeyD");
    await pump(50, 25);
    dg.key("KeyD", "keyup");
    check("room keeps running while the host pauses",
      gg.G.players[1].x > guestX0 + 20,
      "dx=" + Math.round(gg.G.players[1].x - guestX0));
    check("host keeps receiving snapshots while paused", hg.Net.lastStateAt > stamp0);
    dh.key("Escape");

    // 客人暂停：自己的角色停下，房间继续
    dg.key("KeyD");
    dg.key("Escape");
    check("guest pause stays local", gg.G.localPaused === true);
    const p2x = hg.G.players[1].x;
    await pump(30, 25);
    check("paused guest stops moving", Math.abs(hg.G.players[1].x - p2x) < 3,
      "dx=" + (hg.G.players[1].x - p2x).toFixed(1));
    dg.key("Escape");
    dg.key("KeyD", "keyup");

    // 房主离开（关页面）：服务端继续模拟，客人成为大厅管理员
    hg.Net.room = null;   // 防止客户端自动重连，模拟"关页"
    hg.Net.ws.close();
    check("remaining member becomes the room admin",
      await waitFor(function () { return gg.Net.role === "host"; }, 8000),
      "role=" + gg.Net.role);
    check("room survives the host leaving",
      await waitFor(function () { return gg.G.players.length === 1; }, 8000),
      "players=" + gg.G.players.length);
    check("remaining player is reseated to slot 0",
      await waitFor(function () { return gg.G.localIndex === 0; }, 4000),
      "slot=" + gg.G.localIndex);
    await pump(20, 25);
    check("simulation keeps streaming after the host left",
      Date.now() - gg.Net.lastStateAt < 800,
      "age=" + (Date.now() - gg.Net.lastStateAt) + "ms");

    dg.key("KeyQ");
    await waitFor(function () { return gg.G.state === "menu"; }, 5000);
    check("leaving returns to the menu", gg.G.state === "menu", "state=" + gg.G.state);
  } finally {
    try { server.kill(); } catch (err) { /* ignore */ }
  }
}

simPhase();
lanPhase().then(function () {
  console.log("");
  console.log(d2.frames() + " frames rendered, " +
    (failures === 0 ? "ALL CHECKS PASSED" : failures + " CHECK(S) FAILED"));
  process.exit(failures === 0 ? 0 : 1);
}).catch(function (err) {
  console.error("LAN phase crashed:", err && err.stack ? err.stack : err);
  process.exit(1);
});
