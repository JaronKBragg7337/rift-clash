import * as THREE from "three";
import { VfxEvent } from "../net";

interface Particle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
  gravity: number;
}

interface DecalEffect {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  kind: "ring" | "disc" | "beam" | "column";
  growTo?: number;
  baseScale?: number;
}

const MAX_PARTICLES = 3000;

/** Colour palette keyed by champion / effect for coherent ability identity. */
const KIND_COLORS: Record<string, string> = {
  ironclad_passive: "#e0b24a",
  cone_slam: "#e0b24a",
  taunt_burst: "#e0b24a",
  fire_slash: "#e2582c",
  immolate: "#ff7a2c",
  fire_trail: "#ff8a3c",
  bedrock: "#c9d6a8",
  stone_skin: "#9fb08f",
  upheaval_burst: "#8fa06f",
  wall_rise: "#7f8f6f",
  claw: "#8fd18f",
  leap_impact: "#3f8b52",
  hunt_mark: "#8fd18f",
  blink: "#c04a8a",
  stealth: "#4a3d6b",
  umbral_detonate: "#c04a8a",
  execute: "#ff2a4a",
  crush: "#9b7fc7",
  event_horizon: "#9b7fc7",
  singularity: "#8a6fc0",
  resonance_proc: "#8fd0ff",
  phase_shift: "#3f6fd4",
  beam: "#8fd0ff",
  lightning_chain: "#6fd8e8",
  cyclone_burst: "#a0e8f0",
  maelstrom: "#6fd8e8",
  tailwind: "#f0f6ff",
  siphon: "#a01f3c",
  blood_link: "#c03050",
  exsanguinate_burst: "#a01f3c",
  afterimage_burst: "#6f8fd8",
  glass_storm: "#c8ccd8",
  clones_spawn: "#6f8fd8",
  clone_strike: "#c8ccd8",
  winter_impact: "#7fd4f0",
  hawkeye: "#7fd4f0",
  barrel_explode: "#d9a441",
  double_shot: "#ffd070",
  bullet: "#ffd070",
  bullet_hell: "#d9a441",
  rift_walk: "#d99bff",
  devour: "#8a3fd4",
  harpoon_hit: "#8ad0c0",
  anchor_slam: "#4f5f6f",
  rally_chain: "#8ad0c0",
  iron_maiden: "#8ad0c0",
  blessing: "#fff8e0",
  consecrate: "#f0d68a",
  dawnbreak: "#fff8e0",
  trap_place: "#5fb08a",
  trap_trigger: "#5fb08a",
  grand_snare: "#5fb08a",
  scamper: "#d0f0c0",
  level_up: "#ffe08a",
  respawn: "#8fd0ff",
  champion_death: "#ff5a4a",
  structure_death: "#ffb04a",
  recall_start: "#7fd0ff",
  recall_complete: "#7fd0ff",
  flash: "#ffffff",
  ignite: "#ff5a2a",
  smite: "#ffd24a",
  summoner_heal: "#7fff9f",
  barrier: "#ffd24a",
  exhaust: "#c0a0d0",
  ghost: "#c0d8ff",
  cleanse: "#ffe8a0",
  stasis: "#ffd24a",
  melee_hit: "#ffd0a0",
  ward_place: "#7fd0ff",
  control_ward_place: "#e04aa0",
  sweep: "#e04aa0",
  buff_blue_buff: "#3f7fd4",
  buff_red_buff: "#d45a3f",
  shield_self: "#8fd0ff",
  shield_pair: "#8fd0ff",
  buff_self: "#ffd08a"
};

export class VfxSystem {
  private particles: Particle[] = [];
  private points: THREE.Points;
  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private decals: DecalEffect[] = [];
  private density: number;

  constructor(
    private scene: THREE.Scene,
    density = 1
  ) {
    this.density = density;
    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.sizes = new Float32Array(MAX_PARTICLES);
    geo.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute("size", new THREE.BufferAttribute(this.sizes, 1));
    geo.setDrawRange(0, 0);

    const mat = new THREE.ShaderMaterial({
      uniforms: {},
      vertexShader: `
        attribute float size;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (900.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c);
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(vColor, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setDensity(d: number) {
    this.density = d;
  }

  private emit(pos: THREE.Vector3, color: THREE.Color, count: number, speed: number, life: number, size: number, gravity = -420) {
    const n = Math.max(1, Math.round(count * this.density));
    for (let i = 0; i < n; i++) {
      if (this.particles.length >= MAX_PARTICLES) break;
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const s = speed * (0.45 + Math.random() * 0.9);
      this.particles.push({
        pos: pos.clone(),
        vel: new THREE.Vector3(Math.cos(a) * s, up * s * 0.9, Math.sin(a) * s),
        life,
        maxLife: life,
        size: size * (0.6 + Math.random() * 0.8),
        color: color.clone(),
        gravity
      });
    }
  }

  private addRing(pos: THREE.Vector3, radius: number, color: THREE.Color, duration: number, grow = 1.35) {
    const geo = new THREE.RingGeometry(radius * 0.82, radius, 40);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    mesh.position.copy(pos);
    mesh.position.y = 12;
    mesh.renderOrder = 8;
    this.scene.add(mesh);
    this.decals.push({ mesh, life: duration, maxLife: duration, kind: "ring", growTo: grow });
  }

  private addDisc(pos: THREE.Vector3, radius: number, color: THREE.Color, duration: number) {
    const geo = new THREE.CircleGeometry(radius, 40);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    mesh.position.copy(pos);
    mesh.position.y = 10;
    mesh.renderOrder = 7;
    this.scene.add(mesh);
    this.decals.push({ mesh, life: duration, maxLife: duration, kind: "disc" });
  }

  private addBeam(from: THREE.Vector3, to: THREE.Vector3, width: number, color: THREE.Color, duration: number) {
    const dir = to.clone().sub(from);
    const len = dir.length();
    if (len < 1) return;
    const geo = new THREE.PlaneGeometry(width * 2, len);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    const mid = from.clone().add(to).multiplyScalar(0.5);
    mesh.position.set(mid.x, 60, mid.z);
    mesh.rotation.y = -Math.atan2(dir.z, dir.x) + Math.PI / 2;
    mesh.renderOrder = 8;
    this.scene.add(mesh);
    this.decals.push({ mesh, life: duration, maxLife: duration, kind: "beam" });
  }

  private addColumn(pos: THREE.Vector3, radius: number, height: number, color: THREE.Color, duration: number) {
    const geo = new THREE.CylinderGeometry(radius, radius * 0.7, height, 20, 1, true);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    mesh.position.set(pos.x, height / 2, pos.z);
    mesh.renderOrder = 8;
    this.scene.add(mesh);
    this.decals.push({ mesh, life: duration, maxLife: duration, kind: "column" });
  }

  /** Translate a server VFX event into particles and decals. */
  play(e: VfxEvent): { shake: number } {
    const colorHex = e.color ?? KIND_COLORS[e.kind] ?? "#ffffff";
    const color = new THREE.Color(colorHex);
    const pos = new THREE.Vector3(e.pos.x, 60, e.pos.y);
    const radius = e.radius ?? 200;
    let shake = 0;

    switch (e.kind) {
      case "champion_death":
        this.emit(pos, color, 46, 420, 1.0, 22);
        this.addRing(pos, 180, color, 0.7);
        shake = 12;
        break;
      case "structure_death":
        this.emit(pos, new THREE.Color("#c8a060"), 90, 620, 1.6, 34, -700);
        this.addRing(pos, radius * 1.6, color, 1.1, 2.2);
        shake = 42;
        break;
      case "level_up":
        this.emit(pos, color, 30, 240, 0.9, 16, -120);
        this.addRing(pos, 130, color, 0.7, 1.9);
        break;
      case "respawn":
        this.emit(pos, color, 34, 300, 0.8, 18, -200);
        this.addColumn(pos, 90, 400, color, 0.6);
        break;
      case "immolate":
      case "event_horizon":
      case "dawnbreak":
      case "grand_snare":
      case "winter_impact":
      case "barrel_explode":
      case "upheaval_burst":
      case "cyclone_burst":
      case "afterimage_burst":
      case "leap_impact":
      case "exsanguinate_burst":
      case "rift_walk":
      case "glass_storm":
      case "anchor_slam":
      case "crush":
        this.emit(pos, color, 40, radius * 1.7, 0.75, 20);
        this.addRing(pos, radius, color, 0.55, 1.3);
        this.addDisc(pos, radius, color, 0.4);
        shake = Math.min(22, radius / 22);
        break;
      case "taunt_burst":
      case "sweep":
      case "hawkeye":
      case "bullet_hell":
      case "maelstrom":
      case "consecrate":
      case "singularity":
      case "summoner_heal":
        this.addRing(pos, radius, color, Math.max(0.5, (e.durationMs ?? 800) / 1000), 1.05);
        this.addDisc(pos, radius, color, Math.max(0.4, (e.durationMs ?? 800) / 1000));
        this.emit(pos, color, 18, radius * 0.7, 0.7, 14, -80);
        break;
      case "beam":
      case "lightning_chain":
      case "bullet":
      case "harpoon_hit":
      case "rally_chain":
      case "blood_link":
      case "shield_pair":
        if (e.pos2) {
          this.addBeam(pos, new THREE.Vector3(e.pos2.x, 60, e.pos2.y), (e.radius ?? 40) * 0.8, color, Math.max(0.18, (e.durationMs ?? 260) / 1000));
          this.emit(new THREE.Vector3(e.pos2.x, 70, e.pos2.y), color, 12, 200, 0.4, 12, -100);
        }
        break;
      case "cone_slam":
      case "fire_slash":
        if (e.pos2) this.addBeam(pos, new THREE.Vector3(e.pos2.x, 60, e.pos2.y), 130, color, 0.3);
        this.emit(pos, color, 24, 340, 0.5, 18);
        shake = 6;
        break;
      case "melee_hit":
        this.emit(new THREE.Vector3(e.pos.x, 90, e.pos.y), color, 7, 180, 0.28, 10, -260);
        break;
      case "execute":
      case "devour":
        this.emit(pos, color, 60, 520, 1.1, 26);
        this.addRing(pos, 260, color, 0.8, 1.8);
        shake = 20;
        break;
      case "flash":
      case "blink":
      case "phase_shift":
        this.emit(pos, color, 22, 300, 0.45, 14, -60);
        this.addRing(pos, 110, color, 0.35, 1.7);
        break;
      case "recall_start":
      case "teleport_channel":
        this.addColumn(pos, 100, 520, color, Math.max(0.5, (e.durationMs ?? 8000) / 1000));
        break;
      case "recall_complete":
      case "teleport_arrive":
        this.emit(pos, color, 30, 320, 0.6, 16, -100);
        this.addRing(pos, 150, color, 0.5, 1.6);
        break;
      case "ignite":
      case "fire_trail":
        this.emit(pos, color, 10, 120, 0.6, 12, -60);
        break;
      case "stasis":
      case "barrier":
      case "shield_self":
      case "stone_skin":
      case "buff_self":
      case "cleanse":
      case "scamper":
      case "ghost":
      case "tailwind":
      case "blessing":
      case "bedrock":
        this.emit(pos, color, 16, 160, 0.6, 13, -40);
        this.addRing(pos, 100, color, 0.45, 1.4);
        break;
      case "trap_place":
      case "ward_place":
      case "control_ward_place":
        this.addRing(pos, radius * 0.8, color, 0.4, 1.2);
        break;
      case "smite":
      case "double_shot":
      case "umbral_detonate":
      case "resonance_proc":
      case "clone_strike":
        this.emit(pos, color, 18, 260, 0.45, 15);
        break;
      default:
        // Cast flashes and anything unmapped get a light generic puff.
        if (e.kind.startsWith("cast_")) {
          this.emit(pos, color, 8, 150, 0.35, 10, -50);
        } else {
          this.emit(pos, color, 14, 220, 0.5, 13);
        }
        break;
    }
    return { shake };
  }

  update(dt: number) {
    let write = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y += p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 6) {
        p.pos.y = 6;
        p.vel.y *= -0.32;
        p.vel.x *= 0.7;
        p.vel.z *= 0.7;
      }
    }
    for (const p of this.particles) {
      const t = p.life / p.maxLife;
      this.positions[write * 3] = p.pos.x;
      this.positions[write * 3 + 1] = p.pos.y;
      this.positions[write * 3 + 2] = p.pos.z;
      this.colors[write * 3] = p.color.r * t;
      this.colors[write * 3 + 1] = p.color.g * t;
      this.colors[write * 3 + 2] = p.color.b * t;
      this.sizes[write] = p.size * (0.35 + t * 0.65);
      write++;
    }
    const geo = this.points.geometry;
    geo.setDrawRange(0, write);
    (geo.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute("size") as THREE.BufferAttribute).needsUpdate = true;

    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      const t = Math.max(0, d.life / d.maxLife);
      const matl = d.mesh.material as THREE.MeshBasicMaterial;
      matl.opacity = (d.kind === "disc" ? 0.28 : d.kind === "column" ? 0.14 : 0.9) * t;
      if (d.kind === "ring" && d.growTo) {
        const s = 1 + (d.growTo - 1) * (1 - t);
        d.mesh.scale.setScalar(s);
      }
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        matl.dispose();
        this.decals.splice(i, 1);
      }
    }
  }

  clear() {
    this.particles.length = 0;
    for (const d of this.decals) {
      this.scene.remove(d.mesh);
      d.mesh.geometry.dispose();
    }
    this.decals.length = 0;
  }
}
