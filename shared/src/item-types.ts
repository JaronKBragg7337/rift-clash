import { StatBlock } from "./types";

export type ItemTag = "AD" | "AP" | "Tank" | "Support" | "Attack Speed" | "Crit" | "Mana" | "Movement" | "Lethality";

export interface ItemActive {
  id: string;
  name: string;
  cooldown: number;
  description: string;
}

export interface ItemPassive {
  id: string;
  name: string;
  description: string;
  uniquePerItem?: boolean; // "unique passive" - doesn't stack across duplicate items
}

export interface ItemDefinition {
  id: string;
  name: string;
  cost: number;
  sellValue: number;
  tier: "basic" | "epic" | "legendary" | "mythic" | "boots" | "consumable" | "trinket";
  tags: ItemTag[];
  stats: Partial<StatBlock>;
  buildsFrom: string[]; // item ids
  passive?: ItemPassive;
  active?: ItemActive;
  isStarter?: boolean;
}
