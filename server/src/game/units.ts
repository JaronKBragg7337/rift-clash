import {
  ChampionDefinition,
  ItemDefinition,
  LaneId,
  Role,
  StatBlock,
  Team,
  Vec2,
  StructureType,
  JungleCampType
} from "@riftclash/shared";
import { AttackState, CombatEntity, DashState, EntityKind, KnockbackState, MoveState } from "./entity";
import { championBaseStats, computeStats, emptyStats } from "./stats";

export type AbilityKey = "Q" | "W" | "E" | "R";
export const ABILITY_KEYS: AbilityKey[] = ["Q", "W", "E", "R"];

export interface CastState {
  slot: AbilityKey | "summoner1" | "summoner2";
  endTick: number;
  /** resolved on completion */
  resolve: () => void;
  /** channel abilities can be interrupted */
  isChannel: boolean;
  targetPos?: Vec2;
  targetId?: string;
}

export class Champion extends CombatEntity {
  readonly kind: EntityKind = "champion";
  def: ChampionDefinition;
  playerId: string;
  playerName: string;
  isBot: boolean;
  botDifficulty: "easy" | "medium" | "hard" = "medium";
  role: Role;

  level = 1;
  xp = 0;
  gold = 500;
  totalGoldEarned = 500;
  cs = 0;
  kills = 0;
  deaths = 0;
  assists = 0;
  killStreak = 0;
  deathStreak = 0;
  damageDealtToChampions = 0;
  damageTaken = 0;
  healingDone = 0;
  visionScore = 0;
  wardsPlaced = 0;

  mp = 0;
  maxMp = 0;

  items: (ItemDefinition | null)[] = [null, null, null, null, null, null];
  trinket: ItemDefinition | null = null;

  abilityRanks: Record<AbilityKey, number> = { Q: 0, W: 0, E: 0, R: 0 };
  abilityPoints = 1;
  /** tick at which each ability comes off cooldown */
  cooldowns: Record<string, number> = { Q: 0, W: 0, E: 0, R: 0, passive: 0, summoner1: 0, summoner2: 0 };
  /** per-item active cooldowns keyed by item id */
  itemCooldowns: Record<string, number> = {};
  summoners: [string, string] = ["flash", "ignite"];

  move: MoveState = { path: [], destination: null, attackMove: false };
  attack: AttackState | null = null;
  autoAttackTargetId: string | null = null;
  dash: DashState | null = null;
  knockback: KnockbackState | null = null;
  cast: CastState | null = null;

  respawnTick: number | null = null;
  recallEndTick: number | null = null;
  isRecalling = false;

  inBrush = false;
  stealthed = false;
  /** Kill streak snapshot taken at death, used for shutdown gold. */
  killStreakBeforeDeath = 0;
  /** Last time this champion auto-attacked an enemy champion (for tower aggro). */
  lastChampAttackTick: number | null = null;
  lastChampAttackVictimId: string | null = null;
  /** Tick until which the champion reveals themselves after acting while stealthed. */
  revealUntilTick = 0;

  /** cached computed stats, refreshed each tick */
  private cached: StatBlock;
  /** Ability-specific scratch state (charges, stacks, toggles). */
  abilityState: Record<string, number> = {};

  constructor(
    id: string,
    team: Team,
    pos: Vec2,
    def: ChampionDefinition,
    playerId: string,
    playerName: string,
    isBot: boolean,
    role: Role
  ) {
    super(id, team, pos);
    this.def = def;
    this.playerId = playerId;
    this.playerName = playerName;
    this.isBot = isBot;
    this.role = role;
    this.radius = 65;
    this.cached = championBaseStats(def, 1);
    this.maxHp = this.cached.hp;
    this.hp = this.maxHp;
    this.maxMp = this.cached.mp;
    this.mp = this.maxMp;
  }

  get stats(): StatBlock {
    return this.cached;
  }

  recomputeStats() {
    const base = championBaseStats(this.def, this.level);
    const items = this.items.filter((i): i is ItemDefinition => i !== null);
    if (this.trinket) items.push(this.trinket);
    const prevMaxHp = this.maxHp;
    const prevMaxMp = this.maxMp;
    this.cached = computeStats({ base, items, buffs: this.buffs });
    this.maxHp = this.cached.hp;
    this.maxMp = this.cached.mp;
    // Preserve current HP/MP ratio-neutrally: gaining max HP grants that HP.
    if (this.maxHp > prevMaxHp) this.hp += this.maxHp - prevMaxHp;
    if (this.maxMp > prevMaxMp) this.mp += this.maxMp - prevMaxMp;
    this.hp = Math.min(this.hp, this.maxHp);
    this.mp = Math.min(this.mp, this.maxMp);
  }

  get ap(): number {
    return this.cached.abilityPower;
  }

  get ad(): number {
    return this.cached.attackDamage;
  }

  get bonusAd(): number {
    return this.cached.attackDamage - championBaseStats(this.def, this.level).attackDamage;
  }

  get bonusHp(): number {
    return this.cached.hp - championBaseStats(this.def, this.level).hp;
  }

  hasItem(itemId: string): boolean {
    return this.items.some((i) => i?.id === itemId);
  }

  freeItemSlot(): number {
    return this.items.findIndex((i) => i === null);
  }
}

export type MinionKind = "melee" | "caster" | "siege" | "super";

export class Minion extends CombatEntity {
  readonly kind: EntityKind = "minion";
  minionKind: MinionKind;
  lane: LaneId;
  waypointIndex = 0;
  waypoints: Vec2[];
  targetId: string | null = null;
  attack: AttackState | null = null;
  private cached: StatBlock;
  goldValue: number;
  xpValue: number;
  spawnTick: number;

  constructor(
    id: string,
    team: Team,
    pos: Vec2,
    kind: MinionKind,
    lane: LaneId,
    waypoints: Vec2[],
    stats: StatBlock,
    goldValue: number,
    xpValue: number,
    spawnTick: number
  ) {
    super(id, team, pos);
    this.minionKind = kind;
    this.lane = lane;
    this.waypoints = waypoints;
    this.cached = stats;
    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.goldValue = goldValue;
    this.xpValue = xpValue;
    this.spawnTick = spawnTick;
    this.radius = kind === "siege" || kind === "super" ? 70 : 48;
  }

  get stats(): StatBlock {
    return this.cached;
  }

  setStats(s: StatBlock) {
    this.cached = s;
  }
}

export class Monster extends CombatEntity {
  readonly kind: EntityKind = "monster";
  campId: string;
  campType: JungleCampType;
  isEpic: boolean;
  targetId: string | null = null;
  attack: AttackState | null = null;
  homePos: Vec2;
  leashing = false;
  goldValue: number;
  xpValue: number;
  private cached: StatBlock;
  /** For epic monsters: the sub-type (dragon element etc.) */
  variant: string | null = null;
  lastDamagedTick = 0;

  constructor(
    id: string,
    pos: Vec2,
    campId: string,
    campType: JungleCampType,
    stats: StatBlock,
    goldValue: number,
    xpValue: number,
    isEpic: boolean
  ) {
    super(id, "chaos", pos); // team is nominal; monsters use a neutral check
    this.campId = campId;
    this.campType = campType;
    this.cached = stats;
    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.homePos = { ...pos };
    this.goldValue = goldValue;
    this.xpValue = xpValue;
    this.isEpic = isEpic;
    this.radius = isEpic ? 180 : 80;
  }

  get stats(): StatBlock {
    return this.cached;
  }

  setStats(s: StatBlock) {
    this.cached = s;
    this.maxHp = s.hp;
  }
}

export class Structure extends CombatEntity {
  readonly kind: EntityKind = "structure";
  structureType: StructureType;
  lane?: LaneId;
  attackRange: number;
  targetId: string | null = null;
  attack: AttackState | null = null;
  /** Towers ramp damage against a target they keep hitting. */
  consecutiveHits = 0;
  private cached: StatBlock;
  /** Inhibitor respawn tick, null if alive or permanent. */
  respawnTick: number | null = null;
  /** Structures are invulnerable while an earlier one in the lane stands. */
  vulnerable = true;

  constructor(
    id: string,
    team: Team,
    pos: Vec2,
    type: StructureType,
    stats: StatBlock,
    attackRange: number,
    radius: number,
    lane?: LaneId
  ) {
    super(id, team, pos);
    this.structureType = type;
    this.cached = stats;
    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.attackRange = attackRange;
    this.radius = radius;
    this.lane = lane;
  }

  get stats(): StatBlock {
    return this.cached;
  }
}

export class Ward extends CombatEntity {
  readonly kind: EntityKind = "ward";
  ownerId: string;
  isControlWard: boolean;
  visionRadius: number;
  expireTick: number | null;

  constructor(
    id: string,
    team: Team,
    pos: Vec2,
    ownerId: string,
    isControlWard: boolean,
    visionRadius: number,
    expireTick: number | null
  ) {
    super(id, team, pos);
    this.ownerId = ownerId;
    this.isControlWard = isControlWard;
    this.visionRadius = visionRadius;
    this.expireTick = expireTick;
    this.radius = 30;
    this.maxHp = isControlWard ? 4 : 3;
    this.hp = this.maxHp;
  }

  get stats(): StatBlock {
    const s = emptyStats();
    s.hp = this.maxHp;
    return s;
  }
}

export type AnyUnit = Champion | Minion | Monster | Structure | Ward;

export function isChampion(e: CombatEntity): e is Champion {
  return e.kind === "champion";
}
export function isMinion(e: CombatEntity): e is Minion {
  return e.kind === "minion";
}
export function isMonster(e: CombatEntity): e is Monster {
  return e.kind === "monster";
}
export function isStructure(e: CombatEntity): e is Structure {
  return e.kind === "structure";
}
export function isWard(e: CombatEntity): e is Ward {
  return e.kind === "ward";
}
