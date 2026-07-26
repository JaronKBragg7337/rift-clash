import { Vec2, StatBlock, Team, CCType, DamageType, LaneId } from "@riftclash/shared";

export type EntityKind = "champion" | "minion" | "monster" | "structure" | "ward" | "projectile" | "zone";

export interface ActiveCCState {
  type: CCType;
  endTick: number;
  sourceId: string;
  magnitude: number; // slow percent for slows, unused otherwise
}

export interface BuffState {
  id: string;
  name: string;
  sourceId: string;
  endTick: number; // -1 = permanent until removed
  stacks: number;
  maxStacks: number;
  statMods: Partial<StatBlock>;
  /** Optional per-tick hook, e.g. damage-over-time. */
  onTick?: (holder: CombatEntity, tick: number) => void;
  data?: Record<string, number>;
  hidden?: boolean;
}

export interface Shield {
  amount: number;
  endTick: number;
  sourceId: string;
  /** magic-only / physical-only shields */
  type?: DamageType;
}

export interface DamageInstance {
  amount: number;
  type: DamageType;
  sourceId: string;
  sourceTeam: Team;
  /** true for auto attacks (procs on-hit effects, applies lifesteal) */
  isAutoAttack: boolean;
  /** true for ability damage (applies spell vamp, procs spellblade consumption) */
  isAbility: boolean;
  abilityId?: string;
  isCrit?: boolean;
  /** Damage is applied to towers/minions at a reduced rate for some sources. */
  structureMultiplier?: number;
}

/** Base for anything that can take damage and occupy space. */
export abstract class CombatEntity {
  abstract readonly kind: EntityKind;
  id: string;
  team: Team;
  pos: Vec2;
  facing = 0;
  radius = 65;
  hp = 1;
  maxHp = 1;
  alive = true;
  ccs: ActiveCCState[] = [];
  buffs: BuffState[] = [];
  shields: Shield[] = [];
  /** entityId -> tick when their damage stops counting toward assists */
  recentDamagers = new Map<string, number>();
  targetable = true;
  /** Untargetable+invulnerable (e.g. Fizz E, Zhonya's) */
  invulnerable = false;

  constructor(id: string, team: Team, pos: Vec2) {
    this.id = id;
    this.team = team;
    this.pos = { ...pos };
  }

  abstract get stats(): StatBlock;

  hasCC(type: CCType, tick: number): boolean {
    return this.ccs.some((c) => c.type === type && c.endTick > tick);
  }

  /** Stun/knockup/suppress/fear/charm/taunt/polymorph all prevent normal action. */
  isActionBlocked(tick: number): boolean {
    return this.ccs.some(
      (c) =>
        c.endTick > tick &&
        (c.type === "stun" ||
          c.type === "knockup" ||
          c.type === "suppress" ||
          c.type === "polymorph" ||
          c.type === "fear" ||
          c.type === "charm" ||
          c.type === "airborne")
    );
  }

  isRooted(tick: number): boolean {
    return this.isActionBlocked(tick) || this.hasCC("root", tick) || this.hasCC("ground", tick);
  }

  isSilenced(tick: number): boolean {
    return this.isActionBlocked(tick) || this.hasCC("silence", tick) || this.hasCC("polymorph", tick);
  }

  isDisarmed(tick: number): boolean {
    return this.isActionBlocked(tick) || this.hasCC("disarm", tick) || this.hasCC("blind", tick);
  }

  slowFactor(tick: number): number {
    let worst = 0;
    for (const c of this.ccs) {
      if (c.type === "slow" && c.endTick > tick) worst = Math.max(worst, c.magnitude);
    }
    return 1 - Math.min(0.9, worst);
  }

  getBuff(id: string): BuffState | undefined {
    return this.buffs.find((b) => b.id === id);
  }

  totalShield(): number {
    return this.shields.reduce((s, sh) => s + sh.amount, 0);
  }
}

export interface AttackState {
  /** tick at which the current windup lands its damage */
  landTick: number;
  targetId: string;
  /** tick when the next attack can start */
  readyTick: number;
  windingUp: boolean;
}

export interface MoveState {
  /** remaining waypoints in world space */
  path: Vec2[];
  /** final requested destination (used for repathing) */
  destination: Vec2 | null;
  /** when true, the unit attacks the first valid enemy encountered en route */
  attackMove: boolean;
}

export interface DashState {
  from: Vec2;
  to: Vec2;
  startTick: number;
  endTick: number;
  /** set when the dash should stop early on collision (e.g. terrain dashes) */
  stopOnWall: boolean;
  onArrive?: () => void;
}

export interface KnockbackState {
  velocity: Vec2;
  endTick: number;
}

export type UnitLane = LaneId | null;
