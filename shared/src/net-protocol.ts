import { Vec2 } from "./math";
import { Role, Team } from "./types";
import { GameSnapshot, KillFeedEvent, ScoreboardEntry } from "./game-state";

// ---------- Lobby / Champ Select ----------

export interface LobbySlot {
  playerId: string;
  playerName: string;
  team: Team;
  role: Role | null;
  championId: string | null;
  isBot: boolean;
  botDifficulty?: "easy" | "medium" | "hard";
  ready: boolean;
}

export interface LobbyState {
  lobbyId: string;
  phase: "role_select" | "champ_select" | "loading" | "in_game" | "post_game";
  slots: LobbySlot[];
  countdown: number | null;
}

export interface PostGameStats {
  winningTeam: Team;
  durationSec: number;
  scoreboard: ScoreboardEntry[];
  mvpPlayerId: string | null;
}

// ---------- Client -> Server ----------

export type ClientMessage =
  | { type: "join_lobby"; playerName: string; vsBots: boolean; fillBotsCount: number }
  | { type: "pick_role"; role: Role }
  | { type: "pick_champion"; championId: string }
  | { type: "set_bot_difficulty"; difficulty: "easy" | "medium" | "hard" }
  | { type: "ready"; ready: boolean }
  | { type: "move_command"; target: Vec2; attackMove: boolean }
  | { type: "stop_command" }
  | { type: "cast_ability"; slot: "Q" | "W" | "E" | "R"; targetPos?: Vec2; targetEntityId?: string }
  | { type: "level_up_ability"; slot: "Q" | "W" | "E" | "R" }
  | { type: "cast_summoner"; slot: 1 | 2; targetPos?: Vec2; targetEntityId?: string }
  | { type: "attack_target"; targetEntityId: string }
  | { type: "buy_item"; itemId: string }
  | { type: "sell_item"; slotIndex: number }
  | { type: "swap_items"; a: number; b: number }
  | { type: "recall" }
  | { type: "cancel_recall" }
  | { type: "use_trinket" }
  | { type: "ping"; kind: "danger" | "on_my_way" | "missing" | "assist" | "objective" | "retreat"; pos: Vec2 }
  | { type: "chat"; text: string; team_only: boolean }
  | { type: "surrender_vote" }
  | { type: "pause_request" }
  | { type: "resume_request" };

// ---------- Server -> Client ----------

export type ServerMessage =
  | { type: "lobby_update"; lobby: LobbyState }
  | { type: "match_countdown"; seconds: number }
  | { type: "game_start"; championId: string; team: Team; mapSeed: number }
  | { type: "snapshot"; snapshot: GameSnapshot }
  | { type: "event"; event: KillFeedEvent }
  | { type: "chat_message"; playerId: string; playerName: string; text: string; team: Team; teamOnly: boolean }
  | { type: "ping_broadcast"; playerId: string; kind: string; pos: Vec2; team: Team }
  | { type: "game_over"; stats: PostGameStats }
  | { type: "paused"; byPlayerId: string }
  | { type: "resumed" }
  | { type: "surrender_update"; votes: number; needed: number }
  | { type: "error"; message: string };
