import * as THREE from "three";
import { MAP_SIZE } from "@riftclash/shared";

export interface QualitySettings {
  shadows: boolean;
  antialias: boolean;
  particleDensity: number; // 0..1
  pixelRatioCap: number;
  fogDetail: number; // fog-of-war texture resolution multiplier
}

export const QUALITY_PRESETS: Record<"low" | "medium" | "high", QualitySettings> = {
  low: { shadows: false, antialias: false, particleDensity: 0.35, pixelRatioCap: 1, fogDetail: 1 },
  medium: { shadows: true, antialias: true, particleDensity: 0.7, pixelRatioCap: 1.5, fogDetail: 2 },
  high: { shadows: true, antialias: true, particleDensity: 1, pixelRatioCap: 2, fogDetail: 2 }
};

export class SceneManager {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;

  /** Camera focus point in world space (x,z plane; world y = height). */
  focus = new THREE.Vector3(MAP_SIZE * 0.15, 0, MAP_SIZE * 0.15);
  zoom = 1;
  private shakeAmount = 0;
  private shakeDecay = 0;
  quality: QualitySettings;

  private sun: THREE.DirectionalLight;

  constructor(container: HTMLElement, quality: QualitySettings = QUALITY_PRESETS.high) {
    this.quality = quality;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "game-canvas";
    container.appendChild(this.canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: quality.antialias,
      powerPreference: "high-performance"
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatioCap));
    this.renderer.shadowMap.enabled = quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1018);
    this.scene.fog = new THREE.Fog(0x0a1018, 4200, 9000);

    this.camera = new THREE.PerspectiveCamera(42, 1, 50, 12000);

    const hemi = new THREE.HemisphereLight(0xbcd4f0, 0x3a4a30, 1.5);
    this.scene.add(hemi);

    const ambient = new THREE.AmbientLight(0xffffff, 0.55);
    this.scene.add(ambient);

    this.sun = new THREE.DirectionalLight(0xfff4dc, 2.4);
    this.sun.position.set(-1200, 2400, 900);
    this.sun.castShadow = quality.shadows;
    if (quality.shadows) {
      this.sun.shadow.mapSize.set(2048, 2048);
      const c = this.sun.shadow.camera;
      c.left = -2600;
      c.right = 2600;
      c.top = 2600;
      c.bottom = -2600;
      c.near = 100;
      c.far = 6500;
      this.sun.shadow.bias = -0.0008;
      this.sun.shadow.normalBias = 12;
    }
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    const rim = new THREE.DirectionalLight(0x6a9fe8, 0.7);
    rim.position.set(900, 800, -1200);
    this.scene.add(rim);

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  setQuality(q: QualitySettings) {
    this.quality = q;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatioCap));
    this.renderer.shadowMap.enabled = q.shadows;
    this.sun.castShadow = q.shadows;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 58 : 42; // an upright phone sees more of the lane
    this.camera.updateProjectionMatrix();
  }

  shake(amount: number, decay = 4) {
    this.shakeAmount = Math.max(this.shakeAmount, amount);
    this.shakeDecay = decay;
  }

  updateCamera(dt: number) {
    const dist = 2100 * this.zoom;
    const height = 2050 * this.zoom;

    let ox = 0;
    let oz = 0;
    if (this.shakeAmount > 0.01) {
      ox = (Math.random() - 0.5) * this.shakeAmount;
      oz = (Math.random() - 0.5) * this.shakeAmount;
      this.shakeAmount = Math.max(0, this.shakeAmount - this.shakeDecay * this.shakeAmount * dt * 6);
    } else {
      this.shakeAmount = 0;
    }

    this.camera.position.set(this.focus.x + ox, height, this.focus.z + dist + oz);
    this.camera.lookAt(this.focus.x, 0, this.focus.z - 120);

    // Keep the shadow frustum centred on the action.
    this.sun.position.set(this.focus.x - 1200, 2400, this.focus.z + 900);
    this.sun.target.position.set(this.focus.x, 0, this.focus.z);
    this.sun.target.updateMatrixWorld();
  }

  /** Project a world position (game x,y) to screen pixels. */
  worldToScreen(x: number, y: number, height = 0, out = new THREE.Vector3()): { x: number; y: number; visible: boolean } {
    out.set(x, height, y);
    out.project(this.camera);
    return {
      x: (out.x * 0.5 + 0.5) * window.innerWidth,
      y: (-out.y * 0.5 + 0.5) * window.innerHeight,
      visible: out.z < 1
    };
  }

  /** Convert a screen position to a point on the ground plane. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } | null {
    const ndc = new THREE.Vector2((sx / window.innerWidth) * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    return { x: hit.x, y: hit.z };
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

/** World (game) coordinates map to Three.js as (x, height, y). */
export function toThree(x: number, y: number, h = 0): THREE.Vector3 {
  return new THREE.Vector3(x, h, y);
}
