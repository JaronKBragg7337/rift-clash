export const TICK_RATE = 30; // server simulation ticks per second
export const TICK_MS = 1000 / TICK_RATE;
export const SNAPSHOT_RATE = 20; // snapshots sent to clients per second

// World is a square, coordinates in "units" similar in spirit to LoL's ~15000x15000 map.
export const MAP_SIZE = 14800;

export const NAV_GRID_CELL = 60; // world units per pathing grid cell
export const NAV_GRID_DIM = Math.ceil(MAP_SIZE / NAV_GRID_CELL);

export const TEAMS = ["order", "chaos"] as const; // order = blue side (bottom-left), chaos = red side (top-right)

export const ROLES = ["top", "jungle", "mid", "adc", "support"] as const;

export const XP_TO_LEVEL: number[] = [
  0, 280, 660, 1140, 1720, 2400, 3180, 4060, 5040, 6120, 7300, 8580, 9960, 11440, 13020, 14700, 16480, 18360
]; // cumulative xp required for levels 1..18 (index 0 unused as level 1 = 0 xp)

export const MAX_LEVEL = 18;

export const RESPAWN_BASE = 6; // seconds at level 1
export const RESPAWN_PER_LEVEL = 2.2;

export const MINION_WAVE_INTERVAL = 30; // seconds
export const MINION_FIRST_SPAWN = 65; // seconds (siege every 3rd wave)
export const CANNON_WAVE_EVERY = 3;

export const JUNGLE_CAMP_RESPAWN = {
  small: 50,
  buff: 120,
  raptor: 100,
  wolves: 100,
  gromp: 100,
  krug: 100,
  scuttle: 130
};

export const DRAGON_RESPAWN = 150;
export const DRAGON_FIRST_SPAWN = 240;
export const HERALD_FIRST_SPAWN = 300;
export const HERALD_DESPAWN_FOR_BARON = 1200;
export const BARON_RESPAWN = 360;
export const BARON_FIRST_SPAWN = 1200;

export const RECALL_CHANNEL = 8; // seconds
export const RECALL_CHANNEL_UPGRADED = 4.5;

export const GOLD_PASSIVE_PER_SEC = 1.0 / 0.714; // ~1.4/s after 1:30 baseline (approx LoL passive gold)
export const GOLD_START = 500;
export const GOLD_KILL_BASE = 300;
export const GOLD_ASSIST_SHARE = 0.5;
export const GOLD_MINION_MELEE = 21;
export const GOLD_MINION_CASTER = 14;
export const GOLD_MINION_SIEGE = 60;
export const GOLD_MINION_SUPER = 60;

export const WARD_DURATION = 150;
export const CONTROL_WARD_DURATION = -1; // until destroyed
export const CHAMPION_BASE_VISION_RADIUS = 1200;
export const BRUSH_REVEAL_RADIUS = 0; // must be inside brush to see units inside it

export const SURRENDER_MIN_MINUTE = 15;
export const SURRENDER_VOTE_COOLDOWN = 300;
