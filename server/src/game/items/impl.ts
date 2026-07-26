import { dist } from "@riftclash/shared";
import { CombatEntity } from "../entity";
import { AbilityHooks, Match, secToTicks } from "../match";
import { Champion, isChampion, isMonster } from "../units";
import { ITEM_BY_ID } from "./data";

/** Count of legendary/mythic items held, used by mythic passives. */
function legendaryCount(c: Champion): number {
  return c.items.filter((i) => i && (i.tier === "legendary" || i.tier === "mythic")).length;
}

function applyGrievous(match: Match, target: CombatEntity, sourceId: string) {
  match.addBuff(target, {
    id: "grievous_wounds",
    name: "Grievous Wounds",
    sourceId,
    stacks: 1,
    maxStacks: 1,
    statMods: {},
    durationSec: 3,
    data: { healingMult: 0.6 }
  });
}

export const ITEM_HOOKS: Record<string, AbilityHooks> = {
  // ------------------------------------------------------------- AD mythics
  bloodletter: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      const bonus = legendaryCount(c) * 5;
      const b = c.getBuff("bloodletter_mythic");
      if (!b || b.statMods.attackDamage !== bonus) {
        match.removeBuff(c, "bloodletter_mythic");
        match.addBuff(c, {
          id: "bloodletter_mythic",
          name: "Bloodthirst",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: { attackDamage: bonus },
          durationSec: -1,
          hidden: true
        });
      }
    },
    onAutoAttackHit(match, c, _target, dmg) {
      // Approximated: crits are already folded into dmg, heal a share of big hits.
      if (dmg > c.stats.attackDamage * 1.4) match.heal(c, dmg * 0.25, c.id, true);
    }
  },
  stormrender: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      const bonus = legendaryCount(c) * 0.04;
      match.removeBuff(c, "stormrender_mythic");
      match.addBuff(c, {
        id: "stormrender_mythic",
        name: "Stormrender",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: -1,
        data: { percentAttackSpeed: bonus },
        hidden: true
      });
    },
    onAutoAttackHit(match, c, target) {
      c.abilityState.stormrenderHits = (c.abilityState.stormrenderHits ?? 0) + 1;
      if (c.abilityState.stormrenderHits < 3) return;
      c.abilityState.stormrenderHits = 0;
      match.dealDamage(c, target, 50, "magic", { abilityId: "stormrender" });
      const arc = match.enemiesInRadius(target.pos, 450, c.team).find((e) => e.id !== target.id);
      if (arc) {
        match.dealDamage(c, arc, 50, "magic", { abilityId: "stormrender" });
        match.vfx({ kind: "lightning_chain", pos: target.pos, pos2: arc.pos, team: c.team, color: "#8fd0ff" });
      }
    }
  },
  reaper_scythe: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      const bonus = legendaryCount(c) * 3;
      match.removeBuff(c, "reaper_mythic");
      match.addBuff(c, {
        id: "reaper_mythic",
        name: "Reaper's Edge",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: { armorPen: bonus },
        durationSec: -1,
        hidden: true
      });
    },
    onAutoAttackHit(match, c, target) {
      if (target.hp / target.maxHp < 0.4) {
        match.dealDamage(c, target, c.stats.attackDamage * 0.12, "physical", { abilityId: "reaper_scythe", silent: true });
      }
    }
  },
  sunder_axe: {
    onAutoAttackHit(match, c, target) {
      const bonus = Math.min(target.maxHp * 0.04, isChampion(target) ? 400 : 60);
      match.dealDamage(c, target, bonus, "physical", { abilityId: "sunder_axe", silent: true });
    }
  },
  kraken_fang: {
    onAutoAttackHit(match, c, target) {
      c.abilityState.krakenHits = (c.abilityState.krakenHits ?? 0) + 1;
      if (c.abilityState.krakenHits < 3) return;
      c.abilityState.krakenHits = 0;
      match.dealDamage(c, target, 60, "true", { abilityId: "kraken_fang" });
    }
  },
  mortal_edge: {
    onAutoAttackHit(match, c, target) {
      applyGrievous(match, target, c.id);
    }
  },
  phantom_step: {
    onAutoAttackHit(match, c) {
      const b = c.getBuff("phantom_ghostwalk");
      const stacks = Math.min(3, (b?.stacks ?? 0) + 1);
      match.addBuff(c, {
        id: "phantom_ghostwalk",
        name: "Ghostwalk",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 3,
        statMods: {},
        durationSec: 2,
        data: { percentMoveSpeed: 0.08 }
      });
      const nb = c.getBuff("phantom_ghostwalk");
      if (nb) nb.stacks = stacks;
    }
  },

  // ------------------------------------------------------------- AP items
  archmage_crown: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      const bonus = legendaryCount(c) * 0.05;
      match.removeBuff(c, "archmage_mythic");
      match.addBuff(c, {
        id: "archmage_mythic",
        name: "Archmage",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: -1,
        data: { percentAbilityPower: bonus },
        hidden: true
      });
    },
    onDeath(match, c) {
      match.removeBuff(c, "archmage_overcharge");
    }
  },
  liandry_torment: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      const bonus = legendaryCount(c) * 5;
      match.removeBuff(c, "torment_mythic");
      match.addBuff(c, {
        id: "torment_mythic",
        name: "Torment",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: { magicPen: bonus },
        durationSec: -1,
        hidden: true
      });
    }
  },
  rabadon: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      if (c.getBuff("deathcap_opus")) return;
      match.addBuff(c, {
        id: "deathcap_opus",
        name: "Magical Opus",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: -1,
        data: { percentAbilityPower: 0.35 },
        hidden: true
      });
    }
  },
  sorcerer_echo: {
    onTick(_match, _c) {
      // Echo damage is applied by the ability pipeline via onAbilityHit below.
    }
  },

  // ------------------------------------------------------------- tank items
  titan_plate: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      const bonus = legendaryCount(c) * 50;
      match.removeBuff(c, "titan_mythic");
      match.addBuff(c, {
        id: "titan_mythic",
        name: "Immovable",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: { hp: bonus },
        durationSec: -1,
        data: { damageTakenMult: 0.92 },
        hidden: true
      });
    }
  },
  spirit_visage: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      if (c.getBuff("visage_vitality")) return;
      match.addBuff(c, {
        id: "visage_vitality",
        name: "Vitality",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: -1,
        data: { healingMult: 1.25 },
        hidden: true
      });
    }
  },
  thornmail: {
    onDamaged(match, c, source) {
      if (!source || !source.alive) return;
      if (match.tick % 3 !== 0) return;
      const reflect = 20 + c.stats.armor * 0.1;
      match.dealDamage(c, source, reflect, "magic", { abilityId: "thornmail", silent: true });
      applyGrievous(match, source, c.id);
    }
  },
  knights_vow: {
    onTick(match, c) {
      if (match.tick % 15 !== 0) return;
      const ally = match
        .alliesInRadius(c.pos, 1000, c.team)
        .filter((a) => a.id !== c.id && a.alive)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (!ally) {
        match.removeBuff(c, "knights_vow_link");
        return;
      }
      match.addBuff(ally, {
        id: "knights_vow_protected",
        name: "Oathbound",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: 1,
        data: { damageTakenMult: 0.88 }
      });
    }
  },

  // ------------------------------------------------------------- jungle
  hunters_machete: {
    onTick(match, c) {
      if (match.tick % 30 !== 0) return;
      if (c.getBuff("machete_wildhunt")) return;
      match.addBuff(c, {
        id: "machete_wildhunt",
        name: "Wildhunt",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: -1,
        data: { damageToMonstersMult: 1.4 },
        hidden: true
      });
    },
    onAutoAttackHit(match, c, target, dmg) {
      if (isMonster(target)) match.heal(c, dmg * 0.22, c.id, true);
    }
  },
  support_relic: {
    onTick(match, c) {
      if (match.tick % secToTicks(10) !== 0) return;
      match.giveGold(c, 12);
      for (const a of match.alliesInRadius(c.pos, 900, c.team)) {
        if (a.id === c.id) continue;
        match.heal(a, 15, c.id, true);
      }
    }
  }
};

/** Called after an ability deals damage, for on-ability item effects. */
export function applyOnAbilityHitItems(match: Match, c: Champion, target: CombatEntity, damage: number) {
  if (c.hasItem("liandry_torment")) {
    match.addBuff(target, {
      id: "torment_burn",
      name: "Suffering",
      sourceId: c.id,
      stacks: 1,
      maxStacks: 1,
      statMods: {},
      durationSec: 3,
      onTick: (holder, tick) => {
        if (tick % 30 !== 0) return;
        match.dealDamage(c, holder, holder.maxHp * 0.02, "magic", { isDot: true, silent: true, abilityId: "liandry_torment" });
      }
    });
  }
  if (c.hasItem("sorcerer_echo")) {
    for (const e of match.enemiesInRadius(target.pos, 250, c.team)) {
      if (e.id === target.id) continue;
      match.dealDamage(c, e, 40, "magic", { abilityId: "sorcerer_echo", silent: true });
    }
  }
  if (c.hasItem("archmage_crown")) {
    const b = c.getBuff("archmage_overcharge");
    const stacks = Math.min(10, (b?.stacks ?? 0) + 1);
    match.addBuff(c, {
      id: "archmage_overcharge",
      name: "Overcharge",
      sourceId: c.id,
      stacks: 1,
      maxStacks: 10,
      statMods: { abilityPower: 3 },
      durationSec: -1
    });
    const nb = c.getBuff("archmage_overcharge");
    if (nb && nb.stacks !== stacks) {
      nb.stacks = stacks;
      c.recomputeStats();
    }
  }
  void damage;
}

export function registerItemHooks(match: Match) {
  for (const [id, hooks] of Object.entries(ITEM_HOOKS)) match.itemHooks.set(id, hooks);
  void ITEM_BY_ID;
  void dist;
}
