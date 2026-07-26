import { ClientMessage, Role, SNAPSHOT_RATE, ServerMessage, TICK_MS, Vec2 } from "@riftclash/shared";
import { GameSession } from "@riftclash/sim/game/session";
import { Lobby } from "@riftclash/sim/net/lobby";
import type { Difficulty } from "@riftclash/sim/ai/bot";
import { GameTransport, SnapshotPayload } from "./transport";

const SNAPSHOT_INTERVAL_TICKS = Math.max(1, Math.round(30 / SNAPSHOT_RATE));
const LOCAL_PLAYER_ID = "local";

/**
 * Runs a full authoritative match inside the browser tab. This is the same
 * simulation the Node server runs — it has no Node dependencies — which is what
 * lets the game be played from a static host with no backend at all.
 */
export class LocalHost implements GameTransport {
  readonly id = LOCAL_PLAYER_ID;
  readonly isLocal = true;

  private lobby = new Lobby("local");
  private session: GameSession | null = null;
  private messageHandlers: ((msg: ServerMessage) => void)[] = [];
  private snapshotHandlers: ((payload: SnapshotPayload) => void)[] = [];
  private loop: number | null = null;
  private countdownTimer: number | null = null;
  private lastSnapshotTick = 0;
  private lastStepTime = 0;
  private accumulator = 0;
  private gameOverSent = false;
  private disposed = false;

  onMessage(handler: (msg: ServerMessage) => void) {
    this.messageHandlers.push(handler);
  }

  onSnapshot(handler: (payload: SnapshotPayload) => void) {
    this.snapshotHandlers.push(handler);
  }

  private emit(msg: ServerMessage) {
    // Deliver asynchronously so callers see the same ordering as a real socket.
    queueMicrotask(() => {
      if (this.disposed) return;
      for (const h of this.messageHandlers) h(msg);
    });
  }

  private emitLobby() {
    this.emit({ type: "lobby_update", lobby: this.lobby.state() });
  }

  send(msg: ClientMessage) {
    if (this.disposed) return;
    switch (msg.type) {
      case "join_lobby":
        this.lobby.addHuman(LOCAL_PLAYER_ID, msg.playerName || "Summoner");
        this.lobby.fillWithBots(this.lobby.botDifficulty);
        this.emitLobby();
        return;
      case "set_bot_difficulty":
        this.lobby.botDifficulty = msg.difficulty as Difficulty;
        this.lobby.fillWithBots(msg.difficulty as Difficulty);
        this.emitLobby();
        return;
      case "pick_role":
        this.lobby.setRole(LOCAL_PLAYER_ID, msg.role as Role);
        this.lobby.fillWithBots(this.lobby.botDifficulty);
        this.emitLobby();
        return;
      case "pick_champion":
        this.lobby.setChampion(LOCAL_PLAYER_ID, msg.championId);
        this.emitLobby();
        return;
      case "ready":
        this.lobby.setReady(LOCAL_PLAYER_ID, msg.ready);
        this.emitLobby();
        if (this.lobby.allHumansReady() && this.lobby.phase === "champ_select") this.beginCountdown();
        return;
      case "chat": {
        const slot = this.lobby.slots.find((s) => s.playerId === LOCAL_PLAYER_ID);
        this.emit({
          type: "chat_message",
          playerId: LOCAL_PLAYER_ID,
          playerName: slot?.playerName ?? "You",
          text: msg.text.slice(0, 200),
          team: slot?.team ?? "order",
          teamOnly: msg.team_only
        });
        return;
      }
      case "ping": {
        const slot = this.lobby.slots.find((s) => s.playerId === LOCAL_PLAYER_ID);
        this.emit({
          type: "ping_broadcast",
          playerId: LOCAL_PLAYER_ID,
          kind: msg.kind,
          pos: msg.pos,
          team: slot?.team ?? "order"
        });
        return;
      }
      case "surrender_vote": {
        if (!this.session) return;
        const result = this.session.voteSurrender(LOCAL_PLAYER_ID);
        if (result) this.emit({ type: "surrender_update", votes: result.votes, needed: result.needed });
        return;
      }
      case "pause_request":
        if (this.session) {
          this.session.match.paused = true;
          this.emit({ type: "paused", byPlayerId: LOCAL_PLAYER_ID });
        }
        return;
      case "resume_request":
        if (this.session) {
          this.session.match.paused = false;
          this.lastStepTime = performance.now();
          this.accumulator = 0;
          this.emit({ type: "resumed" });
        }
        return;
      default:
        this.session?.handleCommand(LOCAL_PLAYER_ID, msg);
    }
  }

  useItem(itemId: string, targetPos?: Vec2, targetEntityId?: string) {
    this.session?.useItem(LOCAL_PLAYER_ID, itemId, targetPos, targetEntityId);
  }

  private beginCountdown() {
    this.lobby.phase = "loading";
    this.emitLobby();
    let secondsLeft = 3;
    this.emit({ type: "match_countdown", seconds: secondsLeft });
    const tick = () => {
      if (this.disposed) return;
      secondsLeft--;
      if (secondsLeft > 0) {
        this.emit({ type: "match_countdown", seconds: secondsLeft });
        this.countdownTimer = window.setTimeout(tick, 1000);
      } else {
        this.startMatch();
      }
    };
    this.countdownTimer = window.setTimeout(tick, 1000);
  }

  private startMatch() {
    const slots = this.lobby.finalize();
    this.session = new GameSession("local", slots, this.lobby.botDifficulty);
    this.lobby.phase = "in_game";
    this.gameOverSent = false;
    this.emitLobby();

    const me = slots.find((s) => s.playerId === LOCAL_PLAYER_ID);
    if (me) this.emit({ type: "game_start", championId: me.championId, team: me.team, mapSeed: 1 });

    this.lastStepTime = performance.now();
    this.accumulator = 0;
    this.loop = window.setInterval(() => this.step(), TICK_MS);
  }

  private step() {
    const session = this.session;
    if (!session || this.disposed) return;

    const now = performance.now();
    this.accumulator += now - this.lastStepTime;
    this.lastStepTime = now;

    // Cap catch-up: a backgrounded tab must not stall the browser on return.
    let steps = 0;
    while (this.accumulator >= TICK_MS && steps < 5) {
      session.step();
      this.accumulator -= TICK_MS;
      steps++;
    }
    if (steps === 0) return;

    const m = session.match;
    if (m.tick - this.lastSnapshotTick >= SNAPSHOT_INTERVAL_TICKS) {
      this.lastSnapshotTick = m.tick;
      const bundle = session.buildSnapshots();
      const snap = bundle.perPlayer.get(LOCAL_PLAYER_ID);
      if (snap) {
        snap.events = bundle.events;
        const payload: SnapshotPayload = { snapshot: snap, vfx: bundle.vfx, numbers: bundle.numbers };
        for (const h of this.snapshotHandlers) h(payload);
      }
    }

    if (m.finished && !this.gameOverSent) {
      this.gameOverSent = true;
      this.emit({ type: "game_over", stats: session.buildPostGameStats() });
      this.lobby.phase = "post_game";
      if (this.loop !== null) {
        window.clearInterval(this.loop);
        this.loop = null;
      }
    }
  }

  dispose() {
    this.disposed = true;
    if (this.loop !== null) window.clearInterval(this.loop);
    if (this.countdownTimer !== null) window.clearTimeout(this.countdownTimer);
    this.loop = null;
    this.countdownTimer = null;
    this.session = null;
  }
}
