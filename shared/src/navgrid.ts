import { NAV_GRID_CELL, NAV_GRID_DIM } from "./constants";
import { clamp, dist, distToSegment, Vec2 } from "./math";
import { MapDefinition } from "./map-types";

/** Plain object rather than a const enum so esbuild/isolatedModules can inline it. */
export const NavFlag = {
  Wall: 0,
  Walkable: 1
} as const;

function pointInPolygon(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export class NavGrid {
  readonly dim = NAV_GRID_DIM;
  readonly cell = NAV_GRID_CELL;
  readonly flags: Uint8Array;

  constructor(map: MapDefinition) {
    this.flags = new Uint8Array(this.dim * this.dim);
    this.rasterize(map);
  }

  private rasterize(map: MapDefinition) {
    const { dim, cell, flags } = this;

    const markCircle = (center: Vec2, radius: number, value: number) => {
      const minX = Math.max(0, Math.floor((center.x - radius) / cell));
      const maxX = Math.min(dim - 1, Math.ceil((center.x + radius) / cell));
      const minY = Math.max(0, Math.floor((center.y - radius) / cell));
      const maxY = Math.min(dim - 1, Math.ceil((center.y + radius) / cell));
      const r2 = radius * radius;
      for (let gy = minY; gy <= maxY; gy++) {
        for (let gx = minX; gx <= maxX; gx++) {
          const wx = (gx + 0.5) * cell;
          const wy = (gy + 0.5) * cell;
          const dx = wx - center.x;
          const dy = wy - center.y;
          if (dx * dx + dy * dy <= r2) flags[gy * dim + gx] = value;
        }
      }
    };

    const markPolygon = (poly: Vec2[], value: number) => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const v of poly) {
        minX = Math.min(minX, v.x);
        maxX = Math.max(maxX, v.x);
        minY = Math.min(minY, v.y);
        maxY = Math.max(maxY, v.y);
      }
      const gx0 = Math.max(0, Math.floor(minX / cell));
      const gx1 = Math.min(dim - 1, Math.ceil(maxX / cell));
      const gy0 = Math.max(0, Math.floor(minY / cell));
      const gy1 = Math.min(dim - 1, Math.ceil(maxY / cell));
      for (let gy = gy0; gy <= gy1; gy++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const wx = (gx + 0.5) * cell;
          const wy = (gy + 0.5) * cell;
          if (pointInPolygon({ x: wx, y: wy }, poly)) flags[gy * dim + gx] = value;
        }
      }
    };

    const markCorridor = (points: Vec2[], width: number, value: number) => {
      const half = width / 2;
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        const minX = Math.max(0, Math.floor((Math.min(a.x, b.x) - half) / cell));
        const maxX = Math.min(dim - 1, Math.ceil((Math.max(a.x, b.x) + half) / cell));
        const minY = Math.max(0, Math.floor((Math.min(a.y, b.y) - half) / cell));
        const maxY = Math.min(dim - 1, Math.ceil((Math.max(a.y, b.y) + half) / cell));
        for (let gy = minY; gy <= maxY; gy++) {
          for (let gx = minX; gx <= maxX; gx++) {
            const wx = (gx + 0.5) * cell;
            const wy = (gy + 0.5) * cell;
            if (distToSegment({ x: wx, y: wy }, a, b) <= half) flags[gy * dim + gx] = value;
          }
        }
      }
    };

    for (const area of map.areas) markPolygon(area.polygon, NavFlag.Walkable);
    for (const cor of map.corridors) markCorridor(cor.points, cor.width, NavFlag.Walkable);
    for (const disc of map.discs) markCircle(disc.center, disc.radius, NavFlag.Walkable);
    for (const b of map.blockers) markCircle(b.center, b.radius, NavFlag.Wall);

    // Map border is always solid.
    for (let i = 0; i < dim; i++) {
      flags[i] = NavFlag.Wall;
      flags[(dim - 1) * dim + i] = NavFlag.Wall;
      flags[i * dim] = NavFlag.Wall;
      flags[i * dim + dim - 1] = NavFlag.Wall;
    }

    // Objective pits and camp clearings must never be sealed by blockers.
    for (const disc of map.discs) {
      if (disc.id.endsWith("_pit")) markCircle(disc.center, disc.radius * 0.75, NavFlag.Walkable);
    }
    for (const camp of map.jungleCamps) markCircle(camp.pos, camp.radius * 0.8, NavFlag.Walkable);
    for (const s of map.structures) markCircle(s.pos, s.radius * 0.9, NavFlag.Walkable);
  }

  idx(gx: number, gy: number): number {
    return gy * this.dim + gx;
  }

  isWalkableCell(gx: number, gy: number): boolean {
    if (gx < 0 || gy < 0 || gx >= this.dim || gy >= this.dim) return false;
    return this.flags[gy * this.dim + gx] === NavFlag.Walkable;
  }

  isWalkable(pos: Vec2): boolean {
    return this.isWalkableCell(Math.floor(pos.x / this.cell), Math.floor(pos.y / this.cell));
  }

  toCell(pos: Vec2): { gx: number; gy: number } {
    return {
      gx: clamp(Math.floor(pos.x / this.cell), 0, this.dim - 1),
      gy: clamp(Math.floor(pos.y / this.cell), 0, this.dim - 1)
    };
  }

  toWorld(gx: number, gy: number): Vec2 {
    return { x: (gx + 0.5) * this.cell, y: (gy + 0.5) * this.cell };
  }

  /** Nearest walkable world position to `pos` (spiral search). */
  nearestWalkable(pos: Vec2, maxRings = 40): Vec2 {
    if (this.isWalkable(pos)) return pos;
    const { gx, gy } = this.toCell(pos);
    for (let r = 1; r <= maxRings; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          if (this.isWalkableCell(gx + dx, gy + dy)) return this.toWorld(gx + dx, gy + dy);
        }
      }
    }
    return pos;
  }

  /** Bresenham-ish line-of-walk test used for path smoothing. */
  hasLineOfWalk(a: Vec2, b: Vec2): boolean {
    const d = dist(a, b);
    const steps = Math.ceil(d / (this.cell * 0.5));
    if (steps === 0) return this.isWalkable(a);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      if (!this.isWalkable({ x, y })) return false;
    }
    return true;
  }
}

// ---------------------------------------------------------------------------
// A* pathfinding with binary-heap open set and string-pulled output
// ---------------------------------------------------------------------------

class MinHeap {
  private items: number[] = []; // node index
  private prio: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, priority: number) {
    this.items.push(item);
    this.prio.push(priority);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.prio[parent] <= this.prio[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0];
    const lastItem = this.items.pop()!;
    const lastPrio = this.prio.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.prio[0] = lastPrio;
      let i = 0;
      const n = this.items.length;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && this.prio[l] < this.prio[smallest]) smallest = l;
        if (r < n && this.prio[r] < this.prio[smallest]) smallest = r;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number) {
    const ti = this.items[a];
    this.items[a] = this.items[b];
    this.items[b] = ti;
    const tp = this.prio[a];
    this.prio[a] = this.prio[b];
    this.prio[b] = tp;
  }
}

const NEIGHBORS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2]
];

export class Pathfinder {
  private gScore: Float32Array;
  private cameFrom: Int32Array;
  private visitedStamp: Int32Array;
  private stamp = 0;

  constructor(private grid: NavGrid) {
    const n = grid.dim * grid.dim;
    this.gScore = new Float32Array(n);
    this.cameFrom = new Int32Array(n);
    this.visitedStamp = new Int32Array(n);
  }

  /**
   * Returns a smoothed list of world-space waypoints from `from` to `to`,
   * or null if unreachable within the node budget.
   */
  findPath(from: Vec2, to: Vec2, maxNodes = 12000): Vec2[] | null {
    const grid = this.grid;
    const start = grid.nearestWalkable(from);
    const goal = grid.nearestWalkable(to);

    if (grid.hasLineOfWalk(start, goal)) return [goal];

    const sc = grid.toCell(start);
    const gc = grid.toCell(goal);
    const startIdx = grid.idx(sc.gx, sc.gy);
    const goalIdx = grid.idx(gc.gx, gc.gy);
    if (startIdx === goalIdx) return [goal];

    this.stamp++;
    const stamp = this.stamp;
    const { gScore, cameFrom, visitedStamp } = this;
    const dim = grid.dim;
    const cell = grid.cell;

    const heuristic = (idx: number): number => {
      const x = idx % dim;
      const y = (idx / dim) | 0;
      const dx = Math.abs(x - gc.gx);
      const dy = Math.abs(y - gc.gy);
      return (dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)) * cell;
    };

    const open = new MinHeap();
    gScore[startIdx] = 0;
    cameFrom[startIdx] = -1;
    visitedStamp[startIdx] = stamp;
    open.push(startIdx, heuristic(startIdx));

    let expanded = 0;
    let found = false;
    const closed = new Set<number>();

    while (open.size > 0 && expanded < maxNodes) {
      const current = open.pop();
      if (closed.has(current)) continue;
      closed.add(current);
      if (current === goalIdx) {
        found = true;
        break;
      }
      expanded++;
      const cx = current % dim;
      const cy = (current / dim) | 0;
      for (const [dx, dy, cost] of NEIGHBORS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!grid.isWalkableCell(nx, ny)) continue;
        // Prevent cutting diagonal corners through walls.
        if (dx !== 0 && dy !== 0) {
          if (!grid.isWalkableCell(cx + dx, cy) || !grid.isWalkableCell(cx, cy + dy)) continue;
        }
        const nIdx = ny * dim + nx;
        if (closed.has(nIdx)) continue;
        const tentative = gScore[current] + cost * cell;
        if (visitedStamp[nIdx] !== stamp || tentative < gScore[nIdx]) {
          visitedStamp[nIdx] = stamp;
          gScore[nIdx] = tentative;
          cameFrom[nIdx] = current;
          open.push(nIdx, tentative + heuristic(nIdx) * 1.05);
        }
      }
    }

    if (!found) return null;

    // Reconstruct
    const raw: Vec2[] = [];
    let cur = goalIdx;
    while (cur !== -1) {
      raw.push(grid.toWorld(cur % dim, (cur / dim) | 0));
      cur = cameFrom[cur];
      if (raw.length > 5000) break;
    }
    raw.reverse();
    raw[raw.length - 1] = goal;

    return this.smooth(raw);
  }

  /** String-pulling: drop waypoints that are skippable via direct line-of-walk. */
  private smooth(path: Vec2[]): Vec2[] {
    if (path.length <= 2) return path.slice(1);
    const out: Vec2[] = [];
    let anchor = 0;
    let i = 1;
    while (i < path.length) {
      if (!this.grid.hasLineOfWalk(path[anchor], path[i])) {
        out.push(path[i - 1]);
        anchor = i - 1;
      }
      i++;
    }
    out.push(path[path.length - 1]);
    return out;
  }
}
