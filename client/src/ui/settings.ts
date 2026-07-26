import { audio } from "../audio/audio";
import { QUALITY_PRESETS, QualitySettings } from "../render/scene";

export interface Keybinds {
  abilityQ: string;
  abilityW: string;
  abilityE: string;
  abilityR: string;
  summoner1: string;
  summoner2: string;
  recall: string;
  shop: string;
  scoreboard: string;
  chat: string;
  ping: string;
  attackMove: string;
  stop: string;
  cameraLock: string;
  levelQ: string;
  levelW: string;
  levelE: string;
  levelR: string;
  item1: string;
  item2: string;
  item3: string;
  item4: string;
  item5: string;
  item6: string;
  trinket: string;
  selfCast: string;
  surrender: string;
}

export const DEFAULT_KEYBINDS: Keybinds = {
  abilityQ: "KeyQ",
  abilityW: "KeyW",
  abilityE: "KeyE",
  abilityR: "KeyR",
  summoner1: "KeyD",
  summoner2: "KeyF",
  recall: "KeyB",
  shop: "KeyP",
  scoreboard: "Tab",
  chat: "Enter",
  ping: "KeyG",
  attackMove: "KeyA",
  stop: "KeyS",
  cameraLock: "KeyY",
  levelQ: "Digit1",
  levelW: "Digit2",
  levelE: "Digit3",
  levelR: "Digit4",
  item1: "Digit1",
  item2: "Digit2",
  item3: "Digit3",
  item4: "Digit4",
  item5: "Digit5",
  item6: "Digit6",
  trinket: "Digit7",
  selfCast: "AltLeft",
  surrender: "KeyS"
};

const KEYBIND_LABELS: [keyof Keybinds, string][] = [
  ["abilityQ", "Ability Q"],
  ["abilityW", "Ability W"],
  ["abilityE", "Ability E"],
  ["abilityR", "Ability R"],
  ["summoner1", "Summoner 1"],
  ["summoner2", "Summoner 2"],
  ["recall", "Recall"],
  ["shop", "Open shop"],
  ["scoreboard", "Scoreboard"],
  ["chat", "Chat"],
  ["ping", "Ping wheel"],
  ["attackMove", "Attack move"],
  ["stop", "Stop"],
  ["cameraLock", "Lock camera"]
];

export interface SettingsState {
  quality: "low" | "medium" | "high";
  volumes: { master: number; sfx: number; music: number; ambient: number; voice: number };
  keybinds: Keybinds;
  cameraLocked: boolean;
  edgePan: boolean;
  showHealthBars: boolean;
  showDamageNumbers: boolean;
  cameraZoom: number;
}

const STORAGE_KEY = "riftclash.settings";

export class Settings {
  state: SettingsState;
  private modal: HTMLElement | null = null;
  private listeningFor: keyof Keybinds | null = null;
  onQualityChange: ((q: QualitySettings) => void) | null = null;
  onClose: (() => void) | null = null;

  constructor() {
    this.state = this.load();
    this.applyVolumes();
  }

  private load(): SettingsState {
    const base: SettingsState = {
      quality: "high",
      volumes: { master: 0.7, sfx: 0.8, music: 0.3, ambient: 0.35, voice: 0.75 },
      keybinds: { ...DEFAULT_KEYBINDS },
      cameraLocked: true,
      edgePan: true,
      showHealthBars: true,
      showDamageNumbers: true,
      cameraZoom: 1
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<SettingsState>;
      return {
        ...base,
        ...parsed,
        volumes: { ...base.volumes, ...(parsed.volumes ?? {}) },
        keybinds: { ...base.keybinds, ...(parsed.keybinds ?? {}) }
      };
    } catch {
      return base;
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Storage may be unavailable (private mode); settings just won't persist.
    }
  }

  applyVolumes() {
    for (const [bus, v] of Object.entries(this.state.volumes)) {
      audio.setVolume(bus as keyof SettingsState["volumes"], v);
    }
  }

  get quality(): QualitySettings {
    return QUALITY_PRESETS[this.state.quality];
  }

  isOpen(): boolean {
    return this.modal !== null;
  }

  open(container: HTMLElement, opts: { inGame: boolean; onSurrender?: () => void; onQuit?: () => void }) {
    if (this.modal) return;
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    const modal = document.createElement("div");
    modal.className = "modal";
    backdrop.appendChild(modal);
    container.appendChild(backdrop);
    this.modal = backdrop;

    const render = () => {
      modal.innerHTML = `<h3>SETTINGS</h3>`;

      // Graphics
      const gfxRow = document.createElement("div");
      gfxRow.className = "setting-row";
      gfxRow.innerHTML = `<span>Graphics quality</span>`;
      const gfxWrap = document.createElement("div");
      gfxWrap.style.display = "flex";
      gfxWrap.style.gap = "6px";
      for (const q of ["low", "medium", "high"] as const) {
        const b = document.createElement("button");
        b.textContent = q;
        b.style.textTransform = "capitalize";
        b.style.padding = "5px 12px";
        if (this.state.quality === q) b.style.borderColor = "var(--gold)";
        b.onclick = () => {
          this.state.quality = q;
          this.save();
          this.onQualityChange?.(QUALITY_PRESETS[q]);
          render();
        };
        gfxWrap.appendChild(b);
      }
      gfxRow.appendChild(gfxWrap);
      modal.appendChild(gfxRow);

      // Volumes
      for (const bus of ["master", "sfx", "music", "ambient", "voice"] as const) {
        const row = document.createElement("div");
        row.className = "setting-row";
        const label = document.createElement("span");
        label.textContent = `${bus[0].toUpperCase()}${bus.slice(1)} volume`;
        const slider = document.createElement("input");
        slider.type = "range";
        slider.min = "0";
        slider.max = "1";
        slider.step = "0.05";
        slider.value = String(this.state.volumes[bus]);
        const pct = document.createElement("span");
        pct.style.minWidth = "38px";
        pct.style.textAlign = "right";
        pct.textContent = `${Math.round(this.state.volumes[bus] * 100)}%`;
        slider.oninput = () => {
          this.state.volumes[bus] = Number(slider.value);
          pct.textContent = `${Math.round(this.state.volumes[bus] * 100)}%`;
          audio.setVolume(bus, this.state.volumes[bus]);
          this.save();
        };
        const wrap = document.createElement("div");
        wrap.style.display = "flex";
        wrap.style.alignItems = "center";
        wrap.style.gap = "8px";
        wrap.append(slider, pct);
        row.append(label, wrap);
        modal.appendChild(row);
      }

      // Toggles
      const toggles: [keyof SettingsState, string][] = [
        ["cameraLocked", "Lock camera to champion"],
        ["edgePan", "Edge pan camera"],
        ["showHealthBars", "Show health bars"],
        ["showDamageNumbers", "Show damage numbers"]
      ];
      for (const [key, label] of toggles) {
        const row = document.createElement("div");
        row.className = "setting-row";
        const span = document.createElement("span");
        span.textContent = label;
        const btn = document.createElement("button");
        btn.textContent = this.state[key] ? "On" : "Off";
        btn.style.minWidth = "64px";
        if (this.state[key]) btn.style.borderColor = "var(--gold)";
        btn.onclick = () => {
          (this.state[key] as boolean) = !this.state[key];
          this.save();
          render();
        };
        row.append(span, btn);
        modal.appendChild(row);
      }

      // Keybinds
      const kbHeader = document.createElement("h3");
      kbHeader.textContent = "KEYBINDS";
      kbHeader.style.marginTop = "18px";
      modal.appendChild(kbHeader);
      for (const [key, label] of KEYBIND_LABELS) {
        const row = document.createElement("div");
        row.className = "setting-row";
        const span = document.createElement("span");
        span.textContent = label;
        const btn = document.createElement("button");
        btn.className = "keybind-btn" + (this.listeningFor === key ? " listening" : "");
        btn.textContent = this.listeningFor === key ? "Press a key…" : prettyKey(this.state.keybinds[key]);
        btn.onclick = () => {
          this.listeningFor = key;
          render();
        };
        row.append(span, btn);
        modal.appendChild(row);
      }

      const actions = document.createElement("div");
      actions.className = "modal-actions";
      const resetBtn = document.createElement("button");
      resetBtn.textContent = "Reset keybinds";
      resetBtn.onclick = () => {
        this.state.keybinds = { ...DEFAULT_KEYBINDS };
        this.save();
        render();
      };
      actions.appendChild(resetBtn);

      if (opts.inGame && opts.onSurrender) {
        const surr = document.createElement("button");
        surr.className = "danger";
        surr.textContent = "Vote to surrender";
        surr.onclick = () => {
          opts.onSurrender?.();
          this.close();
        };
        actions.appendChild(surr);
      }
      if (opts.onQuit) {
        const quit = document.createElement("button");
        quit.className = "danger";
        quit.textContent = "Quit to menu";
        quit.onclick = () => {
          opts.onQuit?.();
          this.close();
        };
        actions.appendChild(quit);
      }
      const closeBtn = document.createElement("button");
      closeBtn.className = "primary";
      closeBtn.textContent = "Close";
      closeBtn.onclick = () => this.close();
      actions.appendChild(closeBtn);
      modal.appendChild(actions);
    };

    render();

    const keyHandler = (e: KeyboardEvent) => {
      if (!this.listeningFor) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        this.listeningFor = null;
      } else {
        this.state.keybinds[this.listeningFor] = e.code;
        this.listeningFor = null;
        this.save();
      }
      render();
    };
    window.addEventListener("keydown", keyHandler, true);
    (backdrop as HTMLElement & { _keyHandler?: (e: KeyboardEvent) => void })._keyHandler = keyHandler;

    backdrop.onclick = (e) => {
      if (e.target === backdrop) this.close();
    };
  }

  close() {
    if (!this.modal) return;
    const handler = (this.modal as HTMLElement & { _keyHandler?: (e: KeyboardEvent) => void })._keyHandler;
    if (handler) window.removeEventListener("keydown", handler, true);
    this.modal.remove();
    this.modal = null;
    this.listeningFor = null;
    this.onClose?.();
  }
}

export function prettyKey(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code === "Space") return "Space";
  if (code.endsWith("Left")) return code.replace("Left", " L");
  if (code.endsWith("Right")) return code.replace("Right", " R");
  return code;
}
