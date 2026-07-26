import {
  CONTROL_WARD_DURATION,
  ClientMessage,
  ItemDefinition,
  MAX_LEVEL,
  RECALL_CHANNEL,
  Vec2,
  WARD_DURATION,
  dist
} from "@riftclash/shared";
import { CombatEntity } from "./entity";
import { getItem, upgradeCost, ITEM_BY_ID } from "./items/data";
import { Match, secToTicks } from "./match";
import { SUMMONER_SPELLS } from "./summoners";
import { ABILITY_KEYS, AbilityKey, Champion, Ward, isChampion } from "./units";

export interface CommandResult {
  ok: boolean;
  error?: string;
}

const OK: CommandResult = { ok: true };
const fail = (error: string): CommandResult => ({ ok: false, error });

export function issueMove(match: Match, c: Champion, target: Vec2, attackMove: boolean): CommandResult {
  if (!c.alive || c.isRooted(match.tick) || c.cast?.isChannel) return fail("cannot move");
  const dest = match.grid.nearestWalkable(match.clampToMap(target));
  const path = match.pathfinder.findPath(c.pos, dest);
  if (!path) return fail("unreachable");
  c.move.path = path;
  c.move.destination = dest;
  c.move.attackMove = attackMove;
  c.autoAttackTargetId = null;
  if (!attackMove) c.attack = null;
  c.isRecalling = false;
  c.recallEndTick = null;
  return OK;
}

export function issueStop(_match: Match, c: Champion): CommandResult {
  c.move.path = [];
  c.move.destination = null;
  c.move.attackMove = false;
  c.autoAttackTargetId = null;
  c.attack = null;
  c.isRecalling = false;
  c.recallEndTick = null;
  return OK;
}

export function issueAttack(match: Match, c: Champion, targetId: string): CommandResult {
  const target = match.getEntity(targetId);
  if (!target || !target.alive) return fail("invalid target");
  if (!match.isEnemy(c, target)) return fail("not an enemy");
  c.autoAttackTargetId = targetId;
  c.move.attackMove = false;
  c.isRecalling = false;
  c.recallEndTick = null;
  return OK;
}

export function levelUpAbility(match: Match, c: Champion, slot: AbilityKey): CommandResult {
  if (c.abilityPoints <= 0) return fail("no ability points");
  const def = c.def.abilities[slot];
  const cur = c.abilityRanks[slot];
  if (cur >= def.maxRank) return fail("max rank");
  // Ultimate unlocks at 6/11/16.
  if (slot === "R") {
    const required = [6, 11, 16][cur];
    if (c.level < required) return fail(`requires level ${required}`);
  } else if (cur >= Math.ceil(c.level / 2) + (c.level >= 1 ? 0 : 0) && cur >= levelCapFor(c.level)) {
    return fail("ability rank capped by level");
  }
  c.abilityRanks[slot] = cur + 1;
  c.abilityPoints--;
  void match;
  return OK;
}

/** Basic abilities can reach rank N at level 2N-1 (1/3/5/7/9). */
function levelCapFor(level: number): number {
  return Math.min(5, Math.ceil(level / 2));
}

export function castAbility(
  match: Match,
  c: Champion,
  slot: AbilityKey,
  targetPos?: Vec2,
  targetEntityId?: string
): CommandResult {
  if (!c.alive) return fail("dead");
  if (c.isSilenced(match.tick)) return fail("silenced");
  if (c.cast) return fail("already casting");
  const rank = c.abilityRanks[slot];
  if (rank <= 0) return fail("ability not learned");
  if (match.tick < c.cooldowns[slot]) return fail("on cooldown");

  const def = c.def.abilities[slot];
  const cost = def.cost[Math.min(def.cost.length - 1, rank - 1)] ?? 0;
  if (c.def.resource === "mana" || c.def.resource === "energy") {
    if (c.mp < cost) return fail("not enough resource");
  }

  const impl = match.abilityImpls.get(def.id);
  if (!impl) return fail("ability not implemented");

  const target = targetEntityId ? match.getEntity(targetEntityId) : null;
  const pos = targetPos ? match.clampToMap(targetPos) : null;

  if (impl.canCast && !impl.canCast(match, c, rank, pos, target)) return fail("invalid target");

  // Pay costs & start cooldown up front.
  if (c.def.resource === "mana" || c.def.resource === "energy") c.mp -= cost;
  const cdSec = impl.cooldownOverride
    ? impl.cooldownOverride(match, c, rank)
    : def.cooldown[Math.min(def.cooldown.length - 1, rank - 1)];
  c.cooldowns[slot] = match.tick + secToTicks(cdSec * (1 - c.stats.cdr));

  c.isRecalling = false;
  c.recallEndTick = null;

  const castTime = impl.castTime ? impl.castTime(match, c, rank) : (def.castTime ?? 0);
  const run = () => impl.execute(match, c, rank, pos, target);

  if (castTime > 0) {
    c.move.path = [];
    c.attack = null;
    if (pos) c.facing = Math.atan2(pos.y - c.pos.y, pos.x - c.pos.x);
    c.cast = { slot, endTick: match.tick + secToTicks(castTime), isChannel: false, resolve: run, targetPos: pos ?? undefined, targetId: targetEntityId };
  } else {
    if (pos) c.facing = Math.atan2(pos.y - c.pos.y, pos.x - c.pos.x);
    run();
  }
  match.vfx({ kind: `cast_${def.id}`, pos: c.pos, pos2: pos ?? undefined, entityId: c.id, team: c.team });
  return OK;
}

export function castSummoner(
  match: Match,
  c: Champion,
  slotIndex: 1 | 2,
  targetPos?: Vec2,
  targetEntityId?: string
): CommandResult {
  if (!c.alive) return fail("dead");
  const key = slotIndex === 1 ? "summoner1" : "summoner2";
  if (match.tick < c.cooldowns[key]) return fail("on cooldown");
  const spellId = c.summoners[slotIndex - 1];
  const spell = SUMMONER_SPELLS[spellId];
  if (!spell) return fail("unknown summoner spell");
  if (spellId !== "cleanse" && c.isActionBlocked(match.tick)) return fail("cannot act");

  const target = targetEntityId ? match.getEntity(targetEntityId) : null;
  const pos = targetPos ? match.clampToMap(targetPos) : null;
  const ok = spell.execute(match, c, pos, target);
  if (!ok) return fail("invalid target");
  c.cooldowns[key] = match.tick + secToTicks(spell.cooldown * (1 - c.stats.cdr * 0.5));
  return OK;
}

// ---------------------------------------------------------------------------
// Shop
// ---------------------------------------------------------------------------

export function canShop(match: Match, c: Champion): boolean {
  return c.alive && dist(c.pos, match.shopPos(c.team)) < 1100;
}

export function buyItem(match: Match, c: Champion, itemId: string): CommandResult {
  if (!canShop(match, c)) return fail("must be at the shop");
  const item = getItem(itemId);
  if (!item) return fail("unknown item");

  if (item.tier === "trinket") {
    if (c.gold < item.cost) return fail("not enough gold");
    c.gold -= item.cost;
    c.trinket = item;
    c.recomputeStats();
    return OK;
  }

  // Consume owned components toward the build path.
  const owned = c.items.filter((i): i is ItemDefinition => i !== null).map((i) => i.id);
  const price = upgradeCost(item, owned);
  if (c.gold < price) return fail("not enough gold");

  const consumed: number[] = [];
  const needed = [...item.buildsFrom];
  for (let i = 0; i < c.items.length; i++) {
    const held = c.items[i];
    if (!held) continue;
    const idx = needed.indexOf(held.id);
    if (idx >= 0) {
      needed.splice(idx, 1);
      consumed.push(i);
    }
  }
  const freeSlots = c.items.filter((i) => i === null).length + consumed.length;
  if (freeSlots <= 0) return fail("inventory full");

  for (const i of consumed) c.items[i] = null;
  const slot = c.items.findIndex((i) => i === null);
  c.items[slot] = item;
  c.gold -= price;
  c.recomputeStats();
  return OK;
}

export function sellItem(match: Match, c: Champion, slotIndex: number): CommandResult {
  if (!canShop(match, c)) return fail("must be at the shop");
  const item = c.items[slotIndex];
  if (!item) return fail("empty slot");
  c.items[slotIndex] = null;
  c.gold += item.sellValue;
  c.recomputeStats();
  return OK;
}

export function swapItems(_match: Match, c: Champion, a: number, b: number): CommandResult {
  if (a < 0 || b < 0 || a >= c.items.length || b >= c.items.length) return fail("bad slot");
  const tmp = c.items[a];
  c.items[a] = c.items[b];
  c.items[b] = tmp;
  return OK;
}

// ---------------------------------------------------------------------------
// Recall / wards / consumables
// ---------------------------------------------------------------------------

export function startRecall(match: Match, c: Champion): CommandResult {
  if (!c.alive) return fail("dead");
  if (c.isActionBlocked(match.tick)) return fail("cannot act");
  if (match.enemiesInRadius(c.pos, 900, c.team, { champsOnly: true }).length > 0) {
    // Recalling next to enemies is allowed but will be interrupted on damage.
  }
  c.isRecalling = true;
  c.recallEndTick = match.tick + secToTicks(RECALL_CHANNEL);
  c.move.path = [];
  c.attack = null;
  match.vfx({ kind: "recall_start", pos: c.pos, entityId: c.id, team: c.team, durationMs: RECALL_CHANNEL * 1000 });
  return OK;
}

export function cancelRecall(_match: Match, c: Champion): CommandResult {
  c.isRecalling = false;
  c.recallEndTick = null;
  return OK;
}

export function useTrinket(match: Match, c: Champion, targetPos?: Vec2): CommandResult {
  if (!c.alive || !c.trinket) return fail("no trinket");
  const key = `trinket_${c.trinket.id}`;
  if (match.tick < (c.itemCooldowns[key] ?? 0)) return fail("on cooldown");
  const pos = targetPos ? match.clampRange(c.pos, match.clampToMap(targetPos), 600) : c.pos;

  if (c.trinket.id === "warding_trinket") {
    placeWard(match, c, pos, false);
    c.itemCooldowns[key] = match.tick + secToTicks(90);
    return OK;
  }
  if (c.trinket.id === "oracle_lens") {
    // Reveal and disable enemy wards nearby.
    for (const w of match.wards) {
      if (w.team === c.team) continue;
      if (dist(w.pos, pos) > 700) continue;
      match.killEntity(w, c);
    }
    match.vfx({ kind: "sweep", pos, radius: 700, entityId: c.id, team: c.team, durationMs: 6000 });
    c.itemCooldowns[key] = match.tick + secToTicks(90);
    return OK;
  }
  return fail("unknown trinket");
}

export function placeWard(match: Match, c: Champion, pos: Vec2, control: boolean): Ward {
  const wardPos = match.grid.nearestWalkable(pos);
  // Enforce ward limits per player.
  const owned = match.wards.filter((w) => w.ownerId === c.id && w.isControlWard === control);
  const limit = control ? 1 : 3;
  while (owned.length >= limit) {
    const oldest = owned.shift();
    if (oldest) match.killEntity(oldest, null);
  }
  const ward = new Ward(
    match.genId("wd"),
    c.team,
    wardPos,
    c.id,
    control,
    control ? 900 : 1100,
    control ? null : match.tick + secToTicks(WARD_DURATION)
  );
  match.wards.push(ward);
  match.register(ward);
  c.wardsPlaced++;
  c.visionScore += 1;
  match.vfx({ kind: control ? "control_ward_place" : "ward_place", pos: wardPos, entityId: ward.id, team: c.team });
  void CONTROL_WARD_DURATION;
  return ward;
}

export function useItemActive(match: Match, c: Champion, itemId: string, targetPos?: Vec2, targetEntityId?: string): CommandResult {
  const item = c.items.find((i) => i?.id === itemId) ?? null;
  if (!item) return fail("item not owned");

  // Consumables
  if (item.id === "health_potion") {
    const slot = c.items.findIndex((i) => i?.id === itemId);
    c.items[slot] = null;
    match.addBuff(c, {
      id: "health_potion",
      name: "Health Potion",
      sourceId: c.id,
      stacks: 1,
      maxStacks: 1,
      statMods: {},
      durationSec: 12,
      onTick: (holder, tick) => {
        if (tick % 6 !== 0) return;
        match.heal(holder, 4, c.id, true);
      }
    });
    c.recomputeStats();
    return OK;
  }
  if (item.id === "control_ward") {
    const slot = c.items.findIndex((i) => i?.id === itemId);
    c.items[slot] = null;
    placeWard(match, c, targetPos ? match.clampRange(c.pos, targetPos, 600) : c.pos, true);
    c.recomputeStats();
    return OK;
  }

  if (!item.active) return fail("item has no active");
  const key = `item_${item.id}`;
  if (match.tick < (c.itemCooldowns[key] ?? 0)) return fail("on cooldown");

  const target = targetEntityId ? match.getEntity(targetEntityId) : null;
  const applied = runItemActive(match, c, item, targetPos ?? c.pos, target);
  if (!applied) return fail("invalid target");
  c.itemCooldowns[key] = match.tick + secToTicks(item.active.cooldown * (1 - c.stats.cdr * 0.5));
  return OK;
}

function runItemActive(match: Match, c: Champion, item: ItemDefinition, pos: Vec2, target: CombatEntity | null): boolean {
  switch (item.id) {
    case "hourglass": {
      c.invulnerable = true;
      c.targetable = false;
      c.move.path = [];
      c.attack = null;
      match.applyCC(c, "stun", 2.5, c.id);
      match.spawnZone({
        visualId: "stasis",
        owner: c,
        pos: c.pos,
        radius: 10,
        durationSec: 2.5,
        onExpire: () => {
          c.invulnerable = false;
          c.targetable = true;
        }
      });
      match.vfx({ kind: "stasis", pos: c.pos, entityId: c.id, team: c.team, durationMs: 2500 });
      return true;
    }
    case "steel_bastion": {
      for (const a of match.alliesInRadius(c.pos, 1000, c.team)) match.addShield(a, 180, 3, c.id);
      match.vfx({ kind: "bastion_aura", pos: c.pos, radius: 1000, entityId: c.id, team: c.team });
      return true;
    }
    case "mikael_chalice": {
      if (!target || !isChampion(target) || target.team !== c.team) return false;
      target.ccs = target.ccs.filter((cc) => cc.type === "suppress" || cc.type === "airborne");
      match.heal(target, 150, c.id);
      match.vfx({ kind: "absolve", pos: target.pos, entityId: target.id, team: c.team });
      return true;
    }
    case "redemption_orb": {
      const center = match.clampRange(c.pos, pos, 5500);
      match.spawnZone({
        visualId: "redemption",
        owner: c,
        pos: center,
        radius: 500,
        durationSec: 2.5,
        onExpire: () => {
          for (const a of match.alliesInRadius(center, 500, c.team, false)) match.heal(a, 200, c.id);
          for (const e of match.enemiesInRadius(center, 500, c.team, { champsOnly: true })) {
            match.dealDamage(c, e, e.maxHp * 0.1, "true", { abilityId: "redemption_orb" });
          }
          match.vfx({ kind: "redemption_burst", pos: center, radius: 500, team: c.team });
        }
      });
      return true;
    }
    default:
      return false;
  }
}

export function applyClientCommand(match: Match, c: Champion, msg: ClientMessage): CommandResult {
  switch (msg.type) {
    case "move_command":
      return issueMove(match, c, msg.target, msg.attackMove);
    case "stop_command":
      return issueStop(match, c);
    case "attack_target":
      return issueAttack(match, c, msg.targetEntityId);
    case "cast_ability":
      return castAbility(match, c, msg.slot, msg.targetPos, msg.targetEntityId);
    case "level_up_ability":
      return levelUpAbility(match, c, msg.slot);
    case "cast_summoner":
      return castSummoner(match, c, msg.slot, msg.targetPos, msg.targetEntityId);
    case "buy_item":
      return buyItem(match, c, msg.itemId);
    case "sell_item":
      return sellItem(match, c, msg.slotIndex);
    case "swap_items":
      return swapItems(match, c, msg.a, msg.b);
    case "recall":
      return startRecall(match, c);
    case "cancel_recall":
      return cancelRecall(match, c);
    case "use_trinket":
      return useTrinket(match, c);
    default:
      return fail("unhandled command");
  }
}

export { ABILITY_KEYS, MAX_LEVEL, ITEM_BY_ID };
