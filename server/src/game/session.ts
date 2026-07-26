import {
  ChampionSnapshot,
  ClientMessage,
  GOLD_PASSIVE_PER_SEC,
  GameSnapshot,
  ItemSlotState,
  JungleMonsterSnapshot,
  KillFeedEvent,
  MAX_LEVEL,
  MinionSnapshot,
  ObjectiveTimers,
  PostGameStats,
  ProjectileSnapshot,
  RIFT_MAP,
  Role,
  ScoreboardEntry,
  StructureSnapshot,
  Team,
  TICK_RATE,
  Vec2,
  WardSnapshot,
  XP_TO_LEVEL,
  dist
} from "@riftclash/shared";
import { BotController, Difficulty } from "../ai/bot";
import { applyClientCommand, buyItem, useItemActive } from "./commands";
import { getChampionDef, registerChampionModules } from "./champions";
import { registerItemHooks } from "./items/impl";
import { RECOMMENDED_BUILDS } from "./items/data";
import { JungleManager } from "./jungle";
import { Match, VfxEvent, FloatingNumber, secToTicks, ticksToSec } from "./match";
import { MinionManager } from "./minions";
import { stepSimulation } from "./simulate";
import { StructureManager } from "./structures";
import { defaultSummonersFor } from "./summoners";
import { Champion, isChampion } from "./units";

export interface PlayerSlotConfig {
  playerId: string;
  playerName: string;
  team: Team;
  role: Role;
  championId: string;
  isBot: boolean;
  botDifficulty?: Difficulty;
  summoners?: [string, string];
}

export interface SessionSnapshotBundle {
  perPlayer: Map<string, GameSnapshot>;
  vfx: VfxEvent[];
  numbers: FloatingNumber[];
  events: KillFeedEvent[];
}

export class GameSession {
  match: Match;
  minions: MinionManager;
  jungle: JungleManager;
  structures: StructureManager;
  bots: BotController[] = [];
  playerChampions = new Map<string, Champion>();
  startedAt = Date.now();

  surrenderVotes: Record<Team, Set<string>> = { order: new Set(), chaos: new Set() };
  lastSurrenderVoteTick: Record<Team, number> = { order: -100000, chaos: -100000 };

  private lastPassiveGoldTick = 0;

  constructor(matchId: string, slots: PlayerSlotConfig[], botDifficulty: Difficulty = "medium") {
    this.match = new Match({ matchId, botDifficulty });
    registerChampionModules(this.match);
    registerItemHooks(this.match);
    this.structures = new StructureManager(this.match);
    this.minions = new MinionManager(this.match);
    this.jungle = new JungleManager(this.match);

    for (const slot of slots) this.addChampion(slot);
  }

  private addChampion(slot: PlayerSlotConfig) {
    const m = this.match;
    const def = getChampionDef(slot.championId);
    const spawn = m.grid.nearestWalkable(RIFT_MAP.fountain[slot.team]);
    const champ = new Champion(
      m.genId("ch"),
      slot.team,
      spawn,
      def,
      slot.playerId,
      slot.playerName,
      slot.isBot,
      slot.role
    );
    champ.summoners = slot.summoners ?? defaultSummonersFor(slot.role);
    champ.botDifficulty = slot.botDifficulty ?? "medium";
    champ.recomputeStats();
    champ.hp = champ.maxHp;
    champ.mp = champ.maxMp;
    if (def.resource === "energy") {
      champ.maxMp = 200;
      champ.mp = 200;
    } else if (def.resource === "fury") {
      champ.maxMp = 100;
      champ.mp = 0;
    }
    m.champions.push(champ);
    m.register(champ);
    this.playerChampions.set(slot.playerId, champ);

    // Everyone starts with a trinket and their recommended starting items.
    buyItem(m, champ, "warding_trinket");
    const starter = RECOMMENDED_BUILDS[slot.role].starter;
    for (const itemId of starter) buyItem(m, champ, itemId);

    if (slot.isBot) {
      this.bots.push(new BotController(m, champ, slot.botDifficulty ?? botDifficultyFallback(champ)));
    }
  }

  handleCommand(playerId: string, msg: ClientMessage) {
    const champ = this.playerChampions.get(playerId);
    if (!champ) return;
    if (this.match.finished || this.match.paused) return;
    if (msg.type === "use_trinket" || msg.type === "buy_item" || msg.type === "sell_item") {
      applyClientCommand(this.match, champ, msg);
      return;
    }
    applyClientCommand(this.match, champ, msg);
  }

  useItem(playerId: string, itemId: string, targetPos?: Vec2, targetEntityId?: string) {
    const champ = this.playerChampions.get(playerId);
    if (!champ) return;
    useItemActive(this.match, champ, itemId, targetPos, targetEntityId);
  }

  voteSurrender(playerId: string): { votes: number; needed: number; passed: boolean } | null {
    const champ = this.playerChampions.get(playerId);
    if (!champ) return null;
    const team = champ.team;
    const teamSize = this.match.champions.filter((c) => c.team === team).length;
    const needed = Math.ceil(teamSize * 0.6);
    this.surrenderVotes[team].add(playerId);
    const votes = this.surrenderVotes[team].size;
    if (votes >= needed) {
      this.match.finished = true;
      this.match.winner = team === "order" ? "chaos" : "order";
      this.match.pushEvent({ type: "system", text: `${team === "order" ? "Order" : "Chaos"} surrendered` });
      return { votes, needed, passed: true };
    }
    return { votes, needed, passed: false };
  }

  step() {
    const m = this.match;
    if (m.finished || m.paused) return;

    for (const bot of this.bots) bot.update();

    stepSimulation(m);

    this.minions.update();
    this.jungle.update();
    this.structures.update();
    this.awardPassiveGold();
    this.applyLevelFloor();
  }

  /** Passive gold trickle, starting at 1:50 like the real game. */
  private awardPassiveGold() {
    const m = this.match;
    if (ticksToSec(m.tick) < 110) return;
    if (m.tick - this.lastPassiveGoldTick < TICK_RATE) return;
    this.lastPassiveGoldTick = m.tick;
    for (const c of m.champions) m.giveGold(c, Math.round(GOLD_PASSIVE_PER_SEC));
  }

  /**
   * Prevents a champion from falling hopelessly behind: everyone gains a
   * trickle of XP so a fed lane can't leave a bot 8 levels down.
   */
  private applyLevelFloor() {
    const m = this.match;
    if (m.tick % secToTicks(20) !== 0) return;
    const highest = Math.max(...m.champions.map((c) => c.level));
    for (const c of m.champions) {
      if (c.level >= MAX_LEVEL) continue;
      if (highest - c.level >= 4) m.giveXp(c, 120);
    }
  }

  // -------------------------------------------------------------------------
  // Snapshots
  // -------------------------------------------------------------------------

  buildSnapshots(): SessionSnapshotBundle {
    const m = this.match;
    const perPlayer = new Map<string, GameSnapshot>();
    const scoreboard = this.buildScoreboard();
    const objectives = this.jungle.timers() as unknown as ObjectiveTimers;

    // Group by team so we only compute visibility filtering twice.
    const byTeam: Record<Team, Partial<GameSnapshot>> = {
      order: this.buildTeamView("order"),
      chaos: this.buildTeamView("chaos")
    };

    for (const [playerId, champ] of this.playerChampions) {
      if (champ.isBot) continue;
      const view = byTeam[champ.team];
      perPlayer.set(playerId, {
        tick: m.tick,
        timeSec: ticksToSec(m.tick),
        selfId: champ.id,
        self: this.championSnapshot(champ, true),
        champions: view.champions ?? [],
        minions: view.minions ?? [],
        jungleMonsters: view.jungleMonsters ?? [],
        projectiles: view.projectiles ?? [],
        wards: view.wards ?? [],
        structures: view.structures ?? [],
        events: [],
        scoreboard,
        teamGold: { ...m.teamGold },
        objectives,
        visibleTileMask: m.vision.encodeMask(champ.team),
        matchPhase: m.finished ? (m.winner === champ.team ? "victory" : "defeat") : "playing",
        winningTeam: m.winner ?? undefined
      });
    }

    const bundle: SessionSnapshotBundle = {
      perPlayer,
      vfx: m.pendingVfx.slice(),
      numbers: m.pendingNumbers.slice(),
      events: m.pendingEvents.slice()
    };
    m.pendingVfx.length = 0;
    m.pendingNumbers.length = 0;
    m.pendingEvents.length = 0;
    return bundle;
  }

  private buildTeamView(team: Team): Partial<GameSnapshot> {
    const m = this.match;
    const champions: ChampionSnapshot[] = [];
    for (const c of m.champions) {
      if (c.team !== team && !m.canTeamSee(team, c)) continue;
      champions.push(this.championSnapshot(c, c.team === team));
    }

    const minions: MinionSnapshot[] = [];
    for (const mi of m.minions) {
      if (!mi.alive) continue;
      if (mi.team !== team && !m.vision.isCellVisible(team, mi.pos)) continue;
      minions.push({
        id: mi.id,
        team: mi.team,
        lane: mi.lane,
        kind: mi.minionKind,
        pos: round2(mi.pos),
        facing: round(mi.facing, 2),
        hp: Math.round(mi.hp),
        maxHp: Math.round(mi.maxHp),
        targetId: mi.targetId
      });
    }

    const jungleMonsters: JungleMonsterSnapshot[] = [];
    for (const mo of m.monsters) {
      if (!mo.alive) continue;
      const visible = m.vision.isCellVisible(team, mo.pos) || mo.isEpic;
      if (!visible) continue;
      jungleMonsters.push({
        id: mo.id,
        campId: mo.campId,
        campType: mo.variant ? `${mo.campType}_${mo.variant}` : mo.campType,
        pos: round2(mo.pos),
        hp: Math.round(mo.hp),
        maxHp: Math.round(mo.maxHp),
        alive: mo.alive,
        respawnAtTick: null,
        targetId: mo.targetId,
        isEpic: mo.isEpic
      });
    }

    const projectiles: ProjectileSnapshot[] = [];
    for (const p of m.projectiles) {
      if (!m.vision.isCellVisible(team, p.pos) && p.team !== team) continue;
      projectiles.push({
        id: p.id,
        abilityId: p.visualId,
        ownerId: p.ownerId,
        team: p.team,
        pos: round2(p.pos),
        velocity: round2(p.velocity),
        radius: p.radius
      });
    }

    const wards: WardSnapshot[] = [];
    for (const w of m.wards) {
      if (!w.alive) continue;
      const visible = w.team === team || (w.isControlWard && m.vision.isCellVisible(team, w.pos));
      if (!visible) continue;
      wards.push({
        id: w.id,
        ownerId: w.ownerId,
        team: w.team,
        pos: round2(w.pos),
        radius: w.visionRadius,
        isControlWard: w.isControlWard,
        expiresAtTick: w.expireTick
      });
    }

    const structures: StructureSnapshot[] = m.structures.map((s) => ({
      id: s.id,
      type: s.structureType,
      team: s.team,
      lane: s.lane,
      pos: round2(s.pos),
      hp: Math.round(s.hp),
      maxHp: Math.round(s.maxHp),
      alive: s.alive
    }));

    return { champions, minions, jungleMonsters, projectiles, wards, structures };
  }

  private championSnapshot(c: Champion, full: boolean): ChampionSnapshot {
    const items: ItemSlotState[] = c.items.map((i) => ({ itemId: i?.id ?? null }));
    const m = this.match;
    return {
      id: c.id,
      playerId: c.playerId,
      playerName: c.playerName,
      championId: c.def.id,
      team: c.team,
      isBot: c.isBot,
      pos: round2(c.pos),
      facing: round(c.facing, 2),
      moveTarget: full ? c.move.destination : null,
      hp: Math.round(c.hp),
      maxHp: Math.round(c.maxHp),
      mp: Math.round(c.mp),
      maxMp: Math.round(c.maxMp),
      level: c.level,
      xp: Math.round(c.xp),
      xpToNext: XP_TO_LEVEL[Math.min(c.level, XP_TO_LEVEL.length - 1)] ?? 0,
      gold: full ? Math.round(c.gold) : 0,
      cs: c.cs,
      kills: c.kills,
      deaths: c.deaths,
      assists: c.assists,
      items,
      trinket: { itemId: c.trinket?.id ?? null },
      abilityRanks: { ...c.abilityRanks },
      cooldowns: {
        passive: 0,
        Q: Math.max(0, ticksToSec(c.cooldowns.Q - m.tick)),
        W: Math.max(0, ticksToSec(c.cooldowns.W - m.tick)),
        E: Math.max(0, ticksToSec(c.cooldowns.E - m.tick)),
        R: Math.max(0, ticksToSec(c.cooldowns.R - m.tick)),
        summoner1: Math.max(0, ticksToSec(c.cooldowns.summoner1 - m.tick)),
        summoner2: Math.max(0, ticksToSec(c.cooldowns.summoner2 - m.tick))
      },
      summoners: c.summoners,
      ccs: c.ccs.map((cc) => ({
        type: cc.type,
        expiresAtTick: cc.endTick,
        sourceEntityId: cc.sourceId,
        slowPercent: cc.magnitude
      })),
      buffs: c.buffs
        .filter((b) => !b.hidden)
        .map((b) => ({
          id: b.id,
          sourceEntityId: b.sourceId,
          expiresAtTick: b.endTick,
          stacks: b.stacks
        })),
      alive: c.alive,
      respawnAtTick: c.respawnTick,
      isRecalling: c.isRecalling,
      recallEndsAtTick: c.recallEndTick,
      isCasting: c.cast ? { slot: String(c.cast.slot), endsAtTick: c.cast.endTick } : null,
      attackSpeed: round(c.stats.attackSpeed, 2),
      armor: Math.round(c.stats.armor),
      mr: Math.round(c.stats.mr),
      attackDamage: Math.round(c.stats.attackDamage),
      abilityPower: Math.round(c.stats.abilityPower),
      moveSpeed: Math.round(c.stats.moveSpeed * c.slowFactor(m.tick)),
      visionRadius: 1200,
      inBrush: c.inBrush,
      stealthed: c.stealthed
    };
  }

  buildScoreboard(): ScoreboardEntry[] {
    return this.match.champions.map((c) => ({
      playerId: c.playerId,
      playerName: c.playerName,
      championId: c.def.id,
      team: c.team,
      role: c.role,
      level: c.level,
      kills: c.kills,
      deaths: c.deaths,
      assists: c.assists,
      cs: c.cs,
      gold: Math.round(c.totalGoldEarned),
      items: c.items.map((i) => ({ itemId: i?.id ?? null })),
      damageDealt: Math.round(c.damageDealtToChampions),
      damageTaken: Math.round(c.damageTaken),
      visionScore: Math.round(c.visionScore),
      alive: c.alive
    }));
  }

  buildPostGameStats(): PostGameStats {
    const scoreboard = this.buildScoreboard();
    const winner = this.match.winner ?? "order";
    const winners = scoreboard.filter((s) => s.team === winner);
    const mvp = winners.sort(
      (a, b) => b.kills * 3 + b.assists * 1.5 + b.damageDealt / 1000 - (a.kills * 3 + a.assists * 1.5 + a.damageDealt / 1000)
    )[0];
    return {
      winningTeam: winner,
      durationSec: Math.round(ticksToSec(this.match.tick)),
      scoreboard,
      mvpPlayerId: mvp?.playerId ?? null
    };
  }
}

function botDifficultyFallback(c: Champion): Difficulty {
  return c.botDifficulty;
}

function round(v: number, places: number): number {
  const f = Math.pow(10, places);
  return Math.round(v * f) / f;
}

function round2(v: Vec2): Vec2 {
  return { x: Math.round(v.x), y: Math.round(v.y) };
}

export { isChampion, dist };
