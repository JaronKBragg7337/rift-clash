import {
  LaneId,
  RIFT_MAP,
  Role,
  Team,
  Vec2,
  add,
  clamp,
  dist,
  normalize,
  scale,
  sub
} from "@riftclash/shared";
import { CombatEntity } from "../game/entity";
import { buyItem, castAbility, castSummoner, issueAttack, issueMove, levelUpAbility, placeWard, startRecall, useTrinket } from "../game/commands";
import { CHAMPION_BUILD_OVERRIDES, RECOMMENDED_BUILDS, getItem, upgradeCost } from "../game/items/data";
import { Match, secToTicks, ticksToSec } from "../game/match";
import { AbilityKey, Champion, Structure, isChampion, isMinion, isMonster, isStructure } from "../game/units";
import { attackRangeBetween } from "../game/simulate";
import { mitigate } from "../game/stats";

export type Difficulty = "easy" | "medium" | "hard";

interface DifficultyProfile {
  /** Ticks between AI decisions — higher is slower/dumber. */
  thinkInterval: number;
  /** Chance per decision to skip a good ability cast. */
  abilityMissChance: number;
  /** Aim error in world units for skillshots. */
  aimError: number;
  /** How well it predicts target movement (0 = none, 1 = perfect lead). */
  leadFactor: number;
  /** Threshold below which it retreats (fraction of max HP). */
  retreatHp: number;
  /** Accuracy of last-hitting (chance to attempt the killing blow correctly). */
  lastHitSkill: number;
  /** Reaction delay before responding to danger, in ticks. */
  reactionTicks: number;
  /** Willingness to take fights / dive. */
  aggression: number;
}

const PROFILES: Record<Difficulty, DifficultyProfile> = {
  easy: {
    thinkInterval: 9,
    abilityMissChance: 0.45,
    aimError: 220,
    leadFactor: 0,
    retreatHp: 0.42,
    lastHitSkill: 0.35,
    reactionTicks: 24,
    aggression: 0.4
  },
  medium: {
    thinkInterval: 5,
    abilityMissChance: 0.18,
    aimError: 90,
    leadFactor: 0.5,
    retreatHp: 0.3,
    lastHitSkill: 0.7,
    reactionTicks: 12,
    aggression: 0.7
  },
  hard: {
    thinkInterval: 3,
    abilityMissChance: 0.04,
    aimError: 25,
    leadFactor: 0.95,
    retreatHp: 0.24,
    lastHitSkill: 0.95,
    reactionTicks: 5,
    aggression: 1.0
  }
};

type BotGoal =
  | { kind: "lane"; lane: LaneId }
  | { kind: "farm_jungle"; campId: string }
  | { kind: "gank"; lane: LaneId }
  | { kind: "objective"; campId: string }
  | { kind: "group"; pos: Vec2 }
  | { kind: "push"; lane: LaneId }
  | { kind: "defend"; pos: Vec2 }
  | { kind: "recall" }
  | { kind: "retreat" };

const JUNGLE_ROUTE_ORDER = ["blue_buff", "gromp", "wolves", "raptors", "red_buff", "krugs"];

export class BotController {
  private profile: DifficultyProfile;
  private goal: BotGoal;
  private lastThinkTick = 0;
  private lastShopTick = -1000;
  private buildIndex = 0;
  private buildList: string[];
  private skillOrder: AbilityKey[];
  private skillIndex = 0;
  private nextWardTick = 0;
  private dangerSeenTick = -1000;
  private lastGankTick = -1000;
  private retreatUntilTick = 0;
  private lastThreatCenter: Vec2 = { x: 0, y: 0 };
  private goalUntilTick = 0;
  /** Diagnostic: decisions taken per state, used by the headless sim tool. */
  stateCounts: Record<string, number> = {};

  private note(state: string) {
    this.stateCounts[state] = (this.stateCounts[state] ?? 0) + 1;
  }

  constructor(
    private match: Match,
    public champ: Champion,
    difficulty: Difficulty
  ) {
    this.profile = PROFILES[difficulty];
    this.goal = { kind: "lane", lane: this.homeLane() };
    this.buildList = this.makeBuildList();
    this.skillOrder = this.makeSkillOrder();
  }

  private homeLane(): LaneId {
    switch (this.champ.role) {
      case "top":
        return "top";
      case "mid":
        return "mid";
      case "adc":
      case "support":
        return "bot";
      default:
        return "mid";
    }
  }

  private makeBuildList(): string[] {
    const rec = RECOMMENDED_BUILDS[this.champ.role as Role];
    const override = CHAMPION_BUILD_OVERRIDES[this.champ.def.id];
    const core = override?.core ?? rec.core;
    const starter = override?.starter ?? rec.starter;
    return [...starter, ...core, ...rec.situational];
  }

  private makeSkillOrder(): AbilityKey[] {
    // Max the primary damage ability first, take one point in the others,
    // and take R whenever it becomes available.
    const primary: AbilityKey = this.champ.role === "support" ? "W" : "Q";
    const secondary: AbilityKey = this.champ.role === "support" ? "Q" : "E";
    const tertiary: AbilityKey = this.champ.role === "support" ? "E" : "W";
    const order: AbilityKey[] = [primary, secondary, tertiary];
    const out: AbilityKey[] = [];
    for (let level = 1; level <= 18; level++) {
      if (level === 6 || level === 11 || level === 16) {
        out.push("R");
        continue;
      }
      // Fill: primary to 5, then secondary, then tertiary.
      const counts = { Q: 0, W: 0, E: 0, R: 0 } as Record<AbilityKey, number>;
      for (const s of out) counts[s]++;
      let picked: AbilityKey = primary;
      if (counts[primary] < 5 && (counts[secondary] >= 1 || counts[primary] < 1 || level > 4)) picked = primary;
      if (counts[secondary] < 1) picked = secondary;
      else if (counts[tertiary] < 1) picked = tertiary;
      else if (counts[primary] < 5) picked = primary;
      else if (counts[secondary] < 5) picked = secondary;
      else picked = tertiary;
      out.push(picked);
    }
    void order;
    return out;
  }

  update() {
    const m = this.match;
    const c = this.champ;
    if (!c.alive) return;
    if (m.tick - this.lastThinkTick < this.profile.thinkInterval) return;
    this.lastThinkTick = m.tick;

    this.spendSkillPoints();
    this.shopIfPossible();

    // Combat evaluation always runs; it may override the current goal.
    const threat = this.assessThreat();
    if (threat.shouldRetreat) {
      // Commit to the retreat for a moment: re-evaluating every tick makes the
      // bot oscillate on the edge of the danger zone and walk back into it.
      this.retreatUntilTick = m.tick + secToTicks(2.5);
      this.lastThreatCenter = threat.threatCenter;
      this.dangerSeenTick = m.tick;
    }
    if (m.tick < this.retreatUntilTick) {
      this.note("retreat");
      this.retreat(this.lastThreatCenter);
      return;
    }

    if (m.tick - this.dangerSeenTick < this.profile.reactionTicks) {
      this.note("stunned_by_reaction");
      return;
    }

    const combatTarget = this.pickCombatTarget();
    if (combatTarget) {
      this.note(isChampion(combatTarget) ? "fight_champion" : "last_hit");
      this.fight(combatTarget);
      return;
    }

    this.updateGoal();
    this.note(`goal_${this.goal.kind}`);
    this.executeGoal();
  }

  // -------------------------------------------------------------------------
  // Progression
  // -------------------------------------------------------------------------

  private spendSkillPoints() {
    const c = this.champ;
    while (c.abilityPoints > 0 && this.skillIndex < this.skillOrder.length) {
      const slot = this.skillOrder[this.skillIndex];
      const res = levelUpAbility(this.match, c, slot);
      if (res.ok) {
        this.skillIndex++;
        continue;
      }
      // Try any other legal ability if the planned one is blocked.
      let advanced = false;
      for (const alt of ["Q", "W", "E", "R"] as AbilityKey[]) {
        if (levelUpAbility(this.match, c, alt).ok) {
          advanced = true;
          break;
        }
      }
      if (!advanced) break;
    }
  }

  private shopIfPossible() {
    const m = this.match;
    const c = this.champ;
    if (dist(c.pos, m.shopPos(c.team)) > 900) return;
    if (m.tick - this.lastShopTick < secToTicks(0.5)) return;
    this.lastShopTick = m.tick;

    // Always keep a trinket.
    if (!c.trinket) buyItem(m, c, c.role === "support" ? "warding_trinket" : "warding_trinket");

    let guard = 0;
    while (guard++ < 8 && this.buildIndex < this.buildList.length) {
      const targetId = this.buildList[this.buildIndex];
      const item = getItem(targetId);
      if (!item) {
        this.buildIndex++;
        continue;
      }
      const owned = c.items.filter((i) => i !== null).map((i) => i!.id);
      const price = upgradeCost(item, owned);
      if (c.gold < price) {
        // Buy the cheapest missing component instead.
        const component = item.buildsFrom
          .map((id) => getItem(id))
          .filter((x): x is NonNullable<typeof x> => x !== null)
          .filter((x) => !owned.includes(x.id))
          .sort((a, b) => a.cost - b.cost)[0];
        if (component && c.gold >= component.cost && c.items.some((i) => i === null)) {
          if (!buyItem(m, c, component.id).ok) break;
          continue;
        }
        break;
      }
      const res = buyItem(m, c, targetId);
      if (!res.ok) break;
      this.buildIndex++;
    }

    // Top up potions early.
    if (c.gold >= 50 && c.level < 9 && c.items.some((i) => i === null) && !c.hasItem("health_potion")) {
      buyItem(m, c, "health_potion");
    }
  }

  // -------------------------------------------------------------------------
  // Threat assessment
  // -------------------------------------------------------------------------

  private assessThreat(): { shouldRetreat: boolean; threatCenter: Vec2 } {
    const m = this.match;
    const c = this.champ;
    const nearbyEnemies = m.champions.filter(
      (e) => e.team !== c.team && e.alive && dist(e.pos, c.pos) < 1500 && m.canTeamSee(c.team, e)
    );
    const nearbyAllies = m.champions.filter((a) => a.team === c.team && a.alive && dist(a.pos, c.pos) < 1400);

    const hpFrac = c.hp / c.maxHp;
    let shouldRetreat = false;
    const center = { x: 0, y: 0 };
    for (const e of nearbyEnemies) {
      center.x += e.pos.x;
      center.y += e.pos.y;
    }
    if (nearbyEnemies.length > 0) {
      center.x /= nearbyEnemies.length;
      center.y /= nearbyEnemies.length;
    } else {
      center.x = c.pos.x;
      center.y = c.pos.y;
    }

    if (hpFrac < this.profile.retreatHp && nearbyEnemies.length > 0) shouldRetreat = true;
    if (nearbyEnemies.length >= nearbyAllies.length + 2 && hpFrac < 0.8) shouldRetreat = true;

    // A tower currently shooting us out-damages anything we gain by staying.
    const towerOnMe = m.structures.find((s) => s.team !== c.team && s.alive && s.attackRange > 0 && s.targetId === c.id);
    if (towerOnMe) {
      shouldRetreat = true;
      center.x = towerOnMe.pos.x;
      center.y = towerOnMe.pos.y;
    }

    // Standing in tower range without a minion wave to absorb shots.
    const enemyTower = m.structures.find(
      (s) => s.team !== c.team && s.alive && s.attackRange > 0 && dist(s.pos, c.pos) < s.attackRange + 100
    );
    if (enemyTower) {
      const friendlyMinions = m.minions.filter((mi) => mi.team === c.team && mi.alive && dist(mi.pos, enemyTower.pos) < enemyTower.attackRange);
      if (friendlyMinions.length === 0 && hpFrac < 0.9) {
        shouldRetreat = true;
        center.x = enemyTower.pos.x;
        center.y = enemyTower.pos.y;
      }
    }

    // Losing a fight to a jungle camp is a pure waste of a life.
    const campHitters = m.monsters.filter((mo) => mo.alive && mo.targetId === c.id && dist(mo.pos, c.pos) < 900);
    if (campHitters.length > 0 && hpFrac < 0.32) {
      shouldRetreat = true;
      center.x = campHitters[0].pos.x;
      center.y = campHitters[0].pos.y;
    }

    if (hpFrac < 0.2) shouldRetreat = true;
    return { shouldRetreat, threatCenter: center };
  }

  private retreat(threatCenter: Vec2) {
    const m = this.match;
    const c = this.champ;
    // Use escape tools when in serious danger.
    if (c.hp / c.maxHp < 0.25) {
      const away = add(c.pos, scale(normalize(sub(c.pos, threatCenter)), 400));
      if (c.summoners.includes("flash") && m.tick >= c.cooldowns[c.summoners[0] === "flash" ? "summoner1" : "summoner2"]) {
        const slot = c.summoners[0] === "flash" ? 1 : 2;
        if (m.champions.some((e) => e.team !== c.team && e.alive && dist(e.pos, c.pos) < 600)) {
          castSummoner(m, c, slot as 1 | 2, away);
        }
      }
      const healSlot = c.summoners.indexOf("heal");
      if (healSlot >= 0) castSummoner(m, c, (healSlot + 1) as 1 | 2);
      const barrierSlot = c.summoners.indexOf("barrier");
      if (barrierSlot >= 0) castSummoner(m, c, (barrierSlot + 1) as 1 | 2);
    }

    const home = m.fountainPos(c.team);
    const dir = normalize(sub(home, c.pos));
    const dest = add(c.pos, scale(dir, 1400));
    issueMove(m, c, dest, false);

    // Recall once safely away.
    if (c.hp / c.maxHp < 0.4 && m.champions.every((e) => e.team === c.team || !e.alive || dist(e.pos, c.pos) > 1800)) {
      if (!c.isRecalling) startRecall(m, c);
    }
  }

  // -------------------------------------------------------------------------
  // Combat
  // -------------------------------------------------------------------------

  private pickCombatTarget(): CombatEntity | null {
    const m = this.match;
    const c = this.champ;

    // Securing a last hit always beats chasing — CS is the main gold source.
    const lastHit = this.findLastHit();
    if (lastHit) return lastHit;

    // Engaging is gated on winning the local fight, otherwise bots perma-chase
    // through lane and feed instead of farming.
    const engageRange = c.stats.attackRange + 300 + this.profile.aggression * 250;
    let best: CombatEntity | null = null;
    let bestScore = -Infinity;
    for (const e of m.champions) {
      if (e.team === c.team || !e.alive || !m.canTeamSee(c.team, e)) continue;
      const d = dist(e.pos, c.pos);
      if (d > engageRange) continue;
      if (!this.shouldEngage(e)) continue;
      const hpFrac = e.hp / e.maxHp;
      let score = 1000 - d / 3 + (1 - hpFrac) * 700 * this.profile.aggression;
      if (hpFrac < 0.3) score += 500;
      if (e.role === "adc" || e.role === "mid") score += 120;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  private findLastHit(): CombatEntity | null {
    const m = this.match;
    const c = this.champ;
    const reach = c.stats.attackRange + 220;
    const candidates: CombatEntity[] = [
      ...m.minions.filter((mi) => mi.team !== c.team && mi.alive && dist(mi.pos, c.pos) < reach),
      ...m.monsters.filter((mo) => mo.alive && !mo.isEpic && dist(mo.pos, c.pos) < reach)
    ];
    // Estimate post-mitigation damage, otherwise the bot swings at minions it
    // cannot actually execute and a friendly minion steals the gold.
    const killable = candidates.filter((e) => e.hp <= mitigate(c.stats.attackDamage, e.stats.armor) * 1.05);
    if (killable.length === 0) return null;
    if (Math.random() > this.profile.lastHitSkill) return null;
    return killable.sort((a, b) => a.hp - b.hp)[0];
  }

  /**
   * Local strength comparison. Bots only commit when they have a numbers or
   * health advantage, a kill is close, or they're already being attacked.
   */
  private shouldEngage(target: Champion): boolean {
    const m = this.match;
    const c = this.champ;
    const hpFrac = c.hp / c.maxHp;
    const targetHpFrac = target.hp / target.maxHp;

    // Never dive a live enemy tower without a minion wave to soak it.
    const tower = m.structures.find(
      (s) => s.team !== c.team && s.alive && s.attackRange > 0 && dist(s.pos, target.pos) < s.attackRange
    );
    if (tower) {
      const cover = m.minions.filter((mi) => mi.team === c.team && mi.alive && dist(mi.pos, tower.pos) < tower.attackRange).length;
      if (cover === 0 && targetHpFrac > 0.25) return false;
    }

    const strength = (x: Champion) => (x.hp / x.maxHp) * (1 + x.level * 0.12);
    let allyPower = strength(c);
    let enemyPower = strength(target);
    for (const a of m.champions) {
      if (!a.alive || a.id === c.id) continue;
      const d = dist(a.pos, target.pos);
      if (d > 1300) continue;
      if (a.team === c.team) allyPower += strength(a);
      else if (a.id !== target.id) enemyPower += strength(a);
    }

    // Already committed: if they're hitting us, fight back rather than walking away.
    const beingAttacked = target.autoAttackTargetId === c.id || c.recentDamagers.has(target.id);
    if (beingAttacked && hpFrac > this.profile.retreatHp * 1.3) return true;

    // Clear kill opportunity.
    if (targetHpFrac < 0.35 && hpFrac > 0.45) return true;

    const advantage = allyPower / Math.max(0.1, enemyPower);
    const required = 1.15 - this.profile.aggression * 0.25;
    return advantage >= required && hpFrac > 0.5;
  }

  private fight(target: CombatEntity) {
    const m = this.match;
    const c = this.champ;
    const d = dist(c.pos, target.pos);
    const range = attackRangeBetween(c, target);

    if (isChampion(target)) this.tryAbilities(target);

    // Kiting: ranged champions back off when the enemy closes in.
    const isRanged = c.stats.attackRange > 400;
    if (isRanged && isChampion(target) && d < range * 0.55 && c.hp / c.maxHp < 0.75) {
      const away = add(c.pos, scale(normalize(sub(c.pos, target.pos)), 500));
      issueMove(m, c, away, false);
      return;
    }

    if (d <= range) {
      issueAttack(m, c, target.id);
    } else {
      issueAttack(m, c, target.id);
    }
  }

  private tryAbilities(target: Champion) {
    const m = this.match;
    const c = this.champ;
    if (c.isSilenced(m.tick) || c.cast) return;

    const aimPos = this.predictPosition(target);
    for (const slot of ["R", "Q", "W", "E"] as AbilityKey[]) {
      if (c.abilityRanks[slot] <= 0) continue;
      if (m.tick < c.cooldowns[slot]) continue;
      if (Math.random() < this.profile.abilityMissChance) continue;

      const def = c.def.abilities[slot];
      const range = def.range ?? 600;
      const d = dist(c.pos, target.pos);

      // Ultimates are reserved for meaningful moments.
      if (slot === "R") {
        const worthIt = target.hp / target.maxHp < 0.55 || m.champions.filter((e) => e.team !== c.team && e.alive && dist(e.pos, c.pos) < 800).length >= 2;
        if (!worthIt) continue;
      }

      if (def.castType === "self" || def.castType === "toggle") {
        if (d < Math.max(600, range)) castAbility(m, c, slot);
        continue;
      }
      if (def.castType === "targeted") {
        if (d <= range) castAbility(m, c, slot, undefined, target.id);
        continue;
      }
      if (d <= range * 1.05) {
        castAbility(m, c, slot, aimPos);
      }
    }

    // Ignite for the kill.
    const igniteSlot = c.summoners.indexOf("ignite");
    if (igniteSlot >= 0 && target.hp < 120 + c.level * 22 && dist(c.pos, target.pos) < 600) {
      castSummoner(m, c, (igniteSlot + 1) as 1 | 2, undefined, target.id);
    }
    const exhaustSlot = c.summoners.indexOf("exhaust");
    if (exhaustSlot >= 0 && c.hp / c.maxHp < 0.5 && dist(c.pos, target.pos) < 600) {
      castSummoner(m, c, (exhaustSlot + 1) as 1 | 2, undefined, target.id);
    }
  }

  /** Lead the target's movement, degraded by difficulty. */
  private predictPosition(target: Champion): Vec2 {
    const lead = this.profile.leadFactor;
    let predicted = { ...target.pos };
    if (target.move.path.length > 0) {
      const dir = normalize(sub(target.move.path[0], target.pos));
      const travelTime = dist(this.champ.pos, target.pos) / 1600;
      predicted = add(target.pos, scale(dir, target.stats.moveSpeed * travelTime * lead));
    }
    const err = this.profile.aimError;
    return {
      x: predicted.x + (Math.random() - 0.5) * err,
      y: predicted.y + (Math.random() - 0.5) * err
    };
  }

  // -------------------------------------------------------------------------
  // Macro goals
  // -------------------------------------------------------------------------

  /** Minimum seconds a goal is committed to before it can be reconsidered. */
  private static GOAL_DURATION: Record<BotGoal["kind"], number> = {
    lane: 5,
    farm_jungle: 12,
    gank: 9,
    objective: 12,
    group: 5,
    push: 7,
    defend: 6,
    recall: 4,
    retreat: 3
  };

  private setGoal(g: BotGoal) {
    this.goal = g;
    this.goalUntilTick = this.match.tick + secToTicks(BotController.GOAL_DURATION[g.kind] ?? 5);
  }

  /** A goal whose subject no longer exists should be abandoned immediately. */
  private goalStillValid(): boolean {
    const m = this.match;
    switch (this.goal.kind) {
      case "farm_jungle":
      case "objective": {
        const campId = this.goal.campId;
        return m.monsters.some((mo) => mo.campId === campId && mo.alive);
      }
      case "push": {
        const lane = this.goal.lane;
        return m.structures.some((s) => s.team !== this.champ.team && s.alive && s.vulnerable && s.lane === lane);
      }
      default:
        return true;
    }
  }

  private updateGoal() {
    const m = this.match;
    const c = this.champ;
    const minutes = ticksToSec(m.tick) / 60;

    // A structure about to fall always interrupts whatever we were doing.
    const threatened = this.findThreatenedStructure();
    const critical =
      threatened &&
      (threatened.structureType === "nexus" ||
        threatened.structureType === "inhibitor" ||
        threatened.structureType === "nexus_tower" ||
        threatened.hp / threatened.maxHp < 0.35);
    if (critical && threatened) {
      this.setGoal({ kind: "defend", pos: threatened.pos });
      return;
    }

    // Otherwise stay committed: re-deciding every think tick makes the bot
    // oscillate between destinations and never arrive at any of them.
    if (m.tick < this.goalUntilTick && this.goalStillValid()) return;

    if (c.hp / c.maxHp < 0.35 && dist(c.pos, m.fountainPos(c.team)) < 1200) {
      this.setGoal({ kind: "lane", lane: this.homeLane() });
      return;
    }

    const epicGoal = this.considerObjective(minutes);
    if (epicGoal) {
      this.setGoal(epicGoal);
      return;
    }

    if (threatened) {
      this.setGoal({ kind: "defend", pos: threatened.pos });
      return;
    }

    if (c.role === "jungle") {
      const gank = this.considerGank();
      if (gank) {
        this.setGoal(gank);
        return;
      }
      // Only start a camp with enough health to finish it.
      if (c.hp / c.maxHp > 0.45) {
        const camp = this.nextJungleCamp();
        if (camp) {
          this.setGoal({ kind: "farm_jungle", campId: camp });
          return;
        }
      }
    }

    // Mid game: group and push with the team.
    if (minutes > 14) {
      const allies = m.champions.filter((a) => a.team === c.team && a.alive);
      const center = allies.reduce((acc, a) => add(acc, a.pos), { x: 0, y: 0 });
      const groupPos = { x: center.x / Math.max(1, allies.length), y: center.y / Math.max(1, allies.length) };
      const grouped = allies.filter((a) => dist(a.pos, groupPos) < 2200).length;
      // Push once the team is actually together, otherwise regroup first.
      this.setGoal(grouped >= 3 ? { kind: "push", lane: this.bestPushLane() } : { kind: "group", pos: groupPos });
      return;
    }

    this.setGoal({ kind: "lane", lane: this.homeLane() });
  }

  private considerObjective(minutes: number): BotGoal | null {
    const m = this.match;
    const c = this.champ;
    if (minutes < 5) return null;
    const aliveAllies = m.champions.filter((a) => a.team === c.team && a.alive).length;
    const aliveEnemies = m.champions.filter((a) => a.team !== c.team && a.alive).length;
    if (aliveAllies < aliveEnemies) return null;

    for (const campId of ["baron", "dragon"]) {
      const monsters = m.monsters.filter((mo) => mo.campId === campId && mo.alive);
      if (monsters.length === 0) continue;
      const pit = monsters[0].pos;
      // Only contest if the team is nearby or already fighting it.
      const alliesNear = m.champions.filter((a) => a.team === c.team && a.alive && dist(a.pos, pit) < 3000).length;
      const wantsIt = campId === "baron" ? minutes > 20 && alliesNear >= 3 : alliesNear >= 2 || c.role === "jungle";
      if (!wantsIt) continue;
      if (dist(c.pos, pit) > 6000) continue;
      return { kind: "objective", campId };
    }
    return null;
  }

  private findThreatenedStructure(): Structure | null {
    const m = this.match;
    const c = this.champ;
    let best: Structure | null = null;
    let bestScore = -Infinity;

    for (const s of m.structures) {
      if (s.team !== c.team || !s.alive) continue;
      const hpFrac = s.hp / s.maxHp;
      // An undamaged structure is not under threat, no matter who is standing near it.
      if (hpFrac > 0.92) continue;

      const enemyChamps = m.champions.filter((e) => e.team !== c.team && e.alive && dist(e.pos, s.pos) < 1300).length;
      const enemyMinions = m.minions.filter((mi) => mi.team !== c.team && mi.alive && dist(mi.pos, s.pos) < 850).length;
      const ourMinions = m.minions.filter((mi) => mi.team === c.team && mi.alive && dist(mi.pos, s.pos) < 850).length;
      // Our own wave holds an enemy wave off the tower; only an unopposed push is a threat.
      const wavePushing = enemyMinions >= 3 && ourMinions < enemyMinions;
      if (enemyChamps === 0 && !wavePushing) continue;

      // Don't collapse the whole team onto one lane.
      const defenders = m.champions.filter(
        (a) => a.team === c.team && a.alive && a.id !== c.id && dist(a.pos, s.pos) < 1600
      ).length;
      const needed = enemyChamps >= 3 ? 3 : enemyChamps >= 1 ? 2 : 1;
      if (defenders >= needed) continue;

      const critical = s.structureType === "nexus" || s.structureType === "inhibitor" || s.structureType === "nexus_tower";
      // Junglers keep farming unless the threat is real.
      if (c.role === "jungle" && !critical && hpFrac > 0.45 && enemyChamps === 0) continue;

      let score = (1 - hpFrac) * 1200 - dist(c.pos, s.pos) / 12 + enemyChamps * 200 + enemyMinions * 30;
      if (s.structureType === "nexus") score += 6000;
      if (s.structureType === "inhibitor") score += 2500;
      if (s.structureType === "nexus_tower") score += 1500;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  private considerGank(): BotGoal | null {
    const m = this.match;
    const c = this.champ;
    if (m.tick - this.lastGankTick < secToTicks(25)) return null;
    if (c.level < 3) return null;
    let bestLane: LaneId | null = null;
    let bestScore = 0;
    for (const lane of ["top", "mid", "bot"] as LaneId[]) {
      const lanePos = this.lanePosition(lane, 0.5);
      const enemies = m.champions.filter((e) => e.team !== c.team && e.alive && dist(e.pos, lanePos) < 2200);
      const allies = m.champions.filter((a) => a.team === c.team && a.alive && a.id !== c.id && dist(a.pos, lanePos) < 2200);
      if (enemies.length === 0 || allies.length === 0) continue;
      const gankable = enemies.filter((e) => e.hp / e.maxHp < 0.75).length;
      const travel = dist(c.pos, lanePos);
      const score = gankable * 400 + allies.length * 150 - travel / 8;
      if (score > bestScore) {
        bestScore = score;
        bestLane = lane;
      }
    }
    if (!bestLane) return null;
    this.lastGankTick = m.tick;
    return { kind: "gank", lane: bestLane };
  }

  private nextJungleCamp(): string | null {
    const m = this.match;
    const c = this.champ;
    const mine = JUNGLE_ROUTE_ORDER.map((t) => `${c.team}_${t}`);
    const enemyTeam: Team = c.team === "order" ? "chaos" : "order";
    const candidates = [...mine, ...JUNGLE_ROUTE_ORDER.map((t) => `${enemyTeam}_${t}`), "scuttle_top", "scuttle_bot"];
    let best: string | null = null;
    let bestScore = -Infinity;
    for (const campId of candidates) {
      const monsters = m.monsters.filter((mo) => mo.campId === campId && mo.alive);
      if (monsters.length === 0) continue;
      const isMine = campId.startsWith(c.team);
      const d = dist(c.pos, monsters[0].pos);
      const score = (isMine ? 400 : 0) - d / 6;
      if (score > bestScore) {
        bestScore = score;
        best = campId;
      }
    }
    return best;
  }

  private bestPushLane(): LaneId {
    const m = this.match;
    const c = this.champ;
    let best: LaneId = "mid";
    let bestScore = -Infinity;
    for (const lane of ["top", "mid", "bot"] as LaneId[]) {
      const enemyTowers = m.structures.filter((s) => s.team !== c.team && s.lane === lane && s.alive && s.vulnerable);
      if (enemyTowers.length === 0) continue;
      const tower = enemyTowers[0];
      const friendlyMinions = m.minions.filter((mi) => mi.team === c.team && mi.alive && dist(mi.pos, tower.pos) < 1500).length;
      const score = friendlyMinions * 100 - dist(c.pos, tower.pos) / 10 + (1 - tower.hp / tower.maxHp) * 300;
      if (score > bestScore) {
        bestScore = score;
        best = lane;
      }
    }
    return best;
  }

  /** A point along a lane, t=0 at our nexus, t=1 at the enemy nexus. */
  private lanePosition(lane: LaneId, t: number): Vec2 {
    const def = RIFT_MAP.lanes.find((l) => l.lane === lane)!;
    const pts = this.champ.team === "order" ? def.waypoints : [...def.waypoints].reverse();
    const idx = clamp(Math.floor(t * (pts.length - 1)), 0, pts.length - 2);
    const localT = t * (pts.length - 1) - idx;
    return {
      x: pts[idx].x + (pts[idx + 1].x - pts[idx].x) * localT,
      y: pts[idx].y + (pts[idx + 1].y - pts[idx].y) * localT
    };
  }

  private executeGoal() {
    const m = this.match;
    const c = this.champ;

    this.maybeWard();

    switch (this.goal.kind) {
      case "lane": {
        const target = this.laneObjectivePosition(this.goal.lane);
        this.moveAndFarm(target);
        break;
      }
      case "push": {
        const lane = this.goal.lane;
        const tower = m.structures
          .filter((s) => s.team !== c.team && s.alive && s.vulnerable && s.lane === lane)
          .sort((a, b) => dist(c.pos, a.pos) - dist(c.pos, b.pos))[0];
        if (!tower) {
          this.moveAndFarm(this.lanePosition(lane, 0.75));
          break;
        }
        if (dist(c.pos, tower.pos) < tower.radius + c.stats.attackRange + 60) {
          const friendlyMinions = m.minions.filter((mi) => mi.team === c.team && mi.alive && dist(mi.pos, tower.pos) < 900).length;
          // Diving a live tower without minion cover just feeds it.
          if (friendlyMinions > 0 || tower.attackRange === 0) issueAttack(m, c, tower.id);
          else issueMove(m, c, this.lanePosition(lane, 0.45), true);
        } else {
          issueMove(m, c, tower.pos, true);
        }
        break;
      }
      case "gank": {
        const pos = this.lanePosition(this.goal.lane, 0.5);
        issueMove(m, c, pos, true);
        break;
      }
      case "farm_jungle": {
        const monsters = m.monsters.filter((mo) => mo.campId === (this.goal as { campId: string }).campId && mo.alive);
        if (monsters.length === 0) {
          this.goal = { kind: "lane", lane: this.homeLane() };
          break;
        }
        const target = monsters.sort((a, b) => a.hp - b.hp)[0];
        if (dist(c.pos, target.pos) < c.stats.attackRange + target.radius + 50) {
          issueAttack(m, c, target.id);
          this.trySmite(target);
          this.useAbilitiesOnMonster(target);
        } else {
          issueMove(m, c, target.pos, true);
        }
        break;
      }
      case "objective": {
        const monsters = m.monsters.filter((mo) => mo.campId === (this.goal as { campId: string }).campId && mo.alive);
        if (monsters.length === 0) {
          this.goal = { kind: "lane", lane: this.homeLane() };
          break;
        }
        const target = monsters[0];
        if (dist(c.pos, target.pos) < c.stats.attackRange + target.radius + 60) {
          issueAttack(m, c, target.id);
          this.trySmite(target);
          this.useAbilitiesOnMonster(target);
        } else {
          issueMove(m, c, target.pos, true);
        }
        break;
      }
      case "group":
        this.moveAndFarm(this.goal.pos);
        break;
      case "defend":
        // Clearing the wave is the defence; standing on the tower is not.
        this.moveAndFarm(this.goal.pos);
        break;
      case "retreat":
        issueMove(m, c, m.fountainPos(c.team), false);
        break;
      case "recall":
        if (!c.isRecalling) startRecall(m, c);
        break;
    }
  }

  /** Where in the lane to stand: near the front-most friendly minion wave. */
  private laneObjectivePosition(lane: LaneId): Vec2 {
    const m = this.match;
    const c = this.champ;
    const laneMinions = m.minions.filter((mi) => mi.lane === lane && mi.alive);
    const mine = laneMinions.filter((mi) => mi.team === c.team);
    const theirs = laneMinions.filter((mi) => mi.team !== c.team);
    if (theirs.length > 0) {
      const closest = theirs.sort((a, b) => dist(a.pos, c.pos) - dist(b.pos, c.pos))[0];
      return closest.pos;
    }
    if (mine.length > 0) {
      const furthest = mine.sort((a, b) => dist(b.pos, m.fountainPos(c.team)) - dist(a.pos, m.fountainPos(c.team)))[0];
      return furthest.pos;
    }
    return this.lanePosition(lane, 0.45);
  }

  private moveAndFarm(target: Vec2) {
    const m = this.match;
    const c = this.champ;

    // Supports don't take farm; they shadow their ADC instead.
    if (c.role === "support") {
      const adc = m.champions.find((a) => a.team === c.team && a.alive && a.role === "adc");
      if (adc && dist(adc.pos, c.pos) < 4000) {
        const behind = add(adc.pos, scale(normalize(sub(m.fountainPos(c.team), adc.pos)), 200));
        issueMove(m, c, behind, true);
        return;
      }
    }

    const reach = c.stats.attackRange + 220;
    const nearby = m.minions.filter((mi) => mi.team !== c.team && mi.alive && dist(mi.pos, c.pos) < reach);

    if (nearby.length > 0) {
      const killable = nearby.filter((mi) => mi.hp <= c.stats.attackDamage * 1.15);
      if (killable.length > 0) {
        issueAttack(m, c, killable.sort((a, b) => a.hp - b.hp)[0].id);
        return;
      }
      // No last hit available: keep hitting the wave anyway so it pushes and
      // the bot is already in position when a minion drops into execute range.
      issueAttack(m, c, nearby.sort((a, b) => a.hp - b.hp)[0].id);
      // Use abilities to clear the wave once mana is comfortable.
      if (c.mp > c.maxMp * 0.55 && nearby.length >= 3) this.useWaveClear(nearby[0].pos);
      return;
    }

    // Nothing in range: walk to the wave with attack-move so we engage on arrival.
    issueMove(m, c, target, true);
  }

  private useWaveClear(pos: Vec2) {
    const m = this.match;
    const c = this.champ;
    if (c.cast || c.isSilenced(m.tick)) return;
    for (const slot of ["Q", "E", "W"] as AbilityKey[]) {
      if (c.abilityRanks[slot] <= 0) continue;
      if (m.tick < c.cooldowns[slot]) continue;
      const def = c.def.abilities[slot];
      if (def.castType === "targeted" || def.castType === "channel") continue;
      if (def.castType === "self" || def.castType === "toggle") continue;
      if (dist(c.pos, pos) > (def.range ?? 600)) continue;
      castAbility(m, c, slot, pos);
      return;
    }
  }

  private trySmite(target: CombatEntity) {
    const c = this.champ;
    const smiteSlot = c.summoners.indexOf("smite");
    if (smiteSlot < 0) return;
    if (!isMonster(target)) return;
    const dmg = 600 + c.level * 60;
    const isEpic = target.isEpic;
    // Smite epics only as a steal/secure; smite small camps freely to clear faster.
    if (isEpic && target.hp > dmg) return;
    if (!isEpic && target.hp > dmg * 1.1 && target.maxHp > dmg) return;
    castSummoner(this.match, c, (smiteSlot + 1) as 1 | 2, undefined, target.id);
  }

  private useAbilitiesOnMonster(target: CombatEntity) {
    const m = this.match;
    const c = this.champ;
    if (c.cast || c.isSilenced(m.tick)) return;
    for (const slot of ["Q", "W", "E"] as AbilityKey[]) {
      if (c.abilityRanks[slot] <= 0) continue;
      if (m.tick < c.cooldowns[slot]) continue;
      if (c.mp < (c.def.abilities[slot].cost[c.abilityRanks[slot] - 1] ?? 0) + c.maxMp * 0.15) continue;
      const def = c.def.abilities[slot];
      if (def.castType === "targeted") castAbility(m, c, slot, undefined, target.id);
      else if (def.castType === "self" || def.castType === "toggle") castAbility(m, c, slot);
      else castAbility(m, c, slot, target.pos);
      return;
    }
  }

  private maybeWard() {
    const m = this.match;
    const c = this.champ;
    if (m.tick < this.nextWardTick) return;
    if (!c.trinket) return;
    if (m.tick < (c.itemCooldowns[`trinket_${c.trinket.id}`] ?? 0)) return;
    // Ward river/objective approaches when nearby.
    const spots: Vec2[] = [
      RIFT_MAP.jungleCamps.find((x) => x.id === "dragon")!.pos,
      RIFT_MAP.jungleCamps.find((x) => x.id === "baron")!.pos,
      RIFT_MAP.jungleCamps.find((x) => x.id === "scuttle_top")!.pos,
      RIFT_MAP.jungleCamps.find((x) => x.id === "scuttle_bot")!.pos
    ];
    const spot = spots.find((s) => dist(s, c.pos) < 1400);
    if (!spot) return;
    placeWard(m, c, spot, false);
    c.itemCooldowns[`trinket_${c.trinket.id}`] = m.tick + secToTicks(90);
    this.nextWardTick = m.tick + secToTicks(20);
  }
}
