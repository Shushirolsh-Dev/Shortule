import { WebSocketServer, WebSocket } from "ws";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.SIGNALING_PORT || 4001);
const ROOM_TTL_MS = 5 * 60 * 1000;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_ROOMS = Number(process.env.MAX_ROOMS || 500);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean);
const rooms = new Map();
const socketsByIp = new Map();

const wss = new WebSocketServer({
  port: PORT,
  host: process.env.SIGNALING_HOST || "0.0.0.0",
  maxPayload: MAX_MESSAGE_BYTES,
  perMessageDeflate: false,
  verifyClient: ({ origin }, done) => {
    if (ALLOWED_ORIGINS.length && origin && !ALLOWED_ORIGINS.includes(origin)) {
      done(false, 403, "Origin not allowed");
      return;
    }
    done(true);
  }
});

function send(socket, payload) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}
function fail(socket, message) {
  send(socket, { type: "error", message });
}
function safeTokenEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function detach(socket) {
  const roomId = socket.roomId;
  if (!roomId) return;
  const room = rooms.get(roomId);
  socket.roomId = null;
  if (!room) return;
  if (room.receiver === socket) room.receiver = null;
  if (room.sender === socket) room.sender = null;
  const other = room.receiver || room.sender;
  if (other) send(other, { type: "peer-left" });
  if (!room.receiver && !room.sender) rooms.delete(roomId);
}
function closeRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  send(room.receiver, { type: "room-closed" });
  send(room.sender, { type: "room-closed" });
  rooms.delete(roomId);
}
function validSignal(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (data.type === "offer" || data.type === "answer") return typeof data.sdp === "string" && data.sdp.length <= 48_000;
  if (Object.prototype.hasOwnProperty.call(data, "candidate")) {
    return data.candidate === null || (typeof data.candidate === "string" && data.candidate.length <= 4_096);
  }
  return false;
}
function rateAllowed(socket) {
  const now = Date.now();
  const entry = socketsByIp.get(socket.clientIp) || { start: now, count: 0 };
  if (now - entry.start > 60_000) { entry.start = now; entry.count = 0; }
  entry.count += 1;
  socketsByIp.set(socket.clientIp, entry);
  return entry.count <= 120;
}
wss.on("connection", (socket, request) => {
  socket.clientIp = request.headers["x-forwarded-for"]?.split(",")[0]?.trim() || request.socket.remoteAddress || "unknown";
  socket.isAlive = true;
  socket.on("pong", () => { socket.isAlive = true; });
  socket.on("message", (raw) => {
    if (!rateAllowed(socket)) { fail(socket, "Too many requests. Wait a moment and try again."); socket.close(1008, "Rate limit exceeded"); return; }
    let message;
    try { message = JSON.parse(raw.toString()); } catch { fail(socket, "Invalid message."); return; }
    if (!message || typeof message.type !== "string") return;
    if (message.type === "create") {
      if (socket.roomId) detach(socket);
      if (rooms.size >= MAX_ROOMS) { fail(socket, "Shortule is busy right now. Please try again shortly."); return; }
      const roomId = randomUUID();
      const token = randomBytes(32).toString("base64url");
      rooms.set(roomId, { token, receiver: socket, sender: null, expiresAt: Date.now() + ROOM_TTL_MS });
      socket.roomId = roomId;
      socket.role = "receiver";
      send(socket, { type: "created", roomId, token, expiresAt: rooms.get(roomId).expiresAt });
      return;
    }
    if (message.type === "join") {
      const roomId = typeof message.roomId === "string" ? message.roomId : "";
      const room = rooms.get(roomId);
      if (!room || room.expiresAt <= Date.now() || !room.receiver) { fail(socket, "This QR code has expired. Refresh the computer screen."); return; }
      if (!safeTokenEqual(room.token, message.token)) { fail(socket, "That connection code is not valid."); return; }
      if (room.sender && room.sender.readyState === WebSocket.OPEN) { fail(socket, "A phone is already connected to this session."); return; }
      if (socket.roomId) detach(socket);
      room.sender = socket;
      socket.roomId = roomId;
      socket.role = "sender";
      send(socket, { type: "joined" });
      send(room.receiver, { type: "peer-joined" });
      return;
    }
    if (message.type === "signal") {
      const room = rooms.get(socket.roomId);
      if (!room || (socket !== room.receiver && socket !== room.sender) || !validSignal(message.data)) { fail(socket, "Invalid connection signal."); return; }
      const target = socket === room.receiver ? room.sender : room.receiver;
      if (target) send(target, { type: "signal", data: message.data });
      return;
    }
    if (message.type === "leave") { detach(socket); return; }
    fail(socket, "Unknown request.");
  });
  socket.on("close", () => detach(socket));
  socket.on("error", () => detach(socket));
});
const heartbeat = setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms) if (room.expiresAt <= now) closeRoom(id);
  for (const socket of wss.clients) {
    if (!socket.isAlive) { socket.terminate(); continue; }
    socket.isAlive = false;
    socket.ping();
  }
}, 30_000);
heartbeat.unref();
wss.on("close", () => clearInterval(heartbeat));
console.log(`Shortule signalling listening on ws://${process.env.SIGNALING_HOST || "0.0.0.0"}:${PORT}`);
