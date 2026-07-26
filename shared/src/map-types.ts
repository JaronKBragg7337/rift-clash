import { Team } from "./types";
import { Vec2 } from "./math";

export type StructureType = "outer_tower" | "inner_tower" | "inhib_tower" | "nexus_tower" | "inhibitor" | "nexus";

export type JungleCampType =
  | "blue_buff"
  | "red_buff"
  | "gromp"
  | "wolves"
  | "raptors"
  | "krugs"
  | "scuttle"
  | "dragon"
  | "herald"
  | "baron";

export type LaneId = "top" | "mid" | "bot";

export interface StructureDef {
  id: string;
  type: StructureType;
  team: Team;
  lane?: LaneId;
  pos: Vec2;
  attackRange: number;
  radius: number;
}

export interface JungleCampDef {
  id: string;
  type: JungleCampType;
  pos: Vec2;
  side: Team | "neutral";
  radius: number;
}

export interface BrushDef {
  id: string;
  polygon: Vec2[];
}

/** A thick polyline that carves walkable space (lanes, river). */
export interface CorridorDef {
  id: string;
  points: Vec2[];
  width: number;
}

/** A polygon of walkable space (bases, jungle quadrants). */
export interface AreaDef {
  id: string;
  polygon: Vec2[];
}

/** A circular walkable area (pits, camp clearings). */
export interface DiscDef {
  id: string;
  center: Vec2;
  radius: number;
}

/** Solid terrain carved OUT of walkable space (jungle walls). */
export interface BlockerDef {
  id: string;
  center: Vec2;
  radius: number;
}

export interface LaneDef {
  lane: LaneId;
  /** Waypoints from the Order (blue) nexus to the Chaos (red) nexus. */
  waypoints: Vec2[];
}

export interface MapDefinition {
  size: number;
  nexus: Record<Team, Vec2>;
  fountain: Record<Team, Vec2>;
  shopPos: Record<Team, Vec2>;
  structures: StructureDef[];
  jungleCamps: JungleCampDef[];
  brush: BrushDef[];
  corridors: CorridorDef[];
  areas: AreaDef[];
  discs: DiscDef[];
  blockers: BlockerDef[];
  lanes: LaneDef[];
}
