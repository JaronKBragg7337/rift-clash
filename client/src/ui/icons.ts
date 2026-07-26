import { ChampionDefinition, ItemDefinition } from "@riftclash/shared";

const portraitCache = new Map<string, string>();
const itemCache = new Map<string, string>();
const abilityCache = new Map<string, string>();

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Champion portraits are generated procedurally — there is no art pipeline
 * available, so each champion gets a deterministic emblem derived from its
 * palette and silhouette rather than a painted splash.
 */
export function championPortrait(def: ChampionDefinition, size = 128): string {
  const key = `${def.id}_${size}`;
  const cached = portraitCache.get(key);
  if (cached) return cached;

  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const h = hashString(def.id);
  const primary = def.visual.primaryColor;
  const secondary = def.visual.secondaryColor;

  // Backdrop
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, shadeColor(primary, -55));
  grad.addColorStop(0.55, shadeColor(primary, -25));
  grad.addColorStop(1, shadeColor(secondary, -60));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Rays
  ctx.save();
  ctx.translate(size / 2, size * 0.62);
  ctx.globalAlpha = 0.16;
  for (let i = 0; i < 9; i++) {
    ctx.rotate((Math.PI * 2) / 9);
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(size * 0.1, -size);
    ctx.lineTo(-size * 0.1, -size);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Silhouette shape varies by body type so champions read apart at a glance.
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = shadeColor(primary, 30);
  ctx.strokeStyle = secondary;
  ctx.lineWidth = size * 0.026;
  const r = size * 0.27;
  ctx.beginPath();
  switch (def.visual.bodyShape) {
    case "humanoid": {
      ctx.arc(0, -r * 0.62, r * 0.46, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-r * 0.78, r);
      ctx.lineTo(-r * 0.42, -r * 0.14);
      ctx.lineTo(r * 0.42, -r * 0.14);
      ctx.lineTo(r * 0.78, r);
      ctx.closePath();
      break;
    }
    case "beast": {
      ctx.ellipse(0, r * 0.14, r * 1.06, r * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(r * 0.7, -r * 0.2);
      ctx.lineTo(r * 1.35, -r * 0.62);
      ctx.lineTo(r * 1.15, r * 0.2);
      ctx.closePath();
      break;
    }
    case "construct": {
      ctx.rect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.2);
      ctx.lineTo(r * 0.55, 0);
      ctx.lineTo(0, r * 1.2);
      ctx.lineTo(-r * 0.55, 0);
      ctx.closePath();
      break;
    }
    case "ethereal": {
      ctx.moveTo(0, -r * 1.15);
      ctx.quadraticCurveTo(r * 0.95, 0, r * 0.62, r * 1.05);
      ctx.quadraticCurveTo(0, r * 0.68, -r * 0.62, r * 1.05);
      ctx.quadraticCurveTo(-r * 0.95, 0, 0, -r * 1.15);
      break;
    }
    case "small": {
      ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, -r * 0.62);
      ctx.lineTo(-r * 0.22, -r * 1.3);
      ctx.lineTo(0, -r * 0.66);
      ctx.closePath();
      break;
    }
  }
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Role glyph corner
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, size - size * 0.2, size, size * 0.2);
  ctx.fillStyle = "#e8eef8";
  ctx.font = `700 ${size * 0.11}px "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText(def.name.toUpperCase().slice(0, 12), size / 2, size - size * 0.06);

  // Frame
  ctx.strokeStyle = "rgba(216,180,90,0.55)";
  ctx.lineWidth = Math.max(2, size * 0.02);
  ctx.strokeRect(1, 1, size - 2, size - 2);
  void h;

  const url = c.toDataURL();
  portraitCache.set(key, url);
  return url;
}

const ABILITY_GLYPHS: Record<string, string> = {
  skillshot_line: "→",
  skillshot_circle: "◎",
  skillshot_cone: "◣",
  targeted: "✛",
  self: "✦",
  channel: "≡",
  instant: "✧",
  toggle: "◐"
};

export function abilityIcon(abilityId: string, castType: string, color: string, size = 64): string {
  const key = `${abilityId}_${size}`;
  const cached = abilityCache.get(key);
  if (cached) return cached;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;

  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.62);
  g.addColorStop(0, shadeColor(color, 45));
  g.addColorStop(1, shadeColor(color, -60));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const h = hashString(abilityId);
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = size * 0.04;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    const a = ((h >> (i * 4)) % 8) * 0.78;
    ctx.arc(size / 2, size / 2, size * (0.2 + i * 0.13), a, a + 2.2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = `700 ${size * 0.46}px "Segoe UI Symbol", "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ABILITY_GLYPHS[castType] ?? "✧", size / 2, size * 0.52);

  const url = c.toDataURL();
  abilityCache.set(key, url);
  return url;
}

const TAG_COLORS: Record<string, string> = {
  AD: "#d88a4a",
  AP: "#7a6ad8",
  Tank: "#4a9a6a",
  Support: "#4ac0c0",
  "Attack Speed": "#d8c04a",
  Crit: "#d84a6a",
  Mana: "#4a7ad8",
  Movement: "#9ad8ea",
  Lethality: "#a04a80"
};

export function itemIcon(item: ItemDefinition, size = 48): string {
  const key = `${item.id}_${size}`;
  const cached = itemCache.get(key);
  if (cached) return cached;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const base = TAG_COLORS[item.tags[0] ?? "AD"] ?? "#7a8a9a";
  const h = hashString(item.id);

  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, shadeColor(base, 12));
  g.addColorStop(1, shadeColor(base, -62));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Deterministic emblem so each item is visually distinct.
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = shadeColor(base, 55);
  ctx.strokeStyle = "rgba(0,0,0,0.5)";
  ctx.lineWidth = size * 0.045;
  const sides = 3 + (h % 5);
  const rad = size * 0.28;
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 - Math.PI / 2 + ((h >> 8) % 10) * 0.1;
    const rr = i % 2 === 0 ? rad : rad * (0.6 + ((h >> 4) % 5) * 0.08);
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Tier ring
  const tierColor: Record<string, string> = {
    mythic: "#ff9a3a",
    legendary: "#d8b45a",
    epic: "#7a9ad8",
    boots: "#9ad8ea",
    basic: "#7a8a9a",
    consumable: "#8ad88a",
    trinket: "#d88ad8"
  };
  ctx.strokeStyle = tierColor[item.tier] ?? "#7a8a9a";
  ctx.lineWidth = Math.max(2, size * 0.055);
  ctx.strokeRect(1, 1, size - 2, size - 2);

  const url = c.toDataURL();
  itemCache.set(key, url);
  return url;
}

export function shadeColor(hex: string, percent: number): string {
  const n = hex.replace("#", "");
  const full = n.length === 3 ? n.split("").map((x) => x + x).join("") : n;
  const num = parseInt(full, 16);
  let r = (num >> 16) & 0xff;
  let g = (num >> 8) & 0xff;
  let b = num & 0xff;
  r = Math.max(0, Math.min(255, r + (percent / 100) * 255));
  g = Math.max(0, Math.min(255, g + (percent / 100) * 255));
  b = Math.max(0, Math.min(255, b + (percent / 100) * 255));
  return `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
}
