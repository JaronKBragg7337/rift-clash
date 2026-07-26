import * as THREE from "three";
import { MAP_SIZE } from "@riftclash/shared";

const VISION_DIM = Math.ceil(MAP_SIZE / 120);

/**
 * Fog of war rendered as a darkening plane just above the ground. The server
 * already withholds entities the team cannot see, so this only needs to
 * communicate terrain knowledge: unexplored, explored, and currently visible.
 */
export class FogOfWar {
  mesh: THREE.Mesh;
  private data: Uint8Array<ArrayBuffer>;
  private texture: THREE.DataTexture;
  /** Smoothed alpha per cell so fog fades instead of popping. */
  private current: Float32Array;
  private target: Float32Array;
  readonly dim = VISION_DIM;

  constructor(scene: THREE.Scene) {
    const n = VISION_DIM * VISION_DIM;
    this.data = new Uint8Array(new ArrayBuffer(n * 4));
    this.current = new Float32Array(n).fill(1);
    this.target = new Float32Array(n).fill(1);
    for (let i = 0; i < n; i++) {
      this.data[i * 4 + 3] = 255;
    }
    this.texture = new THREE.DataTexture(this.data, VISION_DIM, VISION_DIM, THREE.RGBAFormat);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;

    const geo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE);
    geo.rotateX(-Math.PI / 2);
    const matl = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      opacity: 1
    });
    this.mesh = new THREE.Mesh(geo, matl);
    this.mesh.position.set(MAP_SIZE / 2, 18, MAP_SIZE / 2);
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  /** Decode the server's run-length mask: 0 = unknown, 1 = explored, 2 = visible. */
  applyMask(encoded: string) {
    let idx = 0;
    let i = 0;
    while (i < encoded.length && idx < this.target.length) {
      const comma = encoded.indexOf(",", i);
      if (comma < 0) break;
      const semi = encoded.indexOf(";", comma);
      if (semi < 0) break;
      const value = Number(encoded.slice(i, comma));
      const runLength = Number(encoded.slice(comma + 1, semi));
      const alpha = value === 2 ? 0 : value === 1 ? 0.55 : 0.88;
      for (let k = 0; k < runLength && idx < this.target.length; k++) this.target[idx++] = alpha;
      i = semi + 1;
    }
  }

  update(dt: number) {
    const k = Math.min(1, dt * 7);
    let changed = false;
    for (let i = 0; i < this.current.length; i++) {
      const diff = this.target[i] - this.current[i];
      if (Math.abs(diff) < 0.004) {
        if (this.current[i] !== this.target[i]) {
          this.current[i] = this.target[i];
          changed = true;
        }
        continue;
      }
      this.current[i] += diff * k;
      changed = true;
    }
    if (!changed) return;

    // The mask rows run bottom-up in world space; the texture is written the same way.
    for (let i = 0; i < this.current.length; i++) {
      this.data[i * 4 + 3] = Math.round(this.current[i] * 225);
    }
    this.texture.needsUpdate = true;
  }

  /** True when a world position is currently visible (used to hide UI markers). */
  isVisible(x: number, y: number): boolean {
    const gx = Math.max(0, Math.min(this.dim - 1, Math.floor(x / 120)));
    const gy = Math.max(0, Math.min(this.dim - 1, Math.floor(y / 120)));
    return this.target[gy * this.dim + gx] < 0.3;
  }

  setEnabled(on: boolean) {
    this.mesh.visible = on;
  }
}
