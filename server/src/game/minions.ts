import {
  CANNON_WAVE_EVERY,
  GOLD_MINION_CASTER,
  GOLD_MINION_MELEE,
  GOLD_MINION_SIEGE,
  GOLD_MINION_SUPER,
  LaneId,
  MINION_FIRST_SPAWN,
  MINION_WAVE_INTERVAL,
  RIFT_MAP,
  StatBlock,
  Team,
  Vec2,
  add,
  normalize,
  scale,
  sub
} from "@riftclash/shared";
import { Match, secToTicks, ticksToSec } from "./match";
import { emptyStats } from "./stats";
import { Minion, MinionKind } from "./units";

const LANES: LaneId[] = ["top", "mid", "bot"];

interface MinionTemplate {
  kind: MinionKind;
  hp: number;
  hpPerMin: number;
  ad: number;
  adPerMin: number;
  armor: number;
  armorPerMin: number;
  mr: number;
  moveSpeed: number;
  attackRange: number;
  attackSpeed: number;
  gold: number;
  xp: number;
  count: number;
}

const TEMPLATES: MinionTemplate[] = [
  {
    kind: "melee",
    hp: 477, hpPerMin: 20,
    ad: 12, adPerMin: 1.2,
    armor: 0, armorPerMin: 1.25,
    mr: 0,
    moveSpeed: 325, attackRange: 111, attackSpeed: 1.25,
    gold: GOLD_MINION_MELEE, xp: 62,
    count: 3
  },
  {
    kind: "caster",
    hp: 296, hpPerMin: 10,
    ad: 23, adPerMin: 1.0,
    armor: 0, armorPerMin: 0.9,
    mr: 0,
    moveSpeed: 325, attackRange: 550, attackSpeed: 0.8,
    gold: GOLD_MINION_CASTER, xp: 30,
    count: 3
  },
  {
    kind: "siege",
    hp: 800, hpPerMin: 35,
    ad: 40, adPerMin: 2.5,
    armor: 0, armorPerMin: 1.5,
    mr: 0,
    moveSpeed: 325, attackRange: 300, attackSpeed: 0.7,
    gold: GOLD_MINION_SIEGE, xp: 95,
    count: 1
  },
  {
    kind: "super",
    hp: 1500, hpPerMin: 55,
    ad: 190, adPerMin: 4,
    armor: 30, armorPerMin: 1.5,
    mr: 30,
    moveSpeed: 325, attackRange: 170, attackSpeed: 0.85,
    gold: GOLD_MINION_SUPER, xp: 95,
    count: 1
  }
];

function templateFor(kind: MinionKind): MinionTemplate {
  return TEMPLATES.find((t) => t.kind === kind)!;
}

function minionStats(t: MinionTemplate, minutes: number): StatBlock {
  const s = emptyStats();
  s.hp = t.hp + t.hpPerMin * minutes;
  s.attackDamage = t.ad + t.adPerMin * minutes;
  s.armor = t.armor + t.armorPerMin * minutes;
  s.mr = t.mr + minutes * 0.5;
  s.moveSpeed = t.moveSpeed;
  s.attackRange = t.attackRange;
  s.attackSpeed = t.attackSpeed;
  s.critDamage = 1.75;
  return s;
}

/** Lane waypoints in the direction the given team's minions travel. */
export function laneWaypoints(lane: LaneId, team: Team): Vec2[] {
  const def = RIFT_MAP.lanes.find((l) => l.lane === lane)!;
  const pts = def.waypoints;
  return team === "order" ? [...pts] : [...pts].reverse();
}

export class MinionManager {
  private wavesSpawned = 0;
  private nextWaveTick: number;

  constructor(private match: Match) {
    this.nextWaveTick = secToTicks(MINION_FIRST_SPAWN);
  }

  update() {
    const m = this.match;
    if (m.tick < this.nextWaveTick) return;
    this.nextWaveTick = m.tick + secToTicks(MINION_WAVE_INTERVAL);
    this.wavesSpawned++;
    const isCannonWave = this.wavesSpawned % CANNON_WAVE_EVERY === 0;
    for (const lane of LANES) {
      for (const team of ["order", "chaos"] as Team[]) {
        this.spawnWave(lane, team, isCannonWave);
      }
    }
  }

  private spawnWave(lane: LaneId, team: Team, cannon: boolean) {
    const m = this.match;
    const minutes = ticksToSec(m.tick) / 60;
    const waypoints = laneWaypoints(lane, team);
    const spawnBase = waypoints[0];
    const dir = normalize(sub(waypoints[1] ?? waypoints[0], spawnBase));
    const perp = { x: -dir.y, y: dir.x };

    const kinds: MinionKind[] = [];
    for (let i = 0; i < templateFor("melee").count; i++) kinds.push("melee");
    for (let i = 0; i < templateFor("caster").count; i++) kinds.push("caster");
    if (cannon) kinds.push("siege");

    // Super minions spawn while the enemy inhibitor for this lane is down.
    const enemyTeam: Team = team === "order" ? "chaos" : "order";
    const inhib = m.structures.find((s) => s.structureType === "inhibitor" && s.team === enemyTeam && s.lane === lane);
    if (inhib && !inhib.alive) kinds.push("super");

    kinds.forEach((kind, i) => {
      const t = templateFor(kind);
      const offsetAlong = -i * 90;
      const offsetSide = ((i % 3) - 1) * 70;
      const pos = add(add(spawnBase, scale(dir, offsetAlong)), scale(perp, offsetSide));
      const start = m.grid.nearestWalkable(pos);
      const stats = minionStats(t, minutes);
      const goldMult = kind === "siege" ? 1 + minutes * 0.01 : 1;
      const minion = new Minion(
        m.genId("mn"),
        team,
        start,
        kind,
        lane,
        waypoints.slice(1),
        stats,
        Math.round(t.gold * goldMult),
        t.xp,
        m.tick
      );
      m.minions.push(minion);
      m.register(minion);
    });
  }
}
