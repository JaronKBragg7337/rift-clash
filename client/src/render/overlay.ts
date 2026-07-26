import { GameSnapshot, Team } from "@riftclash/shared";
import { FloatingNumber } from "../net";
import { SceneManager } from "./scene";
import { EntityRenderer } from "./entities";

interface FloatingText {
  worldX: number;
  worldY: number;
  offsetY: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
  driftX: number;
}

interface PingMarker {
  x: number;
  y: number;
  kind: string;
  life: number;
  team: Team;
}

const DAMAGE_COLORS: Record<string, string> = {
  physical: "#ffd9a0",
  magic: "#a0d8ff",
  true: "#ffffff",
  heal: "#8fffa0",
  shield: "#ffe08a",
  gold: "#ffd24a",
  xp: "#c8a0ff"
};

const PING_COLORS: Record<string, string> = {
  danger: "#ff4a4a",
  on_my_way: "#4affa0",
  missing: "#ffd24a",
  assist: "#4ad0ff",
  objective: "#ff9a3a",
  retreat: "#ff4ad0"
};

/**
 * All world-anchored 2D UI (bars, numbers, indicators) is drawn to a single
 * canvas layered over the WebGL view — far cheaper than DOM nodes per entity.
 */
export class WorldOverlay {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texts: FloatingText[] = [];
  private pings: PingMarker[] = [];
  showHealthBars = true;
  /** Set by the input layer to draw ability range / skillshot previews. */
  indicator: { kind: "circle" | "line" | "cone"; x: number; y: number; tx: number; ty: number; radius: number; range: number; color: string } | null = null;
  hoveredEntityId: string | null = null;
  selfId = "";

  constructor(
    container: HTMLElement,
    private scene: SceneManager,
    private entities: EntityRenderer
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "overlay-canvas";
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.canvas.width = window.innerWidth * dpr;
    this.canvas.height = window.innerHeight * dpr;
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  addNumbers(numbers: FloatingNumber[]) {
    for (const n of numbers) {
      if (Math.abs(n.amount) < 1) continue;
      const isSelfTarget = n.targetId === this.selfId;
      this.texts.push({
        worldX: n.pos.x + (Math.random() - 0.5) * 50,
        worldY: n.pos.y + (Math.random() - 0.5) * 50,
        offsetY: 0,
        text: (n.type === "heal" ? "+" : n.type === "shield" ? "◈" : "") + Math.round(Math.abs(n.amount)).toString(),
        color: DAMAGE_COLORS[n.type] ?? "#ffffff",
        life: n.crit ? 1.5 : 1.1,
        maxLife: n.crit ? 1.5 : 1.1,
        size: n.crit ? 30 : isSelfTarget ? 22 : 17,
        driftX: (Math.random() - 0.5) * 40
      });
    }
  }

  addText(worldX: number, worldY: number, text: string, color: string, size = 22, life = 1.6) {
    this.texts.push({ worldX, worldY, offsetY: 0, text, color, life, maxLife: life, size, driftX: 0 });
  }

  addPing(x: number, y: number, kind: string, team: Team) {
    this.pings.push({ x, y, kind, life: 3, team });
  }

  update(dt: number) {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      t.offsetY += dt * 95;
      if (t.life <= 0) this.texts.splice(i, 1);
    }
    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i].life -= dt;
      if (this.pings[i].life <= 0) this.pings.splice(i, 1);
    }
  }

  draw(snap: GameSnapshot | null) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (!snap) return;

    this.drawIndicator(ctx);

    if (this.showHealthBars) {
      for (const s of snap.structures) {
        if (!s.alive) continue;
        const t = this.entities.structures.get(s.id);
        if (!t) continue;
        this.drawBar(ctx, s.pos.x, s.pos.y, t.height + 60, s.hp / s.maxHp, 1, s.team, 74, 7, false);
      }
      for (const m of snap.minions) {
        const t = this.entities.minions.get(m.id);
        if (!t) continue;
        this.drawBar(ctx, t.x, t.y, t.height + 26, m.hp / m.maxHp, 1, m.team, 34, 4, false);
      }
      for (const m of snap.jungleMonsters) {
        const t = this.entities.monsters.get(m.id);
        if (!t) continue;
        this.drawBar(ctx, t.x, t.y, t.height + 40, m.hp / m.maxHp, 1, "neutral", m.isEpic ? 110 : 48, m.isEpic ? 8 : 5, false, "#c8b060");
      }
    }

    // Champion bars last so they read on top.
    for (const c of snap.champions) {
      const t = this.entities.champions.get(c.id);
      if (!t || !c.alive) continue;
      const anchorY = t.height + 62;
      this.drawChampionBar(ctx, t.x, t.y, anchorY, c);
    }

    this.drawPings(ctx);
    this.drawTexts(ctx);
  }

  private drawIndicator(ctx: CanvasRenderingContext2D) {
    const ind = this.indicator;
    if (!ind) return;
    ctx.save();
    ctx.strokeStyle = ind.color;
    ctx.fillStyle = ind.color.replace(")", ", 0.14)").replace("rgb", "rgba");
    ctx.lineWidth = 2;

    if (ind.kind === "circle") {
      const center = this.scene.worldToScreen(ind.tx, ind.ty, 10);
      const edge = this.scene.worldToScreen(ind.tx + ind.radius, ind.ty, 10);
      const r = Math.abs(edge.x - center.x);
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.18;
      ctx.fill();
    } else if (ind.kind === "line" || ind.kind === "cone") {
      const dx = ind.tx - ind.x;
      const dy = ind.ty - ind.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const reach = Math.min(len, ind.range);
      const endX = ind.x + ux * reach;
      const endY = ind.y + uy * reach;
      const half = ind.kind === "cone" ? ind.radius * 2.4 : ind.radius;
      const px = -uy * half;
      const py = ux * half;
      const nearHalf = ind.kind === "cone" ? half * 0.15 : half;
      const npx = -uy * nearHalf;
      const npy = ux * nearHalf;
      const pts = [
        this.scene.worldToScreen(ind.x + npx, ind.y + npy, 10),
        this.scene.worldToScreen(endX + px, endY + py, 10),
        this.scene.worldToScreen(endX - px, endY - py, 10),
        this.scene.worldToScreen(ind.x - npx, ind.y - npy, 10)
      ];
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.globalAlpha = 0.16;
      ctx.fill();
    }
    ctx.restore();
  }

  private drawBar(
    ctx: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    height: number,
    hpFrac: number,
    _mpFrac: number,
    team: Team | "neutral",
    width: number,
    barH: number,
    _segmented: boolean,
    overrideColor?: string
  ) {
    const p = this.scene.worldToScreen(wx, wy, height);
    if (!p.visible) return;
    if (p.x < -100 || p.x > window.innerWidth + 100 || p.y < -60 || p.y > window.innerHeight + 60) return;
    const x = p.x - width / 2;
    const y = p.y;
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillRect(x - 1, y - 1, width + 2, barH + 2);
    ctx.fillStyle =
      overrideColor ?? (team === "order" ? "#3fd06a" : team === "chaos" ? "#e04a4a" : "#c8b060");
    ctx.fillRect(x, y, width * Math.max(0, Math.min(1, hpFrac)), barH);
  }

  private drawChampionBar(
    ctx: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    height: number,
    c: GameSnapshot["champions"][number]
  ) {
    const p = this.scene.worldToScreen(wx, wy, height);
    if (!p.visible) return;
    const W = 108;
    const x = p.x - W / 2;
    const y = p.y;
    const isSelf = c.id === this.selfId;

    // Name plate
    ctx.font = `600 12px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.fillText(c.playerName, p.x + 1, y - 7);
    ctx.fillStyle = c.team === "order" ? "#9fd0ff" : "#ffb0b0";
    ctx.fillText(c.playerName, p.x, y - 8);

    // Level badge
    ctx.fillStyle = "rgba(0,0,0,0.78)";
    ctx.beginPath();
    ctx.arc(x - 11, y + 7, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isSelf ? "#ffd24a" : "rgba(200,200,220,0.55)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#ffe8b0";
    ctx.font = `700 11px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(String(c.level), x - 11, y + 11);

    // HP bar with segment ticks
    const hpH = 9;
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fillRect(x - 1.5, y - 1.5, W + 3, hpH + 3);
    const hpFrac = Math.max(0, c.hp / c.maxHp);
    ctx.fillStyle = isSelf ? "#4ade80" : c.team === "order" ? "#3fd06a" : "#e04a4a";
    ctx.fillRect(x, y, W * hpFrac, hpH);
    // Shield overlay
    const shield = c.buffs.length > 0 ? 0 : 0;
    void shield;
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 1;
    const segments = Math.max(1, Math.floor(c.maxHp / 150));
    for (let i = 1; i < segments && i < 40; i++) {
      const sx = x + (W * i) / segments;
      ctx.beginPath();
      ctx.moveTo(sx, y);
      ctx.lineTo(sx, y + hpH);
      ctx.stroke();
    }

    // Resource bar
    if (c.maxMp > 0) {
      const mpY = y + hpH + 2;
      ctx.fillStyle = "rgba(0,0,0,0.72)";
      ctx.fillRect(x - 1.5, mpY - 1.5, W + 3, 5);
      ctx.fillStyle = "#4a8fe0";
      ctx.fillRect(x, mpY, W * Math.max(0, c.mp / c.maxMp), 4);
    }

    // Crowd-control / status pips
    if (c.ccs.length > 0) {
      ctx.fillStyle = "#ffcf4a";
      ctx.font = `700 10px "Segoe UI", system-ui, sans-serif`;
      ctx.fillText(c.ccs[0].type.toUpperCase(), p.x, y - 22);
    }
    if (c.isRecalling) {
      ctx.fillStyle = "rgba(0,0,0,0.7)";
      ctx.fillRect(x, y - 26, W, 6);
      ctx.fillStyle = "#7fd0ff";
      const total = 8;
      const frac = c.recallEndsAtTick ? 1 : 0.5;
      ctx.fillRect(x, y - 26, W * frac, 6);
      void total;
    }
    if (this.hoveredEntityId === c.id) {
      ctx.strokeStyle = "#ffd24a";
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 3, y - 3, W + 6, hpH + 6);
    }
  }

  private drawPings(ctx: CanvasRenderingContext2D) {
    for (const ping of this.pings) {
      const p = this.scene.worldToScreen(ping.x, ping.y, 40);
      if (!p.visible) continue;
      const t = ping.life / 3;
      const pulse = 1 + Math.sin(performance.now() / 90) * 0.18;
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 2);
      ctx.strokeStyle = PING_COLORS[ping.kind] ?? "#ffd24a";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 26 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 12 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawTexts(ctx: CanvasRenderingContext2D) {
    ctx.textAlign = "center";
    for (const t of this.texts) {
      const p = this.scene.worldToScreen(t.worldX, t.worldY, 130 + t.offsetY);
      if (!p.visible) continue;
      const alpha = Math.min(1, (t.life / t.maxLife) * 2.2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${t.size}px "Segoe UI", system-ui, sans-serif`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      const px = p.x + t.driftX * (1 - t.life / t.maxLife);
      ctx.strokeText(t.text, px, p.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, px, p.y);
      ctx.restore();
    }
  }
}
