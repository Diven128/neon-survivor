/* Headless game host for the room server.
 *
 * Loads the real game.js into a vm sandbox with no-op DOM/Canvas stubs and
 * exposes a tiny API the server uses to run an authoritative simulation.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "game.js"), "utf8");
const PALETTE = [
  "#12e4ff", "#ffb02e", "#ff4d6d", "#7cff6b",
  "#b388ff", "#ffe066", "#4dd2ff", "#ff8fab",
  "#9dff4d", "#ff6b35", "#00e0b8", "#ff4dff"
];

function makeCtx(canvas) {
  return new Proxy({}, {
    get(target, prop) {
      if (prop === "canvas") return canvas;
      return function () {
        if (prop === "createRadialGradient" || prop === "createLinearGradient") {
          return { addColorStop: function () {} };
        }
        if (prop === "measureText") return { width: 0 };
        if (prop === "getImageData") return { data: [] };
        return undefined;
      };
    },
    set() { return true; }
  });
}

function makeGame() {
  const noop = function () {};
  const canvas = {
    width: 1280, height: 720, style: {},
    getContext: function () { return makeCtx(canvas); },
    addEventListener: noop,
    removeEventListener: noop,
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 1280, height: 720 }; },
    dispatch: noop
  };
  const selftest = { textContent: "", className: "", style: {} };
  const storage = new Map();
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    addEventListener: noop,
    removeEventListener: noop,
    requestAnimationFrame: function () { return 1; },
    cancelAnimationFrame: noop,
    localStorage: {
      getItem: function (k) { return storage.has(k) ? storage.get(k) : null; },
      setItem: function (k, v) { storage.set(k, String(v)); }
    },
    location: { search: "", href: "file:///index.html", protocol: "file:", host: "" }
  };
  const doc = {
    title: "",
    hidden: false,
    fullscreenElement: null,
    body: { appendChild: noop },
    addEventListener: noop,
    getElementById: function (id) { return id === "game" ? canvas : selftest; },
    createElement: function () {
      return { style: {}, addEventListener: noop, appendChild: noop, blur: noop, focus: noop, select: noop, value: "" };
    },
    documentElement: { requestFullscreen: function () { return Promise.resolve(); } },
    exitFullscreen: function () { return Promise.resolve(); }
  };

  const sandbox = {
    console: console, Math: Math, JSON: JSON, Date: Date, Map: Map, Set: Set,
    Object: Object, Array: Array, String: String, Number: Number, Boolean: Boolean,
    Promise: Promise, Error: Error, isFinite: isFinite, isNaN: isNaN,
    parseInt: parseInt, parseFloat: parseFloat,
    window: win, document: doc, location: win.location,
    requestAnimationFrame: win.requestAnimationFrame,
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    performance: { now: function () { return Date.now(); } }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, { filename: "game.js" });
  return win.NeonSurvivor;
}

class Sim {
  constructor() {
    this.game = makeGame();
    this.started = false;
  }

  /** members: [{ id, name, color }] in slot order (creator first) */
  start(settings, members) {
    const game = this.game;
    game.Net.settings = {
      difficulty: settings.difficulty || 2,
      maxPlayers: settings.maxPlayers || 2,
      allowLate: settings.allowLate !== false,
      mode: settings.mode === "versus" ? "versus" : "coop"
    };
    game.Net.myId = members.length ? members[0].id : 0;
    game.Net.seats = {};
    game.Net.role = "host";
    members.forEach((m, i) => { game.Net.seats[m.id] = i; });
    game.startCoopRun();

    members.forEach((m, i) => {
      const p = game.G.players[i];
      if (!p) return;
      p.name = m.name || ("玩家" + (i + 1));
      p.color = PALETTE[(m.color || 0) % PALETTE.length];
    });
    this.started = true;
  }

  addMember(member) {
    if (!this.started) return -1;
    const game = this.game;
    const slot = game.G.players.length;
    if (slot >= game.Net.settings.maxPlayers) return -1;
    const p = game.newPlayer(slot, 0, 0);
    p.name = member.name || ("玩家" + (slot + 1));
    p.color = PALETTE[(member.color || 0) % PALETTE.length];
    game.G.players.push(p);
    game.Net.seats[member.id] = slot;
    game.syncRosterToPlayers();
    return slot;
  }

  removeSlot(slot) {
    const game = this.game;
    if (!game.G.players[slot]) return;
    game.G.players.splice(slot, 1);
    for (let i = 0; i < game.G.players.length; i++) game.G.players[i].id = i;
    if (game.G.localIndex >= game.G.players.length) {
      game.G.localIndex = Math.max(0, game.G.players.length - 1);
    }
    game.G.player = game.G.players[game.G.localIndex] || game.G.players[0];
  }

  setInput(slot, input) {
    const game = this.game;
    const p = game.G.players[slot];
    if (!p || !input) return;

    // 0 号位会被 syncLocalInput() 用 G.input 覆盖，所以本地玩家要写全局输入
    if (slot === game.G.localIndex) {
      game.G.input.up = !!input.up;
      game.G.input.down = !!input.down;
      game.G.input.left = !!input.left;
      game.G.input.right = !!input.right;
      game.G.input.firing = !!input.firing;
      game.G.screenAim = false;
      game.G.mouse.x = Number(input.aimX) || 0;
      game.G.mouse.y = Number(input.aimY) || 0;
      p.aimX = game.G.mouse.x;
      p.aimY = game.G.mouse.y;
    } else {
      p.input.up = !!input.up;
      p.input.down = !!input.down;
      p.input.left = !!input.left;
      p.input.right = !!input.right;
      p.input.firing = !!input.firing;
      p.aimX = Number(input.aimX) || 0;
      p.aimY = Number(input.aimY) || 0;
    }
    if (input.dash) game.tryDash(p);
  }

  pick(slot, card) {
    const game = this.game;
    const p = game.G.players[slot];
    if (!p || !card || p.pending <= 0) return false;

    if (card.kind === "weapon") {
      const w = game.WEAPONS[card.id];
      if (!w || p.weaponsOwned[card.id]) return false;
      game.applyTalent({ kind: "weapon", id: card.id, name: w.name, color: w.color }, p);
    } else {
      const def = game.findTalentDef(card.id);
      if (!def) return false;
      if (def.max > 0 && game.talentLevel(def.id, p) >= def.max) return false;
      game.applyTalent({ kind: "talent", id: def.id, name: def.name, color: def.color }, p);
    }
    p.pending -= 1;
    return true;
  }

  step(dt) {
    if (!this.started) return;
    this.game.update(dt);
  }

  surrender(slot) {
    if (!this.started) return false;
    const p = this.game.G.players[slot];
    if (!p) return false;
    return this.game.surrenderPlayer(p);
  }

  snapshot() {
    return this.game.buildSnapshot();
  }

  obstacles() {
    return this.game.G.obstacles;
  }

  state() {
    return this.game.G.state;
  }
}

module.exports = { Sim: Sim, PALETTE: PALETTE };
