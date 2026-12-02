import { WebSocketServer, WebSocket } from "ws";
import { randomBytes, randomUUID } from "node:crypto";

const port = Number(process.env.SIGNALING_PORT || 4001);
const wss = new WebSocketServer({ port, host: "0.0.0.0", maxPayload: 64 * 1024 });
const rooms = new Map();
const ROOM_TTL = 5 * 60 * 1000;

function send(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}
function removeRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const peer of [room.receiver, room.sender]) {
    if (peer && peer.readyState === WebSocket.OPEN) send(peer, { type: "room-closed" });
  }
  rooms.delete(roomId);
}
function pruneRooms() {
  const now = Date.now();
  for (const [id, room] of rooms) if (room.expiresAt <= now) removeRoom(id);
}
setInterval(pruneRooms, 30_000).unref();

wss.on("connection", (socket) => {
  socket.on("message", (raw) => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return send(socket, { type: "error", message: "Invalid message." }); }
    if (!message || typeof message.type !== "string") return;

    if (message.type === "create") {
      const roomId = randomUUID();
      const token = randomBytes(24).toString("base64url");
      const room = { token, receiver: socket, sender: null, expiresAt: Date.now() + ROOM_TTL };
      rooms.set(roomId, room);
      socket.roomId = roomId;
      socket.role = "receiver";
      send(socket, { type: "created", roomId, token, expiresAt: room.expiresAt });
      return;
    }

    if (message.type === "join") {
      const room = rooms.get(String(message.roomId || ""));
      if (!room || room.expiresAt <= Date.now()) return send(socket, { type: "error", message: "This QR code has expired. Refresh the computer screen." });
      if (room.token !== message.token) return send(socket, { type: "error", message: "That connection code is not valid." });
      if (room.sender && room.sender.readyState === WebSocket.OPEN) return send(socket, { type: "error", message: "A phone is already connected to this session." });
      room.sender = socket;
      socket.roomId = String(message.roomId);
      socket.role = "sender";
      send(socket, { type: "joined" });
      send(room.receiver, { type: "peer-joined" });
      return;
    }

    if (message.type === "signal") {
      const room = rooms.get(socket.roomId);
      if (!room || (socket !== room.receiver && socket !== room.sender)) return;
      const target = socket === room.receiver ? room.sender : room.receiver;
      if (target) send(target, { type: "signal", data: message.data });
      return;
    }

    if (message.type === "leave") {
      const room = rooms.get(socket.roomId);
      if (room) {
        if (room.receiver === socket) room.receiver = null;
        if (room.sender === socket) room.sender = null;
        const other = room.receiver || room.sender;
        if (other) send(other, { type: "peer-left" });
        if (!room.receiver && !room.sender) rooms.delete(socket.roomId);
      }
      socket.roomId = null;
    }
  });

  socket.on("close", () => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    if (room.receiver === socket) room.receiver = null;
    if (room.sender === socket) room.sender = null;
    const other = room.receiver || room.sender;
    if (other) send(other, { type: "peer-left" });
    if (!room.receiver && !room.sender) rooms.delete(socket.roomId);
  });
});

console.log(`Shortule signalling listening on ws://0.0.0.0:${port}`);