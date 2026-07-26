import {
  CHAMPION_BASE_VISION_RADIUS,
  TICK_RATE,
  Vec2,
  add,
  angle,
  dist,
  distSq,
  moveToward,
  normalize,
  scale,
  sub,
  distToSegment
} from "@riftclash/shared";
import { CombatEntity } from "./entity";
import { Match, secToTicks } from "./match";
import { Projectile } from "./projectile";
import {
  Champion,
  Minion,
  Monster,
  Structure,
  isChampion,
  isMinion,
  isMonster,
  isStructure
} from "./units";

const AUTO_WINDUP_FRACTION = 0.32;
const MELEE_EXTRA_RANGE = 25;

// ---------------------------------------------------------------------------
// Spatial hash for cheap neighbour queries
// ---------------------------------------------------------------------------

class SpatialHash {
  private cellSize = 400;
  private buckets = new Map<number, CombatEntity[]>();

  clear() {
    this.buckets.clear();
  }

  private key(gx: number, gy: number): number {
    return gx * 100003 + gy;
  }

  insert(e: CombatEntity) {
    const gx = Math.floor(e.pos.x / this.cellSize);
    const gy = Math.floor(e.pos.y / this.cellSize);
    const k = this.key(gx, gy);
    let arr = this.buckets.get(k);
    if (!arr) {
      arr = [];
      this.buckets.set(k, arr);
    }
    arr.push(e);
  }

  query(pos: Vec2, radius: number, out: CombatEntity[]) {
    out.length = 0;
    const r = Math.ceil(radius / this.cellSize);
    const gx = Math.floor(pos.x / this.cellSize);
    const gy = Math.floor(pos.y / this.cellSize);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const arr = this.buckets.get(this.key(gx + dx, gy + dy));
        if (arr) for (const e of arr) out.push(e);
      }
    }
  }
}

const hash = new SpatialHash();
const scratch: CombatEntity[] = [];

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

export function advanceAlongPath(unit: { pos: Vec2; facing: number }, path: Vec2[], speed: number): boolean {
  let remaining = speed / TICK_RATE;
  let moved = false;
  while (remaining > 0 && path.length > 0) {
    const wp = path[0];
    const d = dist(unit.pos, wp);
    if (d <= remaining) {
      unit.pos = { ...wp };
      path.shift();
      remaining -= d;
      moved = true;
    } else {
      const next = moveToward(unit.pos, wp, remaining);
      unit.facing = angle(sub(next, unit.pos));
      unit.pos = next;
      remaining = 0;
      moved = true;
    }
  }
  if (path.length > 0) unit.facing = angle(sub(path[0], unit.pos));
  return moved;
}

/** Push overlapping units apart so they don't stack on one point. */
function resolveCollisions(match: Match) {
  hash.clear();
  for (const c of match.champions) if (c.alive) hash.insert(c);
  for (const m of match.minions) if (m.alive) hash.insert(m);
  for (const m of match.monsters) if (m.alive && !m.isEpic) hash.insert(m);

  const movers: CombatEntity[] = [];
  for (const c of match.champions) if (c.alive && !c.dash) movers.push(c);
  for (const m of match.minions) if (m.alive) movers.push(m);

  for (const a of movers) {
    hash.query(a.pos, 260, scratch);
    for (const b of scratch) {
      if (a === b || !b.alive) continue;
      const minDist = a.radius + b.radius;
      const d2 = distSq(a.pos, b.pos);
      if (d2 >= minDist * minDist || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const overlap = (minDist - d) * 0.5;
      const dir = normalize(sub(a.pos, b.pos));
      const bStatic = isStructure(b) || (isMonster(b) && b.isEpic);
      const push = bStatic ? overlap * 2 : overlap;
      const next = add(a.pos, scale(dir, push));
      if (match.grid.isWalkable(next)) a.pos = next;
    }
  }

  // Keep units out of terrain and inside map bounds.
  for (const c of match.champions) {
    if (!c.alive || c.dash) continue;
    if (!match.grid.isWalkable(c.pos)) c.pos = match.grid.nearestWalkable(c.pos);
    c.pos = match.clampToMap(c.pos);
  }
}

// ---------------------------------------------------------------------------
// Auto attacks
// ---------------------------------------------------------------------------

export function attackRangeBetween(attacker: CombatEntity, target: CombatEntity): number {
  const base = attacker.stats.attackRange;
  return base + target.radius + (base < 300 ? MELEE_EXTRA_RANGE : 0);
}

export function canAttack(match: Match, attacker: CombatEntity, target: CombatEntity | null): target is CombatEntity {
  if (!target || !target.alive || !target.targetable || target.invulnerable) return false;
  if (!match.isEnemy(attacker, target)) return false;
  if (isStructure(target) && !(target as Structure).vulnerable) return false;
  return true;
}

function startAttack(match: Match, attacker: CombatEntity, target: CombatEntity, state: { attack: unknown }) {
  const as = Math.max(0.2, attacker.stats.attackSpeed);
  const cycleTicks = Math.max(2, Math.round(TICK_RATE / as));
  const windupTicks = Math.max(1, Math.round(cycleTicks * AUTO_WINDUP_FRACTION));
  (state as { attack: unknown }).attack = {
    targetId: target.id,
    landTick: match.tick + windupTicks,
    readyTick: match.tick + cycleTicks,
    windingUp: true
  };
  attacker.facing = angle(sub(target.pos, attacker.pos));
  if (isChampion(attacker)) {
    match.fireHooks(attacker, (h) => h.onAutoAttackWindup?.(match, attacker, target));
  }
}

function landAutoAttack(match: Match, attacker: CombatEntity, target: CombatEntity) {
  const isRanged = attacker.stats.attackRange >= 300;
  const deliver = (t: CombatEntity) => {
    if (!t.alive) return;
    const dmg = match.dealDamage(attacker, t, attacker.stats.attackDamage, "physical", {
      isAutoAttack: true,
      canCrit: true
    });
    if (isChampion(attacker)) {
      match.fireHooks(attacker, (h) => h.onAutoAttackHit?.(match, attacker, t, dmg));
    }
  };

  if (isRanged) {
    const visual = isChampion(attacker) ? `aa_${(attacker as Champion).def.id}` : "aa_basic";
    match.spawnProjectile({
      visualId: visual,
      owner: attacker,
      from: attacker.pos,
      targetPos: target.pos,
      homingTargetId: target.id,
      speed: 1900,
      radius: 40,
      maxDistance: 3000,
      hitsMinions: true,
      hitsStructures: true,
      onHit: (t) => {
        if (t.id === target.id) deliver(t);
      }
    });
  } else {
    match.vfx({ kind: "melee_hit", pos: target.pos, entityId: target.id, team: attacker.team });
    deliver(target);
  }
}

/** Shared attack tick used by champions, minions, monsters and towers. */
function tickAttack(
  match: Match,
  attacker: CombatEntity,
  holder: { attack: { targetId: string; landTick: number; readyTick: number; windingUp: boolean } | null }
) {
  const st = holder.attack;
  if (!st) return;
  if (st.windingUp && match.tick >= st.landTick) {
    st.windingUp = false;
    const target = match.getEntity(st.targetId);
    if (target && target.alive && dist(attacker.pos, target.pos) <= attackRangeBetween(attacker, target) * 1.35) {
      landAutoAttack(match, attacker, target);
      if (isStructure(attacker)) (attacker as Structure).consecutiveHits++;
    }
  }
  if (!st.windingUp && match.tick >= st.readyTick) holder.attack = null;
}

// ---------------------------------------------------------------------------
// Champions
// ---------------------------------------------------------------------------

function tickChampion(match: Match, c: Champion) {
  const tick = match.tick;

  if (!c.alive) {
    if (c.respawnTick !== null && tick >= c.respawnTick) respawnChampion(match, c);
    return;
  }

  // --- expiring state ---
  c.ccs = c.ccs.filter((x) => x.endTick > tick);
  const buffCountBefore = c.buffs.length;
  c.buffs = c.buffs.filter((b) => b.endTick === -1 || b.endTick > tick);
  if (c.buffs.length !== buffCountBefore) c.recomputeStats();
  c.shields = c.shields.filter((s) => s.endTick > tick && s.amount > 0.5);
  for (const b of c.buffs) b.onTick?.(c, tick);

  // --- regeneration ---
  const inFountain = dist(c.pos, match.fountainPos(c.team)) < 700;
  const hpRegen = (c.stats.hpRegen / 5 / TICK_RATE) * (inFountain ? 30 : 1);
  const mpRegen = (c.stats.mpRegen / 5 / TICK_RATE) * (inFountain ? 30 : 1);
  c.hp = Math.min(c.maxHp, c.hp + hpRegen);
  c.mp = Math.min(c.maxMp, c.mp + mpRegen);

  match.fireHooks(c, (h) => h.onTick?.(match, c, tick));

  // --- knockback overrides everything ---
  if (c.knockback) {
    if (tick >= c.knockback.endTick) {
      c.knockback = null;
    } else {
      const step = scale(c.knockback.velocity, 1 / TICK_RATE);
      const next = add(c.pos, step);
      if (match.grid.isWalkable(next)) c.pos = next;
      else c.knockback = null;
      return;
    }
  }

  // --- dashes ignore CC and pathing ---
  if (c.dash) {
    const d = c.dash;
    const t = (tick - d.startTick) / Math.max(1, d.endTick - d.startTick);
    const next = {
      x: d.from.x + (d.to.x - d.from.x) * Math.min(1, t),
      y: d.from.y + (d.to.y - d.from.y) * Math.min(1, t)
    };
    if (d.stopOnWall && !match.grid.isWalkable(next)) {
      c.dash = null;
      d.onArrive?.();
    } else {
      c.pos = next;
      if (tick >= d.endTick) {
        c.pos = { ...d.to };
        c.dash = null;
        if (!match.grid.isWalkable(c.pos)) c.pos = match.grid.nearestWalkable(c.pos);
        d.onArrive?.();
      }
    }
    return;
  }

  // --- recall ---
  if (c.isRecalling) {
    if (c.recallEndTick !== null && tick >= c.recallEndTick) {
      match.blink(c, match.fountainPos(c.team));
      c.isRecalling = false;
      c.recallEndTick = null;
      match.vfx({ kind: "recall_complete", pos: c.pos, entityId: c.id, team: c.team });
    }
    return;
  }

  // --- casting (windup) ---
  if (c.cast) {
    if (tick >= c.cast.endTick) {
      const resolve = c.cast.resolve;
      c.cast = null;
      resolve();
    }
    return;
  }

  if (c.isActionBlocked(tick)) {
    c.attack = null;
    return;
  }

  // --- auto attacking ---
  tickAttack(match, c, c);
  if (c.attack?.windingUp) return;

  const target = match.getEntity(c.autoAttackTargetId);
  if (canAttack(match, c, target)) {
    const inRange = dist(c.pos, target.pos) <= attackRangeBetween(c, target);
    if (inRange) {
      c.move.path = [];
      if (!c.attack && !c.isDisarmed(tick)) startAttack(match, c, target, c);
      return;
    }
    // Chase the target.
    if (!c.isRooted(tick)) {
      if (c.move.path.length === 0 || dist(c.move.path[c.move.path.length - 1], target.pos) > 220) {
        const path = match.pathfinder.findPath(c.pos, target.pos);
        c.move.path = path ?? [];
      }
    }
  } else if (c.autoAttackTargetId) {
    c.autoAttackTargetId = null;
  }

  // --- attack-move acquisition ---
  if (c.move.attackMove && !c.autoAttackTargetId && !c.isDisarmed(tick)) {
    const acquired = acquireAttackMoveTarget(match, c);
    if (acquired) {
      c.autoAttackTargetId = acquired.id;
      return;
    }
  }

  // --- movement ---
  if (c.isRooted(tick)) {
    return;
  }
  const speed = c.stats.moveSpeed * c.slowFactor(tick);
  if (c.move.path.length > 0) {
    advanceAlongPath(c, c.move.path, speed);
    if (c.move.path.length === 0) {
      c.move.destination = null;
      c.move.attackMove = false;
    }
  }
}

function acquireAttackMoveTarget(match: Match, c: Champion): CombatEntity | null {
  const range = c.stats.attackRange + 180;
  let best: CombatEntity | null = null;
  let bestScore = -Infinity;
  for (const e of match.enemiesInRadius(c.pos, range, c.team, { includeStructures: true })) {
    if (isStructure(e) && !(e as Structure).vulnerable) continue;
    if (!match.canTeamSee(c.team, e)) continue;
    let score = 0;
    if (isChampion(e)) score = 100;
    else if (isMinion(e)) score = 50;
    else if (isMonster(e)) score = 40;
    else score = 10;
    score -= dist(c.pos, e.pos) / 100;
    if (score > bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

function respawnChampion(match: Match, c: Champion) {
  c.alive = true;
  c.respawnTick = null;
  c.recomputeStats();
  c.hp = c.maxHp;
  c.mp = c.maxMp;
  c.pos = { ...match.fountainPos(c.team) };
  c.move.path = [];
  c.move.destination = null;
  c.attack = null;
  c.autoAttackTargetId = null;
  c.ccs = [];
  match.vfx({ kind: "respawn", pos: c.pos, entityId: c.id, team: c.team });
}

// ---------------------------------------------------------------------------
// Minions
// ---------------------------------------------------------------------------

const MINION_AGGRO_RADIUS = 800;

function tickMinion(match: Match, m: Minion) {
  if (!m.alive) return;
  const tick = match.tick;
  m.ccs = m.ccs.filter((x) => x.endTick > tick);
  m.buffs = m.buffs.filter((b) => b.endTick === -1 || b.endTick > tick);
  m.shields = m.shields.filter((s) => s.endTick > tick && s.amount > 0.5);

  if (m.isActionBlocked(tick)) return;

  tickAttack(match, m, m);
  if (m.attack?.windingUp) return;

  let target = match.getEntity(m.targetId);
  if (!canAttack(match, m, target) || dist(m.pos, target.pos) > MINION_AGGRO_RADIUS * 1.4) {
    target = pickMinionTarget(match, m);
    m.targetId = target?.id ?? null;
  }

  if (target) {
    const range = attackRangeBetween(m, target);
    if (dist(m.pos, target.pos) <= range) {
      if (!m.attack) startAttack(match, m, target, m);
      return;
    }
    if (!m.isRooted(tick)) {
      const step = moveToward(m.pos, target.pos, (m.stats.moveSpeed * m.slowFactor(tick)) / TICK_RATE);
      if (match.grid.isWalkable(step)) {
        m.facing = angle(sub(step, m.pos));
        m.pos = step;
      }
    }
    return;
  }

  // No target: advance down the lane.
  if (m.isRooted(tick)) return;
  const path: Vec2[] = [];
  while (m.waypointIndex < m.waypoints.length && dist(m.pos, m.waypoints[m.waypointIndex]) < 260) m.waypointIndex++;
  if (m.waypointIndex < m.waypoints.length) path.push(m.waypoints[m.waypointIndex]);
  if (path.length > 0) {
    const speed = m.stats.moveSpeed * m.slowFactor(tick);
    const step = moveToward(m.pos, path[0], speed / TICK_RATE);
    if (match.grid.isWalkable(step)) {
      m.facing = angle(sub(step, m.pos));
      m.pos = step;
    } else {
      const p = match.pathfinder.findPath(m.pos, path[0]);
      if (p && p.length > 0) {
        const s2 = moveToward(m.pos, p[0], speed / TICK_RATE);
        if (match.grid.isWalkable(s2)) m.pos = s2;
      }
    }
  }
}

function pickMinionTarget(match: Match, m: Minion): CombatEntity | null {
  const candidates = match.enemiesInRadius(m.pos, MINION_AGGRO_RADIUS, m.team, { includeStructures: true });
  let best: CombatEntity | null = null;
  let bestScore = -Infinity;
  for (const e of candidates) {
    if (isMonster(e)) continue;
    if (isStructure(e) && !(e as Structure).vulnerable) continue;
    let score: number;
    if (isMinion(e)) score = 100;
    else if (isChampion(e)) score = e.recentDamagers.has(m.id) ? 110 : 60;
    else score = 30;
    score -= dist(m.pos, e.pos) / 200;
    if (score > bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Jungle monsters
// ---------------------------------------------------------------------------

function tickMonster(match: Match, mon: Monster) {
  if (!mon.alive) return;
  const tick = match.tick;
  mon.ccs = mon.ccs.filter((x) => x.endTick > tick);
  mon.buffs = mon.buffs.filter((b) => b.endTick === -1 || b.endTick > tick);
  mon.shields = mon.shields.filter((s) => s.endTick > tick && s.amount > 0.5);

  // Out-of-combat regeneration: 5% of max health per second after 8s untouched.
  if (tick - mon.lastDamagedTick > secToTicks(8) && mon.hp < mon.maxHp) {
    mon.hp = Math.min(mon.maxHp, mon.hp + (mon.maxHp * 0.05) / TICK_RATE);
  }

  if (mon.isActionBlocked(tick)) return;

  const leashRange = mon.isEpic ? 2200 : 1500;
  if (dist(mon.pos, mon.homePos) > leashRange) {
    mon.leashing = true;
  }
  if (mon.leashing) {
    mon.targetId = null;
    const step = moveToward(mon.pos, mon.homePos, (mon.stats.moveSpeed * 1.6) / TICK_RATE);
    mon.pos = match.grid.isWalkable(step) ? step : mon.homePos;
    if (dist(mon.pos, mon.homePos) < 80) {
      mon.leashing = false;
      mon.hp = mon.maxHp;
    }
    return;
  }

  tickAttack(match, mon, mon);
  if (mon.attack?.windingUp) return;

  let target = match.getEntity(mon.targetId);
  if (!target || !target.alive || dist(mon.pos, target.pos) > leashRange) {
    // Aggro whoever hit us most recently, else nearest champion in range.
    let newTarget: CombatEntity | null = null;
    for (const [id, exp] of mon.recentDamagers) {
      if (exp < tick) continue;
      const e = match.getEntity(id);
      if (e && e.alive && dist(e.pos, mon.pos) < leashRange) newTarget = e;
    }
    if (!newTarget) {
      newTarget = match.closestEnemy(mon.pos, 500, "order") ?? null;
      if (newTarget && isMonster(newTarget)) newTarget = null;
    }
    target = newTarget;
    mon.targetId = target?.id ?? null;
  }

  if (!target) return;

  const range = attackRangeBetween(mon, target);
  if (dist(mon.pos, target.pos) <= range) {
    if (!mon.attack) startAttack(match, mon, target, mon);
    return;
  }
  if (mon.isRooted(tick)) return;
  const step = moveToward(mon.pos, target.pos, (mon.stats.moveSpeed * mon.slowFactor(tick)) / TICK_RATE);
  if (match.grid.isWalkable(step)) {
    mon.facing = angle(sub(step, mon.pos));
    mon.pos = step;
  }
}

// ---------------------------------------------------------------------------
// Structures
// ---------------------------------------------------------------------------

function tickStructure(match: Match, s: Structure) {
  if (!s.alive || s.attackRange <= 0) return;
  tickAttack(match, s, s);
  if (s.attack?.windingUp) return;

  let target = match.getEntity(s.targetId);
  if (!target || !target.alive || dist(s.pos, target.pos) > s.attackRange + target.radius) {
    target = pickTowerTarget(match, s);
    if (target?.id !== s.targetId) s.consecutiveHits = 0;
    s.targetId = target?.id ?? null;
  }
  if (!target) {
    s.consecutiveHits = 0;
    return;
  }
  if (!s.attack) startAttack(match, s, target, s);
}

function pickTowerTarget(match: Match, s: Structure): CombatEntity | null {
  const inRange = match.enemiesInRadius(s.pos, s.attackRange, s.team);
  let champAttackingAlly: CombatEntity | null = null;
  let nearestMinion: CombatEntity | null = null;
  let nearestChamp: CombatEntity | null = null;
  let minD = Infinity;
  let minCD = Infinity;

  for (const e of inRange) {
    if (isMonster(e)) continue;
    if (!match.canTeamSee(s.team, e)) continue;
    if (isChampion(e)) {
      const d = dist(s.pos, e.pos);
      if (d < minCD) {
        minCD = d;
        nearestChamp = e;
      }
      // Did this champion recently auto-attack one of our champions in range?
      if (e.attack && !e.attack.windingUp) {
        const victim = match.getEntity(e.attack.targetId);
        if (victim && isChampion(victim) && victim.team === s.team && dist(s.pos, victim.pos) <= s.attackRange) {
          champAttackingAlly = e;
        }
      }
      if ((e as Champion).lastChampAttackTick !== undefined && match.tick - (e as Champion).lastChampAttackTick! < secToTicks(1.2)) {
        const vid = (e as Champion).lastChampAttackVictimId;
        const victim = match.getEntity(vid);
        if (victim && victim.team === s.team && dist(s.pos, victim.pos) <= s.attackRange + 200) champAttackingAlly = e;
      }
    } else if (isMinion(e)) {
      const d = dist(s.pos, e.pos);
      if (d < minD) {
        minD = d;
        nearestMinion = e;
      }
    }
  }
  return champAttackingAlly ?? nearestMinion ?? nearestChamp;
}

// ---------------------------------------------------------------------------
// Projectiles & zones
// ---------------------------------------------------------------------------

function tickProjectiles(match: Match) {
  const dt = 1 / TICK_RATE;
  const alive: Projectile[] = [];
  for (const p of match.projectiles) {
    let vel = p.velocity;
    if (p.homingTargetId) {
      const t = match.getEntity(p.homingTargetId);
      if (t && t.alive) {
        const speed = Math.hypot(vel.x, vel.y);
        vel = scale(normalize(sub(t.pos, p.pos)), speed);
        p.velocity = vel;
      }
    }
    const prev = { ...p.pos };
    p.pos = add(p.pos, scale(vel, dt));
    p.traveled += Math.hypot(vel.x * dt, vel.y * dt);

    // Swept collision test against candidate targets.
    let consumed = false;
    hash.query(p.pos, 500, scratch);
    for (const e of scratch) {
      if (consumed) break;
      if (!e.alive || !e.targetable || e.invulnerable) continue;
      if (p.hitIds.has(e.id)) continue;
      if (isMinion(e) && !p.hitsMinions) continue;
      if (isMonster(e) && !p.hitsMinions) continue;
      if (isStructure(e) && !p.hitsStructures) continue;
      const owner = match.getEntity(p.ownerId);
      if (owner && !match.isEnemy(owner, e)) continue;
      if (!owner && e.team === p.team) continue;
      if (distToSegment(e.pos, prev, p.pos) > p.radius + e.radius) continue;
      p.hitIds.add(e.id);
      p.hitCount++;
      p.onHit(e);
      if (p.maxHits > 0 && p.hitCount >= p.maxHits) consumed = true;
    }

    if (consumed) continue;
    if (p.traveled >= p.maxDistance) {
      p.onExpire?.(p.pos);
      continue;
    }
    if (p.homingTargetId) {
      const t = match.getEntity(p.homingTargetId);
      if (!t || !t.alive) {
        p.onExpire?.(p.pos);
        continue;
      }
    }
    alive.push(p);
  }
  match.projectiles = alive;
}

function tickZones(match: Match) {
  const alive = [];
  for (const z of match.zones) {
    z.onTick?.(z, match.tick);
    if (z.onTickInside || z.onEnter) {
      const targets = z.targetsAllies
        ? match.alliesInRadius(z.pos, z.radius, z.team, false)
        : match.enemiesInRadius(z.pos, z.radius, z.team);
      const nowInside = new Set<string>();
      for (const t of targets) {
        nowInside.add(t.id);
        if (!z.inside.has(t.id)) z.onEnter?.(t, match.tick);
        z.onTickInside?.(t, match.tick);
      }
      z.inside = nowInside;
    }
    if (match.tick >= z.endTick) {
      z.onExpire?.(z);
      continue;
    }
    alive.push(z);
  }
  match.zones = alive;
}

// ---------------------------------------------------------------------------
// Vision
// ---------------------------------------------------------------------------

function updateVision(match: Match) {
  const v = match.vision;
  v.beginUpdate();
  for (const c of match.champions) {
    if (!c.alive) continue;
    c.inBrush = v.brushAt(c.pos) !== 0;
    v.addSource({ pos: c.pos, radius: c.stats.attackRange > 500 ? CHAMPION_BASE_VISION_RADIUS + 100 : CHAMPION_BASE_VISION_RADIUS, team: c.team, useLineOfSight: true });
  }
  for (const w of match.wards) {
    if (!w.alive) continue;
    v.addSource({ pos: w.pos, radius: w.visionRadius, team: w.team, useLineOfSight: true, trueVision: w.isControlWard });
  }
  for (const s of match.structures) {
    if (!s.alive) continue;
    v.addSource({ pos: s.pos, radius: s.structureType === "nexus" ? 1800 : 1350, team: s.team, useLineOfSight: false, trueVision: s.attackRange > 0 });
  }
  for (const m of match.minions) {
    if (!m.alive) continue;
    v.addSource({ pos: m.pos, radius: 1000, team: m.team, useLineOfSight: false });
  }
  for (const z of match.zones) {
    if (z.grantsVision) v.addSource({ pos: z.pos, radius: z.radius + 200, team: z.team, useLineOfSight: false });
  }
}

// ---------------------------------------------------------------------------
// Main step
// ---------------------------------------------------------------------------

export function stepSimulation(match: Match) {
  match.tick++;

  for (const c of match.champions) tickChampion(match, c);
  for (const m of match.minions) tickMinion(match, m);
  for (const m of match.monsters) tickMonster(match, m);
  for (const s of match.structures) tickStructure(match, s);

  hash.clear();
  for (const c of match.champions) if (c.alive) hash.insert(c);
  for (const m of match.minions) if (m.alive) hash.insert(m);
  for (const m of match.monsters) if (m.alive) hash.insert(m);
  for (const s of match.structures) if (s.alive) hash.insert(s);
  for (const w of match.wards) if (w.alive) hash.insert(w);

  tickProjectiles(match);
  tickZones(match);
  resolveCollisions(match);

  if (match.tick % 3 === 0) updateVision(match);

  // Cull dead transient entities.
  match.minions = match.minions.filter((m) => {
    if (m.alive) return true;
    match.entities.delete(m.id);
    return false;
  });
  match.wards = match.wards.filter((w) => {
    if (w.alive && (w.expireTick === null || match.tick < w.expireTick)) return true;
    match.entities.delete(w.id);
    return false;
  });
}
