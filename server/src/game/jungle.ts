import {
  BARON_FIRST_SPAWN,
  BARON_RESPAWN,
  DRAGON_FIRST_SPAWN,
  DRAGON_RESPAWN,
  HERALD_FIRST_SPAWN,
  HERALD_DESPAWN_FOR_BARON,
  JungleCampType,
  RIFT_MAP,
  StatBlock,
  Team,
  Vec2,
  add,
  scale
} from "@riftclash/shared";
import { Match, secToTicks, ticksToSec } from "./match";
import { emptyStats } from "./stats";
import { Champion, Monster, isChampion } from "./units";

export type DragonElement = "infernal" | "ocean" | "mountain" | "cloud" | "hextech";
const DRAGON_ELEMENTS: DragonElement[] = ["infernal", "ocean", "mountain", "cloud", "hextech"];

interface CampTemplate {
  /** Number of monsters and their relative offsets within the camp. */
  units: { hp: number; ad: number; armor: number; mr: number; range: number; as: number; ms: number; gold: number; xp: number; offset: Vec2 }[];
  respawnSec: number;
  firstSpawnSec: number;
  isEpic?: boolean;
}

const u = (
  hp: number, ad: number, armor: number, mr: number, range: number, as: number, ms: number, gold: number, xp: number, ox = 0, oy = 0
) => ({ hp, ad, armor, mr, range, as, ms, gold, xp, offset: { x: ox, y: oy } });

// Camps are tuned as a health check, not a damage race: low resistances so
// champion damage lands, and modest AD so an early clear is survivable.
const CAMP_TEMPLATES: Record<string, CampTemplate> = {
  blue_buff: { units: [u(1600, 58, 0, 0, 130, 0.7, 330, 90, 200)], respawnSec: 300, firstSpawnSec: 90 },
  red_buff: { units: [u(1600, 58, 0, 0, 130, 0.7, 330, 90, 200)], respawnSec: 300, firstSpawnSec: 90 },
  gromp: { units: [u(1400, 62, 0, 0, 150, 0.6, 330, 80, 175)], respawnSec: 135, firstSpawnSec: 90 },
  wolves: {
    units: [u(950, 42, 0, 0, 130, 0.7, 340, 55, 100), u(380, 22, 0, 0, 130, 0.7, 340, 15, 30, 130, 60), u(380, 22, 0, 0, 130, 0.7, 340, 15, 30, -130, -60)],
    respawnSec: 135,
    firstSpawnSec: 90
  },
  raptors: {
    units: [
      u(900, 40, 0, 0, 130, 0.8, 340, 45, 90),
      u(280, 16, 0, 0, 300, 0.9, 340, 12, 20, 120, 0),
      u(280, 16, 0, 0, 300, 0.9, 340, 12, 20, -120, 0),
      u(280, 16, 0, 0, 300, 0.9, 340, 12, 20, 0, 120),
      u(280, 16, 0, 0, 300, 0.9, 340, 12, 20, 0, -120)
    ],
    respawnSec: 135,
    firstSpawnSec: 90
  },
  krugs: {
    units: [u(1000, 48, 0, 0, 130, 0.7, 330, 60, 110), u(480, 26, 0, 0, 130, 0.7, 330, 25, 40, 130, 90)],
    respawnSec: 135,
    firstSpawnSec: 90
  },
  scuttle: { units: [u(900, 0, 0, 0, 100, 0.5, 250, 55, 90)], respawnSec: 150, firstSpawnSec: 195 },
  dragon: { units: [u(3200, 120, 18, 18, 250, 0.6, 340, 25, 200)], respawnSec: DRAGON_RESPAWN, firstSpawnSec: DRAGON_FIRST_SPAWN, isEpic: true },
  herald: { units: [u(6000, 170, 25, 40, 300, 0.5, 340, 0, 306)], respawnSec: 480, firstSpawnSec: HERALD_FIRST_SPAWN, isEpic: true },
  baron: { units: [u(8500, 240, 50, 50, 350, 0.6, 340, 300, 800)], respawnSec: BARON_RESPAWN, firstSpawnSec: BARON_FIRST_SPAWN, isEpic: true }
};

function monsterStats(cfg: { hp: number; ad: number; armor: number; mr: number; range: number; as: number; ms: number }, scaleFactor: number): StatBlock {
  const s = emptyStats();
  s.hp = cfg.hp * scaleFactor;
  s.attackDamage = cfg.ad * scaleFactor;
  s.armor = cfg.armor * scaleFactor;
  s.mr = cfg.mr * scaleFactor;
  s.attackRange = cfg.range;
  s.attackSpeed = cfg.as;
  s.moveSpeed = cfg.ms;
  s.critDamage = 1.75;
  return s;
}

interface CampState {
  campId: string;
  type: JungleCampType;
  pos: Vec2;
  respawnTick: number | null;
  aliveMonsterIds: string[];
  /** For dragon: the elemental type of the currently spawned drake. */
  variant: string | null;
}

export class JungleManager {
  camps: CampState[] = [];
  dragonsKilled: Record<Team, DragonElement[]> = { order: [], chaos: [] };
  soulTeam: Team | null = null;
  soulType: DragonElement | null = null;
  heraldTaken = false;
  baronBuffUntil: Record<Team, number> = { order: 0, chaos: 0 };
  private dragonQueue: DragonElement[] = [];

  constructor(private match: Match) {
    for (const c of RIFT_MAP.jungleCamps) {
      if (c.type === "herald") continue; // herald shares the baron pit, handled by schedule
      const tpl = CAMP_TEMPLATES[c.type];
      if (!tpl) continue;
      this.camps.push({
        campId: c.id,
        type: c.type,
        pos: c.pos,
        respawnTick: secToTicks(tpl.firstSpawnSec),
        aliveMonsterIds: [],
        variant: null
      });
    }
    // The Baron pit hosts Rift Herald first, then Baron Nashor.
    const baronCamp = this.camps.find((c) => c.type === "baron");
    if (baronCamp) {
      baronCamp.type = "herald";
      baronCamp.respawnTick = secToTicks(HERALD_FIRST_SPAWN);
    }
    // Shuffle the drake rotation, then the 4th+ drakes are all the soul type.
    this.dragonQueue = [...DRAGON_ELEMENTS].sort(() => Math.random() - 0.5);
    match.onMonsterKilled = (mon, killer) => this.handleMonsterKill(mon, killer);
  }

  update() {
    const m = this.match;
    for (const camp of this.camps) {
      // Prune dead monsters.
      camp.aliveMonsterIds = camp.aliveMonsterIds.filter((id) => {
        const e = m.getEntity(id);
        return e !== null && e.alive;
      });
      if (camp.aliveMonsterIds.length > 0) continue;
      if (camp.respawnTick === null) continue;
      if (m.tick < camp.respawnTick) continue;
      // Once a soul is claimed the drake stops respawning; stacking further
      // drakes on the winning team just snowballs an already-decided game.
      if (camp.type === "dragon" && this.soulTeam) continue;

      // Herald despawns at 20:00 and Baron takes the pit.
      if (camp.type === "herald" && ticksToSec(m.tick) >= HERALD_DESPAWN_FOR_BARON) {
        camp.type = "baron";
      }
      this.spawnCamp(camp);
    }
    this.updateBuffTimers();
  }

  private spawnCamp(camp: CampState) {
    const m = this.match;
    const tpl = CAMP_TEMPLATES[camp.type];
    if (!tpl) return;
    const minutes = ticksToSec(m.tick) / 60;
    // Neutral monsters scale up over the course of the game.
    const scaleFactor = tpl.isEpic ? 1 + Math.max(0, minutes - 5) * 0.035 : 1 + minutes * 0.02;

    if (camp.type === "dragon") {
      const idx = this.dragonsKilled.order.length + this.dragonsKilled.chaos.length;
      camp.variant = this.soulType ?? this.dragonQueue[idx % this.dragonQueue.length];
    }

    camp.aliveMonsterIds = [];
    for (const cfg of tpl.units) {
      const pos = m.grid.nearestWalkable(add(camp.pos, cfg.offset));
      const mon = new Monster(
        m.genId("mo"),
        pos,
        camp.campId,
        camp.type,
        monsterStats(cfg, scaleFactor),
        Math.round(cfg.gold * (tpl.isEpic ? 1 : 1 + minutes * 0.01)),
        Math.round(cfg.xp * (1 + minutes * 0.03)),
        tpl.isEpic ?? false
      );
      mon.variant = camp.variant;
      m.monsters.push(mon);
      m.register(mon);
      camp.aliveMonsterIds.push(mon.id);
    }
    camp.respawnTick = null;

    if (tpl.isEpic) {
      const label = camp.type === "dragon" ? `${camp.variant} drake` : camp.type === "baron" ? "Baron Nashor" : "Rift Herald";
      m.pushEvent({ type: "objective", objective: camp.type, text: `${label} has spawned` });
    }
  }

  private handleMonsterKill(mon: Monster, killer: Champion | null) {
    const m = this.match;
    const camp = this.camps.find((c) => c.campId === mon.campId);
    if (camp) {
      const remaining = camp.aliveMonsterIds.filter((id) => {
        const e = m.getEntity(id);
        return e !== null && e.alive && e.id !== mon.id;
      });
      if (remaining.length === 0) {
        const tpl = CAMP_TEMPLATES[camp.type];
        camp.respawnTick = m.tick + secToTicks(tpl?.respawnSec ?? 135);
        if (camp.type === "herald") {
          this.heraldTaken = true;
          camp.type = "baron";
          camp.respawnTick = Math.max(camp.respawnTick, secToTicks(HERALD_DESPAWN_FOR_BARON));
        }
      }
    }

    if (!killer) return;
    const team = killer.team;

    switch (mon.campType) {
      case "blue_buff":
        this.applyBuffToKiller(killer, "blue_buff", 120);
        break;
      case "red_buff":
        this.applyBuffToKiller(killer, "red_buff", 120);
        break;
      case "scuttle":
        m.spawnZone({
          visualId: "scuttle_speed_zone",
          owner: killer,
          pos: mon.pos,
          radius: 400,
          durationSec: 45,
          grantsVision: true,
          targetsAllies: true,
          onTickInside: (t) => {
            m.addBuff(t, {
              id: "scuttle_speed",
              name: "Crab Trail",
              sourceId: killer.id,
              stacks: 1,
              maxStacks: 1,
              statMods: {},
              durationSec: 0.5,
              data: { percentMoveSpeed: 0.2 }
            });
          }
        });
        break;
      case "dragon":
        this.onDragonKilled(mon, team);
        break;
      case "herald":
        this.onHeraldKilled(team);
        break;
      case "baron":
        this.onBaronKilled(team);
        break;
    }
  }

  private applyBuffToKiller(champ: Champion, kind: "blue_buff" | "red_buff", durationSec: number) {
    const m = this.match;
    if (kind === "blue_buff") {
      m.addBuff(champ, {
        id: "buff_blue",
        name: "Crest of Insight",
        sourceId: champ.id,
        stacks: 1,
        maxStacks: 1,
        statMods: { cdr: 0.1, mpRegen: 15 },
        durationSec
      });
    } else {
      m.addBuff(champ, {
        id: "buff_red",
        name: "Crest of Cinders",
        sourceId: champ.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec,
        data: { redBuffBurn: 1 }
      });
    }
    m.vfx({ kind: `buff_${kind}`, pos: champ.pos, entityId: champ.id, team: champ.team });
  }

  private onDragonKilled(mon: Monster, team: Team) {
    const m = this.match;
    const element = (mon.variant ?? "infernal") as DragonElement;
    this.dragonsKilled[team].push(element);
    const count = this.dragonsKilled[team].length;

    // Permanent stacking drake buff for the whole team.
    for (const c of m.champions.filter((x) => x.team === team)) {
      this.applyDrakeStack(c, element, count);
    }

    m.pushEvent({
      type: "objective",
      objective: "dragon",
      team,
      text: `${team === "order" ? "Order" : "Chaos"} slew the ${element} drake (${count})`
    });

    // Fourth drake grants the elemental soul.
    if (count >= 4 && !this.soulTeam) {
      this.soulTeam = team;
      this.soulType = this.dragonsKilled[team][0];
      for (const c of m.champions.filter((x) => x.team === team)) this.applySoul(c, this.soulType!);
      m.pushEvent({ type: "objective", objective: "dragon_soul", team, text: `${team === "order" ? "Order" : "Chaos"} claimed the ${this.soulType} Soul!` });
    }
  }

  applyDrakeStack(c: Champion, element: DragonElement, count: number) {
    const m = this.match;
    const mods: Record<DragonElement, { statMods: Partial<StatBlock>; data?: Record<string, number> }> = {
      infernal: { statMods: { attackDamage: 6, abilityPower: 10 } },
      ocean: { statMods: { hpRegen: 6 } },
      mountain: { statMods: { armor: 8, mr: 8 } },
      cloud: { statMods: {}, data: { percentMoveSpeed: 0.035 } },
      hextech: { statMods: {}, data: { percentAttackSpeed: 0.07 } }
    };
    const cfg = mods[element];
    m.addBuff(c, {
      id: `drake_${element}`,
      name: `${element[0].toUpperCase()}${element.slice(1)} Drake`,
      sourceId: c.id,
      stacks: 1,
      maxStacks: 6,
      statMods: cfg.statMods,
      durationSec: -1,
      data: { ...cfg.data, persistsThroughDeath: 1 }
    });
    const b = c.getBuff(`drake_${element}`);
    if (b) {
      b.stacks = this.dragonsKilled[c.team].filter((e) => e === element).length;
      c.recomputeStats();
    }
    void count;
  }

  applySoul(c: Champion, element: DragonElement) {
    const m = this.match;
    m.addBuff(c, {
      id: "dragon_soul",
      name: `${element[0].toUpperCase()}${element.slice(1)} Soul`,
      sourceId: c.id,
      stacks: 1,
      maxStacks: 1,
      statMods: element === "mountain" ? { armor: 25, mr: 25 } : { attackDamage: 12, abilityPower: 20 },
      durationSec: -1,
      data: {
        persistsThroughDeath: 1,
        ...(element === "cloud" ? { percentMoveSpeed: 0.1 } : {}),
        ...(element === "hextech" ? { percentAttackSpeed: 0.15 } : {}),
        ...(element === "ocean" ? { healingMult: 1.15 } : {})
      }
    });
  }

  private onHeraldKilled(team: Team) {
    const m = this.match;
    // The Herald empowers the taking team's next siege: buff all their minions.
    for (const c of m.champions.filter((x) => x.team === team)) {
      m.addBuff(c, {
        id: "herald_boon",
        name: "Eye of the Herald",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: {},
        durationSec: 240,
        data: { structureDamageMult: 1.25 }
      });
    }
    m.pushEvent({ type: "objective", objective: "herald", team, text: `${team === "order" ? "Order" : "Chaos"} claimed the Rift Herald` });
  }

  private onBaronKilled(team: Team) {
    const m = this.match;
    this.baronBuffUntil[team] = m.tick + secToTicks(180);
    for (const c of m.champions.filter((x) => x.team === team)) {
      if (!c.alive) continue;
      m.addBuff(c, {
        id: "baron_buff",
        name: "Hand of Baron",
        sourceId: c.id,
        stacks: 1,
        maxStacks: 1,
        statMods: { attackDamage: 24, abilityPower: 40 },
        durationSec: 180,
        data: { percentMoveSpeed: 0.08, structureDamageMult: 1.3 }
      });
    }
    m.pushEvent({ type: "objective", objective: "baron", team, text: `${team === "order" ? "Order" : "Chaos"} slew Baron Nashor!` });
  }

  /** Re-applies Baron buff to champions who respawn while it is active. */
  private updateBuffTimers() {
    const m = this.match;
    for (const team of ["order", "chaos"] as Team[]) {
      if (m.tick >= this.baronBuffUntil[team]) continue;
      const remaining = ticksToSec(this.baronBuffUntil[team] - m.tick);
      for (const c of m.champions) {
        if (c.team !== team || !c.alive) continue;
        if (c.getBuff("baron_buff")) continue;
        m.addBuff(c, {
          id: "baron_buff",
          name: "Hand of Baron",
          sourceId: c.id,
          stacks: 1,
          maxStacks: 1,
          statMods: { attackDamage: 24, abilityPower: 40 },
          durationSec: remaining,
          data: { percentMoveSpeed: 0.08, structureDamageMult: 1.3 }
        });
      }
    }
  }

  /** Objective timer info for the HUD. */
  timers() {
    const m = this.match;
    const dragonCamp = this.camps.find((c) => c.type === "dragon");
    const pitCamp = this.camps.find((c) => c.type === "herald" || c.type === "baron");
    return {
      dragonAliveAt: dragonCamp?.respawnTick ?? null,
      dragonType: dragonCamp?.variant ?? (this.soulType ?? "unknown"),
      dragonSoulsOrder: this.dragonsKilled.order,
      dragonSoulsChaos: this.dragonsKilled.chaos,
      heraldAliveAt: pitCamp?.type === "herald" ? pitCamp.respawnTick : null,
      heraldUsed: this.heraldTaken,
      baronAliveAt: pitCamp?.type === "baron" ? pitCamp.respawnTick : null
    };
  }

  /** Smite execute threshold check used by the summoner spell. */
  static smiteDamage(level: number): number {
    return 600 + level * 60;
  }
}

export function isSmitable(mon: Monster): boolean {
  void mon;
  return true;
}

export function applyRedBuffOnHit(match: Match, attacker: Champion, target: import("./entity").CombatEntity) {
  if (!attacker.getBuff("buff_red")) return;
  match.applyCC(target, "slow", 2, attacker.id, 0.15);
  const burn = 10 + attacker.level * 6;
  match.addBuff(target, {
    id: "red_buff_burn",
    name: "Cinders",
    sourceId: attacker.id,
    stacks: 1,
    maxStacks: 1,
    statMods: {},
    durationSec: 3,
    onTick: (holder, tick) => {
      if (tick % 30 !== 0) return;
      match.dealDamage(attacker, holder, burn, "true", { isDot: true, silent: true });
    }
  });
  void isChampion;
  void scale;
}
