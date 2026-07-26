import { AbilitySlot, CastType, DamageType, ResourceType, Role } from "./types";

export interface AbilityDefinition {
  id: string; // e.g. "ashe_q"
  slot: AbilitySlot;
  name: string;
  description: string;
  castType: CastType;
  maxRank: number; // 1 for passive, 5 for Q/W/E, 3 for R
  cooldown: number[]; // per rank, seconds (index 0 = rank 1)
  cost: number[]; // per rank, resource cost
  range?: number;
  radius?: number; // aoe / skillshot width
  castTime?: number; // seconds of windup before effect (0 = instant)
  projectileSpeed?: number; // units/sec, undefined = hitscan
  damageType?: DamageType;
}

export interface ChampionVisual {
  primaryColor: string; // hex
  secondaryColor: string;
  bodyShape: "humanoid" | "beast" | "construct" | "ethereal" | "small";
  scale: number; // relative model scale, 1 = default
  weapon?: "sword" | "bow" | "staff" | "dagger" | "axe" | "gauntlet" | "spear" | "none";
}

export interface ChampionDefinition {
  id: string;
  name: string;
  title: string;
  roles: Role[];
  resource: ResourceType;
  difficulty: 1 | 2 | 3;
  rangeType: "melee" | "ranged";
  visual: ChampionVisual;
  base: {
    hp: number;
    hpPerLevel: number;
    mp: number;
    mpPerLevel: number;
    armor: number;
    armorPerLevel: number;
    mr: number;
    mrPerLevel: number;
    moveSpeed: number;
    attackDamage: number;
    adPerLevel: number;
    attackSpeed: number;
    attackSpeedPerLevel: number; // percent growth per level
    attackRange: number;
    hpRegen: number;
    hpRegenPerLevel: number;
    mpRegen: number;
    mpRegenPerLevel: number;
  };
  abilities: {
    passive: AbilityDefinition;
    Q: AbilityDefinition;
    W: AbilityDefinition;
    E: AbilityDefinition;
    R: AbilityDefinition;
  };
}
