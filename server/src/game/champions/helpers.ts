import { Vec2, add, angle, dist, fromAngle, normalize, scale, sub } from "@riftclash/shared";
import { CombatEntity } from "../entity";
import { AbilityHooks, AbilityImpl, Match } from "../match";
import { Champion, isChampion } from "../units";

export interface ChampionModule {
  championId: string;
  abilities: Record<string, AbilityImpl>;
  hooks?: AbilityHooks;
}

/** Pick the rank-indexed value from a per-rank table. */
export const r = (arr: number[], rank: number): number => arr[Math.max(0, Math.min(arr.length - 1, rank - 1))];

/** Direction from a champion toward a target position (falls back to facing). */
export function dirTo(c: Champion, target: Vec2 | null): Vec2 {
  if (!target) return fromAngle(c.facing);
  const d = sub(target, c.pos);
  if (Math.hypot(d.x, d.y) < 1) return fromAngle(c.facing);
  return normalize(d);
}

/** Point at `range` from the champion in the direction of `target`. */
export function pointAt(c: Champion, target: Vec2 | null, range: number): Vec2 {
  return add(c.pos, scale(dirTo(c, target), range));
}

export function faceToward(c: Champion, target: Vec2 | null) {
  if (target) c.facing = angle(sub(target, c.pos));
}

/** Cone hit test: within radius and within `halfAngleDeg` of the facing direction. */
export function inCone(origin: Vec2, facing: number, halfAngleDeg: number, range: number, target: CombatEntity): boolean {
  const d = dist(origin, target.pos);
  if (d > range + target.radius) return false;
  if (d < 1) return true;
  const a = angle(sub(target.pos, origin));
  let diff = Math.abs(a - facing);
  while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
  return diff <= (halfAngleDeg * Math.PI) / 180;
}

export function enemiesInCone(
  match: Match,
  c: Champion,
  target: Vec2 | null,
  range: number,
  halfAngleDeg: number
): CombatEntity[] {
  const facing = target ? angle(sub(target, c.pos)) : c.facing;
  return match.enemiesInRadius(c.pos, range, c.team).filter((e) => inCone(c.pos, facing, halfAngleDeg, range, e));
}

/** Standard single-target ability damage helper. */
export function abilityDamage(
  match: Match,
  caster: Champion,
  target: CombatEntity,
  amount: number,
  type: "physical" | "magic" | "true",
  abilityId: string
): number {
  return match.dealDamage(caster, target, amount, type, { isAbility: true, abilityId });
}

/** Marks an on-hit "next attack is empowered" buff. */
export function empowerNextAttack(c: Champion, key: string, ticks: number, currentTick: number) {
  c.abilityState[key] = currentTick + ticks;
}

export function isEmpowered(c: Champion, key: string, currentTick: number): boolean {
  return (c.abilityState[key] ?? 0) > currentTick;
}

export function clearEmpower(c: Champion, key: string) {
  c.abilityState[key] = 0;
}

/** Champions only (used by targeted abilities that require a champion target). */
export function requireEnemyChampion(match: Match, c: Champion, target: CombatEntity | null, range: number): Champion | null {
  if (!target || !isChampion(target)) return null;
  if (!match.isEnemy(c, target)) return null;
  if (dist(c.pos, target.pos) > range + target.radius) return null;
  if (!target.alive || target.invulnerable) return null;
  return target;
}

/** Resolves an allied target, falling back to self-cast when the target is invalid. */
export function requireAlly(match: Match, c: Champion, target: CombatEntity | null, range: number): Champion {
  if (!target || !isChampion(target)) return c;
  if (target.team !== c.team) return c;
  if (dist(c.pos, target.pos) > range + target.radius) return c;
  return target;
}
