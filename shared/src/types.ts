export type Team = "order" | "chaos";
export type Role = "top" | "jungle" | "mid" | "adc" | "support";
export type DamageType = "physical" | "magic" | "true";
export type ResourceType = "mana" | "energy" | "fury" | "none";

export type CCType =
  | "stun"
  | "root"
  | "silence"
  | "slow"
  | "knockup"
  | "suppress"
  | "blind"
  | "taunt"
  | "polymorph"
  | "fear"
  | "charm"
  | "ground"
  | "disarm"
  | "airborne";

export type AbilitySlot = "passive" | "Q" | "W" | "E" | "R";

export type CastType =
  | "instant"
  | "self"
  | "targeted"
  | "skillshot_line"
  | "skillshot_circle"
  | "skillshot_cone"
  | "toggle"
  | "channel";

export interface StatBlock {
  hp: number;
  hpRegen: number;
  mp: number;
  mpRegen: number;
  armor: number;
  mr: number;
  moveSpeed: number;
  attackDamage: number;
  attackSpeed: number; // attacks per second
  attackRange: number;
  critChance: number;
  critDamage: number; // multiplier, e.g. 2.0
  abilityPower: number;
  lifesteal: number;
  spellVamp: number;
  armorPen: number;
  armorPenPercent: number;
  magicPen: number;
  magicPenPercent: number;
  cdr: number; // 0..0.4 (cooldown reduction / -haste normalized)
  tenacity: number; // 0..1 CC duration reduction
}

export type EntityKind =
  | "champion"
  | "minion"
  | "jungle_monster"
  | "tower"
  | "inhibitor"
  | "nexus"
  | "ward"
  | "projectile";

export interface ActiveCC {
  type: CCType;
  expiresAtTick: number;
  sourceEntityId: string;
  slowPercent?: number;
}

export interface BuffInstance {
  id: string;
  sourceEntityId: string;
  expiresAtTick: number;
  stacks: number;
  statMods?: Partial<StatBlock>;
}
