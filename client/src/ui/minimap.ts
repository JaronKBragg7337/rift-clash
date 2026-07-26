import { GameSnapshot, MAP_SIZE, RIFT_MAP, Team } from "@riftclash/shared";

const SIZE = 260;

/** Static background layer: lanes, river, jungle, bases — drawn once. */
function buildBackdrop(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = SIZE;
  c.height = SIZE;
  const ctx = c.getContext("2d")!;
  const s = SIZE / MAP_SIZE;
  const px = (x: number) => x * s;
  const py = (y: number) => SIZE - y * s;

  ctx.fillStyle = "#0e1a12";
  ctx.fillRect(0, 0, SIZE, SIZE);

  const poly = (pts: { x: number; y: number }[], fill: string) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(px(p.x), py(p.y)) : ctx.lineTo(px(p.x), py(p.y))));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const stroke = (pts: { x: number; y: number }[], w: number, color: string) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(px(p.x), py(p.y)) : ctx.lineTo(px(p.x), py(p.y))));
    ctx.lineWidth = w * s;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = color;
    ctx.stroke();
  };

  for (const a of RIFT_MAP.areas) {
    if (a.id.includes("jungle")) poly(a.polygon, "#132014");
  }
  const river = RIFT_MAP.corridors.find((x) => x.id === "river");
  if (river) stroke(river.points, river.width, "#2c5e78");
  for (const cor of RIFT_MAP.corridors) {
    if (cor.id.startsWith("lane_")) stroke(cor.points, cor.width, "#5a5340");
  }
  for (const a of RIFT_MAP.areas) {
    if (a.id.startsWith("order_base")) poly(a.polygon, "#1c3a5e");
    if (a.id.startsWith("chaos_base")) poly(a.polygon, "#5e2022");
  }
  for (const b of RIFT_MAP.brush) poly(b.polygon, "#1a3a1a");
  for (const d of RIFT_MAP.discs) {
    if (!d.id.endsWith("_pit")) continue;
    ctx.beginPath();
    ctx.arc(px(d.center.x), py(d.center.y), d.radius * s, 0, Math.PI * 2);
    ctx.fillStyle = d.id.includes("dragon") ? "#5e2a18" : "#3a2050";
    ctx.fill();
  }
  ctx.strokeStyle = "#2c3a4d";
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, SIZE, SIZE);
  return c;
}

export class Minimap {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private backdrop: HTMLCanvasElement;
  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private pings: { x: number; y: number; kind: string; life: number }[] = [];
  readonly size = SIZE;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = SIZE;
    this.canvas.height = SIZE;
    this.canvas.className = "minimap";
    this.ctx = this.canvas.getContext("2d")!;
    this.backdrop = buildBackdrop();
    this.fogCanvas = document.createElement("canvas");
    this.fogCanvas.width = 124;
    this.fogCanvas.height = 124;
    this.fogCtx = this.fogCanvas.getContext("2d")!;
  }

  addPing(x: number, y: number, kind: string) {
    this.pings.push({ x, y, kind, life: 3 });
  }

  /** Converts a click on the minimap to world coordinates. */
  toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    return { x: nx * MAP_SIZE, y: (1 - ny) * MAP_SIZE };
  }

  updateFog(mask: string | undefined) {
    if (!mask) return;
    const img = this.fogCtx.createImageData(124, 124);
    let idx = 0;
    let i = 0;
    while (i < mask.length && idx < 124 * 124) {
      const comma = mask.indexOf(",", i);
      if (comma < 0) break;
      const semi = mask.indexOf(";", comma);
      if (semi < 0) break;
      const value = Number(mask.slice(i, comma));
      const runLength = Number(mask.slice(comma + 1, semi));
      const alpha = value === 2 ? 0 : value === 1 ? 150 : 235;
      for (let k = 0; k < runLength && idx < 124 * 124; k++) {
        img.data[idx * 4 + 3] = alpha;
        idx++;
      }
      i = semi + 1;
    }
    this.fogCtx.putImageData(img, 0, 0);
  }

  draw(snap: GameSnapshot | null, selfTeam: Team, camFocus: { x: number; y: number }, dt: number, viewRadius: number) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.drawImage(this.backdrop, 0, 0);
    if (!snap) return;
    const s = SIZE / MAP_SIZE;
    const px = (x: number) => x * s;
    const py = (y: number) => SIZE - y * s;

    // Structures
    for (const st of snap.structures) {
      if (!st.alive) continue;
      const color = st.team === "order" ? "#4a9ff0" : "#f05a5a";
      const r = st.type === "nexus" ? 6 : st.type === "inhibitor" ? 4.5 : 3.5;
      ctx.fillStyle = color;
      ctx.beginPath();
      if (st.type.includes("tower")) {
        ctx.rect(px(st.pos.x) - r, py(st.pos.y) - r, r * 2, r * 2);
      } else {
        ctx.arc(px(st.pos.x), py(st.pos.y), r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Minions
    for (const m of snap.minions) {
      ctx.fillStyle = m.team === "order" ? "rgba(110,190,255,0.75)" : "rgba(255,130,130,0.75)";
      ctx.fillRect(px(m.pos.x) - 1, py(m.pos.y) - 1, 2, 2);
    }

    // Epic monsters
    for (const mo of snap.jungleMonsters) {
      if (!mo.isEpic) continue;
      ctx.fillStyle = mo.campType.startsWith("dragon") ? "#ff8a4a" : "#b070ff";
      ctx.beginPath();
      ctx.arc(px(mo.pos.x), py(mo.pos.y), 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wards
    for (const w of snap.wards) {
      ctx.fillStyle = w.isControlWard ? "#e04aa0" : w.team === "order" ? "#8fd0ff" : "#ffb0b0";
      ctx.beginPath();
      ctx.arc(px(w.pos.x), py(w.pos.y), 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fog overlay
    ctx.save();
    ctx.globalAlpha = 0.82;
    ctx.imageSmoothingEnabled = true;
    ctx.translate(0, SIZE);
    ctx.scale(1, -1);
    ctx.drawImage(this.fogCanvas, 0, 0, SIZE, SIZE);
    ctx.restore();

    // Champions draw above fog so allies are always tracked.
    for (const c of snap.champions) {
      if (!c.alive) continue;
      const isSelf = c.id === snap.selfId;
      ctx.beginPath();
      ctx.arc(px(c.pos.x), py(c.pos.y), isSelf ? 5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = c.team === selfTeam ? (isSelf ? "#ffe08a" : "#4affa0") : "#ff5a5a";
      ctx.fill();
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Pings
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.pings.splice(i, 1);
        continue;
      }
      const pulse = 1 + Math.sin(performance.now() / 100) * 0.25;
      ctx.strokeStyle = p.kind === "danger" ? "#ff4a4a" : p.kind === "objective" ? "#ff9a3a" : "#ffd24a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px(p.x), py(p.y), 8 * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Camera viewport rectangle
    const vw = px(viewRadius * 1.9);
    const vh = px(viewRadius * 1.15);
    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px(camFocus.x) - vw / 2, py(camFocus.y) - vh / 2, vw, vh);
  }
}
