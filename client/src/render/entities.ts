import * as THREE from "three";
import {
  ChampionDefinition,
  ChampionSnapshot,
  GameSnapshot,
  JungleMonsterSnapshot,
  MinionSnapshot,
  ProjectileSnapshot,
  StructureSnapshot,
  Team,
  WardSnapshot
} from "@riftclash/shared";
import { ChampionModel, buildChampionModel, buildMinionModel, buildMonsterModel, buildStructureModel, buildWardModel } from "./models";

interface TrackedBase {
  root: THREE.Group;
  /** Rendered (interpolated) position. */
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  facing: number;
  targetFacing: number;
  lastSeenTick: number;
  height: number;
}

interface TrackedChampion extends TrackedBase {
  model: ChampionModel;
  snapshot: ChampionSnapshot;
  animPhase: number;
  wasAlive: boolean;
  deathTimer: number;
}

interface TrackedUnit extends TrackedBase {
  kind: string;
}

const LERP_RATE = 14;

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class EntityRenderer {
  champions = new Map<string, TrackedChampion>();
  minions = new Map<string, TrackedUnit>();
  monsters = new Map<string, TrackedUnit>();
  structures = new Map<string, TrackedUnit>();
  wards = new Map<string, TrackedUnit>();
  projectiles = new Map<string, TrackedUnit>();

  private championDefs = new Map<string, ChampionDefinition>();
  private tick = 0;

  constructor(
    private scene: THREE.Scene,
    championDefs: ChampionDefinition[]
  ) {
    for (const d of championDefs) this.championDefs.set(d.id, d);
  }

  setChampionDefs(defs: ChampionDefinition[]) {
    for (const d of defs) this.championDefs.set(d.id, d);
  }

  applySnapshot(snap: GameSnapshot) {
    this.tick = snap.tick;
    this.syncChampions(snap.champions);
    this.syncMinions(snap.minions);
    this.syncMonsters(snap.jungleMonsters);
    this.syncStructures(snap.structures);
    this.syncWards(snap.wards);
    this.syncProjectiles(snap.projectiles);
    this.cull();
  }

  // -------------------------------------------------------------------- sync

  private syncChampions(list: ChampionSnapshot[]) {
    for (const c of list) {
      let t = this.champions.get(c.id);
      if (!t) {
        const def = this.championDefs.get(c.championId);
        if (!def) continue;
        const model = buildChampionModel(def, c.team);
        this.scene.add(model.root);
        t = {
          root: model.root,
          model,
          snapshot: c,
          x: c.pos.x,
          y: c.pos.y,
          targetX: c.pos.x,
          targetY: c.pos.y,
          facing: c.facing,
          targetFacing: c.facing,
          lastSeenTick: this.tick,
          height: model.height,
          animPhase: Math.random() * Math.PI * 2,
          wasAlive: c.alive,
          deathTimer: 0
        };
        this.champions.set(c.id, t);
      }
      t.snapshot = c;
      t.targetX = c.pos.x;
      t.targetY = c.pos.y;
      t.targetFacing = c.facing;
      t.lastSeenTick = this.tick;
      if (t.wasAlive && !c.alive) t.deathTimer = 1.2;
      t.wasAlive = c.alive;
    }
  }

  private syncMinions(list: MinionSnapshot[]) {
    for (const m of list) {
      let t = this.minions.get(m.id);
      if (!t) {
        const { root, height } = buildMinionModel(m.team, m.kind);
        this.scene.add(root);
        t = {
          root,
          kind: m.kind,
          x: m.pos.x,
          y: m.pos.y,
          targetX: m.pos.x,
          targetY: m.pos.y,
          facing: m.facing,
          targetFacing: m.facing,
          lastSeenTick: this.tick,
          height
        };
        this.minions.set(m.id, t);
      }
      t.targetX = m.pos.x;
      t.targetY = m.pos.y;
      t.targetFacing = m.facing;
      t.lastSeenTick = this.tick;
    }
  }

  private syncMonsters(list: JungleMonsterSnapshot[]) {
    for (const m of list) {
      let t = this.monsters.get(m.id);
      if (!t) {
        const { root, height } = buildMonsterModel(m.campType);
        this.scene.add(root);
        t = {
          root,
          kind: m.campType,
          x: m.pos.x,
          y: m.pos.y,
          targetX: m.pos.x,
          targetY: m.pos.y,
          facing: 0,
          targetFacing: 0,
          lastSeenTick: this.tick,
          height
        };
        this.monsters.set(m.id, t);
      }
      t.targetX = m.pos.x;
      t.targetY = m.pos.y;
      t.lastSeenTick = this.tick;
    }
  }

  private syncStructures(list: StructureSnapshot[]) {
    for (const s of list) {
      let t = this.structures.get(s.id);
      if (!t) {
        const { root, height } = buildStructureModel(s.type, s.team);
        root.position.set(s.pos.x, 0, s.pos.y);
        this.scene.add(root);
        t = {
          root,
          kind: s.type,
          x: s.pos.x,
          y: s.pos.y,
          targetX: s.pos.x,
          targetY: s.pos.y,
          facing: 0,
          targetFacing: 0,
          lastSeenTick: this.tick,
          height
        };
        this.structures.set(s.id, t);
      }
      t.lastSeenTick = this.tick;
      // Destroyed structures collapse into rubble rather than vanishing.
      if (!s.alive && t.root.visible) {
        t.root.visible = false;
        this.spawnRubble(s);
      } else if (s.alive && !t.root.visible) {
        t.root.visible = true;
      }
    }
  }

  private rubble = new Map<string, THREE.Group>();

  private spawnRubble(s: StructureSnapshot) {
    if (this.rubble.has(s.id)) return;
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0x4a4a48, roughness: 0.95 });
    const count = s.type === "nexus" ? 16 : 8;
    for (let i = 0; i < count; i++) {
      const size = 30 + Math.random() * 70;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), m);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * (s.type === "nexus" ? 260 : 130);
      rock.position.set(s.pos.x + Math.cos(a) * r, size * 0.4, s.pos.y + Math.sin(a) * r);
      rock.rotation.set(Math.random(), Math.random(), Math.random());
      rock.castShadow = true;
      g.add(rock);
    }
    this.scene.add(g);
    this.rubble.set(s.id, g);
  }

  private syncWards(list: WardSnapshot[]) {
    for (const w of list) {
      let t = this.wards.get(w.id);
      if (!t) {
        const root = buildWardModel(w.team, w.isControlWard);
        root.position.set(w.pos.x, 0, w.pos.y);
        this.scene.add(root);
        t = {
          root,
          kind: "ward",
          x: w.pos.x,
          y: w.pos.y,
          targetX: w.pos.x,
          targetY: w.pos.y,
          facing: 0,
          targetFacing: 0,
          lastSeenTick: this.tick,
          height: 70
        };
        this.wards.set(w.id, t);
      }
      t.lastSeenTick = this.tick;
    }
  }

  private projGeo = new THREE.SphereGeometry(1, 8, 6);

  private syncProjectiles(list: ProjectileSnapshot[]) {
    for (const p of list) {
      let t = this.projectiles.get(p.id);
      if (!t) {
        const color = p.team === "order" ? 0x7fc8ff : 0xff9070;
        const root = new THREE.Group();
        const core = new THREE.Mesh(
          this.projGeo,
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 })
        );
        core.scale.setScalar(Math.max(18, p.radius * 0.7));
        const glow = new THREE.Mesh(
          this.projGeo,
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false })
        );
        glow.scale.setScalar(Math.max(34, p.radius * 1.5));
        root.add(core, glow);
        root.position.set(p.pos.x, 90, p.pos.y);
        this.scene.add(root);
        t = {
          root,
          kind: p.abilityId,
          x: p.pos.x,
          y: p.pos.y,
          targetX: p.pos.x,
          targetY: p.pos.y,
          facing: 0,
          targetFacing: 0,
          lastSeenTick: this.tick,
          height: 90
        };
        this.projectiles.set(p.id, t);
      }
      t.targetX = p.pos.x;
      t.targetY = p.pos.y;
      t.lastSeenTick = this.tick;
    }
  }

  private cull() {
    const drop = (map: Map<string, TrackedBase>, graceTicks: number) => {
      for (const [id, t] of map) {
        if (this.tick - t.lastSeenTick <= graceTicks) continue;
        this.scene.remove(t.root);
        disposeGroup(t.root);
        map.delete(id);
      }
    };
    drop(this.minions as Map<string, TrackedBase>, 3);
    drop(this.monsters as Map<string, TrackedBase>, 3);
    drop(this.wards as Map<string, TrackedBase>, 3);
    drop(this.projectiles as Map<string, TrackedBase>, 2);
    // Champions persist so fog-of-war reappearance doesn't rebuild the model.
    for (const [id, t] of this.champions) {
      if (this.tick - t.lastSeenTick > 3) t.root.visible = false;
      else t.root.visible = true;
      void id;
    }
  }

  // ------------------------------------------------------------------ update

  update(dt: number) {
    const k = 1 - Math.exp(-LERP_RATE * dt);

    for (const t of this.champions.values()) {
      const moving = Math.hypot(t.targetX - t.x, t.targetY - t.y) > 6;
      t.x += (t.targetX - t.x) * k;
      t.y += (t.targetY - t.y) * k;
      t.facing = lerpAngle(t.facing, t.targetFacing, k);
      t.root.position.set(t.x, 0, t.y);
      // Game facing is measured on the x/y plane; Three yaw is the negation.
      t.model.body.rotation.y = -t.facing + Math.PI / 2;

      const s = t.snapshot;
      if (!s.alive) {
        t.deathTimer = Math.max(0, t.deathTimer - dt);
        const fall = 1 - t.deathTimer / 1.2;
        t.model.body.rotation.x = Math.min(Math.PI / 2, fall * Math.PI / 2);
        t.model.body.position.y = -Math.min(60, fall * 60);
        t.model.teamRing.visible = false;
        continue;
      }
      t.model.body.rotation.x = 0;
      t.model.body.position.y = 0;
      t.model.teamRing.visible = true;

      // Walk / idle animation
      t.animPhase += dt * (moving ? 11 : 2.2);
      const swing = Math.sin(t.animPhase) * (moving ? 0.75 : 0.12);
      if (t.model.leftLeg) t.model.leftLeg.rotation.x = swing;
      if (t.model.rightLeg) t.model.rightLeg.rotation.x = -swing;
      if (t.model.leftArm) t.model.leftArm.rotation.x = -swing * 0.8;
      if (t.model.rightArm) t.model.rightArm.rotation.x = swing * 0.8;
      t.model.body.position.y = moving ? Math.abs(Math.sin(t.animPhase)) * 6 : Math.sin(t.animPhase * 0.5) * 2;

      // Attack windup: snap the weapon arm forward.
      if (s.isCasting) {
        if (t.model.rightArm) t.model.rightArm.rotation.x = -1.5;
      }
      // Stealth / recall feedback
      const stealthed = s.stealthed;
      t.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mm of mats) {
          const anyMat = mm as THREE.Material & { opacity: number; transparent: boolean };
          if (stealthed) {
            anyMat.transparent = true;
            anyMat.opacity = 0.35;
          } else if (anyMat.opacity < 1 && anyMat.userData?.baseOpacity === undefined) {
            anyMat.opacity = 1;
          }
        }
      });
      t.root.scale.setScalar(s.isRecalling ? 1 - 0.05 * Math.sin(performance.now() / 120) : 1);
    }

    for (const map of [this.minions, this.monsters]) {
      for (const t of map.values()) {
        t.x += (t.targetX - t.x) * k;
        t.y += (t.targetY - t.y) * k;
        t.facing = lerpAngle(t.facing, t.targetFacing, k);
        t.root.position.set(t.x, 0, t.y);
        t.root.rotation.y = -t.facing + Math.PI / 2;
      }
    }

    for (const t of this.projectiles.values()) {
      // Projectiles move fast; a tighter lerp avoids visible lag behind the hit.
      const pk = 1 - Math.exp(-30 * dt);
      t.x += (t.targetX - t.x) * pk;
      t.y += (t.targetY - t.y) * pk;
      t.root.position.set(t.x, 90, t.y);
    }

    // Pulse structure orbs.
    const pulse = 1 + Math.sin(performance.now() / 400) * 0.06;
    for (const t of this.structures.values()) {
      const orb = t.root.getObjectByName("orb");
      if (orb) orb.scale.setScalar(pulse);
    }
  }

  getChampionScreenAnchor(id: string): { x: number; y: number; height: number } | null {
    const t = this.champions.get(id);
    if (!t) return null;
    return { x: t.x, y: t.y, height: t.height };
  }

  dispose() {
    for (const map of [this.champions, this.minions, this.monsters, this.structures, this.wards, this.projectiles]) {
      for (const t of map.values()) {
        this.scene.remove(t.root);
        disposeGroup(t.root);
      }
      map.clear();
    }
    for (const g of this.rubble.values()) {
      this.scene.remove(g);
      disposeGroup(g);
    }
    this.rubble.clear();
  }
}

function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });
}
