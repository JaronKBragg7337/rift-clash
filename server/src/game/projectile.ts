import { Team, Vec2 } from "@riftclash/shared";
import { CombatEntity } from "./entity";

export type ProjectileShape = "line" | "circle" | "cone";

export interface Projectile {
  id: string;
  /** Used by the client to pick VFX. */
  visualId: string;
  ownerId: string;
  team: Team;
  pos: Vec2;
  velocity: Vec2;
  radius: number;
  /** total distance the projectile may travel before expiring */
  maxDistance: number;
  traveled: number;
  /** true = passes through units and keeps going */
  piercing: boolean;
  /** ids already hit (for piercing projectiles) */
  hitIds: Set<string>;
  /** homing target; when set the projectile steers toward it */
  homingTargetId: string | null;
  /** can hit minions/monsters, not just champions */
  hitsMinions: boolean;
  hitsStructures: boolean;
  onHit: (target: CombatEntity) => void;
  onExpire?: (pos: Vec2) => void;
  /** stop after N hits (0 = unlimited) */
  maxHits: number;
  hitCount: number;
  /** attaches an arbitrary payload for boomerang-style return logic */
  data?: Record<string, unknown>;
  /** tick when the projectile was created */
  spawnTick: number;
}

export interface Zone {
  id: string;
  visualId: string;
  ownerId: string;
  team: Team;
  pos: Vec2;
  radius: number;
  endTick: number;
  /** called every tick for each enemy inside */
  onTickInside?: (target: CombatEntity, tick: number) => void;
  /** called once per entity when it first enters */
  onEnter?: (target: CombatEntity, tick: number) => void;
  /** called every tick regardless of occupants */
  onTick?: (zone: Zone, tick: number) => void;
  onExpire?: (zone: Zone) => void;
  /** entities currently considered inside */
  inside: Set<string>;
  /** blocks movement (e.g. Anivia wall) */
  blocksMovement: boolean;
  /** grants vision to the owning team */
  grantsVision: boolean;
  /** targets allies instead of enemies */
  targetsAllies: boolean;
  data?: Record<string, number>;
}
