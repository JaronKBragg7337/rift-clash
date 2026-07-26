import { add, angle, dist, fromAngle, normalize, scale, sub } from "@riftclash/shared";
import { CombatEntity } from "../entity";
import { Match, secToTicks } from "../match";
import { Champion, isChampion } from "../units";
import { ChampionModule, abilityDamage, dirTo, faceToward, pointAt, r, requireEnemyChampion } from "./helpers";

// ===========================================================================
// FROSTFLETCH — utility marksman, permaslow, global stun ultimate
// ===========================================================================

const frostfletch: ChampionModule = {
  championId: "frostfletch",
  hooks: {
    onAutoAttackHit(match, c, target) {
      const strong = c.getBuff("frostfletch_barrage") !== undefined;
      match.applyCC(target, "slow", 2, c.id, strong ? 0.3 : 0.12);
    },
    onTick(match, c) {
      void match;
      void c;
    }
  },
  abilities: {
    frostfletch_q: {
      execute(match, c, rank, targetPos) {
        faceToward(c, targetPos);
        const dmg = r([45, 70, 95, 120, 145], rank) + c.stats.attackDamage * 0.9;
        const baseAngle = targetPos ? angle(sub(targetPos, c.pos)) : c.facing;
        for (let i = -2; i <= 2; i++) {
          const a = baseAngle + (i * 9 * Math.PI) / 180;
          match.spawnProjectile({
            visualId: "arrow_volley",
            owner: c,
            direction: fromAngle(a),
            speed: 1700,
            radius: 55,
            maxDistance: 900,
            maxHits: 1,
            onHit: (e) => {
              abilityDamage(match, c, e, dmg, "physical", "frostfletch_q");
              match.applyCC(e, "slow", 2, c.id, 0.25);
            }
          });
        }
      }
    },
    frostfletch_w: {
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 4500);
        match.spawnZone({
          visualId: "hawkeye",
          owner: c,
          pos: center,
          radius: 700,
          durationSec: 4,
          grantsVision: true,
          onEnter: (target) => {
            if (isChampion(target)) {
              match.addBuff(target, {
                id: "frostfletch_revealed",
                name: "Revealed",
                sourceId: c.id,
                stacks: 1,
                maxStacks: 1,
                statMods: {},
                durationSec: 4,
                data: { revealed: 1 }
              });
            }
          }
        });
        void rank;
        match.vfx({ kind: "hawkeye", pos: center, radius: 700, team: c.team, durationMs: 4000, color: "#7fd4f0" });
      }
    },
    frostfletch_e: {
      execute(match, c, rank) {
        match.addBuff(c, {
          id: "frostfletch_barrage",
          name: "Glacial Barrage",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 4,
          data: { percentAttackSpeed: r([0.4, 0.5, 0.6, 0.7, 0.8], rank) }
        });
        match.vfx({ kind: "buff_self", pos: c.pos, entityId: c.id, team: c.team, color: "#7fd4f0", durationMs: 4000 });
      }
    },
    frostfletch_r: {
      execute(match, c, rank, targetPos) {
        const origin = { ...c.pos };
        const dmg = r([250, 400, 550], rank) + c.stats.abilityPower * 0.9;
        match.spawnProjectile({
          visualId: "winter_arrow",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 1600,
          radius: 130,
          maxDistance: 6000,
          maxHits: 1,
          hitsMinions: false,
          onHit: (e) => {
            const travelled = dist(origin, e.pos);
            const stunDur = Math.min(2.5, 0.6 + (travelled / 3000) * 1.9);
            abilityDamage(match, c, e, dmg, "magic", "frostfletch_r");
            match.applyCC(e, "stun", stunDur, c.id);
            for (const near of match.enemiesInRadius(e.pos, 300, c.team)) {
              if (near.id === e.id) continue;
              abilityDamage(match, c, near, dmg * 0.5, "magic", "frostfletch_r");
              match.applyCC(near, "slow", 2, c.id, 0.5);
            }
            match.vfx({ kind: "winter_impact", pos: e.pos, radius: 300, team: c.team, color: "#7fd4f0" });
          }
        });
      }
    }
  }
};

// ===========================================================================
// RELL QUICKSHOT — barrel-detonating marksman
// ===========================================================================

const gunslinger: ChampionModule = {
  championId: "gunslinger",
  hooks: {
    onAutoAttackHit(match, c, target) {
      c.abilityState.shotCount = (c.abilityState.shotCount ?? 0) + 1;
      if (c.abilityState.shotCount >= 3) {
        c.abilityState.shotCount = 0;
        match.dealDamage(c, target, c.stats.attackDamage * 0.6, "physical", {
          isAutoAttack: true,
          canCrit: true,
          abilityId: "gunslinger_passive"
        });
        match.vfx({ kind: "double_shot", pos: target.pos, entityId: target.id, team: c.team, color: "#d9a441" });
      }
      // Shooting a barrel detonates it.
      detonateBarrelsNear(match, c, target.pos);
    }
  },
  abilities: {
    gunslinger_q: {
      execute(match, c, rank, targetPos) {
        const dmg = r([60, 95, 130, 165, 200], rank) + c.stats.attackDamage * 1.0;
        const endPos = pointAt(c, targetPos, 1000);
        match.spawnProjectile({
          visualId: "piercing_round",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 2200,
          radius: 60,
          maxDistance: 1000,
          piercing: true,
          onHit: (e) => abilityDamage(match, c, e, dmg, "physical", "gunslinger_q"),
          onExpire: (pos) => detonateBarrelsNear(match, c, pos)
        });
        detonateBarrelsAlong(match, c, c.pos, endPos);
      }
    },
    gunslinger_w: {
      execute(match, c, rank, targetPos) {
        const pos = match.clampRange(c.pos, targetPos ?? c.pos, 800);
        const dmg = r([80, 125, 170, 215, 260], rank) + c.stats.attackDamage * 0.8;
        const zone = match.spawnZone({
          visualId: "powder_keg",
          owner: c,
          pos,
          radius: 350,
          durationSec: 4,
          grantsVision: true,
          data: { isBarrel: 1, damage: dmg },
          onExpire: (z) => {
            if (z.data?.detonated) return;
            explodeBarrel(match, c, z.pos, dmg);
          }
        });
        void zone;
      }
    },
    gunslinger_e: {
      execute(match, c, rank, targetPos) {
        const dest = match.clampRange(c.pos, targetPos ?? add(c.pos, scale(fromAngle(c.facing + Math.PI), 425)), 425);
        match.dashTo(c, dest, 1500, { stopOnWall: true });
        match.addBuff(c, {
          id: "gunslinger_quickdraw",
          name: "Quickdraw",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 5,
          statMods: {},
          durationSec: 4,
          data: { percentAttackSpeed: r([0.12, 0.16, 0.2, 0.24, 0.28], rank) }
        });
      }
    },
    gunslinger_r: {
      execute(match, c, rank) {
        const perBullet = r([25, 40, 55], rank) + c.stats.attackDamage * 0.25;
        c.cast = {
          slot: "R",
          endTick: match.tick + secToTicks(2.5),
          isChannel: true,
          resolve: () => {}
        };
        match.spawnZone({
          visualId: "bullet_hell",
          owner: c,
          pos: c.pos,
          radius: 1200,
          durationSec: 2.5,
          onTick: (zone, tick) => {
            if (tick % 4 !== 0 || !c.alive) return;
            const targets = match.enemiesInRadius(zone.pos, 1200, c.team, { champsOnly: false });
            if (targets.length === 0) return;
            const t = targets[Math.floor(Math.random() * targets.length)];
            match.dealDamage(c, t, perBullet, "physical", { isAbility: true, canCrit: true, abilityId: "gunslinger_r" });
            match.vfx({ kind: "bullet", pos: c.pos, pos2: t.pos, team: c.team, color: "#d9a441" });
          }
        });
        match.vfx({ kind: "bullet_hell", pos: c.pos, radius: 1200, entityId: c.id, team: c.team, durationMs: 2500 });
      }
    }
  }
};

function explodeBarrel(match: Match, c: Champion, pos: { x: number; y: number }, dmg: number) {
  for (const e of match.enemiesInRadius(pos, 350, c.team)) {
    match.dealDamage(c, e, dmg, "physical", { isAbility: true, abilityId: "gunslinger_w" });
    match.applyCC(e, "slow", 2, c.id, 0.4);
  }
  match.vfx({ kind: "barrel_explode", pos, radius: 350, team: c.team, color: "#d9a441" });
}

function detonateBarrelsNear(match: Match, c: Champion, pos: { x: number; y: number }) {
  for (const z of match.zones) {
    if (z.ownerId !== c.id || !z.data?.isBarrel || z.data.detonated) continue;
    if (dist(z.pos, pos) > 200) continue;
    z.data.detonated = 1;
    z.endTick = match.tick;
    explodeBarrel(match, c, z.pos, z.data.damage);
  }
}

function detonateBarrelsAlong(match: Match, c: Champion, a: { x: number; y: number }, b: { x: number; y: number }) {
  for (const z of match.zones) {
    if (z.ownerId !== c.id || !z.data?.isBarrel || z.data.detonated) continue;
    const ab = sub(b, a);
    const lenSq = ab.x * ab.x + ab.y * ab.y;
    const t = lenSq < 1e-6 ? 0 : Math.max(0, Math.min(1, ((z.pos.x - a.x) * ab.x + (z.pos.y - a.y) * ab.y) / lenSq));
    const proj = add(a, scale(ab, t));
    if (dist(proj, z.pos) > 120) continue;
    z.data.detonated = 1;
    z.endTick = match.tick;
    explodeBarrel(match, c, z.pos, z.data.damage);
  }
}

// ===========================================================================
// XYTH — scaling void marksman with a permanent-growth execute
// ===========================================================================

const voidcaller: ChampionModule = {
  championId: "voidcaller",
  hooks: {
    onKill(match, c, victim) {
      if (!isChampion(victim)) return;
      const cur = c.abilityState.rangeStacks ?? 0;
      if (cur >= 10) return;
      c.abilityState.rangeStacks = cur + 1;
      match.addBuff(c, {
        id: "voidcaller_growth",
        name: "Hollow Growth",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 10,
        statMods: { attackRange: 15 },
        durationSec: -1,
        data: { persistsThroughDeath: 1 }
      });
      const b = c.getBuff("voidcaller_growth");
      if (b) b.stacks = cur + 1;
      c.recomputeStats();
    },
    onAutoAttackHit(match, c, target) {
      const b = c.getBuff("voidcaller_dissonance");
      if (!b) return;
      b.stacks--;
      if (b.stacks <= 0) match.removeBuff(c, "voidcaller_dissonance");
      const bonus = 20 + c.level * 6 + c.stats.abilityPower * 0.3;
      match.dealDamage(c, target, bonus, "magic", { isAbility: false, abilityId: "voidcaller_w" });
      match.addBuff(target, {
        id: "voidcaller_shred",
        name: "Dissonance",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 3,
        statMods: {},
        durationSec: 4,
        data: { mrReduction: 6 }
      });
    }
  },
  abilities: {
    voidcaller_q: {
      execute(match, c, rank, targetPos) {
        const base = r([65, 100, 135, 170, 205], rank) + c.stats.abilityPower * 0.5 + c.stats.attackDamage * 0.5;
        match.spawnProjectile({
          visualId: "void_lance",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 2000,
          radius: 65,
          maxDistance: 950,
          maxHits: 1,
          onHit: (e) => {
            const mult = e.hp / e.maxHp < 0.5 ? 1.5 : 1;
            abilityDamage(match, c, e, base * mult, "magic", "voidcaller_q");
          }
        });
      }
    },
    voidcaller_w: {
      execute(match, c, rank) {
        match.addBuff(c, {
          id: "voidcaller_dissonance",
          name: "Dissonance",
          sourceId: c.id,
          stacks: 3,
          maxStacks: 3,
          statMods: {},
          durationSec: 6
        });
        const b = c.getBuff("voidcaller_dissonance");
        if (b) b.stacks = 3;
        void rank;
        match.vfx({ kind: "buff_self", pos: c.pos, entityId: c.id, team: c.team, color: "#8a3fd4", durationMs: 6000 });
      }
    },
    voidcaller_e: {
      execute(match, c, rank, targetPos) {
        const dest = match.clampRange(c.pos, targetPos ?? c.pos, 500);
        match.blink(c, dest);
        const dmg = r([70, 110, 150, 190, 230], rank) + c.stats.abilityPower * 0.55;
        for (const e of match.enemiesInRadius(dest, 250, c.team)) {
          abilityDamage(match, c, e, dmg, "magic", "voidcaller_e");
        }
        match.vfx({ kind: "rift_walk", pos: dest, radius: 250, entityId: c.id, team: c.team, color: "#d99bff" });
      }
    },
    voidcaller_r: {
      canCast: (match, c, _rank, _pos, target) => !!requireEnemyChampion(match, c, target, 600),
      execute(match, c, rank, _targetPos, target) {
        const victim = requireEnemyChampion(match, c, target, 600);
        if (!victim) return;
        const threshold = victim.maxHp * r([0.16, 0.2, 0.25], rank);
        if (victim.hp <= threshold) {
          match.dealDamage(c, victim, victim.hp + 200, "true", { isAbility: true, abilityId: "voidcaller_r" });
          match.addBuff(c, {
            id: "voidcaller_devour",
            name: "Devoured",
            sourceId: c.id,
            stacks: 1,
            maxStacks: 20,
            statMods: { attackDamage: 8 },
            durationSec: -1,
            data: { persistsThroughDeath: 1 }
          });
          const b = c.getBuff("voidcaller_devour");
          if (b) b.stacks = Math.min(20, b.stacks + 1);
          c.recomputeStats();
          match.vfx({ kind: "devour", pos: victim.pos, entityId: victim.id, team: c.team, color: "#8a3fd4" });
        } else {
          abilityDamage(match, c, victim, r([200, 320, 440], rank) + c.stats.abilityPower * 0.8, "magic", "voidcaller_r");
        }
      }
    }
  }
};

export const ADC_MODULES: ChampionModule[] = [frostfletch, gunslinger, voidcaller];
