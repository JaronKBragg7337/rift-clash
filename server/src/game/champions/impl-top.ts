import { add, dist, normalize, scale, sub, Vec2 } from "@riftclash/shared";
import { CombatEntity } from "../entity";
import { Match, secToTicks } from "../match";
import { Champion, isChampion } from "../units";
import { ChampionModule, abilityDamage, dirTo, empowerNextAttack, enemiesInCone, faceToward, isEmpowered, clearEmpower, pointAt, r } from "./helpers";

// ===========================================================================
// IRONCLAD — juggernaut tank, ramps damage from max HP, taunt ultimate
// ===========================================================================

const ironclad: ChampionModule = {
  championId: "ironclad",
  hooks: {
    onTick(match, c) {
      // Passive: refresh the empowered-attack marker every 4s.
      if (!isEmpowered(c, "unyielding", match.tick) && (c.abilityState.unyieldingReady ?? 0) <= match.tick) {
        empowerNextAttack(c, "unyielding", secToTicks(999), match.tick);
      }
    },
    onAutoAttackHit(match, c, target) {
      if (!isEmpowered(c, "unyielding", match.tick)) return;
      clearEmpower(c, "unyielding");
      c.abilityState.unyieldingReady = match.tick + secToTicks(4);
      const dmg = c.maxHp * 0.06;
      const dealt = match.dealDamage(c, target, dmg, "magic", { isAbility: false, abilityId: "ironclad_passive" });
      match.heal(c, dealt * 0.5, c.id);
      match.vfx({ kind: "ironclad_passive", pos: target.pos, entityId: target.id, team: c.team });
    }
  },
  abilities: {
    ironclad_q: {
      execute(match, c, rank, targetPos) {
        faceToward(c, targetPos);
        const dmg = r([70, 110, 150, 190, 230], rank) + c.stats.attackDamage * 0.8;
        const hits = enemiesInCone(match, c, targetPos, 550, 45);
        for (const e of hits) {
          abilityDamage(match, c, e, dmg, "physical", "ironclad_q");
          match.addBuff(e, {
            id: "ironclad_sunder",
            name: "Sundered",
            sourceId: c.id,
            stacks: 1,
            maxStacks: 1,
            statMods: {},
            durationSec: 4,
            data: { armorReduction: e.stats.armor * 0.15 }
          });
        }
        match.vfx({ kind: "cone_slam", pos: c.pos, pos2: pointAt(c, targetPos, 550), radius: 550, team: c.team, color: "#e0b24a" });
      }
    },
    ironclad_w: {
      execute(match, c, rank) {
        const shield = r([60, 100, 140, 180, 220], rank) + c.bonusHp * 0.1;
        match.addShield(c, shield, 3, c.id);
        match.addBuff(c, {
          id: "ironclad_aegis",
          name: "Aegis Stance",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: { tenacity: 0.4 },
          durationSec: 3,
          data: { damageTakenMult: 0.85 }
        });
        match.vfx({ kind: "shield_self", pos: c.pos, entityId: c.id, team: c.team, durationMs: 3000 });
      }
    },
    ironclad_e: {
      execute(match, c, rank, targetPos) {
        const dest = pointAt(c, targetPos, 620);
        const dmg = r([60, 100, 140, 180, 220], rank) + c.stats.attackDamage * 0.6;
        const hitIds = new Set<string>();
        match.dashTo(c, dest, 1500, {
          stopOnWall: true,
          onArrive: () => {
            for (const e of match.enemiesInRadius(c.pos, 180, c.team, { champsOnly: false })) {
              if (hitIds.has(e.id)) continue;
              hitIds.add(e.id);
              abilityDamage(match, c, e, dmg, "physical", "ironclad_e");
              if (isChampion(e)) match.applyCC(e, "stun", 0.9, c.id);
            }
          }
        });
        match.vfx({ kind: "charge", pos: c.pos, pos2: dest, team: c.team, color: "#e0b24a" });
      }
    },
    ironclad_r: {
      execute(match, c, rank) {
        const res = r([50, 80, 110], rank);
        match.addBuff(c, {
          id: "ironclad_last_stand",
          name: "Last Stand",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: { armor: res, mr: res },
          durationSec: 7
        });
        for (const e of match.enemiesInRadius(c.pos, 600, c.team, { champsOnly: true })) {
          match.applyCC(e, "taunt", 1.4, c.id);
          (e as Champion).autoAttackTargetId = c.id;
        }
        match.vfx({ kind: "taunt_burst", pos: c.pos, radius: 600, entityId: c.id, team: c.team, color: "#e0b24a" });
      }
    }
  }
};

// ===========================================================================
// EMBERLASH — fury-based skirmisher, empowered abilities at 100 fury
// ===========================================================================

function spendFury(match: Match, c: Champion): boolean {
  if (c.mp >= 100) {
    c.mp = 0;
    match.vfx({ kind: "fury_spend", pos: c.pos, entityId: c.id, team: c.team, color: "#e2582c" });
    return true;
  }
  return false;
}

function gainFury(c: Champion, amount: number) {
  c.mp = Math.min(100, c.mp + amount);
}

const emberlash: ChampionModule = {
  championId: "emberlash",
  hooks: {
    onTick(match, c) {
      // Fury decays out of combat.
      if (match.tick % secToTicks(1) === 0) {
        const inCombat = [...c.recentDamagers.values()].some((t) => t > match.tick - secToTicks(5));
        if (!inCombat && c.mp > 0) c.mp = Math.max(0, c.mp - 4);
      }
    },
    onAutoAttackHit(_match, c) {
      gainFury(c, 6);
    }
  },
  abilities: {
    emberlash_q: {
      execute(match, c, rank, targetPos) {
        faceToward(c, targetPos);
        const emp = spendFury(match, c);
        const dmg = r([55, 85, 115, 145, 175], rank) + c.stats.attackDamage * (emp ? 1.1 : 0.75);
        for (const e of enemiesInCone(match, c, targetPos, 450, 55)) {
          abilityDamage(match, c, e, dmg, "physical", "emberlash_q");
          if (emp) {
            match.addBuff(e, {
              id: "emberlash_burn",
              name: "Cinders",
              sourceId: c.id,
              stacks: 1,
              maxStacks: 1,
              statMods: {},
              durationSec: 3,
              onTick: (holder, tick) => {
                if (tick % 6 !== 0) return;
                match.dealDamage(c, holder, 12 + c.stats.abilityPower * 0.1 + c.stats.attackDamage * 0.1, "magic", {
                  isAbility: true,
                  isDot: true,
                  silent: true
                });
              }
            });
          }
        }
        gainFury(c, 12);
        match.vfx({ kind: "fire_slash", pos: c.pos, pos2: pointAt(c, targetPos, 450), radius: 450, team: c.team, color: emp ? "#ffd24a" : "#e2582c" });
      }
    },
    emberlash_w: {
      execute(match, c, rank, targetPos) {
        const emp = spendFury(match, c);
        const dest = pointAt(c, targetPos, 500);
        const from = { ...c.pos };
        const dmg = r([40, 65, 90, 115, 140], rank) + c.stats.attackDamage * 0.5;
        match.dashTo(c, dest, 1400, { stopOnWall: true });
        // Fire trail: a chain of small zones between origin and destination.
        const steps = 5;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const pos = { x: from.x + (dest.x - from.x) * t, y: from.y + (dest.y - from.y) * t };
          match.spawnZone({
            visualId: "fire_trail",
            owner: c,
            pos,
            radius: 130,
            durationSec: emp ? 5 : 2.5,
            onTickInside: (target, tick) => {
              if (tick % 6 !== 0) return;
              match.dealDamage(c, target, dmg / 5, "magic", { isAbility: true, isDot: true, silent: true });
            }
          });
        }
        gainFury(c, 10);
      }
    },
    emberlash_e: {
      execute(match, c, rank) {
        const emp = spendFury(match, c);
        match.addBuff(c, {
          id: "emberlash_guard",
          name: "Ashen Guard",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: { lifesteal: r([0.1, 0.14, 0.18, 0.22, 0.26], rank) },
          durationSec: 5,
          data: { percentAttackSpeed: r([0.3, 0.38, 0.46, 0.54, 0.62], rank) }
        });
        if (emp) match.heal(c, r([70, 110, 150, 190, 230], rank) + c.stats.attackDamage * 0.8, c.id);
        gainFury(c, 8);
        match.vfx({ kind: "buff_self", pos: c.pos, entityId: c.id, team: c.team, color: "#e2582c", durationMs: 5000 });
      }
    },
    emberlash_r: {
      execute(match, c, rank) {
        const dmg = r([200, 320, 440], rank) + c.stats.attackDamage * 1.0 + c.stats.abilityPower * 0.7;
        for (const e of match.enemiesInRadius(c.pos, 550, c.team)) {
          abilityDamage(match, c, e, dmg, "magic", "emberlash_r");
          match.applyCC(e, "slow", 2, c.id, 0.4);
        }
        c.mp = 100;
        match.vfx({ kind: "immolate", pos: c.pos, radius: 550, entityId: c.id, team: c.team, color: "#ff7a2c" });
      }
    }
  }
};

// ===========================================================================
// STONEWARDEN — zone-control tank with a terrain-creating ultimate
// ===========================================================================

const stonewarden: ChampionModule = {
  championId: "stonewarden",
  hooks: {
    onTick(match, c) {
      const moving = c.move.path.length > 0 || c.dash !== null;
      if (moving) {
        c.abilityState.bedrockSince = 0;
        return;
      }
      if (!c.abilityState.bedrockSince) c.abilityState.bedrockSince = match.tick;
      if (match.tick - c.abilityState.bedrockSince >= secToTicks(2)) {
        c.abilityState.bedrockSince = match.tick;
        const cur = c.totalShield();
        const max = 40 + c.level * 14;
        if (cur < max) {
          match.addShield(c, Math.min(30, max - cur), 999, c.id);
          match.vfx({ kind: "bedrock", pos: c.pos, entityId: c.id, team: c.team });
        }
      }
    }
  },
  abilities: {
    stonewarden_q: {
      execute(match, c, rank, targetPos) {
        const dmg = r([70, 110, 150, 190, 230], rank) + c.stats.abilityPower * 0.6;
        match.spawnProjectile({
          visualId: "fissure",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 1400,
          radius: 80,
          maxDistance: 800,
          piercing: true,
          onHit: (e) => {
            abilityDamage(match, c, e, dmg, "magic", "stonewarden_q");
            match.applyCC(e, "slow", 2, c.id, 0.3);
          }
        });
      }
    },
    stonewarden_w: {
      execute(match, c, rank) {
        const res = r([25, 35, 45, 55, 65], rank);
        match.addBuff(c, {
          id: "stonewarden_skin",
          name: "Stone Skin",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: { armor: res, mr: res },
          durationSec: 4,
          data: { slowImmune: 1 }
        });
        c.ccs = c.ccs.filter((cc) => cc.type !== "slow");
        match.vfx({ kind: "stone_skin", pos: c.pos, entityId: c.id, team: c.team, durationMs: 4000 });
      }
    },
    stonewarden_e: {
      castTime: () => 0.35,
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 750);
        const dmg = r([80, 125, 170, 215, 260], rank) + c.stats.abilityPower * 0.7;
        match.vfx({ kind: "upheaval_telegraph", pos: center, radius: 280, team: c.team, durationMs: 600 });
        match.spawnZone({
          visualId: "upheaval",
          owner: c,
          pos: center,
          radius: 280,
          durationSec: 0.6,
          onExpire: () => {
            for (const e of match.enemiesInRadius(center, 280, c.team)) {
              abilityDamage(match, c, e, dmg, "magic", "stonewarden_e");
              match.applyCC(e, "knockup", 0.8, c.id);
            }
            match.vfx({ kind: "upheaval_burst", pos: center, radius: 280, team: c.team });
          }
        });
      }
    },
    stonewarden_r: {
      execute(match, c, _rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 900);
        const dir = normalize(sub(center, c.pos));
        const perp = { x: -dir.y, y: dir.x };
        // Approximate a wall with a row of blocking zones.
        const segments = 7;
        const half = 350;
        for (let i = 0; i < segments; i++) {
          const t = (i / (segments - 1)) * 2 - 1;
          const pos = add(center, scale(perp, t * half));
          match.spawnZone({
            visualId: "stone_wall",
            owner: c,
            pos,
            radius: 110,
            durationSec: 5,
            blocksMovement: true
          });
        }
        match.vfx({ kind: "wall_rise", pos: center, pos2: add(center, scale(perp, half)), radius: half, team: c.team });
      }
    }
  }
};

export const TOP_MODULES: ChampionModule[] = [ironclad, emberlash, stonewarden];
