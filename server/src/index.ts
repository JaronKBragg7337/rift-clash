import express from "express";
import { createServer } from "http";
import { Server, Socket } from "socket.io";
import path from "path";
import { ClientMessage, Role, SNAPSHOT_RATE, ServerMessage, TICK_MS, Vec2 } from "@riftclash/shared";
import { CHAMPIONS } from "./game/champions";
import { ITEMS, RECOMMENDED_BUILDS, CHAMPION_BUILD_OVERRIDES } from "./game/items/data";
import { SUMMONER_SPELLS } from "./game/summoners";
import { GameSession } from "./game/session";
import { Lobby } from "./net/lobby";
import { Difficulty } from "./ai/bot";

// Deliberately not PORT: the dev tooling sets PORT for the Vite client, and the
// game server must not fight it for the same socket.
const PORT = Number(process.env.RIFTCLASH_PORT ?? 3001);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*" },
  pingInterval: 10000,
  pingTimeout: 20000
});

// Static data endpoints so the client doesn't duplicate the balance tables.
app.get("/api/champions", (_req, res) => res.json(CHAMPIONS));
app.get("/api/items", (_req, res) => res.json(ITEMS));
app.get("/api/summoners", (_req, res) => res.json(Object.values(SUMMONER_SPELLS).map(({ id, name, description, cooldown, range, targetType }) => ({ id, name, description, cooldown, range, targetType }))));
app.get("/api/builds", (_req, res) => res.json({ byRole: RECOMMENDED_BUILDS, byChampion: CHAMPION_BUILD_OVERRIDES }));
app.get("/api/health", (_req, res) => res.json({ ok: true, rooms: rooms.size }));

// Serve the built client in production.
const clientDist = path.resolve(__dirname, "../../client/dist");
app.use(express.static(clientDist));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api") || req.path.startsWith("/socket.io")) return next();
  res.sendFile(path.join(clientDist, "index.html"), (err) => {
    if (err) res.status(404).send("Client not built. Run `npm run build` first.");
  });
});

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

interface Room {
  id: string;
  lobby: Lobby;
  session: GameSession | null;
  loop: NodeJS.Timeout | null;
  sockets: Map<string, Socket>;
  lastSnapshotTick: number;
  countdownTimer: NodeJS.Timeout | null;
  gameOverSent: boolean;
  accumulator: number;
  lastStepTime: number;
}

const rooms = new Map<string, Room>();
const socketRoom = new Map<string, string>();

function createRoom(id: string): Room {
  const room: Room = {
    id,
    lobby: new Lobby(id),
    session: null,
    loop: null,
    sockets: new Map(),
    lastSnapshotTick: 0,
    countdownTimer: null,
    gameOverSent: false,
    accumulator: 0,
    lastStepTime: Date.now()
  };
  rooms.set(id, room);
  return room;
}

function send(socket: Socket, msg: ServerMessage) {
  socket.emit("msg", msg);
}

function broadcast(room: Room, msg: ServerMessage) {
  for (const s of room.sockets.values()) send(s, msg);
}

function broadcastLobby(room: Room) {
  broadcast(room, { type: "lobby_update", lobby: room.lobby.state() });
}

// ---------------------------------------------------------------------------
// Game loop
// ---------------------------------------------------------------------------

const SNAPSHOT_INTERVAL_TICKS = Math.max(1, Math.round(30 / SNAPSHOT_RATE));

function startGame(room: Room) {
  const slots = room.lobby.finalize();
  room.session = new GameSession(room.id, slots, room.lobby.botDifficulty);
  room.lobby.phase = "in_game";
  room.gameOverSent = false;
  broadcastLobby(room);

  for (const [playerId, socket] of room.sockets) {
    const slot = slots.find((s) => s.playerId === playerId);
    if (!slot) continue;
    send(socket, { type: "game_start", championId: slot.championId, team: slot.team, mapSeed: 1 });
  }

  room.lastStepTime = Date.now();
  room.accumulator = 0;
  room.loop = setInterval(() => stepRoom(room), TICK_MS);
}

function stepRoom(room: Room) {
  const session = room.session;
  if (!session) return;

  // Catch up on missed ticks so simulation speed is wall-clock accurate.
  const now = Date.now();
  const elapsed = now - room.lastStepTime;
  room.lastStepTime = now;
  room.accumulator += elapsed;
  let steps = 0;
  while (room.accumulator >= TICK_MS && steps < 5) {
    session.step();
    room.accumulator -= TICK_MS;
    steps++;
  }
  if (steps === 0) return;

  const m = session.match;
  if (m.tick - room.lastSnapshotTick >= SNAPSHOT_INTERVAL_TICKS) {
    room.lastSnapshotTick = m.tick;
    const bundle = session.buildSnapshots();
    for (const [playerId, socket] of room.sockets) {
      const snap = bundle.perPlayer.get(playerId);
      if (!snap) continue;
      snap.events = bundle.events;
      socket.emit("snapshot", { snapshot: snap, vfx: bundle.vfx, numbers: bundle.numbers });
    }
  }

  if (m.finished && !room.gameOverSent) {
    room.gameOverSent = true;
    const stats = session.buildPostGameStats();
    broadcast(room, { type: "game_over", stats });
    room.lobby.phase = "post_game";
    if (room.loop) clearInterval(room.loop);
    room.loop = null;
  }
}

// ---------------------------------------------------------------------------
// Socket handlers
// ---------------------------------------------------------------------------

io.on("connection", (socket: Socket) => {
  socket.on("msg", (raw: ClientMessage) => {
    try {
      handleMessage(socket, raw);
    } catch (err) {
      console.error("message error", err);
      send(socket, { type: "error", message: String(err) });
    }
  });

  socket.on("use_item", (data: { itemId: string; targetPos?: Vec2; targetEntityId?: string }) => {
    const room = getRoom(socket);
    if (!room?.session) return;
    room.session.useItem(socket.id, data.itemId, data.targetPos, data.targetEntityId);
  });

  socket.on("disconnect", () => {
    const roomId = socketRoom.get(socket.id);
    if (!roomId) return;
    const room = rooms.get(roomId);
    socketRoom.delete(socket.id);
    if (!room) return;
    room.sockets.delete(socket.id);
    if (room.lobby.phase !== "in_game") {
      room.lobby.removePlayer(socket.id);
      broadcastLobby(room);
    }
    if (room.sockets.size === 0) {
      if (room.loop) clearInterval(room.loop);
      if (room.countdownTimer) clearTimeout(room.countdownTimer);
      rooms.delete(roomId);
    }
  });
});

function getRoom(socket: Socket): Room | null {
  const id = socketRoom.get(socket.id);
  if (!id) return null;
  return rooms.get(id) ?? null;
}

function handleMessage(socket: Socket, msg: ClientMessage) {
  if (msg.type === "join_lobby") {
    // Solo-vs-bots games get a private room; otherwise join the open room.
    let room: Room | null = null;
    if (msg.vsBots) {
      room = createRoom(`solo_${socket.id}`);
    } else {
      room = [...rooms.values()].find((r) => r.lobby.phase === "champ_select" && !r.id.startsWith("solo_") && r.sockets.size < 10) ?? null;
      if (!room) room = createRoom(`pub_${Date.now().toString(36)}`);
    }
    room.sockets.set(socket.id, socket);
    socketRoom.set(socket.id, room.id);
    room.lobby.addHuman(socket.id, msg.playerName || "Summoner");
    if (msg.vsBots) room.lobby.fillWithBots(room.lobby.botDifficulty);
    broadcastLobby(room);
    return;
  }

  const room = getRoom(socket);
  if (!room) return;

  switch (msg.type) {
    case "pick_role":
      room.lobby.setRole(socket.id, msg.role as Role);
      if (room.id.startsWith("solo_")) room.lobby.fillWithBots(room.lobby.botDifficulty);
      broadcastLobby(room);
      return;
    case "pick_champion":
      room.lobby.setChampion(socket.id, msg.championId);
      broadcastLobby(room);
      return;
    case "set_bot_difficulty":
      room.lobby.botDifficulty = msg.difficulty as Difficulty;
      room.lobby.fillWithBots(msg.difficulty as Difficulty);
      broadcastLobby(room);
      return;
    case "ready": {
      room.lobby.setReady(socket.id, msg.ready);
      broadcastLobby(room);
      if (room.lobby.allHumansReady() && room.lobby.phase === "champ_select") {
        room.lobby.phase = "loading";
        broadcastLobby(room);
        let secondsLeft = 3;
        broadcast(room, { type: "match_countdown", seconds: secondsLeft });
        const tickCountdown = () => {
          secondsLeft--;
          if (secondsLeft > 0) {
            broadcast(room, { type: "match_countdown", seconds: secondsLeft });
            room.countdownTimer = setTimeout(tickCountdown, 1000);
          } else {
            startGame(room);
          }
        };
        room.countdownTimer = setTimeout(tickCountdown, 1000);
      }
      return;
    }
    case "chat": {
      const slot = room.lobby.slots.find((s) => s.playerId === socket.id);
      if (!slot) return;
      const payload: ServerMessage = {
        type: "chat_message",
        playerId: socket.id,
        playerName: slot.playerName,
        text: msg.text.slice(0, 200),
        team: slot.team,
        teamOnly: msg.team_only
      };
      for (const [pid, s] of room.sockets) {
        if (msg.team_only) {
          const other = room.lobby.slots.find((x) => x.playerId === pid);
          if (other?.team !== slot.team) continue;
        }
        send(s, payload);
      }
      return;
    }
    case "ping": {
      const slot = room.lobby.slots.find((s) => s.playerId === socket.id);
      if (!slot) return;
      for (const [pid, s] of room.sockets) {
        const other = room.lobby.slots.find((x) => x.playerId === pid);
        if (other?.team !== slot.team) continue;
        send(s, { type: "ping_broadcast", playerId: socket.id, kind: msg.kind, pos: msg.pos, team: slot.team });
      }
      return;
    }
    case "surrender_vote": {
      if (!room.session) return;
      const result = room.session.voteSurrender(socket.id);
      if (result) broadcast(room, { type: "surrender_update", votes: result.votes, needed: result.needed });
      return;
    }
    case "pause_request": {
      if (!room.session) return;
      // Pausing is only allowed in solo-vs-bots games.
      if (!room.id.startsWith("solo_")) return;
      room.session.match.paused = true;
      broadcast(room, { type: "paused", byPlayerId: socket.id });
      return;
    }
    case "resume_request": {
      if (!room.session) return;
      room.session.match.paused = false;
      room.lastStepTime = Date.now();
      room.accumulator = 0;
      broadcast(room, { type: "resumed" });
      return;
    }
    default: {
      if (!room.session) return;
      room.session.handleCommand(socket.id, msg);
    }
  }
}

httpServer.listen(PORT, () => {
  console.log(`Rift Clash server listening on http://localhost:${PORT}`);
});
