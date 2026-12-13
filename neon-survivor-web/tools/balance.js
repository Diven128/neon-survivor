/* Difficulty probe: plays the real update loop with a simple kiting AI.
 *
 * Usage:
 *   ELECTRON_RUN_AS_NODE=1 "D:\dsh\DeepSeek Harness.exe" tools/balance.js [seconds] [runs]
 */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const WEB = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(WEB, "game.js"), "utf8");

const SECONDS = Number(process.argv[2] || 120);
const RUNS = Number(process.argv[3] || 5);

function makeGradient() { return { addColorStop: function () {} }; }

function makeContext() {
  const noop = function () {};
  return {
    globalAlpha: 1, globalCompositeOperation: "source-over",
    fillStyle: "#000", strokeStyle: "#000", lineWidth: 1,
    font: "", textAlign: "left", textBaseline: "alphabetic",
    shadowColor: "", shadowBlur: 0,
    createRadialGradient: makeGradient, createLinearGradient: makeGradient,
    measureText: function () { return { width: 8 }; },
    save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
    setTransform: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    arc: noop, fill: noop, stroke: noop, fillRect: noop, strokeRect: noop, clearRect: noop,
    fillText: noop, drawImage: noop, clip: noop, rect: noop,
    setLineDash: noop, getLineDash: function () { return []; }
  };
}

function makeElement(id) {
  const listeners = Object.create(null);
  return {
    id: id, textContent: "", className: "", style: {}, width: 1280, height: 720,
    addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener: function () {},
    dispatch: function (type, ev) { (listeners[type] || []).forEach(function (fn) { fn(ev || {}); }); },
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 1280, height: 720 }; },
    getContext: function () { return makeContext(); }
  };
}

function makeWorld() {
  const elements = { game: makeElement("game"), selftest: makeElement("selftest") };
  const storage = new Map();
  const win = makeElement("window");
  win.innerWidth = 1280;
  win.innerHeight = 720;
  win.devicePixelRatio = 1;
  win.requestAnimationFrame = function () { return 1; };
  win.localStorage = {
    getItem: function (k) { return storage.has(k) ? storage.get(k) : null; },
    setItem: function (k, v) { storage.set(k, String(v)); }
  };
  const doc = {
    title: "", fullscreenElement: null,
    getElementById: function (id) { return elements[id] || null; },
    createElement: function () { return makeElement("created"); },
    addEventListener: function () {},
    documentElement: { requestFullscreen: function () { return Promise.resolve(); } },
    exitFullscreen: function () { return Promise.resolve(); }
  };
  const sandbox = {
    console: console, Math: Math, JSON: JSON, Date: Date, Map: Map, Set: Set,
    Object: Object, Array: Array, String: String, Number: Number, Boolean: Boolean,
    Promise: Promise, Error: Error, isFinite: isFinite, isNaN: isNaN,
    parseInt: parseInt, parseFloat: parseFloat,
    window: win, document: doc,
    location: { search: "", href: "file:///index.html" },
    requestAnimationFrame: win.requestAnimationFrame,
    setTimeout: function () { return 0; }, clearTimeout: function () {}
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, { filename: "game.js" });
  return win.NeonSurvivor;
}

function play(game, seconds) {
  const G = game.G;
  const dt = 1 / 60;
  const steps = Math.round(seconds / dt);
  game.startRun();

  for (let i = 0; i < steps; i++) {
    const p = G.player;
    if (G.state === "playing" && p.pending > 0 && !G.panelOpen) game.openUpgradePanel();
    if (G.panelOpen) {
      // 模拟一个"会挑卡"的玩家：优先武器/伤害/射速，其次生存
      const prefs = ["weapon", "damage", "rate", "burn", "explode", "crit", "critdmg", "multishot", "pierce", "hp", "shield", "slow", "magnet", "speed", "dash", "leech", "combo"];
      let pick = 0;
      for (let k = 0; k < prefs.length; k++) {
        const idx = G.cards.findIndex(function (c) {
          return (c.kind === "weapon" ? "weapon" : c.id) === prefs[k];
        });
        if (idx >= 0) { pick = idx; break; }
      }
      game.chooseTalent(pick);
    }

    // 瞄最近的敌人（略微预判）
    let best = null;
    let bestD = Infinity;
    for (let k = 0; k < G.enemies.length; k++) {
      const e = G.enemies[k];
      const d = (e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y);
      if (d < bestD) { bestD = d; best = e; }
    }

    if (best) {
      const d = Math.sqrt(bestD);
      const lead = d / 3400;
      G.mouse.x = best.x + best.speed * lead * 0.35;
      G.mouse.y = best.y;
    } else {
      G.mouse.x = p.x + 400;
      G.mouse.y = p.y;
    }

    G.input.firing = true;
    G.input.up = G.input.down = G.input.left = G.input.right = false;

    // 走位：近了就退，同时不要贴边；血少时优先去拿回血球
    let targetX = 0;
    let targetY = 0;
    let fleeing = false;

    if (p.hp < 55) {
      let orb = null;
      let orbD = Infinity;
      for (let k = 0; k < G.pickups.length; k++) {
        const kk = G.pickups[k];
        const d = (kk.x - p.x) * (kk.x - p.x) + (kk.y - p.y) * (kk.y - p.y);
        if (d < orbD) { orbD = d; orb = kk; }
      }
      if (orb) { targetX = orb.x; targetY = orb.y; fleeing = true; }
    }

    if (!fleeing && best) {
      const d = Math.sqrt(bestD);
      if (d < 430) {
        targetX = p.x - (best.x - p.x);
        targetY = p.y - (best.y - p.y);
        fleeing = true;
      }
    }

    if (fleeing) {
      const dx = targetX - p.x;
      const dy = targetY - p.y;
      if (Math.abs(dx) > Math.abs(dy)) {
        if (dx > 0) G.input.right = true; else G.input.left = true;
      } else {
        if (dy > 0) G.input.down = true; else G.input.up = true;
      }
    }

    // 贴边就回中心
    if (Math.abs(p.x) > 1600) G.input[p.x > 0 ? "left" : "right"] = true;
    if (Math.abs(p.y) > 1600) G.input[p.y > 0 ? "up" : "down"] = true;

    // 被贴身就冲刺
    if (best && bestD < 300 * 300 && p.dashCd <= 0) {
      // 冲刺方向 = 远离敌人
      const dx = p.x - best.x;
      const dy = p.y - best.y;
      if (Math.abs(dx) > Math.abs(dy)) G.input[dx > 0 ? "right" : "left"] = true;
      else G.input[dy > 0 ? "down" : "up"] = true;
      game.tryDash();
    }

    game.update(dt);

    if (G.state === "dead") break;
  }

  return {
    died: G.state === "dead",
    time: Math.round(G.playTime),
    wave: G.wave,
    kills: G.kills,
    score: G.score,
    comboBest: G.comboBest
  };
}

const game = makeWorld();
const results = [];
for (let i = 0; i < RUNS; i++) {
  const r = play(game, SECONDS);
  results.push(r);
  console.log(
    "run " + (i + 1) + ": " +
    (r.died ? "died" : "survived") + " at " + r.time + "s" +
    "  wave=" + r.wave +
    "  kills=" + r.kills +
    "  score=" + r.score +
    "  bestCombo=" + r.comboBest
  );
}

const waves = results.map(function (r) { return r.wave; });
const times = results.map(function (r) { return r.time; });
const avg = function (arr) { return Math.round(arr.reduce(function (a, b) { return a + b; }, 0) / arr.length); };

console.log("");
console.log("avg wave " + avg(waves) + "  avg time " + avg(times) + "s  deaths " +
  results.filter(function (r) { return r.died; }).length + "/" + RUNS);
