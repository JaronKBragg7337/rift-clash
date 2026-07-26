import { ItemDefinition, Role } from "@riftclash/shared";

type Input = Omit<ItemDefinition, "sellValue"> & { sellValue?: number };

const ITEMS_RAW: Input[] = [
  // ---------------------------------------------------------------- starters
  {
    id: "long_sword",
    name: "Long Sword",
    cost: 350,
    tier: "basic",
    tags: ["AD"],
    stats: { attackDamage: 10 },
    buildsFrom: []
  },
  {
    id: "amp_tome",
    name: "Amplifying Tome",
    cost: 400,
    tier: "basic",
    tags: ["AP"],
    stats: { abilityPower: 20 },
    buildsFrom: []
  },
  {
    id: "ruby_crystal",
    name: "Ruby Crystal",
    cost: 400,
    tier: "basic",
    tags: ["Tank"],
    stats: { hp: 150 },
    buildsFrom: []
  },
  {
    id: "cloth_armor",
    name: "Cloth Armor",
    cost: 300,
    tier: "basic",
    tags: ["Tank"],
    stats: { armor: 15 },
    buildsFrom: []
  },
  {
    id: "null_mantle",
    name: "Null-Magic Mantle",
    cost: 400,
    tier: "basic",
    tags: ["Tank"],
    stats: { mr: 25 },
    buildsFrom: []
  },
  {
    id: "dagger",
    name: "Dagger",
    cost: 300,
    tier: "basic",
    tags: ["Attack Speed"],
    stats: { attackSpeed: 0.12 },
    buildsFrom: []
  },
  {
    id: "sapphire",
    name: "Sapphire Crystal",
    cost: 350,
    tier: "basic",
    tags: ["Mana"],
    stats: { mp: 250 },
    buildsFrom: []
  },
  {
    id: "cloak",
    name: "Cloak of Agility",
    cost: 600,
    tier: "basic",
    tags: ["Crit"],
    stats: { critChance: 0.15 },
    buildsFrom: []
  },
  {
    id: "vamp_scepter",
    name: "Vampiric Scepter",
    cost: 900,
    tier: "epic",
    tags: ["AD"],
    stats: { attackDamage: 15, lifesteal: 0.1 },
    buildsFrom: ["long_sword"]
  },
  {
    id: "doran_blade",
    name: "Blade of the Vanguard",
    cost: 450,
    tier: "basic",
    tags: ["AD"],
    stats: { attackDamage: 10, hp: 120, lifesteal: 0.03 },
    buildsFrom: [],
    isStarter: true
  },
  {
    id: "doran_ring",
    name: "Ring of the Adept",
    cost: 400,
    tier: "basic",
    tags: ["AP"],
    stats: { abilityPower: 18, hp: 90, mpRegen: 6 },
    buildsFrom: [],
    isStarter: true
  },
  {
    id: "doran_shield",
    name: "Bulwark Shield",
    cost: 450,
    tier: "basic",
    tags: ["Tank"],
    stats: { hp: 130, hpRegen: 6 },
    buildsFrom: [],
    isStarter: true
  },
  {
    id: "hunters_machete",
    name: "Hunter's Machete",
    cost: 350,
    tier: "basic",
    tags: ["AD"],
    stats: { attackDamage: 5 },
    buildsFrom: [],
    isStarter: true,
    passive: {
      id: "jungle_smite",
      name: "Wildhunt",
      description: "Deal 25% bonus damage to monsters and heal for 8% of damage dealt to them."
    }
  },
  {
    id: "support_relic",
    name: "Warden's Relic",
    cost: 400,
    tier: "basic",
    tags: ["Support"],
    stats: { hp: 60, hpRegen: 4, mpRegen: 5 },
    buildsFrom: [],
    isStarter: true,
    passive: {
      id: "support_gold",
      name: "Patronage",
      description: "Generates 3 extra gold per 10 seconds and grants nearby allies bonus health regeneration."
    }
  },

  // ---------------------------------------------------------------- boots
  {
    id: "boots",
    name: "Boots of Speed",
    cost: 300,
    tier: "boots",
    tags: ["Movement"],
    stats: { moveSpeed: 25 },
    buildsFrom: []
  },
  {
    id: "boots_swift",
    name: "Swiftmarch Greaves",
    cost: 900,
    tier: "boots",
    tags: ["Movement"],
    stats: { moveSpeed: 45 },
    buildsFrom: ["boots"],
    passive: { id: "swiftmarch", name: "Fleetfoot", description: "Slows applied to you are reduced by 25%." }
  },
  {
    id: "boots_armor",
    name: "Ironshod Treads",
    cost: 1000,
    tier: "boots",
    tags: ["Movement", "Tank"],
    stats: { moveSpeed: 40, armor: 20 },
    buildsFrom: ["boots", "cloth_armor"]
  },
  {
    id: "boots_magic",
    name: "Wardstep Sandals",
    cost: 1000,
    tier: "boots",
    tags: ["Movement", "Tank"],
    stats: { moveSpeed: 40, mr: 28 },
    buildsFrom: ["boots", "null_mantle"]
  },
  {
    id: "boots_lucid",
    name: "Lucidity Boots",
    cost: 950,
    tier: "boots",
    tags: ["Movement"],
    stats: { moveSpeed: 40, cdr: 0.15 },
    buildsFrom: ["boots"]
  },
  {
    id: "boots_zeal",
    name: "Berserker's Boots",
    cost: 1100,
    tier: "boots",
    tags: ["Movement", "Attack Speed"],
    stats: { moveSpeed: 40, attackSpeed: 0.3 },
    buildsFrom: ["boots", "dagger"]
  },

  // ---------------------------------------------------------------- epic
  {
    id: "pickaxe",
    name: "Pickaxe",
    cost: 875,
    tier: "epic",
    tags: ["AD"],
    stats: { attackDamage: 25 },
    buildsFrom: []
  },
  {
    id: "blasting_wand",
    name: "Blasting Wand",
    cost: 850,
    tier: "epic",
    tags: ["AP"],
    stats: { abilityPower: 40 },
    buildsFrom: []
  },
  {
    id: "giants_belt",
    name: "Giant's Belt",
    cost: 900,
    tier: "epic",
    tags: ["Tank"],
    stats: { hp: 350 },
    buildsFrom: ["ruby_crystal"]
  },
  {
    id: "chain_vest",
    name: "Chain Vest",
    cost: 800,
    tier: "epic",
    tags: ["Tank"],
    stats: { armor: 40 },
    buildsFrom: ["cloth_armor"]
  },
  {
    id: "negatron",
    name: "Negatron Cloak",
    cost: 810,
    tier: "epic",
    tags: ["Tank"],
    stats: { mr: 45 },
    buildsFrom: ["null_mantle"]
  },
  {
    id: "recurve_bow",
    name: "Recurve Bow",
    cost: 750,
    tier: "epic",
    tags: ["Attack Speed"],
    stats: { attackSpeed: 0.25 },
    buildsFrom: ["dagger"]
  },
  {
    id: "brutalizer",
    name: "Serrated Brutalizer",
    cost: 1200,
    tier: "epic",
    tags: ["AD", "Lethality"],
    stats: { attackDamage: 25, armorPen: 12, cdr: 0.05 },
    buildsFrom: ["long_sword", "long_sword"]
  },
  {
    id: "lost_chapter",
    name: "Lost Chapter",
    cost: 1250,
    tier: "epic",
    tags: ["AP", "Mana"],
    stats: { abilityPower: 40, mp: 300, cdr: 0.1 },
    buildsFrom: ["amp_tome", "sapphire"]
  },
  {
    id: "aegis_epic",
    name: "Bulwark of the Vale",
    cost: 1100,
    tier: "epic",
    tags: ["Tank", "Support"],
    stats: { hp: 200, mr: 25, hpRegen: 5 },
    buildsFrom: ["ruby_crystal", "null_mantle"]
  },

  // ---------------------------------------------------------------- legendary: AD
  {
    id: "bloodletter",
    name: "Bloodletter's Edge",
    cost: 3200,
    tier: "mythic",
    tags: ["AD", "Crit"],
    stats: { attackDamage: 60, critChance: 0.2, lifesteal: 0.12 },
    buildsFrom: ["vamp_scepter", "pickaxe", "cloak"],
    passive: {
      id: "bloodletter_p",
      name: "Bloodthirst",
      description: "Critical strikes heal for 25% of the damage dealt. Mythic: +5 attack damage per legendary item.",
      uniquePerItem: true
    }
  },
  {
    id: "stormrender",
    name: "Stormrender",
    cost: 3100,
    tier: "mythic",
    tags: ["AD", "Attack Speed", "Crit"],
    stats: { attackDamage: 40, attackSpeed: 0.35, critChance: 0.2, moveSpeed: 0.06 },
    buildsFrom: ["recurve_bow", "cloak", "pickaxe"],
    passive: {
      id: "stormrender_p",
      name: "Chain Lightning",
      description: "Every 3rd attack deals 50 bonus magic damage and arcs to a nearby enemy. Mythic: +4% attack speed per legendary item.",
      uniquePerItem: true
    }
  },
  {
    id: "reaper_scythe",
    name: "Reaper's Scythe",
    cost: 3000,
    tier: "mythic",
    tags: ["AD", "Lethality"],
    stats: { attackDamage: 55, armorPen: 20, cdr: 0.15, moveSpeed: 0.05 },
    buildsFrom: ["brutalizer", "pickaxe"],
    passive: {
      id: "reaper_p",
      name: "Executioner",
      description: "Deals 12% bonus damage to targets below 40% health. Mythic: +3 lethality per legendary item.",
      uniquePerItem: true
    }
  },
  {
    id: "infinity_blade",
    name: "Infinity Blade",
    cost: 3400,
    tier: "legendary",
    tags: ["AD", "Crit"],
    stats: { attackDamage: 70, critChance: 0.2, critDamage: 0.3 },
    buildsFrom: ["pickaxe", "cloak", "long_sword"],
    passive: { id: "infinity_p", name: "Perfection", description: "Critical strikes deal an additional 30% damage." }
  },
  {
    id: "phantom_step",
    name: "Phantom Step",
    cost: 2900,
    tier: "legendary",
    tags: ["Attack Speed", "Crit", "Movement"],
    stats: { attackSpeed: 0.45, critChance: 0.2, moveSpeed: 0.07 },
    buildsFrom: ["recurve_bow", "cloak", "dagger"],
    passive: { id: "phantom_p", name: "Ghostwalk", description: "Attacks grant 8% move speed for 2 seconds (stacks 3 times)." }
  },
  {
    id: "sunder_axe",
    name: "Sunderaxe",
    cost: 3100,
    tier: "legendary",
    tags: ["AD", "Tank"],
    stats: { attackDamage: 40, hp: 400, cdr: 0.1 },
    buildsFrom: ["pickaxe", "giants_belt"],
    passive: {
      id: "sunder_p",
      name: "Cleave",
      description: "Attacks deal bonus physical damage equal to 4% of the target's maximum health."
    }
  },
  {
    id: "kraken_fang",
    name: "Kraken Fang",
    cost: 3000,
    tier: "legendary",
    tags: ["AD", "Attack Speed"],
    stats: { attackDamage: 45, attackSpeed: 0.3, moveSpeed: 0.05 },
    buildsFrom: ["recurve_bow", "pickaxe"],
    passive: { id: "kraken_p", name: "Riptide", description: "Every 3rd attack deals 60 bonus true damage." }
  },
  {
    id: "mortal_edge",
    name: "Mortal Edge",
    cost: 2700,
    tier: "legendary",
    tags: ["AD", "Crit"],
    stats: { attackDamage: 45, critChance: 0.2 },
    buildsFrom: ["pickaxe", "cloak"],
    passive: {
      id: "mortal_p",
      name: "Grievous Wounds",
      description: "Damaging attacks reduce enemy healing by 40% for 3 seconds."
    }
  },

  // ---------------------------------------------------------------- legendary: AP
  {
    id: "voidstaff",
    name: "Void Staff",
    cost: 2800,
    tier: "legendary",
    tags: ["AP"],
    stats: { abilityPower: 75, magicPenPercent: 0.4 },
    buildsFrom: ["blasting_wand", "amp_tome"],
    passive: { id: "void_p", name: "Dissolve", description: "Ignores 40% of the target's magic resistance." }
  },
  {
    id: "archmage_crown",
    name: "Archmage's Crown",
    cost: 3200,
    tier: "mythic",
    tags: ["AP", "Mana"],
    stats: { abilityPower: 90, mp: 500, cdr: 0.15 },
    buildsFrom: ["lost_chapter", "blasting_wand"],
    passive: {
      id: "archmage_p",
      name: "Overcharge",
      description: "Ability hits grant 3 ability power (max 30), reset on death. Mythic: +5% ability power per legendary item.",
      uniquePerItem: true
    }
  },
  {
    id: "hourglass",
    name: "Chronowarden's Hourglass",
    cost: 3000,
    tier: "legendary",
    tags: ["AP", "Tank"],
    stats: { abilityPower: 70, armor: 45 },
    buildsFrom: ["blasting_wand", "chain_vest"],
    active: {
      id: "stasis",
      name: "Stasis",
      cooldown: 120,
      description: "Become invulnerable and untargetable for 2.5 seconds, but unable to act."
    }
  },
  {
    id: "liandry_torment",
    name: "Torment Censer",
    cost: 3000,
    tier: "mythic",
    tags: ["AP", "Tank"],
    stats: { abilityPower: 70, hp: 300, magicPen: 12 },
    buildsFrom: ["blasting_wand", "giants_belt"],
    passive: {
      id: "torment_p",
      name: "Suffering",
      description: "Ability damage burns for 2% of the target's max health per second for 3 seconds. Mythic: +5 magic penetration per legendary item.",
      uniquePerItem: true
    }
  },
  {
    id: "rabadon",
    name: "Deathcap of the Magus",
    cost: 3600,
    tier: "legendary",
    tags: ["AP"],
    stats: { abilityPower: 120 },
    buildsFrom: ["blasting_wand", "blasting_wand"],
    passive: { id: "deathcap_p", name: "Magical Opus", description: "Increases total ability power by 35%." }
  },
  {
    id: "sorcerer_echo",
    name: "Echoing Sceptre",
    cost: 2900,
    tier: "legendary",
    tags: ["AP", "Movement"],
    stats: { abilityPower: 80, moveSpeed: 0.07, cdr: 0.1 },
    buildsFrom: ["blasting_wand", "amp_tome", "boots"],
    passive: { id: "echo_p", name: "Echo", description: "Abilities deal 40 bonus magic damage in a small area around the target." }
  },

  // ---------------------------------------------------------------- legendary: tank
  {
    id: "titan_plate",
    name: "Titanic Plating",
    cost: 3000,
    tier: "mythic",
    tags: ["Tank"],
    stats: { hp: 600, armor: 40, cdr: 0.1 },
    buildsFrom: ["giants_belt", "chain_vest"],
    passive: {
      id: "titan_p",
      name: "Immovable",
      description: "Take 8% less damage from champions. Mythic: +50 health per legendary item.",
      uniquePerItem: true
    }
  },
  {
    id: "spirit_visage",
    name: "Warden's Visage",
    cost: 2900,
    tier: "legendary",
    tags: ["Tank"],
    stats: { hp: 450, mr: 50, hpRegen: 12, cdr: 0.1 },
    buildsFrom: ["negatron", "giants_belt"],
    passive: { id: "visage_p", name: "Vitality", description: "Increases all healing and shielding received by 25%." }
  },
  {
    id: "thornmail",
    name: "Thornmail",
    cost: 2700,
    tier: "legendary",
    tags: ["Tank"],
    stats: { hp: 350, armor: 65 },
    buildsFrom: ["chain_vest", "ruby_crystal"],
    passive: {
      id: "thorn_p",
      name: "Retribution",
      description: "Reflects 20 + 10% of your armor as magic damage to attackers and applies Grievous Wounds."
    }
  },
  {
    id: "steel_bastion",
    name: "Steel Bastion",
    cost: 3100,
    tier: "legendary",
    tags: ["Tank", "Support"],
    stats: { hp: 500, armor: 30, mr: 30, tenacity: 0.2 },
    buildsFrom: ["aegis_epic", "chain_vest"],
    active: {
      id: "bastion_aura",
      name: "Rallying Aura",
      cooldown: 90,
      description: "Grant all nearby allies a 180 shield for 3 seconds."
    }
  },

  // ---------------------------------------------------------------- support
  {
    id: "mikael_chalice",
    name: "Chalice of Absolution",
    cost: 2700,
    tier: "legendary",
    tags: ["Support", "AP"],
    stats: { abilityPower: 40, mr: 30, mpRegen: 15, cdr: 0.1 },
    buildsFrom: ["aegis_epic", "amp_tome"],
    active: {
      id: "absolve",
      name: "Absolve",
      cooldown: 90,
      description: "Remove all crowd control from an ally and heal them for 150."
    }
  },
  {
    id: "redemption_orb",
    name: "Orb of Redemption",
    cost: 2500,
    tier: "legendary",
    tags: ["Support"],
    stats: { hp: 200, hpRegen: 15, mpRegen: 15, cdr: 0.15 },
    buildsFrom: ["aegis_epic", "ruby_crystal"],
    active: {
      id: "redeem",
      name: "Intervention",
      cooldown: 100,
      description: "Call down a beam at a location: heals allies for 200 and damages enemies for 10% of their max health."
    }
  },
  {
    id: "knights_vow",
    name: "Oathbound Vow",
    cost: 2600,
    tier: "legendary",
    tags: ["Support", "Tank"],
    stats: { hp: 450, armor: 35, hpRegen: 10, cdr: 0.1 },
    buildsFrom: ["aegis_epic", "chain_vest"],
    passive: {
      id: "vow_p",
      name: "Sacrifice",
      description: "Redirect 12% of damage taken by your lowest-health nearby ally to yourself and heal them for 8% of the damage they deal."
    }
  },

  // ---------------------------------------------------------------- consumables & trinkets
  {
    id: "health_potion",
    name: "Health Potion",
    cost: 50,
    tier: "consumable",
    tags: [],
    stats: {},
    buildsFrom: [],
    active: { id: "drink", name: "Drink", cooldown: 1, description: "Restore 120 health over 12 seconds." }
  },
  {
    id: "control_ward",
    name: "Control Ward",
    cost: 75,
    tier: "consumable",
    tags: ["Support"],
    stats: {},
    buildsFrom: [],
    active: {
      id: "place_control_ward",
      name: "Place Control Ward",
      cooldown: 1,
      description: "Place a ward that grants vision and reveals stealthed enemies. Lasts until destroyed."
    }
  },
  {
    id: "warding_trinket",
    name: "Warding Totem",
    cost: 0,
    tier: "trinket",
    tags: ["Support"],
    stats: {},
    buildsFrom: [],
    active: {
      id: "place_ward",
      name: "Place Ward",
      cooldown: 90,
      description: "Place an invisible ward that grants vision for 150 seconds."
    }
  },
  {
    id: "oracle_lens",
    name: "Oracle Lens",
    cost: 0,
    tier: "trinket",
    tags: ["Support"],
    stats: {},
    buildsFrom: [],
    active: {
      id: "sweep",
      name: "Sweep",
      cooldown: 90,
      description: "Reveal and disable enemy wards in a large area for 6 seconds."
    }
  }
];

export const ITEMS: ItemDefinition[] = ITEMS_RAW.map((i) => ({
  ...i,
  sellValue: i.sellValue ?? Math.floor(i.cost * 0.7)
}));

export const ITEM_BY_ID = new Map<string, ItemDefinition>(ITEMS.map((i) => [i.id, i]));

export function getItem(id: string): ItemDefinition | null {
  return ITEM_BY_ID.get(id) ?? null;
}

/** Total gold already invested in an item's components that the player owns. */
export function componentCost(item: ItemDefinition): number {
  return item.buildsFrom.reduce((sum, id) => {
    const c = ITEM_BY_ID.get(id);
    return sum + (c ? c.cost + componentCost(c) : 0);
  }, 0);
}

/** Gold needed to complete `item` given the components in `owned`. */
export function upgradeCost(item: ItemDefinition, owned: string[]): number {
  const pool = [...owned];
  let discount = 0;
  for (const compId of item.buildsFrom) {
    const idx = pool.indexOf(compId);
    if (idx >= 0) {
      pool.splice(idx, 1);
      const comp = ITEM_BY_ID.get(compId);
      if (comp) discount += comp.cost;
    }
  }
  return Math.max(0, item.cost - discount);
}

// ---------------------------------------------------------------------------
// Recommended builds
// ---------------------------------------------------------------------------

export const RECOMMENDED_BUILDS: Record<Role, { starter: string[]; core: string[]; situational: string[] }> = {
  top: {
    starter: ["doran_shield", "health_potion", "health_potion"],
    core: ["boots_armor", "titan_plate", "sunder_axe", "spirit_visage"],
    situational: ["thornmail", "steel_bastion", "mortal_edge", "hourglass"]
  },
  jungle: {
    starter: ["hunters_machete", "health_potion", "health_potion"],
    core: ["boots_lucid", "reaper_scythe", "sunder_axe", "titan_plate"],
    situational: ["mortal_edge", "spirit_visage", "thornmail", "bloodletter"]
  },
  mid: {
    starter: ["doran_ring", "health_potion", "health_potion"],
    core: ["boots_lucid", "archmage_crown", "voidstaff", "rabadon"],
    situational: ["hourglass", "liandry_torment", "sorcerer_echo", "boots_magic"]
  },
  adc: {
    starter: ["doran_blade", "health_potion"],
    core: ["boots_zeal", "stormrender", "infinity_blade", "phantom_step"],
    situational: ["bloodletter", "mortal_edge", "kraken_fang", "boots_swift"]
  },
  support: {
    starter: ["support_relic", "health_potion", "health_potion"],
    core: ["boots_lucid", "knights_vow", "redemption_orb", "mikael_chalice"],
    situational: ["steel_bastion", "spirit_visage", "thornmail", "control_ward"]
  }
};

export const CHAMPION_BUILD_OVERRIDES: Record<string, Partial<Record<"starter" | "core", string[]>>> = {
  chainwarden: { core: ["boots_lucid", "knights_vow", "steel_bastion", "spirit_visage"] },
  dawnpriest: { core: ["boots_lucid", "mikael_chalice", "redemption_orb", "archmage_crown"] },
  hexwarden: { core: ["boots_lucid", "archmage_crown", "liandry_torment", "voidstaff"] },
  bloodrune: { core: ["boots_lucid", "archmage_crown", "liandry_torment", "rabadon"] },
  ironclad: { core: ["boots_armor", "titan_plate", "thornmail", "spirit_visage"] },
  emberlash: { core: ["boots_zeal", "bloodletter", "sunder_axe", "mortal_edge"] },
  nocturneblade: { core: ["boots_lucid", "reaper_scythe", "mortal_edge", "infinity_blade"] },
  voidcaller: { core: ["boots_zeal", "stormrender", "voidstaff", "infinity_blade"] },
  mirrorblade: { core: ["boots_lucid", "stormrender", "infinity_blade", "hourglass"] }
};
