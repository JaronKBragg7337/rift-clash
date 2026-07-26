import { LaneId, RIFT_MAP, StatBlock, StructureType, Team } from "@riftclash/shared";
import { CombatEntity } from "./entity";
import { Match, secToTicks } from "./match";
import { emptyStats } from "./stats";
import { Structure, isChampion } from "./units";

interface StructureConfig {
  hp: number;
  armor: number;
  mr: number;
  ad: number;
  attackSpeed: number;
}

const CONFIG: Record<StructureType, StructureConfig> = {
  outer_tower: { hp: 5000, armor: 40, mr: 40, ad: 152, attackSpeed: 0.83 },
  inner_tower: { hp: 5500, armor: 55, mr: 55, ad: 170, attackSpeed: 0.83 },
  inhib_tower: { hp: 5500, armor: 65, mr: 65, ad: 180, attackSpeed: 0.83 },
  nexus_tower: { hp: 5500, armor: 70, mr: 70, ad: 180, attackSpeed: 0.83 },
  inhibitor: { hp: 4000, armor: 0, mr: 0, ad: 0, attackSpeed: 0 },
  nexus: { hp: 5500, armor: 0, mr: 0, ad: 0, attackSpeed: 0 }
};

const LANE_ORDER: StructureType[] = ["outer_tower", "inner_tower", "inhib_tower", "inhibitor"];

function structureStats(cfg: StructureConfig): StatBlock {
  const s = emptyStats();
  s.hp = cfg.hp;
  s.armor = cfg.armor;
  s.mr = cfg.mr;
  s.attackDamage = cfg.ad;
  s.attackSpeed = cfg.attackSpeed;
  s.attackRange = 775;
  s.moveSpeed = 0;
  s.critDamage = 1.75;
  return s;
}

export const INHIBITOR_RESPAWN_SEC = 300;

export class StructureManager {
  constructor(private match: Match) {
    for (const def of RIFT_MAP.structures) {
      const cfg = CONFIG[def.type];
      const s = new Structure(
        def.id,
        def.team,
        def.pos,
        def.type,
        structureStats(cfg),
        def.type.includes("tower") ? 775 : 0,
        def.radius,
        def.lane
      );
      match.structures.push(s);
      match.register(s);
    }
    this.refreshVulnerability();
    match.onStructureDestroyed = (s) => this.onDestroyed(s);
  }

  update() {
    const m = this.match;
    // Respawn inhibitors.
    for (const s of m.structures) {
      if (s.structureType !== "inhibitor" || s.alive) continue;
      if (s.respawnTick !== null && m.tick >= s.respawnTick) {
        s.alive = true;
        s.hp = s.maxHp;
        s.respawnTick = null;
        m.pushEvent({ type: "structure", objective: "inhibitor_respawn", team: s.team, text: `${s.lane} inhibitor has respawned` });
        this.refreshVulnerability();
      }
    }
    if (m.tick % 30 === 0) this.refreshVulnerability();
  }

  private onDestroyed(s: Structure) {
    if (s.structureType === "inhibitor") {
      s.respawnTick = this.match.tick + secToTicks(INHIBITOR_RESPAWN_SEC);
    }
    this.refreshVulnerability();
  }

  /**
   * A structure can only be attacked when everything before it in its lane has
   * fallen. The nexus additionally requires at least one inhibitor to be down.
   */
  private refreshVulnerability() {
    const m = this.match;
    for (const team of ["order", "chaos"] as Team[]) {
      for (const lane of ["top", "mid", "bot"] as LaneId[]) {
        let previousDown = true;
        for (const type of LANE_ORDER) {
          const s = m.structures.find((x) => x.team === team && x.lane === lane && x.structureType === type);
          if (!s) continue;
          s.vulnerable = previousDown;
          if (s.alive) previousDown = false;
        }
      }
      const anyInhibDown = m.structures.some((x) => x.team === team && x.structureType === "inhibitor" && !x.alive);
      for (const s of m.structures.filter((x) => x.team === team && x.structureType === "nexus_tower")) {
        s.vulnerable = anyInhibDown;
      }
      const nexusTowersDown = m.structures
        .filter((x) => x.team === team && x.structureType === "nexus_tower")
        .every((x) => !x.alive);
      const nexus = m.structures.find((x) => x.team === team && x.structureType === "nexus");
      if (nexus) nexus.vulnerable = anyInhibDown && nexusTowersDown;
    }
  }
}

/** Structure damage multiplier from Baron / Herald buffs. */
export function structureDamageMultiplier(source: CombatEntity | null): number {
  if (!source || !isChampion(source)) return 1;
  let mult = 1;
  for (const b of source.buffs) {
    if (b.data?.structureDamageMult) mult *= b.data.structureDamageMult;
  }
  return mult;
}
