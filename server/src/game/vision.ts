import { MAP_SIZE, NavGrid, RIFT_MAP, Team, Vec2, dist } from "@riftclash/shared";
import { CombatEntity } from "./entity";

export const VISION_CELL = 120;
export const VISION_DIM = Math.ceil(MAP_SIZE / VISION_CELL);

function pointInPolygon(pt: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface VisionSource {
  pos: Vec2;
  radius: number;
  team: Team;
  /** Rays are blocked by terrain for champions/wards; towers use a plain radius. */
  useLineOfSight: boolean;
  /** True vision reveals stealthed units in range. */
  trueVision?: boolean;
}

export class VisionSystem {
  readonly dim = VISION_DIM;
  readonly cell = VISION_CELL;
  visible: Record<Team, Uint8Array>;
  explored: Record<Team, Uint8Array>;
  /** Index into RIFT_MAP.brush + 1 for each cell, 0 = no brush. */
  brushId: Int16Array;
  /** Cells that are terrain walls, used to stop vision rays. */
  private wallMask: Uint8Array;
  /** Positions of true-vision sources this update, per team. */
  private trueVisionSources: Record<Team, VisionSource[]> = { order: [], chaos: [] };
  private sources: Record<Team, VisionSource[]> = { order: [], chaos: [] };

  constructor(grid: NavGrid) {
    const n = this.dim * this.dim;
    this.visible = { order: new Uint8Array(n), chaos: new Uint8Array(n) };
    this.explored = { order: new Uint8Array(n), chaos: new Uint8Array(n) };
    this.brushId = new Int16Array(n);
    this.wallMask = new Uint8Array(n);

    for (let gy = 0; gy < this.dim; gy++) {
      for (let gx = 0; gx < this.dim; gx++) {
        const wx = (gx + 0.5) * this.cell;
        const wy = (gy + 0.5) * this.cell;
        const i = gy * this.dim + gx;
        this.wallMask[i] = grid.isWalkable({ x: wx, y: wy }) ? 0 : 1;
        for (let b = 0; b < RIFT_MAP.brush.length; b++) {
          if (pointInPolygon({ x: wx, y: wy }, RIFT_MAP.brush[b].polygon)) {
            this.brushId[i] = b + 1;
            break;
          }
        }
      }
    }
  }

  idx(gx: number, gy: number): number {
    return gy * this.dim + gx;
  }

  cellOf(pos: Vec2): number {
    const gx = Math.max(0, Math.min(this.dim - 1, Math.floor(pos.x / this.cell)));
    const gy = Math.max(0, Math.min(this.dim - 1, Math.floor(pos.y / this.cell)));
    return gy * this.dim + gx;
  }

  brushAt(pos: Vec2): number {
    return this.brushId[this.cellOf(pos)];
  }

  beginUpdate() {
    this.visible.order.fill(0);
    this.visible.chaos.fill(0);
    this.sources.order.length = 0;
    this.sources.chaos.length = 0;
    this.trueVisionSources.order.length = 0;
    this.trueVisionSources.chaos.length = 0;
  }

  addSource(src: VisionSource) {
    this.sources[src.team].push(src);
    if (src.trueVision) this.trueVisionSources[src.team].push(src);
    if (src.useLineOfSight) this.castRays(src);
    else this.markDisc(src);
  }

  private markDisc(src: VisionSource) {
    const vis = this.visible[src.team];
    const exp = this.explored[src.team];
    const r = src.radius;
    const gx0 = Math.max(0, Math.floor((src.pos.x - r) / this.cell));
    const gx1 = Math.min(this.dim - 1, Math.ceil((src.pos.x + r) / this.cell));
    const gy0 = Math.max(0, Math.floor((src.pos.y - r) / this.cell));
    const gy1 = Math.min(this.dim - 1, Math.ceil((src.pos.y + r) / this.cell));
    const r2 = r * r;
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const dx = (gx + 0.5) * this.cell - src.pos.x;
        const dy = (gy + 0.5) * this.cell - src.pos.y;
        if (dx * dx + dy * dy > r2) continue;
        const i = gy * this.dim + gx;
        vis[i] = 1;
        exp[i] = 1;
      }
    }
  }

  /** Radial ray casting: vision stops at terrain walls. */
  private castRays(src: VisionSource) {
    const vis = this.visible[src.team];
    const exp = this.explored[src.team];
    const originCell = this.cellOf(src.pos);
    vis[originCell] = 1;
    exp[originCell] = 1;

    const maxSteps = Math.ceil(src.radius / this.cell);
    const rayCount = Math.max(48, Math.min(180, Math.ceil(src.radius / 12)));
    const stepLen = this.cell * 0.75;

    for (let r = 0; r < rayCount; r++) {
      const a = (r / rayCount) * Math.PI * 2;
      const dx = Math.cos(a) * stepLen;
      const dy = Math.sin(a) * stepLen;
      let x = src.pos.x;
      let y = src.pos.y;
      const steps = Math.ceil((src.radius / stepLen) * 1.1);
      for (let s = 0; s < steps; s++) {
        x += dx;
        y += dy;
        const ddx = x - src.pos.x;
        const ddy = y - src.pos.y;
        if (ddx * ddx + ddy * ddy > src.radius * src.radius) break;
        if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) break;
        const gx = (x / this.cell) | 0;
        const gy = (y / this.cell) | 0;
        const i = gy * this.dim + gx;
        vis[i] = 1;
        exp[i] = 1;
        // Walls are revealed but block anything past them.
        if (this.wallMask[i]) break;
      }
    }
    void maxSteps;
  }

  isCellVisible(team: Team, pos: Vec2): boolean {
    return this.visible[team][this.cellOf(pos)] === 1;
  }

  isExplored(team: Team, pos: Vec2): boolean {
    return this.explored[team][this.cellOf(pos)] === 1;
  }

  /**
   * Full unit visibility check including brush concealment and stealth.
   * `unit` is visible to `team` when a vision source covers it, and — if the
   * unit stands in brush — that source is inside the same brush.
   */
  canSee(team: Team, unit: CombatEntity, stealthed: boolean, currentTick: number, revealUntilTick: number): boolean {
    if (unit.team === team) return true;
    if (!unit.alive) return false;

    if (stealthed && currentTick >= revealUntilTick) {
      for (const s of this.trueVisionSources[team]) {
        if (dist(s.pos, unit.pos) <= s.radius) return true;
      }
      return false;
    }

    const unitBrush = this.brushAt(unit.pos);
    if (!this.isCellVisible(team, unit.pos)) return false;
    if (unitBrush === 0) return true;

    // Unit is in brush: an observer must share the brush (or have true vision on it).
    for (const s of this.sources[team]) {
      if (this.brushAt(s.pos) === unitBrush && dist(s.pos, unit.pos) <= s.radius) return true;
      if (s.trueVision && dist(s.pos, unit.pos) <= s.radius) return true;
    }
    return false;
  }

  /** Run-length encode the visible+explored mask into a compact string. */
  encodeMask(team: Team): string {
    const vis = this.visible[team];
    const exp = this.explored[team];
    const out: number[] = [];
    let runVal = -1;
    let runLen = 0;
    for (let i = 0; i < vis.length; i++) {
      const v = vis[i] ? 2 : exp[i] ? 1 : 0;
      if (v === runVal) {
        runLen++;
      } else {
        if (runVal >= 0) {
          out.push(runVal, runLen);
        }
        runVal = v;
        runLen = 1;
      }
    }
    if (runVal >= 0) out.push(runVal, runLen);
    // Encode as "v,len;v,len;..." — small enough after RLE that base64 buys little.
    let s = "";
    for (let i = 0; i < out.length; i += 2) s += out[i] + "," + out[i + 1] + ";";
    return s;
  }
}
