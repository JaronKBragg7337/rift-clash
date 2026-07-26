import {
  ChampionDefinition,
  ItemDefinition,
  KillFeedEvent,
  LaneId,
  MAP_SIZE,
  NavGrid,
  Pathfinder,
  RIFT_MAP,
  Role,
  StatBlock,
  Team,
  TICK_RATE,
  Vec2,
  CCType,
  DamageType,
  clamp,
  dist,
  distSq,
  normalize,
  scale,
  sub,
  add,
  moveToward,
  fromAngle,
  angle,
  MAX_LEVEL,
  XP_TO_LEVEL,
  RESPAWN_BASE,
  RESPAWN_PER_LEVEL
} from "@riftclash/shared";
import { CombatEntity, DamageInstance, BuffState } from "./entity";
import { Projectile, Zone } from "./projectile";
import {
  ABILITY_KEYS,
  AbilityKey,
  Champion,
  Minion,
  MinionKind,
  Monster,
  Structure,
  Ward,
  isChampion,
  isMinion,
  isMonster,
  isStructure,
  isWard
} from "./units";
import { emptyStats, effectiveResistance, mitigate } from "./stats";
import { VisionSystem } from "./vision";

export const secToTicks = (s: number): number => Math.round(s * TICK_RATE);
export const ticksToSec = (t: number): number => t / TICK_RATE;

export interface DamageOptions {
  isAutoAttack?: boolean;
  isAbility?: boolean;
  abilityId?: string;
  canCrit?: boolean;
  /** 0..1, portion of damage that ignores shields/mitigation reporting */
  structureMultiplier?: number;
  /** Set for damage-over-time so it doesn't proc on-hit effects. */
  isDot?: boolean;
  /** Suppress the floating damage number (used for tiny ticks). */
  silent?: boolean;
}

export interface SpawnProjectileOptions {
  visualId: string;
  owner: CombatEntity;
  from?: Vec2;
  direction?: Vec2;
  targetPos?: Vec2;
  speed: number;
  radius: number;
  maxDistance: number;
  piercing?: boolean;
  hitsMinions?: boolean;
  hitsStructures?: boolean;
  homingTargetId?: string | null;
  maxHits?: number;
  onHit: (target: CombatEntity) => void;
  onExpire?: (pos: Vec2) => void;
  data?: Record<string, unknown>;
}

export interface SpawnZoneOptions {
  visualId: string;
  owner: CombatEntity;
  pos: Vec2;
  radius: number;
  durationSec: number;
  onTickInside?: (target: CombatEntity, tick: number) => void;
  onEnter?: (target: CombatEntity, tick: number) => void;
  onTick?: (zone: Zone, tick: number) => void;
  onExpire?: (zone: Zone) => void;
  blocksMovement?: boolean;
  grantsVision?: boolean;
  targetsAllies?: boolean;
  data?: Record<string, number>;
}

export interface VfxEvent {
  id: string;
  kind: string;
  pos: Vec2;
  pos2?: Vec2;
  radius?: number;
  team?: Team;
  entityId?: string;
  durationMs?: number;
  color?: string;
  value?: number;
}

export interface FloatingNumber {
  pos: Vec2;
  amount: number;
  type: DamageType | "heal" | "shield" | "gold" | "xp";
  targetId: string;
  crit: boolean;
  sourceTeam: Team;
}

export interface MatchConfig {
  matchId: string;
  botDifficulty: "easy" | "medium" | "hard";
}

export type AbilityHooks = {
  onTick?: (match: Match, champ: Champion, tick: number) => void;
  onAutoAttackWindup?: (match: Match, champ: Champion, target: CombatEntity) => void;
  onAutoAttackHit?: (match: Match, champ: Champion, target: CombatEntity, damage: number) => void;
  onDamaged?: (match: Match, champ: Champion, source: CombatEntity | null, amount: number) => void;
  onKill?: (match: Match, champ: Champion, victim: CombatEntity) => void;
  onLevelUp?: (match: Match, champ: Champion) => void;
  onDeath?: (match: Match, champ: Champion) => void;
};

export interface AbilityImpl {
  /** Return false to block the cast (bad target, no charges, etc). */
  canCast?: (match: Match, champ: Champion, rank: number, targetPos: Vec2 | null, target: CombatEntity | null) => boolean;
  /** Cast time in seconds; 0 = instant. Overrides the definition when present. */
  castTime?: (match: Match, champ: Champion, rank: number) => number;
  execute: (match: Match, champ: Champion, rank: number, targetPos: Vec2 | null, target: CombatEntity | null) => void;
  /** Custom cooldown in seconds; falls back to the definition table. */
  cooldownOverride?: (match: Match, champ: Champion, rank: number) => number;
}

export class Match {
  readonly id: string;
  tick = 0;
  grid: NavGrid;
  pathfinder: Pathfinder;
  vision: VisionSystem;

  champions: Champion[] = [];
  minions: Minion[] = [];
  monsters: Monster[] = [];
  structures: Structure[] = [];
  wards: Ward[] = [];
  projectiles: Projectile[] = [];
  zones: Zone[] = [];
  entities = new Map<string, CombatEntity>();

  events: KillFeedEvent[] = [];
  /** Events produced this tick, drained by the netcode each snapshot. */
  pendingEvents: KillFeedEvent[] = [];
  pendingVfx: VfxEvent[] = [];
  pendingNumbers: FloatingNumber[] = [];

  teamGold: Record<Team, number> = { order: 0, chaos: 0 };
  teamKills: Record<Team, number> = { order: 0, chaos: 0 };

  finished = false;
  winner: Team | null = null;
  paused = false;

  botDifficulty: "easy" | "medium" | "hard";

  private nextId = 1;

  /** Registries filled by champions/items modules. */
  abilityImpls = new Map<string, AbilityImpl>();
  championHooks = new Map<string, AbilityHooks>();
  itemHooks = new Map<string, AbilityHooks>();

  /** Dragon soul / objective state, owned by the objectives module. */
  objectiveState: Record<string, number | string | string[]> = {};

  constructor(cfg: MatchConfig) {
    this.id = cfg.matchId;
    this.botDifficulty = cfg.botDifficulty;
    this.grid = new NavGrid(RIFT_MAP);
    this.pathfinder = new Pathfinder(this.grid);
    this.vision = new VisionSystem(this.grid);
  }

  genId(prefix: string): string {
    return `${prefix}${this.nextId++}`;
  }

  register(e: CombatEntity) {
    this.entities.set(e.id, e);
  }

  getEntity(id: string | null | undefined): CombatEntity | null {
    if (!id) return null;
    return this.entities.get(id) ?? null;
  }

  getChampion(id: string | null | undefined): Champion | null {
    const e = this.getEntity(id);
    return e && isChampion(e) ? e : null;
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  /** All damageable entities (excludes wards unless includeWards). */
  *allUnits(includeWards = false): Generator<CombatEntity> {
    for (const c of this.champions) yield c;
    for (const m of this.minions) yield m;
    for (const m of this.monsters) yield m;
    for (const s of this.structures) yield s;
    if (includeWards) for (const w of this.wards) yield w;
  }

  isEnemy(a: CombatEntity, b: CombatEntity): boolean {
    if (a === b) return false;
    if (isMonster(b)) return !isMonster(a);
    if (isMonster(a)) return !isMonster(b);
    return a.team !== b.team;
  }

  isAlly(a: CombatEntity, b: CombatEntity): boolean {
    if (isMonster(a) || isMonster(b)) return isMonster(a) && isMonster(b);
    return a.team === b.team;
  }

  enemiesInRadius(pos: Vec2, radius: number, team: Team, opts?: { champsOnly?: boolean; includeStructures?: boolean }): CombatEntity[] {
    const out: CombatEntity[] = [];
    const r2 = radius * radius;
    const push = (e: CombatEntity) => {
      if (!e.alive || !e.targetable || e.invulnerable) return;
      if (distSq(e.pos, pos) <= (radius + e.radius) * (radius + e.radius)) out.push(e);
    };
    for (const c of this.champions) if (c.team !== team) push(c);
    if (!opts?.champsOnly) {
      for (const m of this.minions) if (m.team !== team) push(m);
      for (const m of this.monsters) push(m);
      if (opts?.includeStructures) for (const s of this.structures) if (s.team !== team) push(s);
    }
    void r2;
    return out;
  }

  alliesInRadius(pos: Vec2, radius: number, team: Team, champsOnly = true): CombatEntity[] {
    const out: CombatEntity[] = [];
    const check = (e: CombatEntity) => {
      if (!e.alive) return;
      if (distSq(e.pos, pos) <= (radius + e.radius) * (radius + e.radius)) out.push(e);
    };
    for (const c of this.champions) if (c.team === team) check(c);
    if (!champsOnly) {
      for (const m of this.minions) if (m.team === team) check(m);
    }
    return out;
  }

  /** Closest valid enemy to `from` within `radius`. */
  closestEnemy(from: Vec2, radius: number, team: Team, champsOnly = false): CombatEntity | null {
    let best: CombatEntity | null = null;
    let bestD = Infinity;
    for (const e of this.enemiesInRadius(from, radius, team, { champsOnly })) {
      const d = distSq(e.pos, from);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Effects API used by ability implementations
  // -------------------------------------------------------------------------

  dealDamage(source: CombatEntity | null, target: CombatEntity, amount: number, type: DamageType, opts: DamageOptions = {}): number {
    if (!target.alive || target.invulnerable || amount <= 0) return 0;
    if (this.finished) return 0;

    const sourceChamp = source && isChampion(source) ? source : null;
    let raw = amount;
    let crit = false;

    if (opts.canCrit && sourceChamp) {
      if (Math.random() < sourceChamp.stats.critChance) {
        crit = true;
        raw *= sourceChamp.stats.critDamage;
      }
    }

    if (isStructure(target)) {
      // Abilities chip at structures; minion waves alone shouldn't melt a tower.
      if (opts.isAbility) raw *= opts.structureMultiplier ?? 0.35;
      else if (source && isMinion(source)) raw *= 0.5;
      else raw *= opts.structureMultiplier ?? 1;
      // Baron / Herald empower sieging.
      if (sourceChamp) {
        for (const b of sourceChamp.buffs) {
          if (b.data?.structureDamageMult) raw *= b.data.structureDamageMult;
        }
      }
    }

    let final = raw;
    if (type !== "true") {
      const srcStats = source?.stats;
      const isPhys = type === "physical";
      const baseRes = isPhys ? target.stats.armor : target.stats.mr;
      const flatPen = srcStats ? (isPhys ? srcStats.armorPen : srcStats.magicPen) : 0;
      const pctPen = srcStats ? (isPhys ? srcStats.armorPenPercent : srcStats.magicPenPercent) : 0;
      const res = effectiveResistance(baseRes + this.resistBuffBonus(target, isPhys), flatPen, pctPen);
      final = mitigate(raw, res);
    }

    final *= this.damageTakenMultiplier(target);
    if (sourceChamp) final *= this.damageDealtMultiplier(sourceChamp, target);

    // Shields absorb before HP.
    let remaining = final;
    if (target.shields.length > 0) {
      for (const sh of target.shields) {
        if (remaining <= 0) break;
        if (sh.type && sh.type !== type) continue;
        const absorbed = Math.min(sh.amount, remaining);
        sh.amount -= absorbed;
        remaining -= absorbed;
      }
      target.shields = target.shields.filter((s) => s.amount > 0.5);
    }

    const hpLost = Math.min(target.hp, remaining);
    target.hp -= remaining;

    if (source) {
      target.recentDamagers.set(source.id, this.tick + secToTicks(10));
      if (isChampion(target)) target.damageTaken += hpLost;
      if (sourceChamp && isChampion(target)) sourceChamp.damageDealtToChampions += hpLost;
    }
    if (isMonster(target)) target.lastDamagedTick = this.tick;

    if (!opts.silent) {
      this.pendingNumbers.push({
        pos: target.pos,
        amount: Math.round(final),
        type,
        targetId: target.id,
        crit,
        sourceTeam: source?.team ?? "chaos"
      });
    }

    // Lifesteal / spell vamp
    if (sourceChamp && sourceChamp.alive) {
      if (opts.isAutoAttack && sourceChamp.stats.lifesteal > 0) {
        this.heal(sourceChamp, final * sourceChamp.stats.lifesteal, sourceChamp.id, true);
      } else if (opts.isAbility && sourceChamp.stats.spellVamp > 0 && !opts.isDot) {
        const mult = isChampion(target) ? 1 : 0.33;
        this.heal(sourceChamp, final * sourceChamp.stats.spellVamp * mult, sourceChamp.id, true);
      }
    }

    // Hooks
    if (isChampion(target)) {
      this.fireHooks(target, (h) => h.onDamaged?.(this, target as Champion, source, final));
    }

    if (target.hp <= 0) this.killEntity(target, source);
    return final;
  }

  private resistBuffBonus(target: CombatEntity, physical: boolean): number {
    let bonus = 0;
    for (const b of target.buffs) {
      const d = b.data;
      if (!d) continue;
      if (physical && d.armorReduction) bonus -= d.armorReduction * b.stacks;
      if (!physical && d.mrReduction) bonus -= d.mrReduction * b.stacks;
    }
    return bonus;
  }

  private damageTakenMultiplier(target: CombatEntity): number {
    let m = 1;
    for (const b of target.buffs) {
      if (b.data?.damageTakenMult !== undefined) m *= b.data.damageTakenMult;
    }
    return m;
  }

  private damageDealtMultiplier(source: Champion, target: CombatEntity): number {
    let m = 1;
    for (const b of source.buffs) {
      if (b.data?.damageDealtMult !== undefined) m *= b.data.damageDealtMult;
      if (b.data?.damageToMonstersMult !== undefined && isMonster(target)) m *= b.data.damageToMonstersMult;
    }
    return m;
  }

  heal(target: CombatEntity, amount: number, sourceId: string, silent = false): number {
    if (!target.alive || amount <= 0) return 0;
    let mult = 1;
    for (const b of target.buffs) if (b.data?.healingMult !== undefined) mult *= b.data.healingMult;
    const healed = Math.min(target.maxHp - target.hp, amount * mult);
    target.hp += healed;
    const src = this.getChampion(sourceId);
    if (src) src.healingDone += healed;
    if (healed > 1 && !silent) {
      this.pendingNumbers.push({
        pos: target.pos,
        amount: Math.round(healed),
        type: "heal",
        targetId: target.id,
        crit: false,
        sourceTeam: target.team
      });
    }
    return healed;
  }

  addShield(target: CombatEntity, amount: number, durationSec: number, sourceId: string, type?: DamageType) {
    target.shields.push({ amount, endTick: this.tick + secToTicks(durationSec), sourceId, type });
    this.pendingNumbers.push({
      pos: target.pos,
      amount: Math.round(amount),
      type: "shield",
      targetId: target.id,
      crit: false,
      sourceTeam: target.team
    });
  }

  applyCC(target: CombatEntity, type: CCType, durationSec: number, sourceId: string, magnitude = 0) {
    if (!target.alive) return;
    if (target.buffs.some((b) => b.data?.ccImmune)) return;
    let dur = durationSec;
    if (isChampion(target) && type !== "knockup" && type !== "suppress" && type !== "airborne") {
      dur *= 1 - target.stats.tenacity;
    }
    const endTick = this.tick + secToTicks(dur);
    const existing = target.ccs.find((c) => c.type === type && c.sourceId === sourceId);
    if (existing) {
      existing.endTick = Math.max(existing.endTick, endTick);
      existing.magnitude = Math.max(existing.magnitude, magnitude);
    } else {
      target.ccs.push({ type, endTick, sourceId, magnitude });
    }
    // Hard CC interrupts channels and dashes for the target.
    if (type === "stun" || type === "knockup" || type === "suppress" || type === "airborne" || type === "fear" || type === "charm" || type === "polymorph") {
      if (isChampion(target)) {
        if (target.cast?.isChannel) target.cast = null;
        target.isRecalling = false;
        target.recallEndTick = null;
        target.move.path = [];
        target.move.destination = null;
        target.attack = null;
      }
    }
    if (type === "silence" && isChampion(target) && target.cast?.isChannel) target.cast = null;
  }

  addBuff(target: CombatEntity, buff: Omit<BuffState, "endTick"> & { durationSec: number }) {
    const endTick = buff.durationSec < 0 ? -1 : this.tick + secToTicks(buff.durationSec);
    const existing = target.buffs.find((b) => b.id === buff.id && b.sourceId === buff.sourceId);
    if (existing) {
      existing.endTick = endTick;
      existing.stacks = Math.min(buff.maxStacks || 1, existing.stacks + (buff.stacks || 1));
      existing.statMods = buff.statMods;
      existing.data = buff.data;
    } else {
      target.buffs.push({
        id: buff.id,
        name: buff.name,
        sourceId: buff.sourceId,
        endTick,
        stacks: buff.stacks || 1,
        maxStacks: buff.maxStacks || 1,
        statMods: buff.statMods,
        onTick: buff.onTick,
        data: buff.data,
        hidden: buff.hidden
      });
    }
    if (isChampion(target)) target.recomputeStats();
  }

  removeBuff(target: CombatEntity, buffId: string) {
    const before = target.buffs.length;
    target.buffs = target.buffs.filter((b) => b.id !== buffId);
    if (before !== target.buffs.length && isChampion(target)) target.recomputeStats();
  }

  spawnProjectile(opts: SpawnProjectileOptions): Projectile {
    const from = opts.from ?? opts.owner.pos;
    let dir: Vec2;
    if (opts.direction) dir = normalize(opts.direction);
    else if (opts.targetPos) dir = normalize(sub(opts.targetPos, from));
    else dir = fromAngle(opts.owner.facing);
    const proj: Projectile = {
      id: this.genId("pr"),
      visualId: opts.visualId,
      ownerId: opts.owner.id,
      team: opts.owner.team,
      pos: { ...from },
      velocity: scale(dir, opts.speed),
      radius: opts.radius,
      maxDistance: opts.maxDistance,
      traveled: 0,
      piercing: opts.piercing ?? false,
      hitIds: new Set(),
      homingTargetId: opts.homingTargetId ?? null,
      hitsMinions: opts.hitsMinions ?? true,
      hitsStructures: opts.hitsStructures ?? false,
      onHit: opts.onHit,
      onExpire: opts.onExpire,
      maxHits: opts.maxHits ?? (opts.piercing ? 0 : 1),
      hitCount: 0,
      data: opts.data,
      spawnTick: this.tick
    };
    this.projectiles.push(proj);
    return proj;
  }

  spawnZone(opts: SpawnZoneOptions): Zone {
    const zone: Zone = {
      id: this.genId("zn"),
      visualId: opts.visualId,
      ownerId: opts.owner.id,
      team: opts.owner.team,
      pos: { ...opts.pos },
      radius: opts.radius,
      endTick: this.tick + secToTicks(opts.durationSec),
      onTickInside: opts.onTickInside,
      onEnter: opts.onEnter,
      onTick: opts.onTick,
      onExpire: opts.onExpire,
      inside: new Set(),
      blocksMovement: opts.blocksMovement ?? false,
      grantsVision: opts.grantsVision ?? false,
      targetsAllies: opts.targetsAllies ?? false,
      data: opts.data
    };
    this.zones.push(zone);
    return zone;
  }

  /** Move a champion along a straight line over time (dash / leap). */
  dashTo(champ: Champion, to: Vec2, speed: number, opts: { stopOnWall?: boolean; onArrive?: () => void } = {}) {
    const clamped = this.grid.nearestWalkable(this.clampToMap(to));
    const d = dist(champ.pos, clamped);
    const durTicks = Math.max(1, Math.round((d / speed) * TICK_RATE));
    champ.dash = {
      from: { ...champ.pos },
      to: clamped,
      startTick: this.tick,
      endTick: this.tick + durTicks,
      stopOnWall: opts.stopOnWall ?? false,
      onArrive: opts.onArrive
    };
    champ.move.path = [];
    champ.move.destination = null;
    champ.attack = null;
    champ.facing = angle(sub(clamped, champ.pos));
  }

  blink(unit: CombatEntity, to: Vec2) {
    const target = this.grid.nearestWalkable(this.clampToMap(to));
    unit.pos = { ...target };
    if (isChampion(unit)) {
      unit.move.path = [];
      unit.move.destination = null;
      unit.dash = null;
    }
  }

  knockback(target: CombatEntity, direction: Vec2, distance: number, durationSec: number, sourceId: string) {
    const dir = normalize(direction);
    const ticks = Math.max(1, secToTicks(durationSec));
    (target as Champion).knockback = {
      velocity: scale(dir, distance / (ticks / TICK_RATE)),
      endTick: this.tick + ticks
    };
    this.applyCC(target, "airborne", durationSec, sourceId);
  }

  clampToMap(v: Vec2): Vec2 {
    return { x: clamp(v.x, 60, MAP_SIZE - 60), y: clamp(v.y, 60, MAP_SIZE - 60) };
  }

  /** Clamp a target position to within `range` of `origin`. */
  clampRange(origin: Vec2, target: Vec2, range: number): Vec2 {
    const d = dist(origin, target);
    if (d <= range) return { ...target };
    return moveToward(origin, target, range);
  }

  vfx(e: Omit<VfxEvent, "id">) {
    this.pendingVfx.push({ ...e, id: this.genId("fx") });
  }

  pushEvent(ev: Omit<KillFeedEvent, "id" | "tick">) {
    const full: KillFeedEvent = { ...ev, id: this.genId("ev"), tick: this.tick };
    this.events.push(full);
    this.pendingEvents.push(full);
    if (this.events.length > 200) this.events.shift();
  }

  fireHooks(champ: Champion, fn: (h: AbilityHooks) => void) {
    const ch = this.championHooks.get(champ.def.id);
    if (ch) fn(ch);
    for (const item of champ.items) {
      if (!item) continue;
      const ih = this.itemHooks.get(item.id);
      if (ih) fn(ih);
    }
  }

  // -------------------------------------------------------------------------
  // Death, gold, XP
  // -------------------------------------------------------------------------

  killEntity(target: CombatEntity, killer: CombatEntity | null) {
    if (!target.alive) return;
    target.alive = false;
    target.hp = 0;
    target.ccs = [];
    target.shields = [];

    if (isChampion(target)) this.onChampionDeath(target, killer);
    else if (isMinion(target)) this.onMinionDeath(target, killer);
    else if (isMonster(target)) this.onMonsterDeath(target, killer);
    else if (isStructure(target)) this.onStructureDeath(target, killer);
    else if (isWard(target)) {
      const k = this.getChampion(killer?.id);
      if (k) k.visionScore += 1;
    }
  }

  private assistantsFor(target: CombatEntity, killerId: string | undefined): Champion[] {
    const out: Champion[] = [];
    for (const [id, expiry] of target.recentDamagers) {
      if (id === killerId) continue;
      if (expiry < this.tick) continue;
      const c = this.getChampion(id);
      if (c && c.team !== target.team) out.push(c);
    }
    return out;
  }

  private onChampionDeath(victim: Champion, killer: CombatEntity | null) {
    victim.deaths++;
    victim.killStreakBeforeDeath = victim.killStreak;
    victim.killStreak = 0;
    victim.deathStreak++;
    victim.move.path = [];
    victim.move.destination = null;
    victim.attack = null;
    victim.cast = null;
    victim.dash = null;
    victim.isRecalling = false;
    victim.buffs = victim.buffs.filter((b) => b.data?.persistsThroughDeath === 1);

    const deathTimer = Math.min(
      55,
      RESPAWN_BASE + (victim.level - 1) * RESPAWN_PER_LEVEL + this.lateGameDeathTimerBonus(victim.level)
    );
    victim.respawnTick = this.tick + secToTicks(deathTimer);

    let killerChamp = killer && isChampion(killer) ? killer : null;
    if (!killerChamp && killer) {
      // Executed by a tower / minion: credit the last champion damager.
      const assists = this.assistantsFor(victim, undefined);
      if (assists.length > 0) killerChamp = assists[assists.length - 1];
    }
    const assists = this.assistantsFor(victim, killerChamp?.id);

    // Shutdown / streak gold: a fed champion is worth more.
    const baseGold = 300;
    const streakBonus = Math.min(600, victim.killStreakBeforeDeath * 60);
    const total = baseGold + streakBonus;

    if (killerChamp) {
      killerChamp.kills++;
      killerChamp.killStreak++;
      killerChamp.deathStreak = 0;
      this.giveGold(killerChamp, total);
      this.teamKills[killerChamp.team]++;
      this.fireHooks(killerChamp, (h) => h.onKill?.(this, killerChamp!, victim));
    }
    for (const a of assists) {
      a.assists++;
      this.giveGold(a, Math.round((total * 0.5) / Math.max(1, assists.length)));
    }

    // XP to nearby enemies
    const xpValue = 40 + victim.level * 28;
    this.awardXpNearby(victim.pos, victim.team === "order" ? "chaos" : "order", xpValue, 1600);

    this.pushEvent({
      type: "kill",
      killerId: killerChamp?.id,
      killerName: killerChamp?.playerName ?? (killer ? "Turret" : "Execution"),
      victimId: victim.id,
      victimName: victim.playerName,
      assistIds: assists.map((a) => a.id),
      team: killerChamp?.team
    });
    this.fireHooks(victim, (h) => h.onDeath?.(this, victim));
    this.vfx({ kind: "champion_death", pos: victim.pos, entityId: victim.id, team: victim.team });
  }

  private lateGameDeathTimerBonus(level: number): number {
    if (level < 7) return 0;
    if (level < 13) return (level - 6) * 0.6;
    return 4 + (level - 12) * 1.4;
  }

  private onMinionDeath(minion: Minion, killer: CombatEntity | null) {
    const killerChamp = killer && isChampion(killer) ? killer : null;
    if (killerChamp) {
      killerChamp.cs++;
      this.giveGold(killerChamp, minion.goldValue);
      this.fireHooks(killerChamp, (h) => h.onKill?.(this, killerChamp, minion));
    }
    this.awardXpNearby(minion.pos, minion.team === "order" ? "chaos" : "order", minion.xpValue, 1400);
  }

  private onMonsterDeath(monster: Monster, killer: CombatEntity | null) {
    const killerChamp = killer && isChampion(killer) ? killer : null;
    if (killerChamp) {
      if (!monster.isEpic) killerChamp.cs++;
      this.giveGold(killerChamp, monster.goldValue);
      this.fireHooks(killerChamp, (h) => h.onKill?.(this, killerChamp, monster));
    }
    const team = killerChamp?.team ?? null;
    if (monster.isEpic && team) {
      // Epic gold is shared team-wide.
      for (const c of this.champions) if (c.team === team && c !== killerChamp) this.giveGold(c, 100);
    }
    this.awardXpNearby(monster.pos, team ?? "order", monster.xpValue, monster.isEpic ? 3000 : 1400);
    this.onMonsterKilled?.(monster, killerChamp);
  }

  /** Assigned by the objectives module to handle buffs/soul on epic kills. */
  onMonsterKilled: ((monster: Monster, killer: Champion | null) => void) | null = null;
  /** Assigned by the structures module for inhibitor / nexus consequences. */
  onStructureDestroyed: ((s: Structure, killer: CombatEntity | null) => void) | null = null;

  private onStructureDeath(s: Structure, killer: CombatEntity | null) {
    const killerChamp = killer && isChampion(killer) ? killer : null;
    if (killerChamp) this.giveGold(killerChamp, s.structureType === "nexus" ? 0 : 250);
    const enemyTeam: Team = s.team === "order" ? "chaos" : "order";
    for (const c of this.champions) if (c.team === enemyTeam && c !== killerChamp) this.giveGold(c, 100);
    this.pushEvent({
      type: "structure",
      objective: s.structureType,
      team: enemyTeam,
      killerId: killerChamp?.id,
      killerName: killerChamp?.playerName,
      text: `${enemyTeam === "order" ? "Order" : "Chaos"} destroyed ${s.lane ?? ""} ${s.structureType.replace(/_/g, " ")}`
    });
    this.vfx({ kind: "structure_death", pos: s.pos, entityId: s.id, team: s.team, radius: s.radius });
    this.onStructureDestroyed?.(s, killer);
    if (s.structureType === "nexus") {
      this.finished = true;
      this.winner = enemyTeam;
    }
  }

  giveGold(champ: Champion, amount: number) {
    champ.gold += amount;
    champ.totalGoldEarned += amount;
    this.teamGold[champ.team] += amount;
  }

  awardXpNearby(pos: Vec2, team: Team, xpValue: number, radius: number) {
    const nearby = this.champions.filter((c) => c.alive && c.team === team && dist(c.pos, pos) <= radius);
    if (nearby.length === 0) return;
    // Splitting XP mirrors LoL: shared XP has a small bonus for multiple soakers.
    const share = (xpValue / nearby.length) * (nearby.length > 1 ? 1.15 : 1);
    for (const c of nearby) this.giveXp(c, share);
  }

  giveXp(champ: Champion, amount: number) {
    if (champ.level >= MAX_LEVEL) return;
    champ.xp += amount;
    while (champ.level < MAX_LEVEL && champ.xp >= XP_TO_LEVEL[champ.level]) {
      champ.level++;
      champ.abilityPoints++;
      champ.recomputeStats();
      champ.hp = Math.min(champ.maxHp, champ.hp + champ.maxHp * 0.08);
      champ.mp = Math.min(champ.maxMp, champ.mp + champ.maxMp * 0.08);
      this.vfx({ kind: "level_up", pos: champ.pos, entityId: champ.id, team: champ.team });
      this.fireHooks(champ, (h) => h.onLevelUp?.(this, champ));
    }
  }
  fountainPos(team: Team): Vec2 {
    return RIFT_MAP.fountain[team];
  }

  shopPos(team: Team): Vec2 {
    return RIFT_MAP.shopPos[team];
  }

  /** Team-level visibility check honouring brush and stealth. */
  canTeamSee(team: Team, e: CombatEntity): boolean {
    if (e.team === team && !isMonster(e)) return true;
    if (isStructure(e)) return true;
    if (isChampion(e)) {
      return this.vision.canSee(team, e, e.stealthed, this.tick, e.revealUntilTick);
    }
    return this.vision.canSee(team, e, false, this.tick, 0);
  }
}
