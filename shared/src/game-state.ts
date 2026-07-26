import { Vec2 } from "./math";
import { ActiveCC, BuffInstance, CCType, Team } from "./types";

export type MinionKind = "melee" | "caster" | "siege" | "super";

export interface ItemSlotState {
  itemId: string | null;
}

export interface ChampionSnapshot {
  id: string;
  playerId: string;
  playerName: string;
  championId: string;
  team: Team;
  isBot: boolean;
  pos: Vec2;
  facing: number; // radians
  moveTarget: Vec2 | null;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  level: number;
  xp: number;
  xpToNext: number;
  gold: number;
  cs: number;
  kills: number;
  deaths: number;
  assists: number;
  items: ItemSlotState[]; // 6 slots
  trinket: ItemSlotState;
  abilityRanks: { Q: number; W: number; E: number; R: number };
  cooldowns: { passive: number; Q: number; W: number; E: number; R: number; summoner1: number; summoner2: number };
  summoners: [string, string];
  ccs: ActiveCC[];
  buffs: BuffInstance[];
  alive: boolean;
  respawnAtTick: number | null;
  isRecalling: boolean;
  recallEndsAtTick: number | null;
  isCasting: { slot: string; endsAtTick: number } | null;
  attackSpeed: number;
  armor: number;
  mr: number;
  attackDamage: number;
  abilityPower: number;
  moveSpeed: number;
  visionRadius: number;
  inBrush: boolean;
  stealthed: boolean;
}

export interface MinionSnapshot {
  id: string;
  team: Team;
  lane: "top" | "mid" | "bot";
  kind: MinionKind;
  pos: Vec2;
  facing: number;
  hp: number;
  maxHp: number;
  targetId: string | null;
}

export interface JungleMonsterSnapshot {
  id: string;
  campId: string;
  campType: string;
  pos: Vec2;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnAtTick: number | null;
  targetId: string | null;
  isEpic: boolean;
}

export interface ProjectileSnapshot {
  id: string;
  abilityId: string;
  ownerId: string;
  team: Team;
  pos: Vec2;
  velocity: Vec2;
  radius: number;
}

export interface WardSnapshot {
  id: string;
  ownerId: string;
  team: Team;
  pos: Vec2;
  radius: number;
  isControlWard: boolean;
  expiresAtTick: number | null;
}

export interface StructureSnapshot {
  id: string;
  type: string;
  team: Team;
  lane?: string;
  pos: Vec2;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface KillFeedEvent {
  id: string;
  tick: number;
  type: "kill" | "objective" | "structure" | "system";
  killerId?: string;
  killerName?: string;
  victimId?: string;
  victimName?: string;
  assistIds?: string[];
  objective?: string;
  team?: Team;
  text?: string;
}

export interface ScoreboardEntry {
  playerId: string;
  playerName: string;
  championId: string;
  team: Team;
  role: string;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  items: ItemSlotState[];
  damageDealt: number;
  damageTaken: number;
  visionScore: number;
  alive: boolean;
}

export interface ObjectiveTimers {
  dragonAliveAt: number | null; // tick when dragon is up (null = alive now)
  dragonType: string;
  dragonSoulsOrder: string[];
  dragonSoulsChaos: string[];
  heraldAliveAt: number | null;
  heraldUsed: boolean;
  baronAliveAt: number | null;
}

export interface GameSnapshot {
  tick: number;
  timeSec: number;
  selfId: string;
  self: ChampionSnapshot | null;
  champions: ChampionSnapshot[]; // visible to requesting player
  minions: MinionSnapshot[];
  jungleMonsters: JungleMonsterSnapshot[];
  projectiles: ProjectileSnapshot[];
  wards: WardSnapshot[];
  structures: StructureSnapshot[];
  events: KillFeedEvent[];
  scoreboard: ScoreboardEntry[];
  teamGold: { order: number; chaos: number };
  objectives: ObjectiveTimers;
  visibleTileMask?: string; // base64 run-length encoded fog grid, optional per-tick
  matchPhase: "playing" | "victory" | "defeat";
  winningTeam?: Team;
}
