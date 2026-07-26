import { AbilityDefinition, ChampionDefinition, Role } from "@riftclash/shared";

type AbilityInput = Omit<AbilityDefinition, "id" | "slot" | "maxRank"> & { maxRank?: number };

function mk(
  id: string,
  name: string,
  title: string,
  roles: Role[],
  opts: Omit<ChampionDefinition, "id" | "name" | "title" | "roles" | "abilities"> & {
    passive: AbilityInput;
    Q: AbilityInput;
    W: AbilityInput;
    E: AbilityInput;
    R: AbilityInput;
  }
): ChampionDefinition {
  const { passive, Q, W, E, R, ...rest } = opts;
  const build = (slot: "passive" | "Q" | "W" | "E" | "R", a: AbilityInput): AbilityDefinition => ({
    ...a,
    id: `${id}_${slot.toLowerCase()}`,
    slot,
    maxRank: a.maxRank ?? (slot === "passive" ? 1 : slot === "R" ? 3 : 5)
  });
  return {
    id,
    name,
    title,
    roles,
    ...rest,
    abilities: {
      passive: build("passive", passive),
      Q: build("Q", Q),
      W: build("W", W),
      E: build("E", E),
      R: build("R", R)
    }
  };
}

const NO_CD = [0, 0, 0, 0, 0];
const NO_COST = [0, 0, 0, 0, 0];

// ===========================================================================
// TOP LANE
// ===========================================================================

const ironclad = mk("ironclad", "Ironclad", "the Bulwark Eternal", ["top"], {
  resource: "mana",
  difficulty: 1,
  rangeType: "melee",
  visual: { primaryColor: "#7d8ba8", secondaryColor: "#e0b24a", bodyShape: "humanoid", scale: 1.12, weapon: "axe" },
  base: {
    hp: 660, hpPerLevel: 108, mp: 320, mpPerLevel: 45,
    armor: 38, armorPerLevel: 4.2, mr: 32, mrPerLevel: 1.4,
    moveSpeed: 340, attackDamage: 66, adPerLevel: 4.1,
    attackSpeed: 0.62, attackSpeedPerLevel: 2.2, attackRange: 175,
    hpRegen: 9.5, hpRegenPerLevel: 0.9, mpRegen: 7.5, mpRegenPerLevel: 0.6
  },
  passive: {
    name: "Unyielding",
    description: "Every 4 seconds, Ironclad's next attack deals bonus magic damage equal to 6% of his maximum health and heals him for half that amount.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST, damageType: "magic"
  },
  Q: {
    name: "Sunder",
    description: "Slams the ground, dealing physical damage in a cone and reducing enemy armor by 15% for 4s.",
    castType: "skillshot_cone", cooldown: [8, 7.5, 7, 6.5, 6], cost: [40, 45, 50, 55, 60],
    range: 550, radius: 90, castTime: 0.25, damageType: "physical"
  },
  W: {
    name: "Aegis Stance",
    description: "Gains a shield and 40% tenacity for 3s. While active, incoming damage is reduced by 15%.",
    castType: "self", cooldown: [16, 15, 14, 13, 12], cost: [50, 55, 60, 65, 70], castTime: 0
  },
  E: {
    name: "Grapnel Charge",
    description: "Charges forward, knocking aside the first enemy champion hit and stunning them for 0.9s.",
    castType: "skillshot_line", cooldown: [17, 16, 15, 14, 13], cost: [60, 60, 60, 60, 60],
    range: 620, radius: 90, damageType: "physical"
  },
  R: {
    name: "Last Stand",
    description: "For 7s, gains massive armor and magic resist, and taunts nearby enemies for 1.4s.",
    castType: "self", cooldown: [120, 105, 90], cost: [100, 100, 100], radius: 600
  }
});

const emberlash = mk("emberlash", "Emberlash", "the Cinder Duelist", ["top", "mid"], {
  resource: "fury",
  difficulty: 2,
  rangeType: "melee",
  visual: { primaryColor: "#e2582c", secondaryColor: "#2b1a16", bodyShape: "humanoid", scale: 1.0, weapon: "sword" },
  base: {
    hp: 630, hpPerLevel: 99, mp: 100, mpPerLevel: 0,
    armor: 34, armorPerLevel: 3.6, mr: 32, mrPerLevel: 1.3,
    moveSpeed: 345, attackDamage: 68, adPerLevel: 4.4,
    attackSpeed: 0.68, attackSpeedPerLevel: 2.9, attackRange: 175,
    hpRegen: 8.5, hpRegenPerLevel: 0.8, mpRegen: 0, mpRegenPerLevel: 0
  },
  passive: {
    name: "Kindling",
    description: "Attacks and abilities build Fury. At 100 Fury, the next ability is empowered and consumes it all.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Searing Slash",
    description: "Slashes in an arc dealing physical damage. Empowered: deals bonus damage and applies a burn.",
    castType: "skillshot_cone", cooldown: [5, 4.6, 4.2, 3.8, 3.4], cost: NO_COST,
    range: 450, radius: 110, castTime: 0.18, damageType: "physical"
  },
  W: {
    name: "Cinder Step",
    description: "Dashes a short distance, leaving a trail of fire that burns enemies. Empowered: the trail lasts twice as long.",
    castType: "skillshot_line", cooldown: [13, 12, 11, 10, 9], cost: NO_COST, range: 500, damageType: "magic"
  },
  E: {
    name: "Ashen Guard",
    description: "Gains attack speed and lifesteal for 5s. Empowered: also heals for a burst on cast.",
    castType: "self", cooldown: [15, 14, 13, 12, 11], cost: NO_COST
  },
  R: {
    name: "Immolate",
    description: "Erupts in flame, dealing heavy magic damage around him and slowing enemies by 40% for 2s.",
    castType: "self", cooldown: [100, 85, 70], cost: NO_COST, radius: 550, damageType: "magic"
  }
});

const stonewarden = mk("stonewarden", "Stonewarden", "Keeper of the Deep Roads", ["top", "support"], {
  resource: "mana",
  difficulty: 2,
  rangeType: "melee",
  visual: { primaryColor: "#6b7b6a", secondaryColor: "#c9d6a8", bodyShape: "construct", scale: 1.25, weapon: "gauntlet" },
  base: {
    hp: 690, hpPerLevel: 112, mp: 300, mpPerLevel: 40,
    armor: 40, armorPerLevel: 4.5, mr: 32, mrPerLevel: 1.5,
    moveSpeed: 335, attackDamage: 62, adPerLevel: 3.6,
    attackSpeed: 0.6, attackSpeedPerLevel: 1.9, attackRange: 150,
    hpRegen: 10, hpRegenPerLevel: 1.0, mpRegen: 7, mpRegenPerLevel: 0.5
  },
  passive: {
    name: "Bedrock",
    description: "Standing still for 2s grants a stacking shield that persists until broken.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Fissure",
    description: "Cracks the earth in a line, dealing magic damage and slowing by 30% for 2s.",
    castType: "skillshot_line", cooldown: [9, 8.5, 8, 7.5, 7], cost: [50, 55, 60, 65, 70],
    range: 800, radius: 80, projectileSpeed: 1400, damageType: "magic"
  },
  W: {
    name: "Stone Skin",
    description: "Gains armor and magic resist for 4s and becomes immune to slows.",
    castType: "self", cooldown: [18, 17, 16, 15, 14], cost: [60, 60, 60, 60, 60]
  },
  E: {
    name: "Upheaval",
    description: "Erupts the ground at a location after 0.6s, knocking enemies up for 0.8s.",
    castType: "skillshot_circle", cooldown: [15, 14, 13, 12, 11], cost: [70, 75, 80, 85, 90],
    range: 750, radius: 280, castTime: 0.35, damageType: "magic"
  },
  R: {
    name: "Tectonic Wall",
    description: "Raises an impassable wall of stone for 5s, blocking movement and projectiles.",
    castType: "skillshot_line", cooldown: [130, 115, 100], cost: [100, 100, 100], range: 900, radius: 700
  }
});

// ===========================================================================
// JUNGLE
// ===========================================================================

const thornheart = mk("thornheart", "Thornheart", "the Verdant Hunt", ["jungle", "top"], {
  resource: "mana",
  difficulty: 2,
  rangeType: "melee",
  visual: { primaryColor: "#3f8b52", secondaryColor: "#8fd18f", bodyShape: "beast", scale: 1.15, weapon: "none" },
  base: {
    hp: 645, hpPerLevel: 104, mp: 290, mpPerLevel: 42,
    armor: 36, armorPerLevel: 4.0, mr: 32, mrPerLevel: 1.3,
    moveSpeed: 345, attackDamage: 65, adPerLevel: 3.9,
    attackSpeed: 0.67, attackSpeedPerLevel: 2.6, attackRange: 165,
    hpRegen: 9, hpRegenPerLevel: 0.85, mpRegen: 7.5, mpRegenPerLevel: 0.55
  },
  passive: {
    name: "Predator's Scent",
    description: "Gains 20% move speed toward enemy champions below 40% health, and heals when killing monsters.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Rend",
    description: "Mauls the target, dealing bonus physical damage and applying a bleed for 4s.",
    castType: "targeted", cooldown: [7, 6.5, 6, 5.5, 5], cost: [35, 40, 45, 50, 55],
    range: 300, damageType: "physical"
  },
  W: {
    name: "Bramble Snare",
    description: "Throws a snare that roots the first enemy hit for 1.5s.",
    castType: "skillshot_line", cooldown: [14, 13, 12, 11, 10], cost: [55, 60, 65, 70, 75],
    range: 900, radius: 70, projectileSpeed: 1500, damageType: "magic"
  },
  E: {
    name: "Feral Leap",
    description: "Leaps to a location, dealing physical damage on landing. Resets on takedown.",
    castType: "skillshot_circle", cooldown: [13, 12, 11, 10, 9], cost: [50, 50, 50, 50, 50],
    range: 650, radius: 250, damageType: "physical"
  },
  R: {
    name: "Apex Predator",
    description: "Marks an enemy champion for 8s, gaining true sight of them and 35% bonus damage against them.",
    castType: "targeted", cooldown: [90, 75, 60], cost: [80, 80, 80], range: 1400
  }
});

const nocturneblade = mk("nocturneblade", "Nocturneblade", "Whisper of the Long Dark", ["jungle", "mid"], {
  resource: "energy",
  difficulty: 3,
  rangeType: "melee",
  visual: { primaryColor: "#4a3d6b", secondaryColor: "#c04a8a", bodyShape: "humanoid", scale: 0.98, weapon: "dagger" },
  base: {
    hp: 610, hpPerLevel: 96, mp: 200, mpPerLevel: 0,
    armor: 34, armorPerLevel: 3.8, mr: 32, mrPerLevel: 1.3,
    moveSpeed: 350, attackDamage: 66, adPerLevel: 3.5,
    attackSpeed: 0.7, attackSpeedPerLevel: 3.1, attackRange: 160,
    hpRegen: 8, hpRegenPerLevel: 0.8, mpRegen: 50, mpRegenPerLevel: 0
  },
  passive: {
    name: "Umbral Mark",
    description: "Hitting a champion with 3 different abilities detonates a mark for bonus true damage.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST, damageType: "true"
  },
  Q: {
    name: "Shadowstep",
    description: "Blinks a short distance and empowers the next attack with bonus damage.",
    castType: "skillshot_line", cooldown: [6, 5.5, 5, 4.5, 4], cost: [40, 40, 40, 40, 40],
    range: 450, damageType: "physical"
  },
  W: {
    name: "Nightveil",
    description: "Becomes stealthed for 2.5s and gains 30% move speed. Attacking breaks stealth.",
    castType: "self", cooldown: [20, 18, 16, 14, 12], cost: [50, 50, 50, 50, 50]
  },
  E: {
    name: "Ripcut",
    description: "Throws a blade that deals physical damage and slows by 35% for 1.5s.",
    castType: "skillshot_line", cooldown: [9, 8, 7, 6, 5], cost: [50, 50, 50, 50, 50],
    range: 800, radius: 60, projectileSpeed: 1900, damageType: "physical"
  },
  R: {
    name: "Death Sentence",
    description: "Dashes to an enemy champion, becoming untargetable during the dash and executing targets below 20% health.",
    castType: "targeted", cooldown: [80, 65, 50], cost: [0, 0, 0], range: 750, damageType: "physical"
  }
});

const gravelord = mk("gravelord", "Gravelord", "the Sundered Colossus", ["jungle", "top"], {
  resource: "mana",
  difficulty: 2,
  rangeType: "melee",
  visual: { primaryColor: "#5a4a6b", secondaryColor: "#9b7fc7", bodyShape: "construct", scale: 1.3, weapon: "gauntlet" },
  base: {
    hp: 675, hpPerLevel: 110, mp: 280, mpPerLevel: 38,
    armor: 39, armorPerLevel: 4.3, mr: 32, mrPerLevel: 1.4,
    moveSpeed: 335, attackDamage: 64, adPerLevel: 3.8,
    attackSpeed: 0.6, attackSpeedPerLevel: 2.0, attackRange: 160,
    hpRegen: 9.5, hpRegenPerLevel: 0.9, mpRegen: 7, mpRegenPerLevel: 0.5
  },
  passive: {
    name: "Gravity Well",
    description: "Abilities apply Heaviness, slowing enemies by 8% per stack (max 3).",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Crush",
    description: "Smashes an area, dealing magic damage based on the target's maximum health.",
    castType: "skillshot_circle", cooldown: [8, 7.5, 7, 6.5, 6], cost: [55, 60, 65, 70, 75],
    range: 600, radius: 260, castTime: 0.3, damageType: "magic"
  },
  W: {
    name: "Singularity",
    description: "Creates a gravity field for 3s that pulls enemies toward its center.",
    castType: "skillshot_circle", cooldown: [18, 17, 16, 15, 14], cost: [70, 75, 80, 85, 90],
    range: 800, radius: 330, damageType: "magic"
  },
  E: {
    name: "Bulwark",
    description: "Shields himself and the lowest-health nearby ally for 3s.",
    castType: "self", cooldown: [16, 15, 14, 13, 12], cost: [60, 65, 70, 75, 80], radius: 800
  },
  R: {
    name: "Event Horizon",
    description: "Collapses space at a location, dealing heavy magic damage and suppressing enemies caught in the center for 1.5s.",
    castType: "skillshot_circle", cooldown: [120, 100, 80], cost: [100, 100, 100],
    range: 700, radius: 400, castTime: 0.6, damageType: "magic"
  }
});

// ===========================================================================
// MID LANE
// ===========================================================================

const arcanist = mk("arcanist", "Arcanist Vell", "the Unbound Equation", ["mid"], {
  resource: "mana",
  difficulty: 2,
  rangeType: "ranged",
  visual: { primaryColor: "#3f6fd4", secondaryColor: "#8fd0ff", bodyShape: "humanoid", scale: 0.98, weapon: "staff" },
  base: {
    hp: 545, hpPerLevel: 92, mp: 480, mpPerLevel: 60,
    armor: 21, armorPerLevel: 3.5, mr: 30, mrPerLevel: 1.3,
    moveSpeed: 335, attackDamage: 53, adPerLevel: 3.2,
    attackSpeed: 0.62, attackSpeedPerLevel: 2.0, attackRange: 550,
    hpRegen: 6, hpRegenPerLevel: 0.6, mpRegen: 12, mpRegenPerLevel: 0.9
  },
  passive: {
    name: "Resonance",
    description: "Hitting an enemy with an ability grants a stack of Resonance. At 4 stacks, the next ability costs no mana and deals 25% more damage.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Arcane Bolt",
    description: "Fires a long-range bolt that deals magic damage to the first enemy hit.",
    castType: "skillshot_line", cooldown: [5, 4.6, 4.2, 3.8, 3.4], cost: [50, 55, 60, 65, 70],
    range: 1100, radius: 60, projectileSpeed: 1800, damageType: "magic"
  },
  W: {
    name: "Null Field",
    description: "Creates a zone for 3s that deals magic damage per second and reduces enemy magic resist.",
    castType: "skillshot_circle", cooldown: [12, 11, 10, 9, 8], cost: [70, 75, 80, 85, 90],
    range: 900, radius: 300, damageType: "magic"
  },
  E: {
    name: "Phase Shift",
    description: "Blinks a short distance and gains a decaying shield.",
    castType: "skillshot_line", cooldown: [18, 16.5, 15, 13.5, 12], cost: [60, 60, 60, 60, 60], range: 500
  },
  R: {
    name: "Singular Beam",
    description: "Channels a devastating beam in a line for 1.5s, dealing heavy magic damage repeatedly.",
    castType: "channel", cooldown: [110, 95, 80], cost: [120, 120, 120],
    range: 1300, radius: 130, damageType: "magic"
  }
});

const stormcaller = mk("stormcaller", "Stormcaller Yue", "Voice of the Tempest", ["mid", "support"], {
  resource: "mana",
  difficulty: 3,
  rangeType: "ranged",
  visual: { primaryColor: "#6fd8e8", secondaryColor: "#f0f6ff", bodyShape: "ethereal", scale: 1.0, weapon: "staff" },
  base: {
    hp: 530, hpPerLevel: 88, mp: 460, mpPerLevel: 58,
    armor: 20, armorPerLevel: 3.4, mr: 30, mrPerLevel: 1.3,
    moveSpeed: 340, attackDamage: 51, adPerLevel: 3.0,
    attackSpeed: 0.64, attackSpeedPerLevel: 2.1, attackRange: 525,
    hpRegen: 5.5, hpRegenPerLevel: 0.6, mpRegen: 13, mpRegenPerLevel: 1.0
  },
  passive: {
    name: "Static Charge",
    description: "Every 3rd ability hit on the same target chains lightning to 2 nearby enemies.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST, damageType: "magic"
  },
  Q: {
    name: "Chain Lightning",
    description: "Fires lightning that bounces to up to 3 targets, dealing reduced damage per bounce.",
    castType: "targeted", cooldown: [7, 6.5, 6, 5.5, 5], cost: [60, 65, 70, 75, 80],
    range: 700, damageType: "magic"
  },
  W: {
    name: "Gale Step",
    description: "Blinks and leaves a cyclone that knocks enemies up after 1s.",
    castType: "skillshot_line", cooldown: [20, 18, 16, 14, 12], cost: [80, 80, 80, 80, 80], range: 550, radius: 220
  },
  E: {
    name: "Tailwind",
    description: "Grants an ally (or self) a burst of move speed and a shield for 3s.",
    castType: "targeted", cooldown: [14, 13, 12, 11, 10], cost: [65, 70, 75, 80, 85], range: 800
  },
  R: {
    name: "Maelstrom",
    description: "Summons a storm at a location for 4s that slows and repeatedly strikes enemies inside.",
    castType: "skillshot_circle", cooldown: [130, 115, 100], cost: [120, 120, 120],
    range: 1000, radius: 450, damageType: "magic"
  }
});

const bloodrune = mk("bloodrune", "Bloodrune Sael", "the Crimson Ledger", ["mid", "support"], {
  resource: "mana",
  difficulty: 3,
  rangeType: "ranged",
  visual: { primaryColor: "#a01f3c", secondaryColor: "#f2b8c6", bodyShape: "ethereal", scale: 1.0, weapon: "none" },
  base: {
    hp: 555, hpPerLevel: 95, mp: 440, mpPerLevel: 55,
    armor: 22, armorPerLevel: 3.6, mr: 30, mrPerLevel: 1.3,
    moveSpeed: 335, attackDamage: 54, adPerLevel: 3.1,
    attackSpeed: 0.63, attackSpeedPerLevel: 2.0, attackRange: 525,
    hpRegen: 6.5, hpRegenPerLevel: 0.65, mpRegen: 11, mpRegenPerLevel: 0.85
  },
  passive: {
    name: "Blood Price",
    description: "Abilities can be cast using health when out of mana, and healing done is increased by 20%.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Siphon",
    description: "Drains life from an enemy, dealing magic damage and healing for 60% of it.",
    castType: "targeted", cooldown: [6, 5.5, 5, 4.5, 4], cost: [50, 55, 60, 65, 70],
    range: 650, damageType: "magic"
  },
  W: {
    name: "Crimson Bond",
    description: "Links to an ally for 6s, sharing 20% of damage they take and healing both over time.",
    castType: "targeted", cooldown: [18, 17, 16, 15, 14], cost: [70, 70, 70, 70, 70], range: 900
  },
  E: {
    name: "Hemorrhage",
    description: "Curses an area, dealing magic damage over 3s and reducing healing by 50%.",
    castType: "skillshot_circle", cooldown: [11, 10.5, 10, 9.5, 9], cost: [65, 70, 75, 80, 85],
    range: 850, radius: 280, damageType: "magic"
  },
  R: {
    name: "Exsanguinate",
    description: "Roots an enemy champion for 1.5s, then deals massive magic damage based on their missing health.",
    castType: "targeted", cooldown: [110, 95, 80], cost: [100, 100, 100], range: 700, damageType: "magic"
  }
});

const mirrorblade = mk("mirrorblade", "Mirrorblade Kaia", "the Perfect Reflection", ["mid", "top"], {
  resource: "mana",
  difficulty: 3,
  rangeType: "melee",
  visual: { primaryColor: "#c8ccd8", secondaryColor: "#6f8fd8", bodyShape: "humanoid", scale: 1.0, weapon: "sword" },
  base: {
    hp: 605, hpPerLevel: 98, mp: 340, mpPerLevel: 45,
    armor: 33, armorPerLevel: 3.7, mr: 32, mrPerLevel: 1.3,
    moveSpeed: 345, attackDamage: 64, adPerLevel: 3.4,
    attackSpeed: 0.7, attackSpeedPerLevel: 3.0, attackRange: 175,
    hpRegen: 8, hpRegenPerLevel: 0.8, mpRegen: 8, mpRegenPerLevel: 0.7
  },
  passive: {
    name: "Afterimage",
    description: "Dashing leaves a mirror image that explodes for magic damage after 1s.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST, damageType: "magic"
  },
  Q: {
    name: "Split Strike",
    description: "Dashes through an enemy, dealing physical damage. Refunds half its cooldown on a takedown.",
    castType: "targeted", cooldown: [11, 10, 9, 8, 7], cost: [50, 50, 50, 50, 50],
    range: 550, damageType: "physical"
  },
  W: {
    name: "Refraction",
    description: "Becomes untargetable for 0.6s and reflects the next ability that would hit her.",
    castType: "self", cooldown: [22, 20, 18, 16, 14], cost: [60, 60, 60, 60, 60]
  },
  E: {
    name: "Glass Storm",
    description: "Whirls shards outward, dealing magic damage and slowing enemies hit by 25%.",
    castType: "self", cooldown: [9, 8.5, 8, 7.5, 7], cost: [55, 60, 65, 70, 75], radius: 450, damageType: "magic"
  },
  R: {
    name: "Perfect Mirror",
    description: "Creates 2 clones that mimic her attacks for 8s, each dealing 30% of her damage.",
    castType: "self", cooldown: [120, 105, 90], cost: [100, 100, 100]
  }
});

// ===========================================================================
// ADC
// ===========================================================================

const frostfletch = mk("frostfletch", "Frostfletch", "the Winter Marksman", ["adc"], {
  resource: "mana",
  difficulty: 1,
  rangeType: "ranged",
  visual: { primaryColor: "#7fd4f0", secondaryColor: "#e8f7ff", bodyShape: "humanoid", scale: 0.96, weapon: "bow" },
  base: {
    hp: 540, hpPerLevel: 94, mp: 300, mpPerLevel: 40,
    armor: 24, armorPerLevel: 3.4, mr: 30, mrPerLevel: 1.2,
    moveSpeed: 325, attackDamage: 59, adPerLevel: 3.0,
    attackSpeed: 0.66, attackSpeedPerLevel: 3.4, attackRange: 600,
    hpRegen: 5.5, hpRegenPerLevel: 0.55, mpRegen: 7, mpRegenPerLevel: 0.65
  },
  passive: {
    name: "Frost Shot",
    description: "Attacks slow enemies by 12% for 2s. Slowed targets take 10% bonus damage from Frostfletch.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Volley",
    description: "Fires a spread of 5 arrows in a cone, each dealing physical damage.",
    castType: "skillshot_cone", cooldown: [10, 9, 8, 7, 6], cost: [40, 45, 50, 55, 60],
    range: 900, radius: 55, projectileSpeed: 1700, damageType: "physical"
  },
  W: {
    name: "Hawkeye",
    description: "Reveals an area for 4s, granting vision and marking enemies revealed.",
    castType: "skillshot_circle", cooldown: [70, 62, 54, 46, 38], cost: [50, 50, 50, 50, 50], range: 4500, radius: 700
  },
  E: {
    name: "Glacial Barrage",
    description: "Gains 60% attack speed for 4s; each attack applies a stronger slow.",
    castType: "self", cooldown: [14, 13, 12, 11, 10], cost: [45, 50, 55, 60, 65]
  },
  R: {
    name: "Winter's Judgment",
    description: "Fires a giant arrow across the map that stuns the first champion hit for up to 2.5s based on distance travelled.",
    castType: "skillshot_line", cooldown: [90, 75, 60], cost: [100, 100, 100],
    range: 6000, radius: 130, projectileSpeed: 1600, damageType: "magic"
  }
});

const gunslinger = mk("gunslinger", "Rell Quickshot", "the Powder Baron", ["adc"], {
  resource: "mana",
  difficulty: 2,
  rangeType: "ranged",
  visual: { primaryColor: "#d9a441", secondaryColor: "#4a3520", bodyShape: "humanoid", scale: 0.98, weapon: "dagger" },
  base: {
    hp: 555, hpPerLevel: 96, mp: 290, mpPerLevel: 38,
    armor: 25, armorPerLevel: 3.5, mr: 30, mrPerLevel: 1.2,
    moveSpeed: 330, attackDamage: 61, adPerLevel: 3.2,
    attackSpeed: 0.65, attackSpeedPerLevel: 3.2, attackRange: 550,
    hpRegen: 5.5, hpRegenPerLevel: 0.55, mpRegen: 7.5, mpRegenPerLevel: 0.65
  },
  passive: {
    name: "Hot Load",
    description: "Every 3rd attack fires a double shot dealing 60% bonus physical damage.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Piercing Round",
    description: "Fires a bullet that pierces all enemies in a line.",
    castType: "skillshot_line", cooldown: [8, 7.2, 6.4, 5.6, 4.8], cost: [45, 50, 55, 60, 65],
    range: 1000, radius: 60, projectileSpeed: 2200, damageType: "physical"
  },
  W: {
    name: "Powder Keg",
    description: "Places a barrel that explodes after 4s or when shot, dealing area damage and slowing.",
    castType: "skillshot_circle", cooldown: [16, 15, 14, 13, 12], cost: [40, 40, 40, 40, 40],
    range: 800, radius: 350, damageType: "physical"
  },
  E: {
    name: "Quickdraw",
    description: "Rolls a short distance and gains stacking attack speed.",
    castType: "skillshot_line", cooldown: [12, 11, 10, 9, 8], cost: [40, 40, 40, 40, 40], range: 425
  },
  R: {
    name: "Bullet Hell",
    description: "Channels for 2.5s, firing bullets at random enemies in a large area.",
    castType: "channel", cooldown: [110, 95, 80], cost: [100, 100, 100], radius: 1200, damageType: "physical"
  }
});

const voidcaller = mk("voidcaller", "Xyth", "the Hollow Chorus", ["adc", "mid"], {
  resource: "mana",
  difficulty: 3,
  rangeType: "ranged",
  visual: { primaryColor: "#8a3fd4", secondaryColor: "#d99bff", bodyShape: "ethereal", scale: 1.05, weapon: "none" },
  base: {
    hp: 535, hpPerLevel: 90, mp: 350, mpPerLevel: 45,
    armor: 23, armorPerLevel: 3.4, mr: 30, mrPerLevel: 1.2,
    moveSpeed: 330, attackDamage: 56, adPerLevel: 3.0,
    attackSpeed: 0.64, attackSpeedPerLevel: 3.0, attackRange: 575,
    hpRegen: 5.5, hpRegenPerLevel: 0.55, mpRegen: 8, mpRegenPerLevel: 0.7
  },
  passive: {
    name: "Hollow Growth",
    description: "Champion takedowns permanently increase attack range by 15 (max 150).",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Void Lance",
    description: "Fires a lance that deals magic damage, increased by 50% against targets below half health.",
    castType: "skillshot_line", cooldown: [6, 5.5, 5, 4.5, 4], cost: [55, 60, 65, 70, 75],
    range: 950, radius: 65, projectileSpeed: 2000, damageType: "magic"
  },
  W: {
    name: "Dissonance",
    description: "Next 3 attacks deal bonus magic damage and reduce the target's magic resist.",
    castType: "self", cooldown: [13, 12, 11, 10, 9], cost: [50, 50, 50, 50, 50], damageType: "magic"
  },
  E: {
    name: "Rift Walk",
    description: "Teleports a short distance; the destination erupts for magic damage.",
    castType: "skillshot_line", cooldown: [16, 15, 14, 13, 12], cost: [70, 70, 70, 70, 70],
    range: 500, radius: 250, damageType: "magic"
  },
  R: {
    name: "Devour",
    description: "Executes a nearby low-health enemy champion, permanently gaining bonus attack damage. Otherwise deals heavy magic damage.",
    castType: "targeted", cooldown: [100, 80, 60], cost: [100, 100, 100], range: 600, damageType: "magic"
  }
});

// ===========================================================================
// SUPPORT
// ===========================================================================

const chainwarden = mk("chainwarden", "Chainwarden Vok", "the Iron Reach", ["support"], {
  resource: "mana",
  difficulty: 2,
  rangeType: "melee",
  visual: { primaryColor: "#4f5f6f", secondaryColor: "#8ad0c0", bodyShape: "humanoid", scale: 1.2, weapon: "gauntlet" },
  base: {
    hp: 655, hpPerLevel: 106, mp: 320, mpPerLevel: 42,
    armor: 36, armorPerLevel: 4.0, mr: 32, mrPerLevel: 1.4,
    moveSpeed: 330, attackDamage: 63, adPerLevel: 3.6,
    attackSpeed: 0.62, attackSpeedPerLevel: 2.1, attackRange: 175,
    hpRegen: 9, hpRegenPerLevel: 0.85, mpRegen: 7.5, mpRegenPerLevel: 0.6
  },
  passive: {
    name: "Iron Grip",
    description: "Basic attacks against champions grant a stacking shield and 5% bonus move speed.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Harpoon",
    description: "Throws a hook that drags the first enemy hit back and stuns them for 0.8s.",
    castType: "skillshot_line", cooldown: [16, 15, 14, 13, 12], cost: [70, 75, 80, 85, 90],
    range: 1050, radius: 65, projectileSpeed: 1750, damageType: "magic"
  },
  W: {
    name: "Anchor Slam",
    description: "Slams the ground, dealing magic damage and slowing by 40% for 2s.",
    castType: "self", cooldown: [10, 9.5, 9, 8.5, 8], cost: [60, 60, 60, 60, 60], radius: 400, damageType: "magic"
  },
  E: {
    name: "Rally Chain",
    description: "Chains to an ally, granting both a shield and 25% move speed toward each other for 4s.",
    castType: "targeted", cooldown: [15, 14, 13, 12, 11], cost: [60, 65, 70, 75, 80], range: 900
  },
  R: {
    name: "Iron Maiden",
    description: "Locks an enemy champion in place for 1.75s, suppressing them and dealing damage over the duration.",
    castType: "targeted", cooldown: [120, 105, 90], cost: [100, 100, 100], range: 550, damageType: "magic"
  }
});

const dawnpriest = mk("dawnpriest", "Dawnpriest Aurelia", "Light of the First Morning", ["support"], {
  resource: "mana",
  difficulty: 1,
  rangeType: "ranged",
  visual: { primaryColor: "#f0d68a", secondaryColor: "#fff8e0", bodyShape: "humanoid", scale: 0.98, weapon: "staff" },
  base: {
    hp: 560, hpPerLevel: 92, mp: 450, mpPerLevel: 55,
    armor: 26, armorPerLevel: 3.6, mr: 30, mrPerLevel: 1.3,
    moveSpeed: 335, attackDamage: 52, adPerLevel: 3.0,
    attackSpeed: 0.62, attackSpeedPerLevel: 2.0, attackRange: 550,
    hpRegen: 6.5, hpRegenPerLevel: 0.65, mpRegen: 12, mpRegenPerLevel: 0.9
  },
  passive: {
    name: "Radiance",
    description: "Healing or shielding an ally grants them 15% move speed for 2s.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Sunbeam",
    description: "Fires a beam of light dealing magic damage to enemies and healing allies it passes through.",
    castType: "skillshot_line", cooldown: [8, 7.5, 7, 6.5, 6], cost: [60, 65, 70, 75, 80],
    range: 900, radius: 90, projectileSpeed: 1600, damageType: "magic"
  },
  W: {
    name: "Blessing",
    description: "Heals an ally and grants them a shield for 3s.",
    castType: "targeted", cooldown: [10, 9.5, 9, 8.5, 8], cost: [80, 85, 90, 95, 100], range: 750
  },
  E: {
    name: "Consecrate",
    description: "Blesses the ground for 4s: allies inside gain move speed, enemies inside are slowed by 30%.",
    castType: "skillshot_circle", cooldown: [16, 15, 14, 13, 12], cost: [70, 75, 80, 85, 90], range: 800, radius: 350
  },
  R: {
    name: "Dawnbreak",
    description: "Calls down a pillar of light: allies in the area are healed massively and cleansed of crowd control.",
    castType: "skillshot_circle", cooldown: [140, 120, 100], cost: [120, 120, 120], range: 1000, radius: 500
  }
});

const hexwarden = mk("hexwarden", "Hexwarden Pell", "the Trapmaker", ["support", "jungle"], {
  resource: "mana",
  difficulty: 2,
  rangeType: "ranged",
  visual: { primaryColor: "#5fb08a", secondaryColor: "#d0f0c0", bodyShape: "small", scale: 0.85, weapon: "none" },
  base: {
    hp: 570, hpPerLevel: 94, mp: 400, mpPerLevel: 50,
    armor: 27, armorPerLevel: 3.7, mr: 30, mrPerLevel: 1.3,
    moveSpeed: 340, attackDamage: 54, adPerLevel: 3.1,
    attackSpeed: 0.63, attackSpeedPerLevel: 2.2, attackRange: 500,
    hpRegen: 6.5, hpRegenPerLevel: 0.65, mpRegen: 11, mpRegenPerLevel: 0.85
  },
  passive: {
    name: "Cunning",
    description: "Gains a stack of Cunning every 10s (max 3). Traps and wards cost a stack instead of a cooldown.",
    castType: "instant", cooldown: NO_CD, cost: NO_COST
  },
  Q: {
    name: "Hex Trap",
    description: "Places an invisible trap that arms after 1.5s, rooting and revealing the first enemy champion to trigger it.",
    castType: "skillshot_circle", cooldown: [2, 2, 2, 2, 2], cost: [30, 30, 30, 30, 30], range: 900, radius: 130
  },
  W: {
    name: "Hex Bolt",
    description: "Fires a bolt dealing magic damage; deals double damage to targets caught in a trap.",
    castType: "skillshot_line", cooldown: [7, 6.5, 6, 5.5, 5], cost: [55, 60, 65, 70, 75],
    range: 850, radius: 60, projectileSpeed: 1800, damageType: "magic"
  },
  E: {
    name: "Scamper",
    description: "Gains 40% move speed for 2s and ignores unit collision.",
    castType: "self", cooldown: [15, 14, 13, 12, 11], cost: [50, 50, 50, 50, 50]
  },
  R: {
    name: "Grand Snare",
    description: "Launches a net that roots all enemies in a large area for 2s and reveals them.",
    castType: "skillshot_circle", cooldown: [110, 95, 80], cost: [100, 100, 100],
    range: 1100, radius: 400, damageType: "magic"
  }
});

// ===========================================================================

export const CHAMPIONS: ChampionDefinition[] = [
  ironclad,
  emberlash,
  stonewarden,
  thornheart,
  nocturneblade,
  gravelord,
  arcanist,
  stormcaller,
  bloodrune,
  mirrorblade,
  frostfletch,
  gunslinger,
  voidcaller,
  chainwarden,
  dawnpriest,
  hexwarden
];

export const CHAMPION_BY_ID = new Map<string, ChampionDefinition>(CHAMPIONS.map((c) => [c.id, c]));

export function getChampionDef(id: string): ChampionDefinition {
  const def = CHAMPION_BY_ID.get(id);
  if (!def) throw new Error(`Unknown champion: ${id}`);
  return def;
}
