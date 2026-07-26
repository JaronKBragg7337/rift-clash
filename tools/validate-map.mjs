// Validates the nav grid: connectivity, key path reachability, and prints an ASCII preview.
import { RIFT_MAP, NavGrid, Pathfinder } from "../shared/dist/index.js";

const grid = new NavGrid(RIFT_MAP);
const pf = new Pathfinder(grid);

let walkable = 0;
for (let i = 0; i < grid.flags.length; i++) if (grid.flags[i] === 1) walkable++;
console.log(`Grid ${grid.dim}x${grid.dim}, cell=${grid.cell}, walkable cells=${walkable} (${((walkable / grid.flags.length) * 100).toFixed(1)}%)`);

// Flood fill from order fountain to find the main connected component.
const start = grid.toCell(grid.nearestWalkable(RIFT_MAP.fountain.order));
const seen = new Uint8Array(grid.dim * grid.dim);
const stack = [grid.idx(start.gx, start.gy)];
seen[stack[0]] = 1;
let compSize = 0;
while (stack.length) {
  const cur = stack.pop();
  compSize++;
  const cx = cur % grid.dim;
  const cy = (cur / grid.dim) | 0;
  for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const nx = cx + dx, ny = cy + dy;
    if (!grid.isWalkableCell(nx, ny)) continue;
    const ni = ny * grid.dim + nx;
    if (seen[ni]) continue;
    seen[ni] = 1;
    stack.push(ni);
  }
}
console.log(`Main connected component: ${compSize} / ${walkable} cells (${((compSize / walkable) * 100).toFixed(1)}%)`);

// Check every important location is in the main component.
const checks = [];
const addCheck = (name, pos) => checks.push([name, pos]);
addCheck("order_fountain", RIFT_MAP.fountain.order);
addCheck("chaos_fountain", RIFT_MAP.fountain.chaos);
for (const s of RIFT_MAP.structures) addCheck(s.id, s.pos);
for (const c of RIFT_MAP.jungleCamps) addCheck(c.id, c.pos);

let bad = 0;
for (const [name, pos] of checks) {
  const w = grid.nearestWalkable(pos);
  const c = grid.toCell(w);
  if (!seen[grid.idx(c.gx, c.gy)]) {
    console.log(`  !! DISCONNECTED: ${name} at (${pos.x.toFixed(0)},${pos.y.toFixed(0)})`);
    bad++;
  }
}
console.log(bad === 0 ? "All key locations connected." : `${bad} disconnected locations!`);

// Path timing tests
const pathTests = [
  ["order fountain -> chaos fountain", RIFT_MAP.fountain.order, RIFT_MAP.fountain.chaos],
  ["order fountain -> dragon", RIFT_MAP.fountain.order, RIFT_MAP.jungleCamps.find(c=>c.id==="dragon").pos],
  ["order fountain -> baron", RIFT_MAP.fountain.order, RIFT_MAP.jungleCamps.find(c=>c.id==="baron").pos],
  ["blue buff -> red buff (order)", RIFT_MAP.jungleCamps.find(c=>c.id==="order_blue_buff").pos, RIFT_MAP.jungleCamps.find(c=>c.id==="order_red_buff").pos],
  ["top outer -> bot outer (order)", RIFT_MAP.structures.find(s=>s.id.includes("order_outer_tower_top")).pos, RIFT_MAP.structures.find(s=>s.id.includes("order_outer_tower_bot")).pos],
];
for (const [name, a, b] of pathTests) {
  const t0 = performance.now();
  const path = pf.findPath(a, b, 60000);
  const dt = performance.now() - t0;
  console.log(`  ${name}: ${path ? path.length + " waypoints" : "NO PATH"} in ${dt.toFixed(1)}ms`);
}

// ASCII preview
const W = 100;
const step = grid.dim / W;
let art = "";
for (let ry = W - 1; ry >= 0; ry--) {
  let line = "";
  for (let rx = 0; rx < W; rx++) {
    const gx = Math.floor(rx * step);
    const gy = Math.floor(ry * step);
    line += grid.isWalkableCell(gx, gy) ? "." : "#";
  }
  art += line + "\n";
}
console.log(art);
