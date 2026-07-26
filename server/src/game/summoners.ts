import { Vec2, dist } from "@riftclash/shared";
import { CombatEntity } from "./entity";
import { Match, secToTicks } from "./match";
import { Champion, isChampion, isMonster } from "./units";

export interface SummonerSpell {
  id: string;
  name: string;
  description: string;
  cooldown: number;
  range: number;
  targetType: "position" | "unit" | "self" | "monster";
  execute: (match: Match, champ: Champion, targetPos: Vec2 | null, target: CombatEntity | null) => boolean;
}

export const SUMMONER_SPELLS: Record<string, SummonerSpell> = {
  flash: {
    id: "flash",
    name: "Flash",
    description: "Blink a short distance toward your cursor.",
    cooldown: 300,
    range: 425,
    targetType: "position",
    execute: (match, c, targetPos) => {
      if (!targetPos) return false;
      const dest = match.clampRange(c.pos, targetPos, 425);
      match.blink(c, dest);
      match.vfx({ kind: "flash", pos: dest, entityId: c.id, team: c.team });
      return true;
    }
  },
  ignite: {
    id: "ignite",
    name: "Ignite",
    description: "Burn an enemy champion for true damage over 5s and apply Grievous Wounds.",
    cooldown: 180,
    range: 600,
    targetType: "unit",
    execute: (match, c, _pos, target) => {
      if (!target || !isChampion(target) || !match.isEnemy(c, target)) return false;
      if (dist(c.pos, target.pos) > 600 + target.radius) return false;
      const total = 70 + 20 * c.level;
      match.addBuff(target, {
        id: "ignite",
        name: "Ignite",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: 5,
        data: { healingMult: 0.6 },
        onTick: (holder, tick) => {
          if (tick % 6 !== 0) return;
          match.dealDamage(c, holder, total / 25, "true", { isDot: true, silent: true });
        }
      });
      match.vfx({ kind: "ignite", pos: target.pos, entityId: target.id, team: c.team, durationMs: 5000 });
      return true;
    }
  },
  smite: {
    id: "smite",
    name: "Smite",
    description: "Deal true damage to a monster or enemy minion.",
    cooldown: 15,
    range: 500,
    targetType: "monster",
    execute: (match, c, _pos, target) => {
      if (!target) return false;
      if (dist(c.pos, target.pos) > 500 + target.radius) return false;
      const isValid = isMonster(target) || target.kind === "minion";
      if (!isValid) return false;
      const damage = 600 + c.level * 60;
      match.dealDamage(c, target, damage, "true", { abilityId: "smite" });
      match.vfx({ kind: "smite", pos: target.pos, entityId: target.id, team: c.team });
      return true;
    }
  },
  heal: {
    id: "heal",
    name: "Heal",
    description: "Restore health to you and a nearby ally and grant both 30% move speed.",
    cooldown: 240,
    range: 850,
    targetType: "self",
    execute: (match, c) => {
      const amount = 90 + 20 * c.level;
      const allies = match.alliesInRadius(c.pos, 850, c.team).filter((a) => a.alive);
      const targets = [c, ...allies.filter((a) => a.id !== c.id).slice(0, 1)];
      for (const t of targets) {
        match.heal(t, amount, c.id);
        match.addBuff(t, {
          id: "summoner_heal_speed",
          name: "Heal",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 1,
          data: { percentMoveSpeed: 0.3 }
        });
      }
      match.vfx({ kind: "summoner_heal", pos: c.pos, entityId: c.id, team: c.team, radius: 850 });
      return true;
    }
  },
  barrier: {
    id: "barrier",
    name: "Barrier",
    description: "Shield yourself for 2 seconds.",
    cooldown: 180,
    range: 0,
    targetType: "self",
    execute: (match, c) => {
      match.addShield(c, 105 + 20 * c.level, 2, c.id);
      match.vfx({ kind: "barrier", pos: c.pos, entityId: c.id, team: c.team, durationMs: 2000 });
      return true;
    }
  },
  exhaust: {
    id: "exhaust",
    name: "Exhaust",
    description: "Slow an enemy champion by 30% and reduce their damage by 35% for 3s.",
    cooldown: 210,
    range: 650,
    targetType: "unit",
    execute: (match, c, _pos, target) => {
      if (!target || !isChampion(target) || !match.isEnemy(c, target)) return false;
      if (dist(c.pos, target.pos) > 650 + target.radius) return false;
      match.applyCC(target, "slow", 3, c.id, 0.3);
      match.addBuff(target, {
        id: "exhaust",
        name: "Exhausted",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: 3,
        data: { damageDealtMult: 0.65 }
      });
      match.vfx({ kind: "exhaust", pos: target.pos, entityId: target.id, team: c.team, durationMs: 3000 });
      return true;
    }
  },
  ghost: {
    id: "ghost",
    name: "Ghost",
    description: "Gain 35% move speed and ignore unit collision for 10s.",
    cooldown: 210,
    range: 0,
    targetType: "self",
    execute: (match, c) => {
      match.addBuff(c, {
        id: "ghost",
        name: "Ghost",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: 10,
        data: { percentMoveSpeed: 0.35, ghosted: 1 }
      });
      match.vfx({ kind: "ghost", pos: c.pos, entityId: c.id, team: c.team, durationMs: 10000 });
      return true;
    }
  },
  cleanse: {
    id: "cleanse",
    name: "Cleanse",
    description: "Remove all crowd control and gain 65% tenacity for 3s.",
    cooldown: 210,
    range: 0,
    targetType: "self",
    execute: (match, c) => {
      c.ccs = c.ccs.filter((cc) => cc.type === "suppress" || cc.type === "knockup" || cc.type === "airborne");
      match.addBuff(c, {
        id: "cleanse",
        name: "Cleanse",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: { tenacity: 0.65 },
        durationSec: 3
      });
      match.vfx({ kind: "cleanse", pos: c.pos, entityId: c.id, team: c.team });
      return true;
    }
  },
  teleport: {
    id: "teleport",
    name: "Teleport",
    description: "After channelling 4s, teleport to an allied structure or ward.",
    cooldown: 300,
    range: 20000,
    targetType: "position",
    execute: (match, c, targetPos) => {
      if (!targetPos) return false;
      // Must target near an allied structure or ward.
      const anchors: Vec2[] = [
        ...match.structures.filter((s) => s.team === c.team && s.alive).map((s) => s.pos),
        ...match.wards.filter((w) => w.team === c.team && w.alive).map((w) => w.pos)
      ];
      const anchor = anchors.find((a) => dist(a, targetPos) < 500);
      if (!anchor) return false;
      c.cast = {
        slot: "summoner1",
        endTick: match.tick + secToTicks(4),
        isChannel: true,
        resolve: () => {
          match.blink(c, match.grid.nearestWalkable(anchor));
          match.vfx({ kind: "teleport_arrive", pos: c.pos, entityId: c.id, team: c.team });
        }
      };
      match.vfx({ kind: "teleport_channel", pos: c.pos, entityId: c.id, team: c.team, durationMs: 4000 });
      return true;
    }
  }
};

export const SUMMONER_IDS = Object.keys(SUMMONER_SPELLS);

export function defaultSummonersFor(role: string): [string, string] {
  switch (role) {
    case "jungle":
      return ["flash", "smite"];
    case "adc":
      return ["flash", "heal"];
    case "support":
      return ["flash", "exhaust"];
    case "top":
      return ["flash", "teleport"];
    default:
      return ["flash", "ignite"];
  }
}
