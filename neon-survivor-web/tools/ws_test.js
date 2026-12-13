/* Minimal WebSocket client used to smoke-test tools/server.js (rooms + relay).
 * Run: node tools/_ws_test.js [port]
 */

"use strict";

const net = require("net");
const crypto = require("crypto");

const PORT = Number(process.argv[2] || 8080);

function connect() {
  return new Promise(function (resolve, reject) {
    const socket = net.connect(PORT, "127.0.0.1", function () {
      const key = crypto.randomBytes(16).toString("base64");
      socket.write(
        "GET /ws HTTP/1.1\r\n" +
        "Host: 127.0.0.1:" + PORT + "\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        "Sec-WebSocket-Key: " + key + "\r\n" +
        "Sec-WebSocket-Version: 13\r\n\r\n"
      );
    });

    const client = {
      socket: socket,
      buffer: Buffer.alloc(0),
      queue: [],
      waiters: [],
      handshook: false
    };

    socket.on("data", function (chunk) {
      client.buffer = Buffer.concat([client.buffer, chunk]);
      if (!client.handshook) {
        const idx = client.buffer.indexOf("\r\n\r\n");
        if (idx < 0) return;
        const head = client.buffer.slice(0, idx).toString();
        if (head.indexOf("101") < 0) { reject(new Error("handshake failed")); return; }
        client.handshook = true;
        client.buffer = client.buffer.slice(idx + 4);
        resolve(client);
      }
      parseFrames(client);
    });

    socket.on("error", reject);
    setTimeout(function () { if (!client.handshook) reject(new Error("connect timeout")); }, 3000);
  });
}

function dispatch(client, msg) {
  client.queue.push(msg);
  for (let i = client.waiters.length - 1; i >= 0; i--) {
    const w = client.waiters[i];
    const idx = client.queue.findIndex(function (m) { return m.t === w.type; });
    if (idx >= 0) {
      const hit = client.queue.splice(idx, 1)[0];
      clearTimeout(w.timer);
      client.waiters.splice(i, 1);
      w.resolve(hit);
    }
  }
}

function parseFrames(client) {
  let buf = client.buffer;
  while (buf.length >= 2) {
    const opcode = buf[0] & 0x0f;
    let len = buf[1] & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (buf.length < 4) break;
      len = buf.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (buf.length < 10) break;
      len = buf.readUInt32BE(2) * 0x100000000 + buf.readUInt32BE(6);
      offset = 10;
    }
    if (buf.length < offset + len) break;
    const payload = buf.slice(offset, offset + len);
    buf = buf.slice(offset + len);
    if (opcode === 0x1) {
      let msg = null;
      try { msg = JSON.parse(payload.toString("utf8")); } catch (e) { continue; }
      dispatch(client, msg);
    }
  }
  client.buffer = buf;
}

function send(client, obj) {
  const payload = Buffer.from(JSON.stringify(obj), "utf8");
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
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
  client.socket.write(Buffer.concat([header, mask, masked]));
}

function waitFor(client, type, ms) {
  return new Promise(function (resolve, reject) {
    const idx = client.queue.findIndex(function (m) { return m.t === type; });
    if (idx >= 0) { resolve(client.queue.splice(idx, 1)[0]); return; }
    const waiter = { type: type, resolve: resolve };
    waiter.timer = setTimeout(function () {
      const i = client.waiters.indexOf(waiter);
      if (i >= 0) client.waiters.splice(i, 1);
      reject(new Error("timeout waiting for " + type));
    }, ms || 3000);
    client.waiters.push(waiter);
  });
}

async function waitRoster(client, pred, label) {
  for (let i = 0; i < 8; i++) {
    const r = await waitFor(client, "roster", 3000);
    if (r.members.some(pred)) return r;
  }
  throw new Error("no roster matching " + label);
}

async function waitVote(client, pred, label) {
  for (let i = 0; i < 10; i++) {
    const v = await waitFor(client, "vote", 5000);
    if (!pred || pred(v)) return v;
  }
  throw new Error("no vote matching " + label);
}

async function main() {
  const a = await connect();
  const b = await connect();
  await waitFor(a, "hello");
  await waitFor(b, "hello");
  send(a, { t: "client", proto: 2 });
  send(b, { t: "client", proto: 2 });
  console.log("handshake ok");

  send(a, { t: "create", name: "test-room", difficulty: 3, maxPlayers: 4, allowLate: true });
  const created = await waitFor(a, "created");
  console.log("created room", created.room.id, "players", created.room.players);

  // 对抗模式单人是不能开局的
  send(a, { t: "settings", mode: "versus" });
  await waitFor(a, "settings");
  send(a, { t: "start" });
  const soloErr = await waitFor(a, "error", 3000);
  console.log("solo versus rejected:", soloErr.msg);
  send(a, { t: "settings", mode: "coop" });
  await waitFor(a, "settings");

  send(b, { t: "rooms" });
  const list = await waitFor(b, "rooms");
  console.log("rooms visible:", list.list.length);

  send(b, { t: "join", room: created.room.id });
  const joined = await waitFor(b, "joined");
  const peer = await waitFor(a, "peerJoin");
  const rosterB = await waitRoster(b, function (m) { return m.id === joined.you; }, "guest");
  const rosterA = await waitRoster(a, function (m) { return m.id === peer.id; }, "host sees guest");
  const hostA = rosterA.members.filter(function (m) { return m.id === created.you; })[0];
  const guestA = rosterA.members.filter(function (m) { return m.id === peer.id; })[0];
  const meB = rosterB.members.filter(function (m) { return m.id === joined.you; })[0];
  console.log("joined as", joined.you, "peerJoin for host:", peer.id);
  console.log("profiles:", hostA.name + "/" + hostA.color, guestA.name + "/" + guestA.color);

  // 名字和颜色不能撞
  send(a, { t: "profile", name: guestA.name });
  const dupName = await waitFor(a, "profileError", 3000);
  send(a, { t: "profile", color: guestA.color });
  const dupColor = await waitFor(a, "profileError", 3000);
  console.log("dup rejected:", dupName.msg, "/", dupColor.msg);

  send(a, { t: "profile", name: "甲" });
  const rosterA2 = await waitRoster(a, function (m) { return m.id === created.you && m.name === "甲"; }, "renamed host");
  const renamedA = rosterA2.members.filter(function (m) { return m.id === created.you; })[0];
  console.log("host renamed to:", renamedA.name);

  send(a, { t: "start" });
  await waitFor(a, "started");
  await waitFor(b, "started");
  console.log("start broadcast ok");

  send(a, { t: "rename", name: "改名房间" });
  const renamed = await waitFor(b, "settings");
  console.log("renamed:", renamed.room.name, "mode:", renamed.room.mode);

  // 服务端权威：开局后客户端会收到 state 快照
  const state = await waitFor(b, "state", 4000);
  console.log("server snapshot players:", state.d.p.length, "state:", state.d.s);
  send(a, { t: "relay", d: { k: "i", i: { right: true } } });

  // 结束本局投票：拒绝 → 全员同意 → 取消同意 → 再同意 → 5 秒后回房间
  send(a, { t: "endVote" });
  await waitVote(b, function (v) { return !v.all; }, "request");
  send(b, { t: "endVoteNo" });
  const voteFail = await waitFor(a, "voteFail", 3000);

  send(a, { t: "endVote" });
  await waitVote(b, function (v) { return !v.all; }, "request 2");
  send(b, { t: "endVote" });
  const allVote = await waitVote(a, function (v) { return v.all; }, "all yes");
  send(b, { t: "endVoteNo" });                    // 取消同意
  const cancelVote = await waitVote(a, function (v) { return !v.all; }, "cancel");

  send(b, { t: "endVote" });
  const allVote2 = await waitVote(a, function (v) { return v.all; }, "all again");
  const backA = await waitFor(a, "backToLobby", 9000);
  const backB = await waitFor(b, "backToLobby", 9000);
  console.log("end vote:", allVote.byName, allVote.yes.length + "/" + allVote.total,
    "all:", allVote.all, "remain:", allVote.remainMs,
    "| cancel all:", cancelVote.all,
    "| back:", backA.room.players, backB.room.started);
  const voted = backA.room.players === 2 && backB.room.players === 2 &&
    backB.room.started === false && allVote.all === true &&
    cancelVote.all === false && allVote2.all === true;

  // 房主掉线：房主身份顺延给剩下的人，房间不散
  send(a, { t: "leave" });
  a.socket.destroy();
  const changed = await waitFor(b, "hostChanged", 3000);
  console.log("hostChanged ->", changed.host, "members:", JSON.stringify(changed.members));
  const promoted = changed.host === joined.you && changed.members.length === 1;

  const ok = joined.you === peer.id && state.d.p.length === 2 && list.list.length >= 1 && promoted &&
    voted && voteFail.msg.length > 0 && soloErr.msg.length > 0 &&
    renamed.room.name === "改名房间" && renamed.room.mode === "coop" &&
    hostA.name !== guestA.name && hostA.color !== guestA.color &&
    renamedA.name === "甲" && dupName.msg.length > 0 && dupColor.msg.length > 0;
  console.log(ok ? "WS-TEST-OK" : "WS-TEST-FAIL");
  a.socket.destroy();
  b.socket.destroy();
  process.exit(ok ? 0 : 1);
}

main().catch(function (err) {
  console.error("WS-TEST-ERROR", err.message);
  process.exit(2);
});
