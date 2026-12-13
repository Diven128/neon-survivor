/* Real-browser LAN smoke test (two separate browser processes).
 *
 * Headless Chromium freezes rAF in background tabs, so the host and guest
 * each get their own browser instance. Both are real Edge pages talking to
 * the real server over real WebSockets.
 *
 * Run: ELECTRON_RUN_AS_NODE=1 "DSH.exe" tools/browser_lan_test.js
 */

"use strict";

const net = require("net");
const http = require("http");
const crypto = require("crypto");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { spawn } = require("child_process");

const PORT = 8799;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const MODE = process.env.NEON_MODE === "versus" ? "versus" : "coop";

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? "  PASS  " : "  FAIL  ") + name + (detail ? "   " + detail : ""));
  if (!ok) failures += 1;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpReq(port, method, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: port, path: urlPath, method: method, timeout: 3000 },
      (res) => {
        let data = "";
        res.on("data", (c) => { data += c; });
        res.on("end", () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("http timeout")));
    req.end();
  });
}

async function waitCdp(port) {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await httpReq(port, "GET", "/json/version");
      if (r.status === 200) return true;
    } catch (err) { /* not up */ }
    await sleep(200);
  }
  return false;
}

/* --------------------------- CDP websocket -------------------------- */

function cdpConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const u = new URL(wsUrl);
    const socket = net.connect(Number(u.port), u.hostname, () => {
      const key = crypto.randomBytes(16).toString("base64");
      socket.write(
        "GET " + u.pathname + " HTTP/1.1\r\nHost: " + u.hostname + ":" + u.port + "\r\n" +
        "Upgrade: websocket\r\nConnection: Upgrade\r\n" +
        "Sec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n"
      );
    });

    const client = { socket, buffer: Buffer.alloc(0), pending: {}, nextId: 1, handshook: false };

    socket.on("data", (chunk) => {
      client.buffer = Buffer.concat([client.buffer, chunk]);
      if (!client.handshook) {
        const idx = client.buffer.indexOf("\r\n\r\n");
        if (idx < 0) return;
        if (client.buffer.slice(0, idx).toString().indexOf("101") < 0) {
          reject(new Error("cdp handshake failed"));
          return;
        }
        client.handshook = true;
        client.buffer = client.buffer.slice(idx + 4);
        resolve(client);
      }
      let buf = client.buffer;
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
        if (op !== 0x1) continue;
        let msg = null;
        try { msg = JSON.parse(payload.toString("utf8")); } catch (err) { continue; }
        if (msg.id && client.pending[msg.id]) {
          const p = client.pending[msg.id];
          delete client.pending[msg.id];
          clearTimeout(p.timer);
          p.resolve(msg);
        }
      }
      client.buffer = buf;
    });

    socket.on("error", reject);
  });
}

function cdpSend(client, method, params) {
  const id = client.nextId++;
  const payload = Buffer.from(JSON.stringify({ id, method, params: params || {} }), "utf8");
  const mask = crypto.randomBytes(4);
  let header;
  if (payload.length < 126) header = Buffer.from([0x81, 0x80 | payload.length]);
  else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  }
  const out = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) out[i] = payload[i] ^ mask[i % 4];
  client.socket.write(Buffer.concat([header, mask, out]));

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(method + " timeout")), 6000);
    client.pending[id] = { resolve, timer };
  });
}

async function evalJs(client, expression) {
  const res = await cdpSend(client, "Runtime.evaluate", {
    expression, returnByValue: true, awaitPromise: false
  });
  const r = res.result || {};
  if (r.exceptionDetails) return undefined;
  return r.result ? r.result.value : undefined;
}

async function evalAsync(client, expression) {
  const res = await cdpSend(client, "Runtime.evaluate", {
    expression, returnByValue: true, awaitPromise: true
  });
  const r = res.result || {};
  if (r.exceptionDetails) return undefined;
  return r.result ? r.result.value : undefined;
}

async function waitFor(client, expression, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await evalJs(client, expression);
    if (v) return v;
    await sleep(200);
  }
  throw new Error("timeout waiting for " + label);
}

async function pressKey(client, code, keyName, vk) {
  await cdpSend(client, "Input.dispatchKeyEvent", {
    type: "keyDown", code, key: keyName,
    windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
  });
  await cdpSend(client, "Input.dispatchKeyEvent", {
    type: "keyUp", code, key: keyName,
    windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
  });
}

function launchBrowser(port, profile) {
  return spawn(EDGE, [
    "--headless=new", "--no-sandbox", "--disable-gpu",
    "--remote-debugging-port=" + port,
    "--user-data-dir=" + profile,
    "--no-first-run", "--disable-extensions",
    "--window-size=1280,720",
    "about:blank"
  ], { stdio: "ignore" });
}

async function openTab(port, url) {
  let r = await httpReq(port, "PUT", "/json/new?" + encodeURIComponent(url));
  if (r.status !== 200) r = await httpReq(port, "GET", "/json/new?" + encodeURIComponent(url));
  if (r.status !== 200) throw new Error("cannot open tab " + r.status);
  const target = JSON.parse(r.body);
  const client = await cdpConnect(target.webSocketDebuggerUrl);
  await cdpSend(client, "Page.enable");
  await cdpSend(client, "Runtime.enable");
  return client;
}

async function main() {
  const server = spawn(process.execPath, [path.join(__dirname, "server.js")], {
    env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: "1", PORT: String(PORT) }),
    stdio: "ignore"
  });
  await sleep(1200);

  const profileA = path.join(os.tmpdir(), "neon-e2e-host-" + process.pid);
  const profileB = path.join(os.tmpdir(), "neon-e2e-guest-" + process.pid);
  let browserA = null;
  let browserB = null;

  try {
    browserA = launchBrowser(9333, profileA);
    browserB = launchBrowser(9334, profileB);
    check("host browser endpoint", await waitCdp(9333));
    check("guest browser endpoint", await waitCdp(9334));

    const base = "http://127.0.0.1:" + PORT + "/";
    const host = await openTab(9333, base + "?lan=1&host=1");
    const hostRole = await waitFor(host,
      "window.NeonSurvivor && NeonSurvivor.Net && NeonSurvivor.Net.role === 'host' ? 'host' : ''",
      10000, "host role");
    check("host page creates a room", hostRole === "host");

    const guest = await openTab(9334, base + "?lan=1");
    const guestRole = await waitFor(guest,
      "window.NeonSurvivor && NeonSurvivor.Net && NeonSurvivor.Net.role === 'guest' ? 'guest' : ''",
      10000, "guest role");
    check("guest page auto-joins", guestRole === "guest");

    check("host sees both members in the roster",
      (await waitFor(host, "NeonSurvivor.Net.roster.length === 2 ? '2' : ''", 8000, "roster")) === "2");

    const joinMsg = await evalJs(host, "NeonSurvivor.G.notice");
    check("host is told when someone joins", /加入/.test(joinMsg || ""), joinMsg);
    check("lobby count updates when someone joins",
      (await evalJs(host, "NeonSurvivor.Net.room.players")) === 2,
      "players=" + (await evalJs(host, "NeonSurvivor.Net.room.players")));
    const shotsDir = path.join(__dirname, "shots");
    fs.mkdirSync(shotsDir, { recursive: true });
    try {
      const shot = await cdpSend(host, "Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(shotsDir, "lan_lobby_notice.png"),
        Buffer.from(shot.result.data, "base64"));
    } catch (err) { /* screenshot is best effort */ }

    if (MODE === "versus") await pressKey(host, "KeyM", "m", 77);

    await pressKey(host, "Enter", "Enter", 13);

    let playing = false;
    try {
      playing = (await waitFor(guest,
        "NeonSurvivor.G.state === 'playing' && NeonSurvivor.G.players.length === 2 ? 'playing' : ''",
        10000, "guest playing")) === "playing";
    } catch (err) { /* falls through to the check */ }
    if (!playing) {
      console.log("  DBG host:", await evalJs(host,
        "JSON.stringify({state:NeonSurvivor.G.state,role:NeonSurvivor.Net.role,time:NeonSurvivor.G.time,fatal:window.__fatal||''})"));
      console.log("  DBG guest:", await evalJs(guest,
        "JSON.stringify({state:NeonSurvivor.G.state,role:NeonSurvivor.Net.role,last:NeonSurvivor.Net.lastStateAt})"));
    }
    check("host start reaches the guest", playing);

    const before = await evalJs(host, "NeonSurvivor.G.players[1].x");
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyDown", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    await sleep(1200);
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyUp", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    const after = await evalJs(host, "NeonSurvivor.G.players[1].x");
    check("guest key moves P2 on the host",
      typeof before === "number" && after > before + 20,
      "before=" + Math.round(before) + " after=" + Math.round(after));

    const guestX = await evalJs(guest, "NeonSurvivor.G.players[1].x");
    check("guest sees the same position", Math.abs(guestX - after) < 80,
      "guest=" + Math.round(guestX) + " host=" + Math.round(after));

    // 插值检查：连续采样 26 帧，位置应该每帧小幅变化，而不是 30Hz 一跳
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyDown", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    const samples = await evalAsync(guest,
      "new Promise(function(resolve){var xs=[];var n=0;var t=setInterval(function(){xs.push(NeonSurvivor.G.players[1].x);if(++n>=26){clearInterval(t);resolve(xs);}},16);})");
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyUp", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    let maxStep = 0;
    let equalRuns = 0;
    let run = 0;
    if (Array.isArray(samples)) {
      for (let i = 1; i < samples.length; i++) {
        const d = Math.abs(samples[i] - samples[i - 1]);
        if (d > maxStep) maxStep = d;
        if (d === 0) { run += 1; if (run > equalRuns) equalRuns = run; }
        else run = 0;
      }
    }
    check("multiplayer movement is interpolated (no 30Hz stepping)",
      Array.isArray(samples) && maxStep < 45 && equalRuns <= 4,
      "maxStep=" + maxStep.toFixed(1) + " equalRun=" + equalRuns + " n=" + (samples ? samples.length : 0));

    const names = await evalJs(guest,
      "NeonSurvivor.G.players.map(function(p){return p.name || 'P';}).join(',')");
    check("guest receives roster names", typeof names === "string" && names.indexOf(",") > 0, names);

    // 房主自己也要能动（0 号位走的是本地输入分支）
    const hostX0 = await evalJs(host, "NeonSurvivor.G.players[0].x");
    await cdpSend(host, "Input.dispatchKeyEvent", {
      type: "keyDown", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    await sleep(1000);
    await cdpSend(host, "Input.dispatchKeyEvent", {
      type: "keyUp", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    const hostX1 = await evalJs(host, "NeonSurvivor.G.players[0].x");
    check("host can move its own player", hostX1 > hostX0 + 20,
      "x " + Math.round(hostX0) + " -> " + Math.round(hostX1));

    // 开火 → 服务端刷怪、计分，且没有 NaN
    await cdpSend(host, "Input.dispatchKeyEvent", {
      type: "keyDown", code: "Space", key: " ", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32
    });
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyDown", code: "Space", key: " ", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32
    });
    await sleep(2500);
    await cdpSend(host, "Input.dispatchKeyEvent", {
      type: "keyUp", code: "Space", key: " ", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32
    });
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyUp", code: "Space", key: " ", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32
    });
    const combat = await evalJs(guest,
      "JSON.stringify({enemies:NeonSurvivor.G.enemies.length,kills:NeonSurvivor.G.kills,wave:NeonSurvivor.G.wave,hp:NeonSurvivor.G.players.map(function(p){return p.hp;}),x:NeonSurvivor.G.players.map(function(p){return p.x;}),score:NeonSurvivor.G.players.map(function(p){return p.score;})})");
    const c = JSON.parse(combat);
    check("server spawns enemies for the room", c.enemies > 0 || c.kills > 0, combat);
    check("combat numbers are finite",
      c.hp.every(function (v) { return isFinite(v); }) &&
      c.x.every(function (v) { return isFinite(v); }) &&
      c.score.every(function (v) { return isFinite(v); }), combat);

    // 房主标签页被冻结（等价于切后台）：房间必须继续跑
    await cdpSend(host, "Page.setWebLifecycleState", { state: "frozen" });
    await sleep(600);
    const frozenX0 = await evalJs(guest, "NeonSurvivor.G.players[1].x");
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyDown", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    await sleep(1200);
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyUp", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    const frozenX1 = await evalJs(guest, "NeonSurvivor.G.players[1].x");
    check("room keeps running while the host tab is frozen",
      frozenX1 > frozenX0 + 20,
      "x " + Math.round(frozenX0) + " -> " + Math.round(frozenX1));

    await cdpSend(host, "Page.setWebLifecycleState", { state: "active" });
    // 冻结期间连接可能被浏览器断掉：客户端应自动重连并以新成员身份回到房间
    let rejoined = false;
    try {
      rejoined = (await waitFor(host,
        "NeonSurvivor.Net.role === 'guest' && NeonSurvivor.Net.lastStateAt > 0 && NeonSurvivor.G.players.length >= 2 ? 'ok' : ''",
        10000, "host reconnect")) === "ok";
    } catch (err) { /* check below */ }
    check("frozen host reconnects and rejoins the room", rejoined);
    check("frozen host catches up after waking",
      Math.abs(await evalJs(host, "NeonSurvivor.G.players[1].x") - frozenX1) < 200 ||
      rejoined,
      "host=" + Math.round(await evalJs(host, "NeonSurvivor.G.players[1].x")));

    // 房主直接关掉页面：服务端继续模拟，客人被重排到 0 号位
    await evalJs(host, "NeonSurvivor.Net.ws.close()");
    const solo = await waitFor(guest,
      "NeonSurvivor.G.players.length === 1 ? '1' : ''", 6000, "solo");
    check("room survives the host leaving", solo === "1");
    check("remaining player is reseated to slot 0",
      (await evalJs(guest, "NeonSurvivor.G.localIndex")) === 0);
    await sleep(700);
    const fresh = await evalJs(guest,
      "Date.now() - NeonSurvivor.Net.lastStateAt");
    check("simulation keeps streaming after the host left",
      typeof fresh === "number" && fresh < 600, "age=" + Math.round(fresh) + "ms");

    /* ---------------- 模式切换：合作 → 对抗 → 再合作 ---------------- */

    async function freshMenu(client) {
      await cdpSend(client, "Page.navigate", { url: base });
      await waitFor(client, "window.NeonSurvivor && NeonSurvivor.G.state === 'menu' ? 'menu' : ''",
        10000, "menu");
    }
    async function openLobby(client) {
      await pressKey(client, "KeyL", "l", 76);
      await waitFor(client, "NeonSurvivor.G.state === 'lobby' ? 'lobby' : ''", 6000, "lobby");
      await waitFor(client, "NeonSurvivor.Net.status === 'online' ? 'online' : ''", 6000, "online");
    }
    async function createRoom(client) {
      await pressKey(client, "KeyC", "c", 67);
      await waitFor(client, "NeonSurvivor.Net.role === 'host' ? 'host' : ''", 6000, "create room");
    }
    async function joinFirst(client) {
      await waitFor(client, "NeonSurvivor.Net.rooms.length > 0 ? '1' : ''", 6000, "room list");
      await pressKey(client, "Digit1", "1", 49);
      await waitFor(client, "NeonSurvivor.Net.role === 'guest' ? 'guest' : ''", 6000, "join room");
    }
    async function setMode(client, mode) {
      for (let i = 0; i < 3; i++) {
        if ((await evalJs(client, "NeonSurvivor.Net.settings.mode")) === mode) return;
        await pressKey(client, "KeyM", "m", 77);
        await sleep(200);
      }
    }

    await freshMenu(host);
    await freshMenu(guest);

    // 对抗局
    await openLobby(host);
    await createRoom(host);
    await setMode(host, "versus");
    await openLobby(guest);
    await joinFirst(guest);
    await pressKey(host, "Enter", "Enter", 13);

    let vsOk = false;
    try {
      vsOk = (await waitFor(guest,
        "NeonSurvivor.G.state === 'playing' && NeonSurvivor.G.versus === true && NeonSurvivor.G.players.length === 2 ? 'vs' : ''",
        10000, "versus start")) === "vs";
    } catch (err) { /* checked below */ }
    check("second round starts in versus", vsOk);
    check("versus obstacles are present",
      (await evalJs(guest, "NeonSurvivor.G.obstacles.length")) > 0,
      "n=" + (await evalJs(guest, "NeonSurvivor.G.obstacles.length")));

    // 对抗里也要能动
    const vsX0 = await evalJs(guest, "NeonSurvivor.G.players[1].x");
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyDown", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    await sleep(1000);
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyUp", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    const vsX1 = await evalJs(guest, "NeonSurvivor.G.players[1].x");
    check("guest can move in versus", vsX1 > vsX0 + 20,
      "x " + Math.round(vsX0) + " -> " + Math.round(vsX1));

    // 认输：按两次 Y，对手直接获胜
    await pressKey(guest, "KeyY", "y", 89);
    await pressKey(guest, "KeyY", "y", 89);
    check("surrender ends the versus match",
      (await waitFor(host, "NeonSurvivor.G.state === 'matchOver' ? '1' : ''", 6000, "matchOver")) === "1");
    check("surrender gives the win to the other player",
      (await evalJs(host, "NeonSurvivor.G.matchWinner")) === 0,
      "winner=" + (await evalJs(host, "NeonSurvivor.G.matchWinner")));
    check("surrendered player is marked",
      (await evalJs(guest, "NeonSurvivor.G.players[1].surrendered")) === true);

    await pressKey(host, "KeyQ", "q", 81);
    await waitFor(guest, "NeonSurvivor.Net.role === 'host' ? 'host' : ''", 6000, "promote");
    const leaveNotice = await evalJs(guest, "NeonSurvivor.G.notice");
    check("remaining player is told the host left", /房主|顺延|离开/.test(leaveNotice || ""), leaveNotice);
    await sleep(250);
    try {
      const shot = await cdpSend(guest, "Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(__dirname, "shots", "lan_ingame_notice.png"),
        Buffer.from(shot.result.data, "base64"));
    } catch (err) { /* screenshot is best effort */ }
    await pressKey(guest, "KeyQ", "q", 81);
    await waitFor(guest, "NeonSurvivor.G.state === 'menu' ? 'menu' : ''", 6000, "menu again");

    // 再开合作局：障碍必须清空、必须能动
    await freshMenu(host);
    await openLobby(host);
    await createRoom(host);
    await setMode(host, "coop");
    await openLobby(guest);
    await joinFirst(guest);
    await pressKey(host, "Enter", "Enter", 13);

    let coopOk = false;
    try {
      coopOk = (await waitFor(guest,
        "NeonSurvivor.G.state === 'playing' && NeonSurvivor.G.versus === false && NeonSurvivor.G.players.length === 2 ? 'coop' : ''",
        10000, "coop start")) === "coop";
    } catch (err) { /* checked below */ }
    check("third round starts in coop", coopOk);
    const leftObs = await evalJs(guest, "NeonSurvivor.G.obstacles.length");
    check("versus obstacles are cleared in coop", leftObs === 0, "n=" + leftObs);

    const coopX0 = await evalJs(guest, "NeonSurvivor.G.players[1].x");
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyDown", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    await sleep(1000);
    await cdpSend(guest, "Input.dispatchKeyEvent", {
      type: "keyUp", code: "KeyD", key: "d",
      windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68
    });
    const coopX1 = await evalJs(guest, "NeonSurvivor.G.players[1].x");
    check("coop still works after a versus round", coopX1 > coopX0 + 20,
      "x " + Math.round(coopX0) + " -> " + Math.round(coopX1));

    // 结束本局投票：客人发起，房主同意 → 5 秒倒计时；期间可以取消同意
    await pressKey(guest, "KeyK", "k", 75);
    check("a player can request ending the run",
      (await waitFor(host, "NeonSurvivor.G.vote ? 'vote' : ''", 5000, "vote")) === "vote");
    await pressKey(host, "KeyK", "k", 75);
    check("all yes starts a five-second countdown",
      (await waitFor(guest, "NeonSurvivor.G.vote && NeonSurvivor.G.vote.all ? 'all' : ''",
        5000, "all yes")) === "all");
    const remains = await evalJs(guest, "NeonSurvivor.G.vote.endsAt - Date.now()");
    check("countdown is about five seconds", remains > 2500 && remains <= 5200,
      "remain=" + Math.round(remains) + "ms");

    await pressKey(host, "KeyJ", "j", 74);
    check("a player can take back their yes",
      (await waitFor(guest, "NeonSurvivor.G.vote && !NeonSurvivor.G.vote.all ? 'wait' : ''",
        5000, "cancel")) === "wait");

    await pressKey(host, "KeyK", "k", 75);
    check("agreeing again restarts the countdown",
      (await waitFor(guest, "NeonSurvivor.G.vote && NeonSurvivor.G.vote.all ? 'all' : ''",
        5000, "all again")) === "all");
    check("all-yes vote returns everyone to the room after the countdown",
      (await waitFor(guest, "NeonSurvivor.G.state === 'lobby' ? 'lobby' : ''", 12000, "lobby")) === "lobby");
    check("room keeps both members after the vote",
      (await evalJs(guest, "NeonSurvivor.Net.room.players")) === 2);
    await pressKey(host, "Enter", "Enter", 13);
    check("host can start again after the end vote",
      (await waitFor(guest,
        "NeonSurvivor.G.state === 'playing' && NeonSurvivor.G.players.length === 2 ? 'playing' : ''",
        8000, "restart")) === "playing");
  } finally {
    try { if (browserA) browserA.kill(); } catch (err) { /* ignore */ }
    try { if (browserB) browserB.kill(); } catch (err) { /* ignore */ }
    try { server.kill(); } catch (err) { /* ignore */ }
    await sleep(400);
    for (const dir of [profileA, profileB]) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (err) { /* ignore */ }
    }
  }

  console.log(failures === 0 ? "BROWSER-LAN-OK" : "BROWSER-LAN-FAIL");
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("BROWSER-LAN-ERROR", err && err.message ? err.message : err);
  process.exit(2);
});
