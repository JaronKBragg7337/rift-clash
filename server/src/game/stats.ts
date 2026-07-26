import { StatBlock, ChampionDefinition, ItemDefinition } from "@riftclash/shared";
import { BuffState } from "./entity";

export function emptyStats(): StatBlock {
  return {
    hp: 0,
    hpRegen: 0,
    mp: 0,
    mpRegen: 0,
    armor: 0,
    mr: 0,
    moveSpeed: 0,
    attackDamage: 0,
    attackSpeed: 0,
    attackRange: 0,
    critChance: 0,
    critDamage: 0,
    abilityPower: 0,
    lifesteal: 0,
    spellVamp: 0,
    armorPen: 0,
    armorPenPercent: 0,
    magicPen: 0,
    magicPenPercent: 0,
    cdr: 0,
    tenacity: 0
  };
}

/** Champion base stats at a given level, before items/buffs. */
export function championBaseStats(def: ChampionDefinition, level: number): StatBlock {
  const b = def.base;
  const l = level - 1;
  // LoL-style stat growth uses a quadratic curve; this approximates it.
  const growth = (perLevel: number) => perLevel * l * (0.7025 + 0.0175 * l);
  return {
    hp: b.hp + growth(b.hpPerLevel),
    hpRegen: b.hpRegen + growth(b.hpRegenPerLevel),
    mp: b.mp + growth(b.mpPerLevel),
    mpRegen: b.mpRegen + growth(b.mpRegenPerLevel),
    armor: b.armor + growth(b.armorPerLevel),
    mr: b.mr + growth(b.mrPerLevel),
    moveSpeed: b.moveSpeed,
    attackDamage: b.attackDamage + growth(b.adPerLevel),
    attackSpeed: b.attackSpeed * (1 + (b.attackSpeedPerLevel / 100) * l * (0.7025 + 0.0175 * l)),
    attackRange: b.attackRange,
    critChance: 0,
    critDamage: 1.75,
    abilityPower: 0,
    lifesteal: 0,
    spellVamp: 0,
    armorPen: 0,
    armorPenPercent: 0,
    magicPen: 0,
    magicPenPercent: 0,
    cdr: 0,
    tenacity: 0
  };
}

const ADDITIVE_KEYS: (keyof StatBlock)[] = [
  "hp",
  "hpRegen",
  "mp",
  "mpRegen",
  "armor",
  "mr",
  "attackDamage",
  "attackRange",
  "critChance",
  "abilityPower",
  "lifesteal",
  "spellVamp",
  "armorPen",
  "magicPen",
  "cdr",
  "tenacity",
  "critDamage"
];

/** Multiplicative-stacking (diminishing) keys expressed as percentages. */
const PERCENT_KEYS: (keyof StatBlock)[] = ["armorPenPercent", "magicPenPercent"];

export interface StatSources {
  base: StatBlock;
  items: ItemDefinition[];
  buffs: BuffState[];
  /** Flat move-speed bonuses from items, before percentage modifiers. */
}

export function computeStats(src: StatSources): StatBlock {
  const out: StatBlock = { ...src.base };

  let flatMs = 0;
  let percentMs = 0;
  let percentAs = 0;
  let percentAp = 0;
  let percentHp = 0;
  let percentAd = 0;

  const applyMods = (mods: Partial<StatBlock>, stacks = 1) => {
    for (const key of ADDITIVE_KEYS) {
      const v = mods[key];
      if (v !== undefined) (out[key] as number) += v * stacks;
    }
    for (const key of PERCENT_KEYS) {
      const v = mods[key];
      if (v !== undefined) {
        // 1 - (1-a)(1-b) stacking
        const cur = out[key] as number;
        out[key] = (1 - (1 - cur) * Math.pow(1 - v, stacks)) as never;
      }
    }
    if (mods.moveSpeed !== undefined) {
      // values < 1 are treated as percentage bonuses, >= 1 as flat
      if (Math.abs(mods.moveSpeed) < 1) percentMs += mods.moveSpeed * stacks;
      else flatMs += mods.moveSpeed * stacks;
    }
    if (mods.attackSpeed !== undefined) percentAs += mods.attackSpeed * stacks;
  };

  for (const item of src.items) applyMods(item.stats);
  for (const buff of src.buffs) {
    applyMods(buff.statMods, buff.stacks);
    const d = buff.data;
    if (d) {
      if (d.percentMoveSpeed) percentMs += d.percentMoveSpeed * buff.stacks;
      if (d.percentAttackSpeed) percentAs += d.percentAttackSpeed * buff.stacks;
      if (d.percentAbilityPower) percentAp += d.percentAbilityPower * buff.stacks;
      if (d.percentMaxHp) percentHp += d.percentMaxHp * buff.stacks;
      if (d.percentAttackDamage) percentAd += d.percentAttackDamage * buff.stacks;
    }
  }

  out.moveSpeed = (out.moveSpeed + flatMs) * (1 + percentMs);
  out.attackSpeed = out.attackSpeed * (1 + percentAs);
  out.abilityPower = out.abilityPower * (1 + percentAp);
  out.hp = out.hp * (1 + percentHp);
  out.attackDamage = out.attackDamage * (1 + percentAd);

  out.cdr = Math.min(0.45, out.cdr);
  out.tenacity = Math.min(0.7, out.tenacity);
  out.critChance = Math.min(1, out.critChance);
  out.attackSpeed = Math.min(2.5, out.attackSpeed);
  out.moveSpeed = Math.max(110, Math.min(1100, out.moveSpeed));

  return out;
}

/** Standard MOBA mitigation curve. */
export function mitigate(rawDamage: number, resistance: number): number {
  if (resistance >= 0) return rawDamage * (100 / (100 + resistance));
  return rawDamage * (2 - 100 / (100 - resistance));
}

export function effectiveResistance(base: number, flatPen: number, percentPen: number): number {
  const afterPercent = base * (1 - percentPen);
  return Math.max(0, afterPercent - flatPen);
}
