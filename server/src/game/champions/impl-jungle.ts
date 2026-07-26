import { add, dist, normalize, scale, sub } from "@riftclash/shared";
import { CombatEntity } from "../entity";
import { secToTicks } from "../match";
import { Champion, isChampion, isMonster } from "../units";
import {
  ChampionModule,
  abilityDamage,
  dirTo,
  empowerNextAttack,
  faceToward,
  isEmpowered,
  clearEmpower,
  pointAt,
  r,
  requireEnemyChampion
} from "./helpers";

// ===========================================================================
// THORNHEART — bruiser jungler, reset leap, single-target hunt ultimate
// ===========================================================================

const thornheart: ChampionModule = {
  championId: "thornheart",
  hooks: {
    onTick(match, c) {
      if (match.tick % 6 !== 0) return;
      // Passive: move speed toward low-health enemy champions.
      const hunting = match.champions.some(
        (e) => e.team !== c.team && e.alive && e.hp / e.maxHp < 0.4 && dist(e.pos, c.pos) < 1600 && match.canTeamSee(c.team, e)
      );
      const has = c.getBuff("thornheart_scent");
      if (hunting && !has) {
        match.addBuff(c, {
          id: "thornheart_scent",
          name: "Predator's Scent",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 1,
          data: { percentMoveSpeed: 0.2 }
        });
      } else if (hunting && has) {
        has.endTick = match.tick + secToTicks(1);
      }
    },
    onKill(match, c, victim) {
      if (isMonster(victim)) match.heal(c, 20 + c.level * 8, c.id);
      if (isChampion(victim)) c.cooldowns.E = Math.min(c.cooldowns.E, match.tick);
    }
  },
  abilities: {
    thornheart_q: {
      canCast: (match, c, _rank, _pos, target) => !!target && match.isEnemy(c, target) && dist(c.pos, target.pos) <= 300 + target.radius,
      execute(match, c, rank, _targetPos, target) {
        if (!target) return;
        const dmg = r([40, 70, 100, 130, 160], rank) + c.stats.attackDamage * 0.9;
        abilityDamage(match, c, target, dmg, "physical", "thornheart_q");
        const bleed = r([8, 14, 20, 26, 32], rank) + c.stats.attackDamage * 0.12;
        match.addBuff(target, {
          id: "thornheart_bleed",
          name: "Rend",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 3,
          statMods: {},
          durationSec: 4,
          onTick: (holder, tick) => {
            if (tick % 15 !== 0) return;
            match.dealDamage(c, holder, bleed, "physical", { isAbility: true, isDot: true, silent: true });
          }
        });
        match.vfx({ kind: "claw", pos: target.pos, entityId: target.id, team: c.team, color: "#8fd18f" });
      }
    },
    thornheart_w: {
      execute(match, c, rank, targetPos) {
        const dmg = r([60, 95, 130, 165, 200], rank) + c.stats.abilityPower * 0.5;
        match.spawnProjectile({
          visualId: "snare",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 1500,
          radius: 70,
          maxDistance: 900,
          maxHits: 1,
          onHit: (e) => {
            abilityDamage(match, c, e, dmg, "magic", "thornheart_w");
            match.applyCC(e, "root", 1.5, c.id);
          }
        });
      }
    },
    thornheart_e: {
      execute(match, c, rank, targetPos) {
        const dest = match.clampRange(c.pos, targetPos ?? c.pos, 650);
        const dmg = r([70, 110, 150, 190, 230], rank) + c.stats.attackDamage * 0.7;
        match.dashTo(c, dest, 1300, {
          onArrive: () => {
            for (const e of match.enemiesInRadius(c.pos, 250, c.team)) {
              abilityDamage(match, c, e, dmg, "physical", "thornheart_e");
            }
            match.vfx({ kind: "leap_impact", pos: c.pos, radius: 250, team: c.team, color: "#3f8b52" });
          }
        });
      }
    },
    thornheart_r: {
      canCast: (match, c, _rank, _pos, target) => !!requireEnemyChampion(match, c, target, 1400),
      execute(match, c, rank, _targetPos, target) {
        const victim = requireEnemyChampion(match, c, target, 1400);
        if (!victim) return;
        match.addBuff(victim, {
          id: "thornheart_marked",
          name: "Apex Prey",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 8,
          data: { revealed: 1 }
        });
        match.addBuff(c, {
          id: "thornheart_hunt",
          name: "Apex Predator",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 8,
          data: { damageDealtMult: 1 + r([0.25, 0.3, 0.35], rank) }
        });
        c.abilityState.huntTargetId = 0;
        match.vfx({ kind: "hunt_mark", pos: victim.pos, entityId: victim.id, team: c.team, durationMs: 8000 });
      }
    }
  }
};

// ===========================================================================
// NOCTURNEBLADE — energy assassin, stealth, execute ultimate
// ===========================================================================

const nocturneblade: ChampionModule = {
  championId: "nocturneblade",
  hooks: {
    onTick(match, c) {
      // Energy regenerates quickly and constantly.
      c.mp = Math.min(c.maxMp, c.mp + 10 / 30);
      if (c.stealthed && match.tick >= (c.abilityState.stealthEnd ?? 0)) {
        c.stealthed = false;
        match.removeBuff(c, "nocturneblade_veil");
      }
    },
    onAutoAttackWindup(match, c) {
      if (c.stealthed) {
        c.stealthed = false;
        c.abilityState.stealthEnd = 0;
        match.removeBuff(c, "nocturneblade_veil");
      }
    },
    onAutoAttackHit(match, c, target, dmg) {
      if (isEmpowered(c, "shadowstep_empower", match.tick)) {
        clearEmpower(c, "shadowstep_empower");
        const bonus = 20 + c.level * 8 + c.stats.attackDamage * 0.4;
        match.dealDamage(c, target, bonus, "physical", { isAbility: true, abilityId: "nocturneblade_q" });
        applyUmbralMark(match, c, target, "q");
      }
      void dmg;
    }
  },
  abilities: {
    nocturneblade_q: {
      execute(match, c, rank, targetPos) {
        const dest = match.clampRange(c.pos, targetPos ?? c.pos, 450);
        match.blink(c, dest);
        empowerNextAttack(c, "shadowstep_empower", secToTicks(5), match.tick);
        void rank;
        match.vfx({ kind: "blink", pos: c.pos, entityId: c.id, team: c.team, color: "#c04a8a" });
      }
    },
    nocturneblade_w: {
      execute(match, c, rank) {
        c.stealthed = true;
        c.abilityState.stealthEnd = match.tick + secToTicks(2.5);
        match.addBuff(c, {
          id: "nocturneblade_veil",
          name: "Nightveil",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 2.5,
          data: { percentMoveSpeed: 0.3 }
        });
        void rank;
        match.vfx({ kind: "stealth", pos: c.pos, entityId: c.id, team: c.team });
      }
    },
    nocturneblade_e: {
      execute(match, c, rank, targetPos) {
        const dmg = r([60, 95, 130, 165, 200], rank) + c.stats.attackDamage * 0.6;
        match.spawnProjectile({
          visualId: "ripcut",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 1900,
          radius: 60,
          maxDistance: 800,
          maxHits: 1,
          onHit: (e) => {
            abilityDamage(match, c, e, dmg, "physical", "nocturneblade_e");
            match.applyCC(e, "slow", 1.5, c.id, 0.35);
            applyUmbralMark(match, c, e, "e");
          }
        });
      }
    },
    nocturneblade_r: {
      canCast: (match, c, _rank, _pos, target) => !!requireEnemyChampion(match, c, target, 750),
      execute(match, c, rank, _targetPos, target) {
        const victim = requireEnemyChampion(match, c, target, 750);
        if (!victim) return;
        c.invulnerable = true;
        c.targetable = false;
        const behind = add(victim.pos, scale(normalize(sub(victim.pos, c.pos)), 130));
        match.dashTo(c, behind, 2200, {
          onArrive: () => {
            c.invulnerable = false;
            c.targetable = true;
            const threshold = victim.maxHp * 0.2;
            const base = r([150, 250, 350], rank) + c.bonusAd * 1.2;
            if (victim.hp <= threshold) {
              match.dealDamage(c, victim, victim.hp + 100, "true", { isAbility: true, abilityId: "nocturneblade_r" });
              match.vfx({ kind: "execute", pos: victim.pos, entityId: victim.id, team: c.team });
            } else {
              abilityDamage(match, c, victim, base, "physical", "nocturneblade_r");
            }
            applyUmbralMark(match, c, victim, "r");
          }
        });
      }
    }
  }
};

function applyUmbralMark(match: import("../match").Match, c: Champion, target: CombatEntity, key: string) {
  if (!isChampion(target)) return;
  const buffId = "nocturneblade_mark";
  const existing = target.getBuff(buffId);
  const seen: Set<string> = (c.abilityState[`marks_${target.id}`] as unknown as Set<string>) ?? new Set<string>();
  void seen;
  const marks = existing?.data?.marks ?? 0;
  const bit = key === "q" ? 1 : key === "e" ? 2 : 4;
  const next = marks | bit;
  if (existing) {
    existing.data = { ...existing.data, marks: next };
    existing.endTick = match.tick + secToTicks(5);
  } else {
    match.addBuff(target, {
      id: buffId,
      name: "Umbral Mark",
      sourceId: c.id,
      stacks: 1,
      maxStacks: 1,
      statMods: {},
      durationSec: 5,
      data: { marks: next }
    });
  }
  if (next === 7) {
    match.removeBuff(target, buffId);
    const trueDmg = 30 + c.level * 12 + c.bonusAd * 0.4;
    match.dealDamage(c, target, trueDmg, "true", { isAbility: true, abilityId: "nocturneblade_passive" });
    match.vfx({ kind: "umbral_detonate", pos: target.pos, entityId: target.id, team: c.team, color: "#c04a8a" });
  }
}

// ===========================================================================
// GRAVELORD — gravity-themed tank/mage jungler with a suppression ultimate
// ===========================================================================

function applyHeaviness(match: import("../match").Match, c: Champion, target: CombatEntity) {
  const existing = target.getBuff("gravelord_heavy");
  const stacks = Math.min(3, (existing?.stacks ?? 0) + 1);
  match.addBuff(target, {
    id: "gravelord_heavy",
    name: "Heaviness",
    sourceId: c.id,
    stacks: 1,
    maxStacks: 3,
    statMods: {},
    durationSec: 3
  });
  const b = target.getBuff("gravelord_heavy");
  if (b) b.stacks = stacks;
  match.applyCC(target, "slow", 3, c.id, 0.08 * stacks);
}

const gravelord: ChampionModule = {
  championId: "gravelord",
  abilities: {
    gravelord_q: {
      castTime: () => 0.3,
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 600);
        for (const e of match.enemiesInRadius(center, 260, c.team)) {
          const dmg = r([50, 80, 110, 140, 170], rank) + c.stats.abilityPower * 0.4 + e.maxHp * r([0.04, 0.05, 0.06, 0.07, 0.08], rank);
          abilityDamage(match, c, e, Math.min(dmg, r([50, 80, 110, 140, 170], rank) + c.stats.abilityPower * 0.4 + 400), "magic", "gravelord_q");
          applyHeaviness(match, c, e);
        }
        match.vfx({ kind: "crush", pos: center, radius: 260, team: c.team, color: "#9b7fc7" });
      }
    },
    gravelord_w: {
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 800);
        const dps = r([30, 45, 60, 75, 90], rank) + c.stats.abilityPower * 0.25;
        match.spawnZone({
          visualId: "singularity",
          owner: c,
          pos: center,
          radius: 330,
          durationSec: 3,
          grantsVision: true,
          onTickInside: (target, tick) => {
            // Pull toward the centre.
            const pull = normalize(sub(center, target.pos));
            const step = scale(pull, 110 / 30);
            const next = add(target.pos, step);
            if (dist(target.pos, center) > 40 && match.grid.isWalkable(next)) target.pos = next;
            if (tick % 10 === 0) {
              match.dealDamage(c, target, dps / 3, "magic", { isAbility: true, isDot: true, silent: true });
              applyHeaviness(match, c, target);
            }
          }
        });
      }
    },
    gravelord_e: {
      execute(match, c, rank) {
        const shield = r([70, 110, 150, 190, 230], rank) + c.stats.abilityPower * 0.5 + c.bonusHp * 0.08;
        match.addShield(c, shield, 3, c.id);
        const allies = match
          .alliesInRadius(c.pos, 800, c.team)
          .filter((a) => a.id !== c.id && a.alive)
          .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
        if (allies[0]) match.addShield(allies[0], shield, 3, c.id);
        match.vfx({ kind: "shield_pair", pos: c.pos, pos2: allies[0]?.pos, entityId: c.id, team: c.team });
      }
    },
    gravelord_r: {
      castTime: () => 0.6,
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 700);
        const dmg = r([220, 340, 460], rank) + c.stats.abilityPower * 0.85;
        for (const e of match.enemiesInRadius(center, 400, c.team)) {
          abilityDamage(match, c, e, dmg, "magic", "gravelord_r");
          if (dist(e.pos, center) <= 200 && isChampion(e)) match.applyCC(e, "suppress", 1.5, c.id);
          else match.applyCC(e, "slow", 2, c.id, 0.5);
        }
        match.vfx({ kind: "event_horizon", pos: center, radius: 400, team: c.team, color: "#9b7fc7" });
      }
    }
  }
};

export const JUNGLE_MODULES: ChampionModule[] = [thornheart, nocturneblade, gravelord];
