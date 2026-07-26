import * as THREE from "three";
import { MAP_SIZE, NavGrid, RIFT_MAP, Vec2 } from "@riftclash/shared";

const GROUND_TEX_SIZE = 2048;

function shade(ctx: CanvasRenderingContext2D, poly: Vec2[], fill: string, scale: number) {
  ctx.beginPath();
  poly.forEach((p, i) => {
    const x = p.x * scale;
    const y = (MAP_SIZE - p.y) * scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokePath(ctx: CanvasRenderingContext2D, pts: Vec2[], width: number, color: string, scale: number) {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = p.x * scale;
    const y = (MAP_SIZE - p.y) * scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineWidth = width * scale;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = color;
  ctx.stroke();
}

/** Paints the map's ground texture: grass, lanes, river, bases, brush. */
export function buildGroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = GROUND_TEX_SIZE;
  canvas.height = GROUND_TEX_SIZE;
  const ctx = canvas.getContext("2d")!;
  const s = GROUND_TEX_SIZE / MAP_SIZE;

  // Base jungle floor
  ctx.fillStyle = "#3d5834";
  ctx.fillRect(0, 0, GROUND_TEX_SIZE, GROUND_TEX_SIZE);

  // Mottled noise for texture
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * GROUND_TEX_SIZE;
    const y = Math.random() * GROUND_TEX_SIZE;
    const r = 6 + Math.random() * 34;
    ctx.fillStyle = `rgba(${64 + Math.random() * 40 | 0}, ${96 + Math.random() * 44 | 0}, ${52 + Math.random() * 34 | 0}, 0.35)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Jungle quadrants slightly darker
  for (const area of RIFT_MAP.areas) {
    if (area.id.includes("jungle")) shade(ctx, area.polygon, "rgba(40,66,34,0.5)", s);
  }

  // Bases
  for (const area of RIFT_MAP.areas) {
    if (!area.id.includes("base")) continue;
    const isOrder = area.id.startsWith("order");
    shade(ctx, area.polygon, isOrder ? "rgba(58,104,158,0.8)" : "rgba(158,62,60,0.8)", s);
  }

  // River
  const river = RIFT_MAP.corridors.find((c) => c.id === "river");
  if (river) {
    strokePath(ctx, river.points, river.width * 1.05, "rgba(70,146,186,0.9)", s);
    strokePath(ctx, river.points, river.width * 0.7, "rgba(110,196,232,0.7)", s);
  }

  // Lanes
  for (const cor of RIFT_MAP.corridors) {
    if (!cor.id.startsWith("lane_")) continue;
    strokePath(ctx, cor.points, cor.width, "rgba(150,136,98,0.85)", s);
    strokePath(ctx, cor.points, cor.width * 0.72, "rgba(178,160,116,0.8)", s);
  }

  // Pits
  for (const disc of RIFT_MAP.discs) {
    if (!disc.id.endsWith("_pit")) continue;
    const isDragon = disc.id.includes("dragon");
    ctx.beginPath();
    ctx.arc(disc.center.x * s, (MAP_SIZE - disc.center.y) * s, disc.radius * s, 0, Math.PI * 2);
    ctx.fillStyle = isDragon ? "rgba(140,54,30,0.5)" : "rgba(88,44,120,0.5)";
    ctx.fill();
  }

  // Brush
  for (const brush of RIFT_MAP.brush) {
    shade(ctx, brush.polygon, "rgba(44,96,42,0.9)", s);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Builds the terrain: a textured ground plane plus instanced wall blocks
 * generated from the same nav grid the server paths on.
 */
export function buildTerrain(scene: THREE.Scene, grid: NavGrid): { ground: THREE.Mesh; walls: THREE.InstancedMesh } {
  const groundGeo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, 1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    map: buildGroundTexture(),
    roughness: 0.95,
    metalness: 0
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(MAP_SIZE / 2, 0, MAP_SIZE / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  // Every wall cell gets geometry. Skipping interiors leaves hollow shells that
  // the player can see down into from this camera angle.
  const cell = grid.cell;
  const cells: { gx: number; gy: number; edge: boolean }[] = [];
  for (let gy = 0; gy < grid.dim; gy++) {
    for (let gx = 0; gx < grid.dim; gx++) {
      if (grid.isWalkableCell(gx, gy)) continue;
      const edge =
        grid.isWalkableCell(gx + 1, gy) ||
        grid.isWalkableCell(gx - 1, gy) ||
        grid.isWalkableCell(gx, gy + 1) ||
        grid.isWalkableCell(gx, gy - 1);
      cells.push({ gx, gy, edge });
    }
  }

  const wallGeo = new THREE.BoxGeometry(cell * 1.02, 1, cell * 1.02);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x6b7a5e, roughness: 0.9, metalness: 0.05 });
  const walls = new THREE.InstancedMesh(wallGeo, wallMat, cells.length);
  walls.castShadow = true;
  walls.receiveShadow = true;
  walls.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const colors = new Float32Array(cells.length * 3);
  cells.forEach((c, i) => {
    const wx = (c.gx + 0.5) * cell;
    const wy = (c.gy + 0.5) * cell;
    // Vary height so cliffs read as natural rock rather than a flat slab.
    // Interior cells sit a little higher so wall masses read as solid plateaus.
    const h = (c.edge ? 200 : 250) + Math.sin(c.gx * 0.7) * 30 + Math.cos(c.gy * 0.53) * 26 + Math.random() * 34;
    dummy.position.set(wx, h / 2, wy);
    dummy.scale.set(1, h, 1);
    dummy.rotation.y = ((c.gx * 7 + c.gy * 13) % 4) * 0.02;
    dummy.updateMatrix();
    walls.setMatrixAt(i, dummy.matrix);

    const tint = 0.78 + Math.random() * 0.38;
    color.setRGB(0.44 * tint, 0.52 * tint, 0.38 * tint);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  });
  walls.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
  walls.instanceMatrix.needsUpdate = true;
  scene.add(walls);

  // Brush visuals: translucent leafy volumes players can hide inside.
  const brushMat = new THREE.MeshStandardMaterial({
    color: 0x2f6b2c,
    roughness: 1,
    transparent: true,
    opacity: 0.78
  });
  for (const brush of RIFT_MAP.brush) {
    const shape = new THREE.Shape();
    brush.polygon.forEach((p, i) => (i === 0 ? shape.moveTo(p.x, p.y) : shape.lineTo(p.x, p.y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 150, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, brushMat);
    mesh.position.y = 150;
    mesh.receiveShadow = true;
    mesh.userData.isBrush = true;
    scene.add(mesh);
  }

  return { ground, walls };
}

/** Decorative pit rings around dragon / baron so objectives read at a glance. */
export function buildObjectiveMarkers(scene: THREE.Scene) {
  for (const camp of RIFT_MAP.jungleCamps) {
    if (camp.type !== "dragon" && camp.type !== "baron") continue;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(camp.radius * 0.85, camp.radius, 48),
      new THREE.MeshBasicMaterial({
        color: camp.type === "dragon" ? 0xff6a3a : 0xa060ff,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(camp.pos.x, 6, camp.pos.y);
    scene.add(ring);
  }
}
