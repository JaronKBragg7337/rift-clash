import { add, dist, normalize, scale, sub } from "@riftclash/shared";
import { CombatEntity } from "../entity";
import { Match, secToTicks } from "../match";
import { Champion, isChampion } from "../units";
import { ChampionModule, abilityDamage, faceToward, pointAt, r, requireAlly, requireEnemyChampion } from "./helpers";

// ===========================================================================
// CHAINWARDEN VOK — hook engage tank support
// ===========================================================================

const chainwarden: ChampionModule = {
  championId: "chainwarden",
  hooks: {
    onAutoAttackHit(match, c, target) {
      if (!isChampion(target)) return;
      const b = c.getBuff("chainwarden_grip");
      const stacks = Math.min(5, (b?.stacks ?? 0) + 1);
      match.addBuff(c, {
        id: "chainwarden_grip",
        name: "Iron Grip",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 5,
        statMods: {},
        durationSec: 5,
        data: { percentMoveSpeed: 0.05 }
      });
      const nb = c.getBuff("chainwarden_grip");
      if (nb) nb.stacks = stacks;
      match.addShield(c, 12 + c.level * 4, 5, c.id);
    }
  },
  abilities: {
    chainwarden_q: {
      execute(match, c, rank, targetPos) {
        const dmg = r([80, 130, 180, 230, 280], rank) + c.stats.abilityPower * 0.7;
        const origin = { ...c.pos };
        match.spawnProjectile({
          visualId: "harpoon",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 1750,
          radius: 65,
          maxDistance: 1050,
          maxHits: 1,
          onHit: (e) => {
            abilityDamage(match, c, e, dmg, "magic", "chainwarden_q");
            match.applyCC(e, "stun", 0.8, c.id);
            // Drag the victim back toward Vok.
            const pullTo = add(origin, scale(normalize(sub(e.pos, origin)), 140));
            const steps = secToTicks(0.35);
            const from = { ...e.pos };
            let i = 0;
            match.spawnZone({
              visualId: "harpoon_pull",
              owner: c,
              pos: from,
              radius: 10,
              durationSec: 0.35,
              onTick: () => {
                i++;
                const t = Math.min(1, i / steps);
                const next = { x: from.x + (pullTo.x - from.x) * t, y: from.y + (pullTo.y - from.y) * t };
                if (match.grid.isWalkable(next)) e.pos = next;
              }
            });
            match.vfx({ kind: "harpoon_hit", pos: e.pos, pos2: origin, entityId: e.id, team: c.team, color: "#8ad0c0" });
          }
        });
      }
    },
    chainwarden_w: {
      execute(match, c, rank) {
        const dmg = r([60, 95, 130, 165, 200], rank) + c.stats.abilityPower * 0.5 + c.bonusHp * 0.05;
        for (const e of match.enemiesInRadius(c.pos, 400, c.team)) {
          abilityDamage(match, c, e, dmg, "magic", "chainwarden_w");
          match.applyCC(e, "slow", 2, c.id, 0.4);
        }
        match.vfx({ kind: "anchor_slam", pos: c.pos, radius: 400, entityId: c.id, team: c.team, color: "#4f5f6f" });
      }
    },
    chainwarden_e: {
      execute(match, c, rank, _targetPos, target) {
        const ally = requireAlly(match, c, target, 900);
        const shield = r([70, 110, 150, 190, 230], rank) + c.stats.abilityPower * 0.5 + c.bonusHp * 0.06;
        for (const t of new Set([c, ally])) {
          match.addShield(t, shield, 4, c.id);
          match.addBuff(t, {
            id: "chainwarden_rally",
            name: "Rally Chain",
            sourceId: c.id,
            stacks: 1,
            maxStacks: 1,
            statMods: {},
            durationSec: 4,
            data: { percentMoveSpeed: 0.25 }
          });
        }
        match.vfx({ kind: "rally_chain", pos: c.pos, pos2: ally.pos, entityId: ally.id, team: c.team, durationMs: 4000, color: "#8ad0c0" });
      }
    },
    chainwarden_r: {
      canCast: (match, c, _rank, _pos, target) => !!requireEnemyChampion(match, c, target, 550),
      execute(match, c, rank, _targetPos, target) {
        const victim = requireEnemyChampion(match, c, target, 550);
        if (!victim) return;
        match.applyCC(victim, "suppress", 1.75, c.id);
        const total = r([250, 400, 550], rank) + c.stats.abilityPower * 0.9;
        let ticks = 0;
        match.spawnZone({
          visualId: "iron_maiden",
          owner: c,
          pos: victim.pos,
          radius: 10,
          durationSec: 1.75,
          onTick: (z, tick) => {
            z.pos = { ...victim.pos };
            if (tick % 5 !== 0) return;
            ticks++;
            match.dealDamage(c, victim, total / 10, "magic", { isAbility: true, abilityId: "chainwarden_r", silent: true });
          }
        });
        match.vfx({ kind: "iron_maiden", pos: victim.pos, entityId: victim.id, team: c.team, durationMs: 1750, color: "#8ad0c0" });
      }
    }
  }
};

// ===========================================================================
// DAWNPRIEST AURELIA — pure enchanter
// ===========================================================================

function radiance(match: Match, c: Champion, ally: CombatEntity) {
  match.addBuff(ally, {
    id: "dawnpriest_radiance",
    name: "Radiance",
    sourceId: c.id,
    stacks: 1,
    maxStacks: 1,
    statMods: {},
    durationSec: 2,
    data: { percentMoveSpeed: 0.15 }
  });
}

const dawnpriest: ChampionModule = {
  championId: "dawnpriest",
  abilities: {
    dawnpriest_q: {
      execute(match, c, rank, targetPos) {
        const dmg = r([70, 110, 150, 190, 230], rank) + c.stats.abilityPower * 0.55;
        const healAmt = r([40, 60, 80, 100, 120], rank) + c.stats.abilityPower * 0.3;
        const healed = new Set<string>();
        const dir = targetPos ? normalize(sub(targetPos, c.pos)) : { x: Math.cos(c.facing), y: Math.sin(c.facing) };
        const endPos = add(c.pos, scale(dir, 900));
        match.spawnProjectile({
          visualId: "sunbeam",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 1600,
          radius: 90,
          maxDistance: 900,
          piercing: true,
          onHit: (e) => abilityDamage(match, c, e, dmg, "magic", "dawnpriest_q")
        });
        // Heal allies along the beam path.
        for (const a of match.alliesInRadius(c.pos, 950, c.team)) {
          if (healed.has(a.id)) continue;
          const ab = sub(endPos, c.pos);
          const lenSq = ab.x * ab.x + ab.y * ab.y;
          const t = Math.max(0, Math.min(1, ((a.pos.x - c.pos.x) * ab.x + (a.pos.y - c.pos.y) * ab.y) / lenSq));
          const proj = add(c.pos, scale(ab, t));
          if (dist(proj, a.pos) > 120 + a.radius) continue;
          healed.add(a.id);
          match.heal(a, healAmt, c.id);
          radiance(match, c, a);
        }
      }
    },
    dawnpriest_w: {
      execute(match, c, rank, _targetPos, target) {
        const ally = requireAlly(match, c, target, 750);
        const healAmt = r([70, 110, 150, 190, 230], rank) + c.stats.abilityPower * 0.5;
        const shield = r([50, 80, 110, 140, 170], rank) + c.stats.abilityPower * 0.35;
        match.heal(ally, healAmt, c.id);
        match.addShield(ally, shield, 3, c.id);
        radiance(match, c, ally);
        match.vfx({ kind: "blessing", pos: ally.pos, entityId: ally.id, team: c.team, color: "#fff8e0" });
      }
    },
    dawnpriest_e: {
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 800);
        match.spawnZone({
          visualId: "consecrate",
          owner: c,
          pos: center,
          radius: 350,
          durationSec: 4,
          grantsVision: true,
          onTickInside: (target) => {
            match.applyCC(target, "slow", 0.3, c.id, 0.3);
          }
        });
        match.spawnZone({
          visualId: "consecrate_ally",
          owner: c,
          pos: center,
          radius: 350,
          durationSec: 4,
          targetsAllies: true,
          onTickInside: (target) => {
            match.addBuff(target, {
              id: "dawnpriest_consecrate",
              name: "Consecrated",
              sourceId: c.id,
              stacks: 1,
              maxStacks: 1,
              statMods: {},
              durationSec: 0.5,
              data: { percentMoveSpeed: 0.1 + rank * 0.02 }
            });
          }
        });
        match.vfx({ kind: "consecrate", pos: center, radius: 350, team: c.team, durationMs: 4000, color: "#f0d68a" });
      }
    },
    dawnpriest_r: {
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 1000);
        const healAmt = r([250, 400, 550], rank) + c.stats.abilityPower * 0.8;
        for (const a of match.alliesInRadius(center, 500, c.team)) {
          match.heal(a, healAmt, c.id);
          a.ccs = a.ccs.filter((cc) => cc.type === "knockup" || cc.type === "suppress" || cc.type === "airborne");
          radiance(match, c, a);
          match.addShield(a, healAmt * 0.3, 3, c.id);
        }
        match.vfx({ kind: "dawnbreak", pos: center, radius: 500, team: c.team, durationMs: 1500, color: "#fff8e0" });
      }
    }
  }
};

// ===========================================================================
// HEXWARDEN PELL — trap-based zone control support
// ===========================================================================

const hexwarden: ChampionModule = {
  championId: "hexwarden",
  hooks: {
    onTick(match, c) {
      if (match.tick % secToTicks(10) !== 0) return;
      const cur = c.abilityState.cunning ?? 0;
      if (cur < 3) c.abilityState.cunning = cur + 1;
    }
  },
  abilities: {
    hexwarden_q: {
      canCast: (_match, c) => (c.abilityState.cunning ?? 0) > 0,
      execute(match, c, rank, targetPos) {
        c.abilityState.cunning = Math.max(0, (c.abilityState.cunning ?? 0) - 1);
        const pos = match.clampRange(c.pos, targetPos ?? c.pos, 900);
        const armTick = match.tick + secToTicks(1.5);
        const dmg = r([60, 90, 120, 150, 180], rank) + c.stats.abilityPower * 0.4;
        match.spawnZone({
          visualId: "hex_trap",
          owner: c,
          pos,
          radius: 130,
          durationSec: 120,
          data: { isTrap: 1, armTick },
          onTickInside: (target) => {
            if (match.tick < armTick) return;
            if (!isChampion(target)) return;
            const z = match.zones.find((zz) => zz.data?.isTrap && dist(zz.pos, pos) < 5);
            if (z) z.endTick = match.tick;
            match.applyCC(target, "root", 1.75, c.id);
            match.dealDamage(c, target, dmg, "magic", { isAbility: true, abilityId: "hexwarden_q" });
            match.addBuff(target, {
              id: "hexwarden_snared",
              name: "Trapped",
              sourceId: c.id,
              stacks: 1,
              maxStacks: 1,
              statMods: {},
              durationSec: 4,
              data: { revealed: 1, trapped: 1 }
            });
            match.vfx({ kind: "trap_trigger", pos, radius: 130, entityId: target.id, team: c.team, color: "#5fb08a" });
          }
        });
        match.vfx({ kind: "trap_place", pos, radius: 130, team: c.team, color: "#5fb08a" });
      }
    },
    hexwarden_w: {
      execute(match, c, rank, targetPos) {
        const dmg = r([70, 110, 150, 190, 230], rank) + c.stats.abilityPower * 0.6;
        match.spawnProjectile({
          visualId: "hex_bolt",
          owner: c,
          targetPos: targetPos ?? c.pos,
          speed: 1800,
          radius: 60,
          maxDistance: 850,
          maxHits: 1,
          onHit: (e) => {
            const trapped = e.getBuff("hexwarden_snared") !== undefined;
            abilityDamage(match, c, e, dmg * (trapped ? 2 : 1), "magic", "hexwarden_w");
          }
        });
      }
    },
    hexwarden_e: {
      execute(match, c, rank) {
        match.addBuff(c, {
          id: "hexwarden_scamper",
          name: "Scamper",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: {},
          durationSec: 2,
          data: { percentMoveSpeed: r([0.3, 0.35, 0.4, 0.45, 0.5], rank), ghosted: 1 }
        });
        match.vfx({ kind: "scamper", pos: c.pos, entityId: c.id, team: c.team, color: "#d0f0c0" });
      }
    },
    hexwarden_r: {
      execute(match, c, rank, targetPos) {
        const center = match.clampRange(c.pos, targetPos ?? c.pos, 1100);
        const dmg = r([150, 250, 350], rank) + c.stats.abilityPower * 0.7;
        match.spawnZone({
          visualId: "grand_snare",
          owner: c,
          pos: center,
          radius: 400,
          durationSec: 0.35,
          grantsVision: true,
          onExpire: () => {
            for (const e of match.enemiesInRadius(center, 400, c.team, { champsOnly: false })) {
              abilityDamage(match, c, e, dmg, "magic", "hexwarden_r");
              match.applyCC(e, "root", 2, c.id);
              if (isChampion(e)) {
                match.addBuff(e, {
                  id: "hexwarden_netted",
                  name: "Netted",
                  sourceId: c.id,
                  stacks: 1,
                  maxStacks: 1,
                  statMods: {},
                  durationSec: 4,
                  data: { revealed: 1 }
                });
              }
            }
            match.vfx({ kind: "grand_snare", pos: center, radius: 400, team: c.team, color: "#5fb08a" });
          }
        });
      }
    }
  }
};

export const SUPPORT_MODULES: ChampionModule[] = [chainwarden, dawnpriest, hexwarden];
