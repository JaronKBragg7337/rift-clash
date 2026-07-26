import { add, angle, dist, fromAngle, normalize, scale, sub, Vec2 } from "@riftclash/shared";
import { CombatEntity } from "../entity";
import { Match, secToTicks } from "../match";
import { Champion, isChampion } from "../units";
import {
  ChampionModule,
  abilityDamage,
  dirTo,
  faceToward,
  pointAt,
  r,
  requireAlly,
  requireEnemyChampion
} from "./helpers";

// ===========================================================================
// ARCANIST VELL — poke mage with a channelled beam ultimate
// ===========================================================================

function addResonance(match: Match, c: Champion) {
  const b = c.getBuff("arcanist_resonance");
  const stacks = Math.min(4, (b?.stacks ?? 0) + 1);
  match.addBuff(c, {
    id: "arcanist_resonance",
    name: "Resonance",
    sourceId: c.id,
    stacks: 1,
    maxStacks: 4,
    statMods: {},
    durationSec: 8
  });
  const nb = c.getBuff("arcanist_resonance");
  if (nb) nb.stacks = stacks;
}

function consumeResonance(match: Match, c: Champion): boolean {
  const b = c.getBuff("arcanist_resonance");
  if (b && b.stacks >= 4) {
    match.removeBuff(c, "arcanist_resonance");
    match.vfx({ kind: "resonance_proc", pos: c.pos, entityId: c.id, team: c.team, color: "#8fd0ff" });
    return true;
  }
  return false;
}

const arcanist: ChampionModule = {
  championId: "arcanist",
  abilities: {
    arcanist_q: {
      execute(match, c, rank, targetPos) {
        const empowered = consumeResonance(match, c);
        const dmg = (r([70, 105, 140, 175, 210], rank) + c.stats.abilityPower * 0.6) * (empowered ? 1.25 : 1);
        match.spawnProjectile({
          visualId: "arcane_bolt",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 1800,
          radius: 60,
          maxDistance: 1100,
          maxHits: 1,
          onHit: (e) => {
            abilityDamage(match, c, e, dmg, "magic", "arcanist_q");
            if (isChampion(e)) addResonance(match, c);
          }
        });
      }
    },
    arcanist_w: {
      execute(match, c, rank, targetPos) {
        const empowered = consumeResonance(match, c);
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 900);
        const dps = (r([60, 90, 120, 150, 180], rank) + c.stats.abilityPower * 0.45) * (empowered ? 1.25 : 1);
        let ticked = false;
        match.spawnZone({
          visualId: "null_field",
          owner: c,
          pos: center,
          radius: 300,
          durationSec: 3,
          grantsVision: true,
          onEnter: (target) => {
            match.addBuff(target, {
              id: "arcanist_null",
              name: "Null Field",
              sourceId: c.id,
              stacks: 1,
              maxStacks: 1,
              statMods: {},
              durationSec: 3,
              data: { mrReduction: 15 + rank * 3 }
            });
          },
          onTickInside: (target, tick) => {
            if (tick % 10 !== 0) return;
            match.dealDamage(c, target, dps / 3, "magic", { isAbility: true, isDot: true, abilityId: "arcanist_w" });
            if (isChampion(target) && !ticked) {
              ticked = true;
              addResonance(match, c);
            }
          }
        });
      }
    },
    arcanist_e: {
      execute(match, c, rank, targetPos) {
        const dest = match.clampRange(c.pos, targetPos ?? c.pos, 500);
        match.blink(c, dest);
        match.addShield(c, r([60, 90, 120, 150, 180], rank) + c.stats.abilityPower * 0.4, 2.5, c.id);
        match.vfx({ kind: "phase_shift", pos: dest, entityId: c.id, team: c.team, color: "#3f6fd4" });
      }
    },
    arcanist_r: {
      castTime: () => 0,
      execute(match, c, rank, targetPos) {
        // Channelled beam: repeatedly damages everything in a line for 1.5s.
        const dir = dirTo(c, targetPos);
        const endPos = add(c.pos, scale(dir, 1300));
        const perTick = r([70, 100, 130], rank) + c.stats.abilityPower * 0.28;
        const origin = { ...c.pos };
        let elapsed = 0;
        c.cast = {
          slot: "R",
          endTick: match.tick + secToTicks(1.5),
          isChannel: true,
          resolve: () => {}
        };
        match.spawnZone({
          visualId: "singular_beam",
          owner: c,
          pos: add(origin, scale(dir, 650)),
          radius: 650,
          durationSec: 1.5,
          grantsVision: true,
          data: { angle: angle(dir), length: 1300, width: 130 },
          onTick: (_zone, tick) => {
            elapsed++;
            if (tick % 5 !== 0) return;
            if (!c.alive) return;
            for (const e of match.enemiesInRadius(origin, 1400, c.team)) {
              const proj = projectOntoSegment(e.pos, origin, endPos);
              if (dist(e.pos, proj) <= 130 + e.radius) {
                match.dealDamage(c, e, perTick, "magic", { isAbility: true, abilityId: "arcanist_r" });
              }
            }
          }
        });
        match.vfx({ kind: "beam", pos: origin, pos2: endPos, radius: 130, team: c.team, durationMs: 1500, color: "#8fd0ff" });
        void elapsed;
      }
    }
  }
};

function projectOntoSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const ab = sub(b, a);
  const lenSq = ab.x * ab.x + ab.y * ab.y;
  if (lenSq < 1e-6) return a;
  let t = ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return add(a, scale(ab, t));
}

// ===========================================================================
// STORMCALLER YUE — chain lightning burst mage with a delayed knock-up
// ===========================================================================

const stormcaller: ChampionModule = {
  championId: "stormcaller",
  hooks: {
    onTick(match, c) {
      void match;
      void c;
    }
  },
  abilities: {
    stormcaller_q: {
      canCast: (match, c, _rank, _pos, target) => !!target && match.isEnemy(c, target) && dist(c.pos, target.pos) <= 700 + target.radius,
      execute(match, c, rank, _targetPos, target) {
        if (!target) return;
        const base = r([75, 115, 155, 195, 235], rank) + c.stats.abilityPower * 0.55;
        const hit = new Set<string>([target.id]);
        let current: CombatEntity = target;
        let dmg = base;
        for (let bounce = 0; bounce < 3; bounce++) {
          abilityDamage(match, c, current, dmg, "magic", "stormcaller_q");
          applyStatic(match, c, current);
          match.vfx({ kind: "lightning_chain", pos: c.pos, pos2: current.pos, team: c.team, color: "#6fd8e8" });
          const next = match
            .enemiesInRadius(current.pos, 500, c.team)
            .filter((e) => !hit.has(e.id))
            .sort((a, b) => dist(a.pos, current.pos) - dist(b.pos, current.pos))[0];
          if (!next) break;
          hit.add(next.id);
          current = next;
          dmg *= 0.7;
        }
      }
    },
    stormcaller_w: {
      execute(match, c, rank, targetPos) {
        const origin = { ...c.pos };
        const dest = match.clampRange(c.pos, targetPos ?? c.pos, 550);
        match.blink(c, dest);
        const dmg = r([60, 95, 130, 165, 200], rank) + c.stats.abilityPower * 0.4;
        match.spawnZone({
          visualId: "cyclone",
          owner: c,
          pos: origin,
          radius: 220,
          durationSec: 1,
          onExpire: () => {
            for (const e of match.enemiesInRadius(origin, 220, c.team)) {
              abilityDamage(match, c, e, dmg, "magic", "stormcaller_w");
              match.applyCC(e, "knockup", 0.75, c.id);
            }
            match.vfx({ kind: "cyclone_burst", pos: origin, radius: 220, team: c.team });
          }
        });
      }
    },
    stormcaller_e: {
      execute(match, c, rank, _targetPos, target) {
        const ally = requireAlly(match, c, target, 800);
        match.addShield(ally, r([60, 95, 130, 165, 200], rank) + c.stats.abilityPower * 0.45, 3, c.id);
        match.addBuff(ally, {
          id: "stormcaller_tailwind",
          name: "Tailwind",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 3,
          data: { percentMoveSpeed: 0.35 }
        });
        match.vfx({ kind: "tailwind", pos: ally.pos, entityId: ally.id, team: c.team, color: "#f0f6ff" });
      }
    },
    stormcaller_r: {
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 1000);
        const strike = r([90, 135, 180], rank) + c.stats.abilityPower * 0.35;
        match.spawnZone({
          visualId: "maelstrom",
          owner: c,
          pos: center,
          radius: 450,
          durationSec: 4,
          grantsVision: true,
          onTickInside: (target, tick) => {
            match.applyCC(target, "slow", 0.4, c.id, 0.4);
            if (tick % 20 !== 0) return;
            match.dealDamage(c, target, strike, "magic", { isAbility: true, abilityId: "stormcaller_r" });
            applyStatic(match, c, target);
          }
        });
        match.vfx({ kind: "maelstrom", pos: center, radius: 450, team: c.team, durationMs: 4000, color: "#6fd8e8" });
      }
    }
  }
};

function applyStatic(match: Match, c: Champion, target: CombatEntity) {
  const b = target.getBuff("stormcaller_static");
  const stacks = (b?.stacks ?? 0) + 1;
  if (stacks >= 3) {
    match.removeBuff(target, "stormcaller_static");
    const chain = 25 + c.level * 10 + c.stats.abilityPower * 0.2;
    const nearby = match
      .enemiesInRadius(target.pos, 450, c.team)
      .filter((e) => e.id !== target.id)
      .slice(0, 2);
    for (const e of nearby) {
      match.dealDamage(c, e, chain, "magic", { isAbility: true, abilityId: "stormcaller_passive" });
      match.vfx({ kind: "lightning_chain", pos: target.pos, pos2: e.pos, team: c.team, color: "#f0f6ff" });
    }
    return;
  }
  match.addBuff(target, {
    id: "stormcaller_static",
    name: "Static Charge",
    sourceId: c.id,
    stacks: 1,
    maxStacks: 3,
    statMods: {},
    durationSec: 5
  });
  const nb = target.getBuff("stormcaller_static");
  if (nb) nb.stacks = stacks;
}

// ===========================================================================
// BLOODRUNE SAEL — drain mage / enchanter hybrid
// ===========================================================================

const bloodrune: ChampionModule = {
  championId: "bloodrune",
  hooks: {
    onTick(_match, c) {
      // Passive is handled at cast time (health cost fallback); boost healing done.
      if (!c.getBuff("bloodrune_price")) {
        c.abilityState.bloodPrice = 1;
      }
    }
  },
  abilities: {
    bloodrune_q: {
      canCast: (match, c, _rank, _pos, target) => !!target && match.isEnemy(c, target) && dist(c.pos, target.pos) <= 650 + target.radius,
      execute(match, c, rank, _targetPos, target) {
        if (!target) return;
        const dmg = r([70, 105, 140, 175, 210], rank) + c.stats.abilityPower * 0.6;
        const dealt = abilityDamage(match, c, target, dmg, "magic", "bloodrune_q");
        match.heal(c, dealt * 0.6 * 1.2, c.id);
        match.vfx({ kind: "siphon", pos: target.pos, pos2: c.pos, entityId: target.id, team: c.team, color: "#a01f3c" });
      }
    },
    bloodrune_w: {
      execute(match, c, rank, _targetPos, target) {
        const ally = requireAlly(match, c, target, 900);
        const healPerSec = r([20, 30, 40, 50, 60], rank) + c.stats.abilityPower * 0.12;
        const link = (holder: CombatEntity, tick: number) => {
          if (tick % 30 !== 0) return;
          match.heal(holder, healPerSec, c.id, true);
        };
        for (const t of [c, ally]) {
          match.addBuff(t, {
            id: "bloodrune_bond",
            name: "Crimson Bond",
            sourceId: c.id,
            stacks: 1,
            maxStacks: 1,
            statMods: {},
            durationSec: 6,
            onTick: link,
            data: { damageTakenMult: t === ally ? 0.8 : 1 }
          });
        }
        match.vfx({ kind: "blood_link", pos: c.pos, pos2: ally.pos, entityId: ally.id, team: c.team, durationMs: 6000, color: "#a01f3c" });
      }
    },
    bloodrune_e: {
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 850);
        const dps = r([60, 90, 120, 150, 180], rank) + c.stats.abilityPower * 0.4;
        match.spawnZone({
          visualId: "hemorrhage",
          owner: c,
          pos: center,
          radius: 280,
          durationSec: 3,
          onEnter: (target) => {
            match.addBuff(target, {
              id: "bloodrune_grievous",
              name: "Hemorrhage",
              sourceId: c.id,
              stacks: 1,
              maxStacks: 1,
              statMods: {},
              durationSec: 3,
              data: { healingMult: 0.5 }
            });
          },
          onTickInside: (target, tick) => {
            if (tick % 10 !== 0) return;
            match.dealDamage(c, target, dps / 3, "magic", { isAbility: true, isDot: true, abilityId: "bloodrune_e" });
          }
        });
      }
    },
    bloodrune_r: {
      canCast: (match, c, _rank, _pos, target) => !!requireEnemyChampion(match, c, target, 700),
      execute(match, c, rank, _targetPos, target) {
        const victim = requireEnemyChampion(match, c, target, 700);
        if (!victim) return;
        match.applyCC(victim, "root", 1.5, c.id);
        match.vfx({ kind: "exsanguinate_channel", pos: victim.pos, entityId: victim.id, team: c.team, durationMs: 1500 });
        match.spawnZone({
          visualId: "exsanguinate",
          owner: c,
          pos: victim.pos,
          radius: 10,
          durationSec: 1.5,
          onExpire: () => {
            if (!victim.alive) return;
            const missing = 1 - victim.hp / victim.maxHp;
            const dmg = (r([180, 280, 380], rank) + c.stats.abilityPower * 0.7) * (1 + missing * 1.2);
            abilityDamage(match, c, victim, dmg, "magic", "bloodrune_r");
            match.heal(c, dmg * 0.3, c.id);
            match.vfx({ kind: "exsanguinate_burst", pos: victim.pos, entityId: victim.id, team: c.team, color: "#a01f3c" });
          }
        });
      }
    }
  }
};

// ===========================================================================
// MIRRORBLADE KAIA — mobile assassin with clones
// ===========================================================================

const mirrorblade: ChampionModule = {
  championId: "mirrorblade",
  hooks: {
    onTick(match, c) {
      // Afterimage: spawn an exploding mirror image after any dash ends.
      const dashing = c.dash !== null;
      if (c.abilityState.wasDashing && !dashing) {
        const pos = { ...c.pos };
        const dmg = 25 + c.level * 12 + c.stats.abilityPower * 0.35;
        match.spawnZone({
          visualId: "afterimage",
          owner: c,
          pos,
          radius: 250,
          durationSec: 1,
          onExpire: () => {
            for (const e of match.enemiesInRadius(pos, 250, c.team)) {
              match.dealDamage(c, e, dmg, "magic", { isAbility: true, abilityId: "mirrorblade_passive" });
            }
            match.vfx({ kind: "afterimage_burst", pos, radius: 250, team: c.team, color: "#6f8fd8" });
          }
        });
      }
      c.abilityState.wasDashing = dashing ? 1 : 0;

      // Clone attacks from the ultimate.
      if (c.abilityState.cloneEnd && match.tick < c.abilityState.cloneEnd) {
        if (match.tick % 15 === 0 && c.autoAttackTargetId) {
          const t = match.getEntity(c.autoAttackTargetId);
          if (t && t.alive && dist(t.pos, c.pos) < 700) {
            match.dealDamage(c, t, c.stats.attackDamage * 0.3, "physical", { isAutoAttack: false, abilityId: "mirrorblade_r" });
            match.vfx({ kind: "clone_strike", pos: t.pos, entityId: t.id, team: c.team, color: "#c8ccd8" });
          }
        }
      }
    }
  },
  abilities: {
    mirrorblade_q: {
      canCast: (match, c, _rank, _pos, target) => !!target && match.isEnemy(c, target) && dist(c.pos, target.pos) <= 550 + target.radius,
      execute(match, c, rank, _targetPos, target) {
        if (!target) return;
        const behind = add(target.pos, scale(normalize(sub(target.pos, c.pos)), 160));
        const dmg = r([70, 105, 140, 175, 210], rank) + c.stats.attackDamage * 0.8;
        match.dashTo(c, behind, 2000, {
          onArrive: () => {
            abilityDamage(match, c, target, dmg, "physical", "mirrorblade_q");
            if (!target.alive) c.cooldowns.Q = match.tick + Math.round((c.cooldowns.Q - match.tick) * 0.5);
          }
        });
      }
    },
    mirrorblade_w: {
      execute(match, c, rank) {
        c.invulnerable = true;
        c.targetable = false;
        match.addBuff(c, {
          id: "mirrorblade_refract",
          name: "Refraction",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 0.6
        });
        const endTick = match.tick + secToTicks(0.6);
        match.spawnZone({
          visualId: "refract",
          owner: c,
          pos: c.pos,
          radius: 10,
          durationSec: 0.6,
          onExpire: () => {
            c.invulnerable = false;
            c.targetable = true;
          }
        });
        void rank;
        void endTick;
        match.vfx({ kind: "refract", pos: c.pos, entityId: c.id, team: c.team, durationMs: 600, color: "#c8ccd8" });
      }
    },
    mirrorblade_e: {
      execute(match, c, rank) {
        const dmg = r([60, 95, 130, 165, 200], rank) + c.stats.abilityPower * 0.5 + c.stats.attackDamage * 0.3;
        for (const e of match.enemiesInRadius(c.pos, 450, c.team)) {
          abilityDamage(match, c, e, dmg, "magic", "mirrorblade_e");
          match.applyCC(e, "slow", 1.5, c.id, 0.25);
        }
        match.vfx({ kind: "glass_storm", pos: c.pos, radius: 450, entityId: c.id, team: c.team, color: "#c8ccd8" });
      }
    },
    mirrorblade_r: {
      execute(match, c, rank) {
        c.abilityState.cloneEnd = match.tick + secToTicks(8);
        match.addBuff(c, {
          id: "mirrorblade_clones",
          name: "Perfect Mirror",
          sourceId: c.id,
          stacks: 2,
          maxStacks: 2,
          statMods: {},
          durationSec: 8,
          data: { percentMoveSpeed: 0.1 + rank * 0.03 }
        });
        match.vfx({ kind: "clones_spawn", pos: c.pos, entityId: c.id, team: c.team, durationMs: 8000, color: "#6f8fd8" });
      }
    }
  }
};

export const MID_MODULES: ChampionModule[] = [arcanist, stormcaller, bloodrune, mirrorblade];
