import { MAP_SIZE } from "./constants";
import { Vec2 } from "./math";
import {
  AreaDef,
  BlockerDef,
  BrushDef,
  CorridorDef,
  DiscDef,
  JungleCampDef,
  LaneDef,
  MapDefinition,
  StructureDef
} from "./map-types";
import { Team } from "./types";

/** Normalized [0,1] coordinate -> world units. */
const p = (nx: number, ny: number): Vec2 => ({ x: nx * MAP_SIZE, y: ny * MAP_SIZE });
const u = (n: number): number => n * MAP_SIZE;
/** Mirror a normalized point through the map center (Order -> Chaos). */
const mir = (nx: number, ny: number): [number, number] => [1 - nx, 1 - ny];
const mirV = (v: Vec2): Vec2 => ({ x: MAP_SIZE - v.x, y: MAP_SIZE - v.y });

const LANE_WIDTH = u(0.043);
const RIVER_WIDTH = u(0.052);

// ---------------------------------------------------------------------------
// Lanes
// ---------------------------------------------------------------------------

const MID_PATH: Vec2[] = [p(0.155, 0.155), p(0.3, 0.3), p(0.5, 0.5), p(0.7, 0.7), p(0.845, 0.845)];

const TOP_PATH: Vec2[] = [
  p(0.14, 0.14),
  p(0.095, 0.26),
  p(0.072, 0.45),
  p(0.068, 0.66),
  p(0.09, 0.83),
  p(0.17, 0.905),
  p(0.36, 0.932),
  p(0.58, 0.932),
  p(0.76, 0.918),
  p(0.86, 0.86)
];

// Bot lane is the top lane reflected across the y = x diagonal.
const BOT_PATH: Vec2[] = TOP_PATH.map((v) => ({ x: v.y, y: v.x }));

const RIVER_PATH: Vec2[] = [p(0.93, 0.075), p(0.72, 0.28), p(0.5, 0.5), p(0.28, 0.72), p(0.075, 0.93)];

const LANES: LaneDef[] = [
  { lane: "top", waypoints: TOP_PATH },
  { lane: "mid", waypoints: MID_PATH },
  { lane: "bot", waypoints: BOT_PATH }
];

// ---------------------------------------------------------------------------
// Structures
// ---------------------------------------------------------------------------

const TOWER_RANGE = 775;
const TOWER_RADIUS = 130;

/** Order-side tower positions in normalized coords, mirrored for Chaos. */
const ORDER_TOWERS: { type: StructureDef["type"]; lane?: StructureDef["lane"]; n: [number, number] }[] = [
  { type: "outer_tower", lane: "top", n: [0.069, 0.605] },
  { type: "inner_tower", lane: "top", n: [0.083, 0.4] },
  { type: "inhib_tower", lane: "top", n: [0.1, 0.243] },
  { type: "outer_tower", lane: "mid", n: [0.365, 0.365] },
  { type: "inner_tower", lane: "mid", n: [0.285, 0.285] },
  { type: "inhib_tower", lane: "mid", n: [0.207, 0.207] },
  { type: "outer_tower", lane: "bot", n: [0.605, 0.069] },
  { type: "inner_tower", lane: "bot", n: [0.4, 0.083] },
  { type: "inhib_tower", lane: "bot", n: [0.243, 0.1] },
  { type: "nexus_tower", n: [0.098, 0.157] },
  { type: "nexus_tower", n: [0.157, 0.098] }
];

const ORDER_INHIBS: { lane: StructureDef["lane"]; n: [number, number] }[] = [
  { lane: "top", n: [0.098, 0.203] },
  { lane: "mid", n: [0.172, 0.172] },
  { lane: "bot", n: [0.203, 0.098] }
];

const ORDER_NEXUS_N: [number, number] = [0.118, 0.118];

function buildStructures(): StructureDef[] {
  const out: StructureDef[] = [];
  const teams: Team[] = ["order", "chaos"];
  for (const team of teams) {
    const conv = (n: [number, number]): Vec2 => (team === "order" ? p(n[0], n[1]) : p(...mir(n[0], n[1])));
    let i = 0;
    for (const t of ORDER_TOWERS) {
      out.push({
        id: `${team}_${t.type}_${t.lane ?? "nexus"}_${i++}`,
        type: t.type,
        team,
        lane: t.lane,
        pos: conv(t.n),
        attackRange: TOWER_RANGE,
        radius: TOWER_RADIUS
      });
    }
    for (const inh of ORDER_INHIBS) {
      out.push({
        id: `${team}_inhibitor_${inh.lane}`,
        type: "inhibitor",
        team,
        lane: inh.lane,
        pos: conv(inh.n),
        attackRange: 0,
        radius: 190
      });
    }
    out.push({
      id: `${team}_nexus`,
      type: "nexus",
      team,
      pos: conv(ORDER_NEXUS_N),
      attackRange: 0,
      radius: 320
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Jungle camps
// ---------------------------------------------------------------------------

/** Order-side jungle camps (normalized). Chaos side is mirrored. */
const ORDER_CAMPS: { type: JungleCampDef["type"]; n: [number, number]; radius: number }[] = [
  { type: "gromp", n: [0.183, 0.685], radius: 240 },
  { type: "blue_buff", n: [0.262, 0.535], radius: 280 },
  { type: "wolves", n: [0.215, 0.365], radius: 260 },
  { type: "raptors", n: [0.365, 0.215], radius: 260 },
  { type: "red_buff", n: [0.535, 0.262], radius: 280 },
  { type: "krugs", n: [0.685, 0.183], radius: 260 }
];

function buildCamps(): JungleCampDef[] {
  const out: JungleCampDef[] = [];
  for (const team of ["order", "chaos"] as Team[]) {
    for (const c of ORDER_CAMPS) {
      const n = team === "order" ? c.n : (mir(c.n[0], c.n[1]) as [number, number]);
      out.push({
        id: `${team}_${c.type}`,
        type: c.type,
        pos: p(n[0], n[1]),
        side: team,
        radius: c.radius
      });
    }
  }
  out.push({ id: "scuttle_bot", type: "scuttle", pos: p(0.72, 0.28), side: "neutral", radius: 220 });
  out.push({ id: "scuttle_top", type: "scuttle", pos: p(0.28, 0.72), side: "neutral", radius: 220 });
  out.push({ id: "dragon", type: "dragon", pos: p(0.712, 0.352), side: "neutral", radius: 340 });
  out.push({ id: "baron", type: "baron", pos: p(0.288, 0.648), side: "neutral", radius: 360 });
  out.push({ id: "herald", type: "herald", pos: p(0.288, 0.648), side: "neutral", radius: 360 });
  return out;
}

// ---------------------------------------------------------------------------
// Walkable geometry
// ---------------------------------------------------------------------------

function buildCorridors(): CorridorDef[] {
  const c: CorridorDef[] = [
    { id: "lane_top", points: TOP_PATH, width: LANE_WIDTH },
    { id: "lane_mid", points: MID_PATH, width: LANE_WIDTH },
    { id: "lane_bot", points: BOT_PATH, width: LANE_WIDTH },
    { id: "river", points: RIVER_PATH, width: RIVER_WIDTH },
    // Base spawn corridors linking the fountain to each lane exit.
    { id: "order_base_link_top", points: [p(0.1, 0.1), p(0.115, 0.185), p(0.14, 0.24)], width: u(0.035) },
    { id: "order_base_link_bot", points: [p(0.1, 0.1), p(0.185, 0.115), p(0.24, 0.14)], width: u(0.035) },
    // Jungle entrances from base into each jungle quadrant.
    { id: "order_jgl_entry_top", points: [p(0.155, 0.2), p(0.175, 0.29)], width: u(0.03) },
    { id: "order_jgl_entry_bot", points: [p(0.2, 0.155), p(0.29, 0.175)], width: u(0.03) },
    // Dragon / Baron pit access channels off the river.
    { id: "drag_access", points: [p(0.7, 0.3), p(0.712, 0.352)], width: u(0.032) },
    { id: "baron_access", points: [p(0.3, 0.7), p(0.288, 0.648)], width: u(0.032) },
    // Tri-brush / raptor-side connectors so jungle quadrants link to lanes.
    { id: "order_top_lane_link", points: [p(0.105, 0.6), p(0.17, 0.6)], width: u(0.026) },
    { id: "order_bot_lane_link", points: [p(0.6, 0.105), p(0.6, 0.17)], width: u(0.026) },
    { id: "order_mid_link_top", points: [p(0.3, 0.34), p(0.33, 0.29)], width: u(0.024) },
    { id: "order_mid_link_bot", points: [p(0.34, 0.3), p(0.29, 0.33)], width: u(0.024) }
  ];
  // Mirror the Order-only connector corridors for Chaos.
  const mirrored: CorridorDef[] = [];
  for (const cor of c) {
    if (!cor.id.startsWith("order_")) continue;
    mirrored.push({
      id: cor.id.replace("order_", "chaos_"),
      points: cor.points.map(mirV),
      width: cor.width
    });
  }
  return [...c, ...mirrored];
}

/** Blue-side top jungle quadrant: bounded by top lane, mid lane and the river. */
const ORDER_TOP_JUNGLE: [number, number][] = [
  [0.148, 0.238],
  [0.148, 0.79],
  [0.235, 0.735],
  [0.33, 0.615],
  [0.428, 0.512],
  [0.33, 0.42],
  [0.235, 0.325]
];

/** Blue-side bot jungle quadrant (reflection of the top quadrant across y = x). */
const ORDER_BOT_JUNGLE: [number, number][] = ORDER_TOP_JUNGLE.map(([x, y]) => [y, x] as [number, number]);

const ORDER_BASE: [number, number][] = [
  [0.028, 0.028],
  [0.028, 0.212],
  [0.115, 0.245],
  [0.19, 0.19],
  [0.245, 0.115],
  [0.212, 0.028]
];

function buildAreas(): AreaDef[] {
  const areas: AreaDef[] = [];
  const add = (id: string, poly: [number, number][]) => {
    areas.push({ id: `order_${id}`, polygon: poly.map(([x, y]) => p(x, y)) });
    areas.push({ id: `chaos_${id}`, polygon: poly.map(([x, y]) => p(...mir(x, y))) });
  };
  add("base", ORDER_BASE);
  add("jungle_top", ORDER_TOP_JUNGLE);
  add("jungle_bot", ORDER_BOT_JUNGLE);
  return areas;
}

function buildDiscs(): DiscDef[] {
  const discs: DiscDef[] = [
    { id: "dragon_pit", center: p(0.712, 0.352), radius: u(0.045) },
    { id: "baron_pit", center: p(0.288, 0.648), radius: u(0.047) },
    { id: "mid_river_open", center: p(0.5, 0.5), radius: u(0.05) }
  ];
  for (const camp of ORDER_CAMPS) {
    discs.push({ id: `order_clearing_${camp.type}`, center: p(camp.n[0], camp.n[1]), radius: camp.radius + 170 });
    const m = mir(camp.n[0], camp.n[1]);
    discs.push({ id: `chaos_clearing_${camp.type}`, center: p(m[0], m[1]), radius: camp.radius + 170 });
  }
  return discs;
}

/** Wall chunks carved out of the jungle quadrants to create real jungle pathing. */
const ORDER_BLOCKERS: { n: [number, number]; r: number }[] = [
  { n: [0.213, 0.625], r: 0.033 },
  { n: [0.28, 0.6], r: 0.026 },
  { n: [0.238, 0.455], r: 0.03 },
  { n: [0.325, 0.5], r: 0.032 },
  { n: [0.176, 0.5], r: 0.02 },
  { n: [0.293, 0.36], r: 0.028 },
  { n: [0.36, 0.44], r: 0.022 },
  { n: [0.625, 0.213], r: 0.033 },
  { n: [0.6, 0.28], r: 0.026 },
  { n: [0.455, 0.238], r: 0.03 },
  { n: [0.5, 0.325], r: 0.032 },
  { n: [0.5, 0.176], r: 0.02 },
  { n: [0.36, 0.293], r: 0.028 },
  { n: [0.44, 0.36], r: 0.022 }
];

function buildBlockers(): BlockerDef[] {
  const out: BlockerDef[] = [];
  let i = 0;
  for (const b of ORDER_BLOCKERS) {
    out.push({ id: `wall_o_${i}`, center: p(b.n[0], b.n[1]), radius: u(b.r) });
    const m = mir(b.n[0], b.n[1]);
    out.push({ id: `wall_c_${i}`, center: p(m[0], m[1]), radius: u(b.r) });
    i++;
  }
  // Baron / dragon pit back walls, so pits are entered from the river side only.
  out.push({ id: "wall_drag_back", center: p(0.775, 0.395), radius: u(0.038) });
  out.push({ id: "wall_baron_back", center: p(0.225, 0.605), radius: u(0.038) });
  return out;
}

// ---------------------------------------------------------------------------
// Brush
// ---------------------------------------------------------------------------

function rectBrush(id: string, cx: number, cy: number, hw: number, hh: number, rot = 0): BrushDef {
  const pts: [number, number][] = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh]
  ];
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return {
    id,
    polygon: pts.map(([x, y]) => p(cx + x * cos - y * sin, cy + x * sin + y * cos))
  };
}

function buildBrush(): BrushDef[] {
  const out: BrushDef[] = [];
  const addPair = (id: string, cx: number, cy: number, hw: number, hh: number, rot = 0) => {
    out.push(rectBrush(`order_${id}`, cx, cy, hw, hh, rot));
    const [mx, my] = mir(cx, cy);
    out.push(rectBrush(`chaos_${id}`, mx, my, hw, hh, rot));
  };
  // Lane brushes
  addPair("top_lane_brush", 0.105, 0.53, 0.017, 0.038);
  addPair("bot_lane_brush", 0.53, 0.105, 0.038, 0.017);
  addPair("mid_lane_brush", 0.33, 0.293, 0.03, 0.014, Math.PI / 4);
  addPair("mid_lane_brush2", 0.293, 0.33, 0.014, 0.03, Math.PI / 4);
  // Tri-brush near the outer towers
  addPair("tri_brush_top", 0.135, 0.63, 0.024, 0.018);
  addPair("tri_brush_bot", 0.63, 0.135, 0.018, 0.024);
  // Jungle brushes
  addPair("jgl_blue_brush", 0.222, 0.575, 0.022, 0.02);
  addPair("jgl_red_brush", 0.575, 0.222, 0.02, 0.022);
  addPair("jgl_wolf_brush", 0.19, 0.325, 0.02, 0.018);
  addPair("jgl_raptor_brush", 0.325, 0.19, 0.018, 0.02);
  // River brushes near each scuttle / objective approach
  addPair("river_brush_top", 0.235, 0.7, 0.024, 0.02, Math.PI / 4);
  addPair("river_brush_bot", 0.7, 0.235, 0.02, 0.024, Math.PI / 4);
  // Baron / dragon pit approach brushes
  out.push(rectBrush("baron_brush", 0.34, 0.7, 0.022, 0.018));
  out.push(rectBrush("dragon_brush", 0.7, 0.34, 0.018, 0.022));
  return out;
}

// ---------------------------------------------------------------------------

export const RIFT_MAP: MapDefinition = {
  size: MAP_SIZE,
  nexus: { order: p(0.118, 0.118), chaos: p(...mir(0.118, 0.118)) },
  fountain: { order: p(0.062, 0.062), chaos: p(...mir(0.062, 0.062)) },
  shopPos: { order: p(0.075, 0.075), chaos: p(...mir(0.075, 0.075)) },
  structures: buildStructures(),
  jungleCamps: buildCamps(),
  brush: buildBrush(),
  corridors: buildCorridors(),
  areas: buildAreas(),
  discs: buildDiscs(),
  blockers: buildBlockers(),
  lanes: LANES
};

export const RIVER_CENTERLINE = RIVER_PATH;
