import { Match } from "../match";
import { ADC_MODULES } from "./impl-adc";
import { JUNGLE_MODULES } from "./impl-jungle";
import { MID_MODULES } from "./impl-mid";
import { SUPPORT_MODULES } from "./impl-support";
import { TOP_MODULES } from "./impl-top";
import { ChampionModule } from "./helpers";

export const CHAMPION_MODULES: ChampionModule[] = [
  ...TOP_MODULES,
  ...JUNGLE_MODULES,
  ...MID_MODULES,
  ...ADC_MODULES,
  ...SUPPORT_MODULES
];

export function registerChampionModules(match: Match) {
  for (const mod of CHAMPION_MODULES) {
    for (const [abilityId, impl] of Object.entries(mod.abilities)) {
      match.abilityImpls.set(abilityId, impl);
    }
    if (mod.hooks) match.championHooks.set(mod.championId, mod.hooks);
  }
}

export { CHAMPIONS, CHAMPION_BY_ID, getChampionDef } from "./data";
