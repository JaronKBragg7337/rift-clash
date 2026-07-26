import * as THREE from "three";
import { ChampionDefinition, ChampionVisual, Team } from "@riftclash/shared";

export const TEAM_COLORS: Record<Team, number> = { order: 0x3f8fe0, chaos: 0xe04a4a };
export const TEAM_COLORS_HEX: Record<Team, string> = { order: "#3f8fe0", chaos: "#e04a4a" };

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: number | string, opts: { rough?: number; metal?: number; emissive?: number; emissiveIntensity?: number } = {}) {
  const key = `${color}_${opts.rough}_${opts.metal}_${opts.emissive}_${opts.emissiveIntensity}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.65,
      metalness: opts.metal ?? 0.15,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 1
    });
    matCache.set(key, m);
  }
  return m;
}

export interface ChampionModel {
  root: THREE.Group;
  /** Rotates to face movement direction. */
  body: THREE.Group;
  leftArm: THREE.Object3D | null;
  rightArm: THREE.Object3D | null;
  leftLeg: THREE.Object3D | null;
  rightLeg: THREE.Object3D | null;
  weapon: THREE.Object3D | null;
  teamRing: THREE.Mesh;
  height: number;
}

function makeWeapon(kind: ChampionVisual["weapon"], primary: number, secondary: number): THREE.Object3D | null {
  const g = new THREE.Group();
  switch (kind) {
    case "sword": {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(8, 110, 3), mat(0xd8dce8, { metal: 0.8, rough: 0.25 }));
      blade.position.y = 55;
      const hilt = new THREE.Mesh(new THREE.BoxGeometry(26, 6, 6), mat(secondary, { metal: 0.6 }));
      g.add(blade, hilt);
      break;
    }
    case "axe": {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 100, 6), mat(0x5a3f28));
      shaft.position.y = 50;
      const head = new THREE.Mesh(new THREE.BoxGeometry(34, 34, 6), mat(0xc8ccd8, { metal: 0.85, rough: 0.3 }));
      head.position.set(14, 88, 0);
      g.add(shaft, head);
      break;
    }
    case "bow": {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(38, 3, 6, 16, Math.PI * 1.2), mat(secondary, { metal: 0.4 }));
      arc.rotation.z = Math.PI / 2;
      arc.position.y = 42;
      g.add(arc);
      break;
    }
    case "staff": {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 130, 6), mat(0x4a3a2a));
      shaft.position.y = 62;
      const orb = new THREE.Mesh(
        new THREE.IcosahedronGeometry(13, 0),
        mat(primary, { emissive: primary, emissiveIntensity: 1.6, rough: 0.2 })
      );
      orb.position.y = 132;
      g.add(shaft, orb);
      break;
    }
    case "dagger": {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(6, 52, 4), mat(0xb8bcd0, { metal: 0.8, rough: 0.2 }));
      blade.position.y = 30;
      g.add(blade);
      break;
    }
    case "spear": {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 150, 6), mat(0x6a4a30));
      shaft.position.y = 70;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(8, 30, 4), mat(0xd0d4e0, { metal: 0.85 }));
      tip.position.y = 155;
      g.add(shaft, tip);
      break;
    }
    case "gauntlet": {
      const fist = new THREE.Mesh(new THREE.BoxGeometry(26, 26, 26), mat(secondary, { metal: 0.7, rough: 0.35 }));
      g.add(fist);
      break;
    }
    default:
      return null;
  }
  return g;
}

/** Builds a distinct low-poly champion from its visual descriptor. */
export function buildChampionModel(def: ChampionDefinition, team: Team): ChampionModel {
  const v = def.visual;
  const primary = new THREE.Color(v.primaryColor).getHex();
  const secondary = new THREE.Color(v.secondaryColor).getHex();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const scale = v.scale;
  let leftArm: THREE.Object3D | null = null;
  let rightArm: THREE.Object3D | null = null;
  let leftLeg: THREE.Object3D | null = null;
  let rightLeg: THREE.Object3D | null = null;
  let weapon: THREE.Object3D | null = null;
  let height = 170;

  const addLimb = (x: number, y: number, w: number, h: number, color: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const limb = new THREE.Mesh(new THREE.CapsuleGeometry(w, h, 3, 6), mat(color));
    limb.position.y = -h / 2;
    limb.castShadow = true;
    pivot.add(limb);
    body.add(pivot);
    return pivot;
  };

  switch (v.bodyShape) {
    case "humanoid": {
      height = 175;
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(26, 52, 4, 8), mat(primary));
      torso.position.y = 108;
      torso.castShadow = true;
      const pelvis = new THREE.Mesh(new THREE.BoxGeometry(44, 22, 30), mat(secondary));
      pelvis.position.y = 74;
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(21, 1), mat(0xe0c8a8));
      head.position.y = 158;
      head.castShadow = true;
      const helm = new THREE.Mesh(new THREE.ConeGeometry(24, 26, 6), mat(secondary, { metal: 0.6, rough: 0.35 }));
      helm.position.y = 176;
      const shoulderL = new THREE.Mesh(new THREE.SphereGeometry(16, 8, 6), mat(secondary, { metal: 0.5 }));
      shoulderL.position.set(-34, 128, 0);
      const shoulderR = shoulderL.clone();
      shoulderR.position.x = 34;
      body.add(torso, pelvis, head, helm, shoulderL, shoulderR);
      leftArm = addLimb(-34, 126, 8, 46, primary);
      rightArm = addLimb(34, 126, 8, 46, primary);
      leftLeg = addLimb(-14, 72, 10, 52, secondary);
      rightLeg = addLimb(14, 72, 10, 52, secondary);
      break;
    }
    case "beast": {
      height = 130;
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(34, 68, 4, 8), mat(primary));
      torso.rotation.z = Math.PI / 2;
      torso.position.y = 84;
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.ConeGeometry(28, 52, 6), mat(secondary));
      head.rotation.x = Math.PI / 2;
      head.position.set(0, 92, 62);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(11, 74, 5), mat(secondary));
      tail.rotation.x = -Math.PI / 2.5;
      tail.position.set(0, 96, -64);
      body.add(torso, head, tail);
      leftLeg = addLimb(-28, 60, 9, 48, primary);
      rightLeg = addLimb(28, 60, 9, 48, primary);
      leftArm = addLimb(-28, 62, 9, 46, primary);
      rightArm = addLimb(28, 62, 9, 46, primary);
      leftArm.position.z = 44;
      rightArm.position.z = 44;
      break;
    }
    case "construct": {
      height = 195;
      const core = new THREE.Mesh(new THREE.BoxGeometry(62, 74, 48), mat(primary, { metal: 0.55, rough: 0.5 }));
      core.position.y = 120;
      core.castShadow = true;
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(20, 0),
        mat(secondary, { emissive: secondary, emissiveIntensity: 1.4, rough: 0.2 })
      );
      crystal.position.y = 128;
      crystal.position.z = 28;
      const head = new THREE.Mesh(new THREE.BoxGeometry(38, 30, 34), mat(secondary, { metal: 0.6 }));
      head.position.y = 178;
      body.add(core, crystal, head);
      leftArm = addLimb(-44, 146, 12, 58, primary);
      rightArm = addLimb(44, 146, 12, 58, primary);
      leftLeg = addLimb(-20, 82, 14, 60, primary);
      rightLeg = addLimb(20, 82, 14, 60, primary);
      break;
    }
    case "ethereal": {
      height = 180;
      const shroud = new THREE.Mesh(
        new THREE.ConeGeometry(40, 130, 8, 1, true),
        new THREE.MeshStandardMaterial({
          color: primary,
          roughness: 0.5,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          emissive: new THREE.Color(primary),
          emissiveIntensity: 0.35
        })
      );
      shroud.position.y = 72;
      shroud.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.IcosahedronGeometry(20, 1),
        mat(secondary, { emissive: secondary, emissiveIntensity: 1.1 })
      );
      head.position.y = 158;
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(28, 3, 6, 20),
        mat(secondary, { emissive: secondary, emissiveIntensity: 1.8 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 190;
      body.add(shroud, head, halo);
      leftArm = addLimb(-32, 128, 7, 42, secondary);
      rightArm = addLimb(32, 128, 7, 42, secondary);
      break;
    }
    case "small": {
      height = 120;
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(22, 32, 4, 8), mat(primary));
      torso.position.y = 68;
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(24, 1), mat(secondary));
      head.position.y = 110;
      const earL = new THREE.Mesh(new THREE.ConeGeometry(7, 26, 4), mat(secondary));
      earL.position.set(-14, 132, 0);
      const earR = earL.clone();
      earR.position.x = 14;
      body.add(torso, head, earL, earR);
      leftArm = addLimb(-24, 84, 6, 30, primary);
      rightArm = addLimb(24, 84, 6, 30, primary);
      leftLeg = addLimb(-11, 48, 7, 34, secondary);
      rightLeg = addLimb(11, 48, 7, 34, secondary);
      break;
    }
  }

  weapon = makeWeapon(v.weapon, primary, secondary);
  if (weapon && rightArm) {
    weapon.position.set(0, -46, 8);
    rightArm.add(weapon);
  }

  // Team ring at the feet — the primary friend/foe read in a MOBA.
  const teamRing = new THREE.Mesh(
    new THREE.RingGeometry(46, 62, 32),
    new THREE.MeshBasicMaterial({
      color: TEAM_COLORS[team],
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  teamRing.rotation.x = -Math.PI / 2;
  teamRing.position.y = 4;
  root.add(teamRing);

  body.scale.setScalar(scale);
  return { root, body, leftArm, rightArm, leftLeg, rightLeg, weapon, teamRing, height: height * scale };
}

export function buildMinionModel(team: Team, kind: string): { root: THREE.Group; height: number } {
  const root = new THREE.Group();
  const base = TEAM_COLORS[team];
  const accent = team === "order" ? 0x8fc8ff : 0xffa0a0;
  let height = 78;

  if (kind === "siege" || kind === "super") {
    height = kind === "super" ? 130 : 105;
    const body = new THREE.Mesh(new THREE.BoxGeometry(48, 54, 44), mat(base, { metal: 0.4 }));
    body.position.y = 42;
    body.castShadow = true;
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 52, 8), mat(0x555a60, { metal: 0.7 }));
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(0, 52, 30);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(17, 0), mat(accent, { emissive: accent, emissiveIntensity: 0.6 }));
    head.position.y = 82;
    root.add(body, cannon, head);
    if (kind === "super") {
      const crest = new THREE.Mesh(new THREE.ConeGeometry(14, 30, 5), mat(0xffd24a, { emissive: 0xffd24a, emissiveIntensity: 0.8 }));
      crest.position.y = 108;
      root.add(crest);
    }
  } else if (kind === "caster") {
    height = 76;
    const body = new THREE.Mesh(new THREE.ConeGeometry(19, 50, 6), mat(base));
    body.position.y = 27;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(14, 0), mat(accent, { emissive: accent, emissiveIntensity: 0.5 }));
    head.position.y = 62;
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(8, 8, 6),
      mat(accent, { emissive: accent, emissiveIntensity: 1.5 })
    );
    orb.position.set(18, 48, 8);
    root.add(body, head, orb);
  } else {
    height = 80;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(17, 28, 3, 6), mat(base));
    body.position.y = 34;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(14, 0), mat(accent));
    head.position.y = 66;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(4, 34, 2), mat(0xc0c4d0, { metal: 0.7 }));
    blade.position.set(22, 40, 0);
    root.add(body, head, blade);
  }
  return { root, height };
}

export function buildMonsterModel(campType: string): { root: THREE.Group; height: number } {
  const root = new THREE.Group();
  let height = 100;

  const base = campType.startsWith("dragon")
    ? 0xd2532a
    : campType === "baron"
      ? 0x8a3fd4
      : campType === "herald"
        ? 0x5f4fb0
        : campType.includes("blue")
          ? 0x3f7fd4
          : campType.includes("red")
            ? 0xd45a3f
            : campType === "scuttle"
              ? 0x4fb0a0
              : 0x6a7a4a;

  if (campType.startsWith("dragon") || campType === "baron" || campType === "herald") {
    height = campType === "baron" ? 340 : 250;
    const scale = campType === "baron" ? 1.35 : 1;
    const bodyMesh = new THREE.Mesh(new THREE.CapsuleGeometry(58, 120, 4, 8), mat(base, { rough: 0.5 }));
    bodyMesh.rotation.z = Math.PI / 2;
    bodyMesh.position.y = 92 * scale;
    bodyMesh.castShadow = true;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(24, 34, 100, 7), mat(base));
    neck.position.set(0, 150 * scale, 66);
    neck.rotation.x = 0.5;
    const headMesh = new THREE.Mesh(new THREE.ConeGeometry(34, 78, 6), mat(base, { rough: 0.4 }));
    headMesh.rotation.x = Math.PI / 2.1;
    headMesh.position.set(0, 190 * scale, 108);
    const wingGeo = new THREE.BoxGeometry(150, 5, 90);
    const wingL = new THREE.Mesh(wingGeo, mat(base, { rough: 0.7 }));
    wingL.position.set(-105, 165 * scale, -20);
    wingL.rotation.z = 0.45;
    const wingR = wingL.clone();
    wingR.position.x = 105;
    wingR.rotation.z = -0.45;
    const tail = new THREE.Mesh(new THREE.ConeGeometry(22, 170, 6), mat(base));
    tail.rotation.x = -Math.PI / 2.2;
    tail.position.set(0, 100 * scale, -130);
    root.add(bodyMesh, neck, headMesh, wingL, wingR, tail);
    root.scale.setScalar(scale);
    // Elemental glow for drakes.
    if (campType.startsWith("dragon")) {
      const elem = campType.split("_")[1] ?? "infernal";
      const glowColor: Record<string, number> = {
        infernal: 0xff6a2a,
        ocean: 0x2ab0ff,
        mountain: 0xb08a4a,
        cloud: 0xa0e0ff,
        hextech: 0x4affd0
      };
      const glow = new THREE.PointLight(glowColor[elem] ?? 0xff6a2a, 3, 900);
      glow.position.y = 180;
      root.add(glow);
    }
  } else if (campType === "scuttle") {
    height = 70;
    const shell = new THREE.Mesh(new THREE.SphereGeometry(48, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2), mat(base, { rough: 0.5 }));
    shell.position.y = 22;
    shell.castShadow = true;
    root.add(shell);
    for (let i = 0; i < 6; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(4, 3, 40, 5), mat(base));
      const a = (i / 6) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 44, 14, Math.sin(a) * 44);
      leg.rotation.z = 0.8;
      root.add(leg);
    }
  } else {
    height = 110;
    const bodyMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(44, 0), mat(base, { rough: 0.75 }));
    bodyMesh.position.y = 46;
    bodyMesh.castShadow = true;
    const headMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(26, 0), mat(base));
    headMesh.position.set(0, 84, 22);
    root.add(bodyMesh, headMesh);
    for (let i = 0; i < 4; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(5, 4, 40, 5), mat(base));
      leg.position.set(i < 2 ? -24 : 24, 20, i % 2 === 0 ? -20 : 20);
      root.add(leg);
    }
    if (campType.includes("buff")) {
      const aura = new THREE.PointLight(base, 2.2, 500);
      aura.position.y = 70;
      root.add(aura);
    }
  }
  return { root, height };
}

export function buildStructureModel(type: string, team: Team): { root: THREE.Group; height: number } {
  const root = new THREE.Group();
  const teamColor = TEAM_COLORS[team];
  const stone = team === "order" ? 0x8fa0b8 : 0xb88f8f;
  let height = 400;

  if (type.includes("tower")) {
    height = 520;
    const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(115, 140, 90, 8), mat(stone, { rough: 0.85 }));
    baseMesh.position.y = 45;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(66, 88, 300, 8), mat(stone, { rough: 0.8 }));
    shaft.position.y = 240;
    shaft.castShadow = true;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(88, 66, 60, 8), mat(stone, { rough: 0.7 }));
    crown.position.y = 415;
    const orb = new THREE.Mesh(
      new THREE.IcosahedronGeometry(38, 1),
      mat(teamColor, { emissive: teamColor, emissiveIntensity: 2, rough: 0.15 })
    );
    orb.position.y = 470;
    orb.name = "orb";
    const light = new THREE.PointLight(teamColor, 4, 1100);
    light.position.y = 470;
    root.add(baseMesh, shaft, crown, orb, light);
  } else if (type === "inhibitor") {
    height = 300;
    const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(210, 40, 210), mat(stone));
    baseMesh.position.y = 20;
    baseMesh.receiveShadow = true;
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(95, 0),
      mat(teamColor, { emissive: teamColor, emissiveIntensity: 1.5, rough: 0.2, metal: 0.4 })
    );
    crystal.position.y = 150;
    crystal.name = "orb";
    crystal.castShadow = true;
    const light = new THREE.PointLight(teamColor, 3, 900);
    light.position.y = 150;
    root.add(baseMesh, crystal, light);
  } else {
    // Nexus
    height = 460;
    const platform = new THREE.Mesh(new THREE.CylinderGeometry(300, 340, 60, 10), mat(stone));
    platform.position.y = 30;
    platform.receiveShadow = true;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(90, 130, 160, 8), mat(stone, { rough: 0.7 }));
    pillar.position.y = 130;
    pillar.castShadow = true;
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(130, 1),
      mat(teamColor, { emissive: teamColor, emissiveIntensity: 2.2, rough: 0.1, metal: 0.5 })
    );
    core.position.y = 300;
    core.name = "orb";
    core.castShadow = true;
    const light = new THREE.PointLight(teamColor, 8, 2200);
    light.position.y = 300;
    root.add(platform, pillar, core, light);
  }
  return { root, height };
}

export function buildWardModel(team: Team, control: boolean): THREE.Group {
  const root = new THREE.Group();
  const color = control ? 0xe04aa0 : TEAM_COLORS[team];
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(7, 10, 42, 6), mat(0x5a4a3a));
  stem.position.y = 21;
  const eye = new THREE.Mesh(
    new THREE.IcosahedronGeometry(17, 0),
    mat(color, { emissive: color, emissiveIntensity: 1.8 })
  );
  eye.position.y = 52;
  const light = new THREE.PointLight(color, 1.5, 320);
  light.position.y = 52;
  root.add(stem, eye, light);
  return root;
}
