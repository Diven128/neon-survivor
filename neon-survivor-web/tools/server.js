/* NEON SURVIVOR LAN server — zero dependencies.
 *
 *   node tools/server.js            (or: ELECTRON_RUN_AS_NODE=1 "DSH.exe" tools/server.js)
 *   PORT=8080 by default.
 *
 * Serves the game folder over HTTP and relays WebSocket messages between
 * room members. The host browser runs the simulation; this process is a dumb
 * relay plus a room registry (no game logic).
 */

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const os = require("os");
const { Sim, PALETTE } = require("./sim_host.js");

const PORT = Number(process.env.PORT || 8787);
const ROOT = path.resolve(__dirname, ".."); // neon-survivor-web/
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const PORT_FILE = path.join(os.tmpdir(), "neon-survivor-lan-port.txt");
let activePort = PORT;
const COLOR_COUNT = 12;
const PROTO = 2;   // 服务端权威模拟协议版本（与 game.js 里的 NET_PROTO 对应）

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

/* ------------------------------- static ------------------------------- */

function serveStatic(req, res) {
  const url = decodeURIComponent((req.url || "/").split("?")[0]);

  if (url === "/__proto") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    res.end(String(PROTO));
    return;
  }

  if (url === "/__stop") {
    const ip = req.socket.remoteAddress || "";
    const local = ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
    if (!local) {
      res.writeHead(403).end("forbidden");
      return;
    }
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    res.end("stopping");
    setTimeout(function () { process.exit(0); }, 120);
    return;
  }

  if (url === "/__health") {
    res.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    });
    res.end(JSON.stringify({ ok: true, proto: PROTO, root: ROOT, port: activePort, pid: process.pid }));
    return;
  }

  const rel = url === "/" ? "index.html" : url.replace(/^\/+/, "");
  const file = path.resolve(ROOT, rel);

  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) {
    res.writeHead(403, { "cache-control": "no-store" }).end("forbidden");
    return;
  }

  fs.readFile(file, function (err, data) {
    if (err) {
      res.writeHead(404, {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store"
      }).end("not found: " + file);
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-store"
    });
    res.end(data);
  });
}

/* ----------------------------- websocket ------------------------------ */

function acceptKey(key) {
  return crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
}

function lanIps() {
  const out = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach(function (name) {
    (nets[name] || []).forEach(function (net) {
      if (net.family !== "IPv4" || net.internal) return;
      if (net.address.indexOf("169.254.") === 0) return;   // APIPA 地址没有用
      out.push({ ip: net.address, name: name });
    });
  });

  // 物理局域网优先，VPN 次之（Radmin / Tailscale / ZeroTier 等），其余最后
  function rank(info) {
    const ip = info.ip;
    const name = (info.name || "").toLowerCase();
    if (ip.indexOf("192.168.") === 0) return 0;
    if (ip.indexOf("10.") === 0) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    if (/radmin|vpn|tailscale|zerotier|hamachi|wireguard/.test(name)) return 3;
    return 4;
  }
  out.sort(function (a, b) { return rank(a) - rank(b); });
  return out;
}

function encodeFrame(text) {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header;

  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  header[0] = 0x81; // FIN + text
  return Buffer.concat([header, payload]);
}

class Conn {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.id = 0;
    this.name = "";
    this.color = 0;
    this.room = null;
    this.isHost = false;
  }

  send(obj) {
    if (this.closed) return;
    try {
      this.socket.write(encodeFrame(JSON.stringify(obj)));
    } catch (err) {
      this.destroy();
    }
  }

  destroy() {
    if (this.closed) return;
    this.closed = true;
    try { this.socket.destroy(); } catch (err) { /* ignore */ }
    onClose(this);
  }
}

const clients = new Map(); // id -> Conn
const rooms = new Map();   // roomId -> { id, name, hostId, members:Set<number>, settings, started }
let nextClientId = 1;
let nextRoomId = 1;

function roomView(room) {
  return {
    id: room.id,
    name: room.name,
    players: room.members.size,
    maxPlayers: room.settings.maxPlayers,
    difficulty: room.settings.difficulty,
    allowLate: room.settings.allowLate,
    mode: room.settings.mode,
    hostName: (clients.get(room.hostId) || {}).name || "",
    started: room.started
  };
}

function broadcastRoom(room, obj, exceptId) {
  room.members.forEach(function (id) {
    if (id === exceptId) return;
    const c = clients.get(id);
    if (c) c.send(obj);
  });
}

function roomList() {
  const list = [];
  rooms.forEach(function (room) { list.push(roomView(room)); });
  return list;
}

function sendRooms() {
  const msg = { t: "rooms", list: roomList() };
  clients.forEach(function (c) { c.send(msg); });
}

function leaveRoom(conn) {
  if (!conn.room) return;
  const room = rooms.get(conn.room);
  conn.room = null;
  if (!room) return;

  room.members.delete(conn.id);
  const wasHost = conn.isHost;
  conn.isHost = false;

  if (room.started && room.slots && room.slots.has(conn.id)) {
    const slot = room.slots.get(conn.id);
    room.slots.delete(conn.id);
    if (room.sim) room.sim.removeSlot(slot);
    reseat(room);
  }

  if (room.members.size === 0) {
    stopRoom(room);
    rooms.delete(room.id);
  } else if (wasHost) {
    // 房主掉线：只换大厅管理员，模拟继续在服务端跑
    const nextId = room.members.values().next().value;
    const next = clients.get(nextId);
    if (next) {
      room.hostId = nextId;
      next.isHost = true;
      broadcastRoom(room, {
        t: "hostChanged",
        host: nextId,
        members: Array.from(room.members),
        room: roomView(room)
      });
    }
  } else {
    broadcastRoom(room, { t: "peerLeave", id: conn.id, name: conn.name, room: roomView(room) });
  }

  if (rooms.has(room.id)) adjustVoteOnLeave(room, conn);

  if (rooms.has(room.id)) broadcastRoster(room);
  sendRooms();
}

function stopRoom(room) {
  clearVote(room);
  if (room.timer) {
    clearInterval(room.timer);
    room.timer = null;
  }
  room.sim = null;
  room.slots = null;
  room.started = false;
}

function broadcastVote(room) {
  if (!room.vote) return;
  const by = clients.get(room.vote.by);
  const total = room.members.size;
  const all = room.members.size > 0 && room.vote.yes.size >= total;
  const remainMs = all && room.vote.deadline
    ? Math.max(0, room.vote.deadline - Date.now())
    : 0;
  broadcastRoom(room, {
    t: "vote",
    kind: "end",
    by: room.vote.by,
    byName: by ? by.name : "队友",
    yes: Array.from(room.vote.yes),
    total: total,
    all: all,
    remainMs: remainMs
  });
}

function armVoteTimeout(room) {
  if (room.voteTimer) clearTimeout(room.voteTimer);
  room.voteTimer = setTimeout(function () {
    if (room.vote && !room.vote.deadline) cancelVote(room, "结束请求超时，已自动取消");
  }, 25000);
}

function scheduleVoteFinish(room) {
  if (!room.vote) return;
  room.vote.deadline = Date.now() + 5000;
  if (room.voteTimer) clearTimeout(room.voteTimer);
  room.voteTimer = setTimeout(function () {
    if (room.vote && room.vote.deadline) finishEndVote(room);
  }, 5000);
}

function clearVote(room) {
  if (room.voteTimer) {
    clearTimeout(room.voteTimer);
    room.voteTimer = null;
  }
  room.vote = null;
}

function finishEndVote(room) {
  clearVote(room);
  stopRoom(room);
  broadcastRoom(room, { t: "backToLobby", room: roomView(room) });
  sendRooms();
}

function cancelVote(room, reason) {
  clearVote(room);
  broadcastRoom(room, { t: "voteFail", msg: reason });
}

function adjustVoteOnLeave(room, conn) {
  if (!room.vote) return;
  if (room.vote.by === conn.id) {
    cancelVote(room, "发起人离开了，结束请求已取消");
    return;
  }
  room.vote.yes.delete(conn.id);
  room.vote.no.delete(conn.id);
  if (room.members.size === 0) {
    clearVote(room);
    return;
  }
  if (room.vote.yes.size >= room.members.size) {
    if (!room.vote.deadline) scheduleVoteFinish(room);
  } else if (room.vote.deadline) {
    room.vote.deadline = 0;
    armVoteTimeout(room);
  }
  broadcastVote(room);
}

function reseat(room) {
  if (!room.started || !room.slots) return;
  let i = 0;
  room.members.forEach(function (id) {
    const c = clients.get(id);
    if (!c) return;
    room.slots.set(id, i);
    c.send({ t: "seat", slot: i });
    i += 1;
  });
}

function startRoomGame(room) {
  clearVote(room);
  const members = [];
  room.members.forEach(function (id) {
    const c = clients.get(id);
    if (c) members.push({ id: id, name: c.name, color: c.color });
  });
  if (!members.length) return;

  room.sim = new Sim();
  room.sim.start(room.settings, members);
  room.slots = new Map();
  members.forEach(function (m, i) { room.slots.set(m.id, i); });
  room.started = true;

  const arena = room.sim.obstacles();

  // 先发 started（客户端会清空上一局状态），再发本局座位和障碍
  broadcastRoom(room, { t: "started", room: roomView(room) });
  members.forEach(function (m) {
    const c = clients.get(m.id);
    if (!c) return;
    c.send({ t: "seat", slot: room.slots.get(m.id) });
    // 空数组也要发，否则客户端会留着上一局的障碍
    c.send({ t: "relay", d: { k: "arena", obs: arena } });
  });

  startRoomLoop(room);
  sendRooms();
}

function startRoomLoop(room) {
  if (room.timer) return;
  let acc = 0;
  let last = Date.now();
  let frames = 0;
  room.lastInput = new Map();

  room.timer = setInterval(function () {
    if (!room.sim || !room.started) return;
    const now = Date.now();
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;

    // 某个客户端不发输入了（切后台/关页）：把它当成松手，别让角色一直走
    if (room.slots) {
      room.slots.forEach(function (slot, id) {
        const at = room.lastInput.get(slot) || 0;
        if (now - at > 300) {
          room.sim.setInput(slot, {
            up: false, down: false, left: false, right: false,
            firing: false, aimX: room.sim.game.G.players[slot] ? room.sim.game.G.players[slot].aimX : 0,
            aimY: room.sim.game.G.players[slot] ? room.sim.game.G.players[slot].aimY : 0
          });
          room.lastInput.set(slot, now);
        }
      });
    }

    acc += dt;
    let steps = 0;
    while (acc >= 1 / 60 && steps < 8) {
      room.sim.step(1 / 60);
      acc -= 1 / 60;
      steps += 1;
    }

    frames += 1;
    // 有推进才发快照（约 60Hz），客户端再做插值，多人动画才不会一跳一跳
    if (steps > 0) {
      broadcastRoom(room, { t: "state", d: room.sim.snapshot() });
    }
  }, 16);
}

function onClose(conn) {
  leaveRoom(conn);
  clients.delete(conn.id);
  sendRooms();
}

function handleMessage(conn, msg) {
  if (!msg || typeof msg.t !== "string") return;

  if (msg.t === "client") {
    conn.proto = msg.proto;
    if (msg.proto !== PROTO) {
      conn.send({ t: "error", msg: "客户端版本过旧，请刷新页面（Ctrl+F5）" });
      conn.destroy();
      return;
    }
    if (conn.protoTimer) {
      clearTimeout(conn.protoTimer);
      conn.protoTimer = null;
    }
    return;
  }

  // 没握手的连接一律视为旧客户端，避免半新半旧地跑
  if (conn.proto !== PROTO) {
    conn.send({ t: "error", msg: "客户端版本过旧，请刷新页面（Ctrl+F5）" });
    conn.destroy();
    return;
  }

  if (msg.t === "rooms") {
    conn.send({ t: "rooms", list: roomList() });
    return;
  }

  if (msg.t === "create") {
    leaveRoom(conn);
    const settings = {
      difficulty: clampInt(msg.difficulty, 1, 3, 2),
      maxPlayers: clampInt(msg.maxPlayers, 2, 4, 2),
      allowLate: msg.allowLate !== false,
      mode: msg.mode === "versus" ? "versus" : "coop"
    };
    const room = {
      id: nextRoomId++,
      name: String(msg.name || ("房间 " + nextRoomId)).slice(0, 16),
      hostId: conn.id,
      members: new Set([conn.id]),
      settings: settings,
      started: false
    };
    rooms.set(room.id, room);
    conn.room = room.id;
    conn.isHost = true;
    conn.name = cleanName(msg.player) || autoName(room, "房主");
    if (nameTaken(room, conn.name, conn.id)) conn.name = autoName(room, "房主");
    conn.color = freeColor(room, conn.id);
    conn.send({ t: "created", room: roomView(room), you: conn.id });
    broadcastRoster(room);
    sendRooms();
    return;
  }

  if (msg.t === "join") {
    const room = rooms.get(Number(msg.room));
    if (!room) { conn.send({ t: "error", msg: "房间不存在" }); return; }
    if (room.members.size >= room.settings.maxPlayers) { conn.send({ t: "error", msg: "房间已满" }); return; }
    if (room.started && !room.settings.allowLate) { conn.send({ t: "error", msg: "已开局，禁止加入" }); return; }

    leaveRoom(conn);
    room.members.add(conn.id);
    conn.room = room.id;
    conn.isHost = false;
    conn.name = autoName(room);
    conn.color = freeColor(room, conn.id);
    conn.send({ t: "joined", room: roomView(room), you: conn.id });
    broadcastRoom(room, { t: "peerJoin", id: conn.id, name: conn.name, room: roomView(room) }, conn.id);
    broadcastRoster(room);

    if (room.started) {
      const slot = room.sim
        ? room.sim.addMember({ id: conn.id, name: conn.name, color: conn.color })
        : -1;
      if (slot < 0) {
        conn.send({ t: "error", msg: "房间已满" });
        room.members.delete(conn.id);
        conn.room = null;
        sendRooms();
        return;
      }
      room.slots.set(conn.id, slot);
      conn.send({ t: "started", room: roomView(room) });
      conn.send({ t: "seat", slot: slot });
      conn.send({ t: "relay", d: { k: "arena", obs: room.sim.obstacles() } });
    }

    sendRooms();
    return;
  }

  if (msg.t === "profile") {
    const room = rooms.get(conn.room);
    if (!room) return;

    let nextName = conn.name;
    let nextColor = conn.color;

    if (msg.name !== undefined) {
      const name = cleanName(msg.name);
      if (!name) { conn.send({ t: "profileError", msg: "名字不能为空" }); return; }
      if (nameTaken(room, name, conn.id)) {
        conn.send({ t: "profileError", msg: "名字「" + name + "」已被占用" });
        return;
      }
      nextName = name;
    }

    if (msg.color !== undefined) {
      const color = clampInt(msg.color, 0, COLOR_COUNT - 1, -1);
      if (color < 0) { conn.send({ t: "profileError", msg: "颜色无效" }); return; }
      if (colorTaken(room, color, conn.id)) {
        conn.send({ t: "profileError", msg: "这个颜色已经被别人用了" });
        return;
      }
      nextColor = color;
    }

    conn.name = nextName;
    conn.color = nextColor;
    broadcastRoster(room);
    return;
  }

  if (msg.t === "settings") {
    const room = rooms.get(conn.room);
    if (!room || room.hostId !== conn.id || room.started) return;
    room.settings.difficulty = clampInt(msg.difficulty, 1, 3, room.settings.difficulty);
    room.settings.maxPlayers = clampInt(msg.maxPlayers, 2, 4, room.settings.maxPlayers);
    room.settings.allowLate = msg.allowLate !== false;
    if (msg.mode === "coop" || msg.mode === "versus") room.settings.mode = msg.mode;
    broadcastRoom(room, { t: "settings", room: roomView(room) });
    sendRooms();
    return;
  }

  if (msg.t === "start") {
    const room = rooms.get(conn.room);
    if (!room || room.hostId !== conn.id || room.started) return;
    if (room.settings.mode === "versus" && room.members.size < 2) {
      conn.send({ t: "error", msg: "对抗模式至少需要 2 人才能开始" });
      return;
    }
    startRoomGame(room);
    return;
  }

  if (msg.t === "restart") {
    const room = rooms.get(conn.room);
    if (!room || room.hostId !== conn.id || !room.started) return;
    startRoomGame(room);
    return;
  }

  if (msg.t === "surrender") {
    const room = rooms.get(conn.room);
    if (!room || !room.started || !room.sim || !room.slots) return;
    const slot = room.slots.get(conn.id);
    if (slot === undefined) return;
    if (room.sim.surrender(slot)) {
      broadcastRoom(room, {
        t: "surrender",
        id: conn.id,
        name: conn.name,
        winner: room.sim.game.G.matchWinner
      });
    }
    return;
  }

  if (msg.t === "endVote") {
    const room = rooms.get(conn.room);
    if (!room || !room.started || !room.members.has(conn.id)) return;

    if (room.vote) {
      if (room.vote.yes.has(conn.id) || room.vote.no.has(conn.id)) return;
      room.vote.yes.add(conn.id);
      if (room.vote.yes.size >= room.members.size) {
        scheduleVoteFinish(room);
        broadcastVote(room);
        return;
      }
      broadcastVote(room);
      return;
    }

    room.vote = { by: conn.id, yes: new Set([conn.id]), no: new Set(), deadline: 0 };
    armVoteTimeout(room);
    broadcastVote(room);
    return;
  }

  if (msg.t === "endVoteNo") {
    const room = rooms.get(conn.room);
    if (!room || !room.vote) return;

    // 已经同意的人按 J = 取消同意（倒计时结束前都可以反悔）
    if (room.vote.yes.has(conn.id)) {
      room.vote.yes.delete(conn.id);
      if (room.vote.deadline) {
        room.vote.deadline = 0;
        armVoteTimeout(room);
      }
      broadcastVote(room);
      return;
    }
    if (room.vote.no.has(conn.id)) return;
    room.vote.no.add(conn.id);
    cancelVote(room, (conn.name || "玩家") + " 拒绝了结束请求");
    return;
  }

  if (msg.t === "rename") {
    const room = rooms.get(conn.room);
    if (!room || room.hostId !== conn.id) return;
    const name = String(msg.name || "").trim().slice(0, 16);
    if (name) room.name = name;
    broadcastRoom(room, { t: "settings", room: roomView(room) });
    sendRooms();
    return;
  }

  if (msg.t === "relay") {
    const room = rooms.get(conn.room);
    if (!room || !room.started || !room.slots) return;
    const slot = room.slots.get(conn.id);
    if (slot === undefined || !room.sim) return;
    const d = msg.d || {};

    // 客户端只上报输入和升级选择，其余消息服务端不再转发
    if (d.k === "i") {
      room.sim.setInput(slot, d.i);
      if (room.lastInput) room.lastInput.set(slot, Date.now());
    } else if (d.k === "pick") {
      room.sim.pick(slot, d.card);
    } else {
      // 旧版本客户端会发 relay s / seat 之类，新服务端不再处理
      conn.send({ t: "error", msg: "客户端版本过旧，请刷新页面（Ctrl+F5）" });
    }
    return;
  }

  if (msg.t === "leave") {
    leaveRoom(conn);
    conn.send({ t: "left" });
    return;
  }
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/* ----------------------------- profiles ------------------------------ */

function cleanName(raw) {
  const name = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim().slice(0, 12);
  return name;
}

function nameTaken(room, name, exceptId) {
  const lower = name.toLowerCase();
  let taken = false;
  room.members.forEach(function (id) {
    if (id === exceptId) return;
    const c = clients.get(id);
    if (c && c.name.toLowerCase() === lower) taken = true;
  });
  return taken;
}

function colorTaken(room, color, exceptId) {
  let taken = false;
  room.members.forEach(function (id) {
    if (id === exceptId) return;
    const c = clients.get(id);
    if (c && c.color === color) taken = true;
  });
  return taken;
}

function autoName(room, base) {
  const stem = base || "玩家";
  for (let i = 1; i < 100; i++) {
    const name = stem + i;
    if (!nameTaken(room, name, -1)) return name;
  }
  return stem + Date.now().toString().slice(-4);
}

function freeColor(room, exceptId) {
  for (let i = 0; i < COLOR_COUNT; i++) {
    if (!colorTaken(room, i, exceptId === undefined ? -1 : exceptId)) return i;
  }
  return 0;
}

function rosterOf(room) {
  const members = [];
  room.members.forEach(function (id) {
    const c = clients.get(id);
    if (c) members.push({ id: id, name: c.name, color: c.color, host: id === room.hostId });
  });
  return members;
}

function broadcastRoster(room) {
  broadcastRoom(room, { t: "roster", members: rosterOf(room) });
}

/* --------------------------- frame parsing ---------------------------- */

function readFrames(conn) {
  let buf = conn.buffer;
  while (buf.length >= 2) {
    const b0 = buf[0];
    const b1 = buf[1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let offset = 2;

    if (len === 126) {
      if (buf.length < 4) break;
      len = buf.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (buf.length < 10) break;
      const hi = buf.readUInt32BE(2);
      const lo = buf.readUInt32BE(6);
      len = hi * 0x100000000 + lo;
      offset = 10;
    }

    if (!masked) break; // 客户端必须掩码
    if (buf.length < offset + 4 + len) break;

    const mask = buf.slice(offset, offset + 4);
    offset += 4;
    const payload = Buffer.alloc(len);
    for (let i = 0; i < len; i++) payload[i] = buf[offset + i] ^ mask[i % 4];
    buf = buf.slice(offset + len);

    if (opcode === 0x8) { conn.destroy(); return; }
    if (opcode === 0x9) { continue; } // ping 忽略
    if (opcode !== 0x1) continue;

    try {
      handleMessage(conn, JSON.parse(payload.toString("utf8")));
    } catch (err) {
      conn.send({ t: "error", msg: "bad message" });
    }
  }
  conn.buffer = buf;
}

/* ------------------------------- boot -------------------------------- */

const server = http.createServer(serveStatic);

server.on("upgrade", function (req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) { socket.destroy(); return; }

  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    "Sec-WebSocket-Accept: " + acceptKey(key) + "\r\n\r\n"
  );

  const conn = new Conn(socket);
  conn.id = nextClientId++;
  clients.set(conn.id, conn);

  socket.on("data", function (chunk) {
    conn.buffer = Buffer.concat([conn.buffer, chunk]);
    readFrames(conn);
  });
  socket.on("error", function () { conn.destroy(); });
  socket.on("close", function () { conn.destroy(); });

  const ifaces = lanIps();
  conn.send({
    t: "hello",
    you: conn.id,
    ips: ifaces.map(function (i) { return i.ip; }),
    ipInfo: ifaces,
    port: PORT,
    proto: PROTO
  });

  // 5 秒内没有协议握手就断开，页面上会提示刷新
  conn.protoTimer = setTimeout(function () {
    if (conn.proto !== PROTO) {
      conn.send({ t: "error", msg: "客户端版本过旧，请刷新页面（Ctrl+F5）" });
      conn.destroy();
    }
  }, 5000);
});

function boot(port, triesLeft) {
  server.once("error", function (err) {
    const code = err && err.code;
    const retryable = code === "EADDRINUSE" || code === "EACCES" || code === "EPERM";
    if (retryable && triesLeft > 0) {
      console.log("port " + port + " is unavailable (" + code + "), trying " + (port + 1) + "…");
      setTimeout(function () { boot(port + 1, triesLeft - 1); }, 50);
      return;
    }
    console.error("server failed:", err && err.message ? err.message : err);
    console.error("If Windows blocks this port range, check:");
    console.error("  netsh interface ipv4 show excludedportrange protocol=tcp");
    process.exit(1);
  });

  server.listen(port, "0.0.0.0", function () {
    activePort = port;
    try {
      fs.writeFileSync(PORT_FILE, String(port), "utf8");
    } catch (err) { /* ignore */ }
    console.log("NEON SURVIVOR server on http://0.0.0.0:" + port);
    console.log("root: " + ROOT);
    console.log("open http://<this-machine-ip>:" + port + "/ on each device");
  });
}

/** 真实监听用的是 0.0.0.0，所以探测也用 0.0.0.0：
 *  否则 127.0.0.1:port 空闲但 0.0.0.0:port 被占时，会探测成功却绑定失败。*/
function findFreePort(port, cb) {
  if (port > 8820) {
    console.error("no free port between " + PORT + " and 8820");
    console.error("close whatever is using the range, or set PORT to a free port");
    process.exit(1);
    return;
  }
  const probe = require("net").createServer();
  probe.once("error", function () {
    setTimeout(function () { findFreePort(port + 1, cb); }, 10);
  });
  probe.listen(port, "0.0.0.0", function () {
    probe.close(function () { cb(port); });
  });
}

// 退出时清掉端口文件，避免下次启动读到已经失效的端口
process.on("exit", function () {
  try {
    if (fs.readFileSync(PORT_FILE, "utf8").trim() === String(activePort)) {
      fs.unlinkSync(PORT_FILE);
    }
  } catch (err) { /* ignore */ }
});

findFreePort(PORT, function (port) {
  boot(port, 25);
});
