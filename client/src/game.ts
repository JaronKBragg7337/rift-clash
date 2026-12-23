import * as THREE from "three";
import {
  ChampionDefinition,
  GameSnapshot,
  ItemDefinition,
  MAP_SIZE,
  NavGrid,
  RIFT_MAP,
  Role,
  Team,
  Vec2,
  dist
} from "@riftclash/shared";
import { audio } from "./audio/audio";
import { FloatingNumber, GameTransport, VfxEvent } from "./transport";
import { EntityRenderer } from "./render/entities";
import { FogOfWar } from "./render/fog";
import { WorldOverlay } from "./render/overlay";
import { SceneManager } from "./render/scene";
import { buildObjectiveMarkers, buildTerrain } from "./render/terrain";
import { VfxSystem } from "./render/vfx";
import { Hud, AbilityKey } from "./ui/hud";
import { Settings } from "./ui/settings";

type CastMode = { slot: AbilityKey; castType: string; range: number; radius: number } | null;

export class GameController {
  scene: SceneManager;
  entities: EntityRenderer;
  overlay: WorldOverlay;
  fog: FogOfWar;
  vfx: VfxSystem;
  hud: Hud;

  private snapshot: GameSnapshot | null = null;
  private selfDef: ChampionDefinition | null = null;
  private selfTeam: Team = "order";
  private championDefs: ChampionDefinition[] = [];
  private itemMap = new Map<string, ItemDefinition>();
  private castMode: CastMode = null;
  private mouse = { x: 0, y: 0 };
  private mouseWorld: Vec2 = { x: 0, y: 0 };
  private keysDown = new Set<string>();
  private running = false;
  private lastFrame = performance.now();
  private cameraLocked: boolean;
  private pingWheelOpen = false;
  private lastEventIds = new Set<string>();
  private grid: NavGrid;
  private raf = 0;
  private lastMusicPhase = "";
  private prevSelfLevel = 1;
  private prevSelfGold = 0;
  private hoverEntityId: string | null = null;

  constructor(
    private container: HTMLElement,
    private net: GameTransport,
    private settings: Settings,
    private onQuit: () => void
  ) {
    this.scene = new SceneManager(container, settings.quality);
    this.grid = new NavGrid(RIFT_MAP);
    buildTerrain(this.scene.scene, this.grid);
    buildObjectiveMarkers(this.scene.scene);
    this.fog = new FogOfWar(this.scene.scene);
    this.entities = new EntityRenderer(this.scene.scene, []);
    this.vfx = new VfxSystem(this.scene.scene, settings.quality.particleDensity);
    this.overlay = new WorldOverlay(container, this.scene, this.entities);
    this.cameraLocked = settings.state.cameraLocked;
    this.scene.zoom = settings.state.cameraZoom;

    this.hud = new Hud(
      container,
      {
        onBuyItem: (id) => this.net.send({ type: "buy_item", itemId: id }),
        onSellItem: (slot) => this.net.send({ type: "sell_item", slotIndex: slot }),
        onUseItem: (id) => this.net.useItem(id, this.mouseWorld),
        onLevelUpAbility: (slot) => this.net.send({ type: "level_up_ability", slot }),
        onChat: (text, teamOnly) => this.net.send({ type: "chat", text, team_only: teamOnly }),
        onMinimapClick: (world, rightClick) => {
          if (rightClick) this.net.send({ type: "move_command", target: world, attackMove: false });
          else {
            this.cameraLocked = false;
            this.scene.focus.set(world.x, 0, world.y);
          }
        },
        onSurrender: () => this.net.send({ type: "surrender_vote" }),
        onOpenSettings: () => this.openSettings(),
        onAbility: (slot) => this.tapAbility(slot),
        onSummoner: (slot) => this.tapSummoner(slot),
        onRecall: () => {
          this.net.send({ type: "recall" });
          audio.play("recall");
        }
      },
      settings
    );

    settings.onQualityChange = (q) => {
      this.scene.setQuality(q);
      this.vfx.setDensity(q.particleDensity);
    };

    this.bindInput();
  }

  setStaticData(champions: ChampionDefinition[], items: ItemDefinition[]) {
    this.championDefs = champions;
    this.entities.setChampionDefs(champions);
    for (const i of items) this.itemMap.set(i.id, i);
    this.hud.setData(champions, items);
  }

  start(championId: string, team: Team, role: Role, recommended: string[]) {
    this.selfDef = this.championDefs.find((c) => c.id === championId) ?? null;
    this.selfTeam = team;
    this.hud.setSelfChampion(championId, role, recommended);
    this.overlay.showHealthBars = this.settings.state.showHealthBars;
    const spawn = RIFT_MAP.fountain[team];
    this.scene.focus.set(spawn.x, 0, spawn.y);
    this.running = true;
    this.lastFrame = performance.now();
    audio.setMusicPhase("laning");
    if (this.selfDef) audio.bark(this.selfDef.id, "select");
    this.loop();
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
  }

  destroy() {
    this.stop();
    this.entities.dispose();
    this.vfx.clear();
    this.hud.destroy();
    this.overlay.canvas.remove();
    this.scene.renderer.dispose();
    this.scene.canvas.remove();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("pointerdown", this.onTouchDown);
    window.removeEventListener("pointermove", this.onTouchMove);
    window.removeEventListener("pointerup", this.onTouchUp);
    window.removeEventListener("pointercancel", this.onTouchUp);
    window.removeEventListener("keyup", this.onKeyUp);
  }

  // -------------------------------------------------------------- snapshots

  applySnapshot(snap: GameSnapshot, vfx: VfxEvent[], numbers: FloatingNumber[]) {
    this.snapshot = snap;
    this.overlay.selfId = snap.selfId;
    this.entities.applySnapshot(snap);
    if (snap.visibleTileMask) this.fog.applyMask(snap.visibleTileMask);

    if (this.settings.state.showDamageNumbers) this.overlay.addNumbers(numbers);

    const focus = this.scene.focus;
    for (const e of vfx) {
      const d = Math.hypot(e.pos.x - focus.x, e.pos.y - focus.z);
      // Skip effects deep in the fog — they'd reveal information the player lacks.
      if (d > 6000) continue;
      const { shake } = this.vfx.play(e);
      if (shake > 0 && d < 3200) this.scene.shake(shake * (1 - d / 3200));
      this.playVfxSound(e, d);
    }

    for (const ev of snap.events) {
      if (this.lastEventIds.has(ev.id)) continue;
      this.lastEventIds.add(ev.id);
      this.hud.addKillFeedEvent(ev, this.selfTeam);
      if (ev.type === "kill") {
        audio.play("kill_alert");
        if (ev.killerId === snap.selfId && this.selfDef) audio.bark(this.selfDef.id, "kill");
      } else if (ev.type === "objective") {
        audio.play("objective_alert");
      } else if (ev.type === "structure") {
        audio.play("structure_death");
      }
    }
    if (this.lastEventIds.size > 400) this.lastEventIds.clear();

    const self = snap.self;
    if (self) {
      if (self.level > this.prevSelfLevel) {
        audio.play("level_up");
        this.prevSelfLevel = self.level;
      }
      if (self.gold > this.prevSelfGold + 12) audio.play("gold");
      this.prevSelfGold = self.gold;
      if (this.cameraLocked && self.alive) this.scene.focus.set(self.pos.x, 0, self.pos.y);
      else if (!self.alive && this.cameraLocked) this.scene.focus.set(self.pos.x, 0, self.pos.y);
    }

    this.updateMusicPhase(snap);
  }

  private playVfxSound(e: VfxEvent, distance: number) {
    const map: Record<string, string> = {
      melee_hit: "melee_hit",
      champion_death: "champion_death",
      structure_death: "structure_death",
      level_up: "level_up",
      respawn: "respawn",
      immolate: "explosion",
      event_horizon: "explosion",
      barrel_explode: "explosion",
      winter_impact: "explosion",
      dawnbreak: "heal",
      blessing: "heal",
      summoner_heal: "heal",
      shield_self: "shield",
      barrier: "shield",
      lightning_chain: "lightning",
      maelstrom: "lightning",
      recall_start: "recall",
      flash: "cast_generic",
      blink: "cast_generic",
      smite: "smite"
    };
    const sound = map[e.kind];
    if (sound) {
      audio.play(sound, { distance });
      return;
    }
    if (e.kind.startsWith("cast_")) {
      audio.play(e.kind.endsWith("_r") ? "cast_ult" : "cast_generic", { distance });
    }
  }

  private updateMusicPhase(snap: GameSnapshot) {
    let phase = "laning";
    const self = snap.self;
    if (self) {
      const nearbyEnemies = snap.champions.filter(
        (c) => c.team !== this.selfTeam && c.alive && dist(c.pos, self.pos) < 1800
      ).length;
      const nearbyAllies = snap.champions.filter(
        (c) => c.team === this.selfTeam && c.alive && dist(c.pos, self.pos) < 1800
      ).length;
      if (nearbyEnemies >= 2 && nearbyAllies >= 2) phase = "teamfight";
      else if (snap.timeSec > 900) phase = "midgame";
    }
    if (snap.matchPhase === "victory") phase = "victory";
    if (snap.matchPhase === "defeat") phase = "defeat";
    if (phase !== this.lastMusicPhase) {
      this.lastMusicPhase = phase;
      audio.setMusicPhase(phase as never);
    }
  }

  onChatMessage(name: string, text: string, team: Team) {
    this.hud.addChatMessage(name, text, team);
  }

  onPing(pos: Vec2, kind: string, team: Team) {
    this.overlay.addPing(pos.x, pos.y, kind, team);
    this.hud.minimap.addPing(pos.x, pos.y, kind);
    audio.play(kind === "danger" ? "ping_danger" : "ping");
  }

  onSurrenderUpdate(votes: number, needed: number) {
    this.hud.showSurrenderVote(votes, needed);
  }

  // ------------------------------------------------------------------ input

  private bindInput() {
    const canvas = this.overlay.canvas;
    void canvas;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("pointerdown", this.onTouchDown);
    window.addEventListener("pointermove", this.onTouchMove);
    window.addEventListener("pointerup", this.onTouchUp);
    window.addEventListener("pointercancel", this.onTouchUp);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("contextmenu", (e) => {
      if ((e.target as HTMLElement).closest(".shop, .modal, .chat-input")) return;
      e.preventDefault();
    });
    window.addEventListener("blur", () => this.keysDown.clear());
  }

  // ---- touch: tap or drag on the ground to walk, tap an enemy to attack it, tap an ability to use it.

  private touchId: number | null = null;
  private lastTouchAt = -1e9;
  private lastTouchMoveAt = 0;

  /** Browsers replay a tap as a mouse click; those copies are skipped. */
  private fromTouch() {
    return performance.now() - this.lastTouchAt < 900;
  }

  private aimAt(e: PointerEvent) {
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    const world = this.scene.screenToWorld(e.clientX, e.clientY);
    if (world) this.mouseWorld = world;
    this.updateHover();
  }

  private onTouchDown = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    this.lastTouchAt = performance.now();
    if ((e.target as HTMLElement).closest(".hud > *, .modal-backdrop")) return;
    if (this.settings.isOpen() || this.touchId !== null) return;
    this.aimAt(e);
    if (this.castMode) {
      this.executeCast(this.castMode.slot);
      return;
    }
    this.touchId = e.pointerId;
    const target = this.hoverEntityId ? this.findEnemyTarget(this.hoverEntityId) : null;
    if (target) this.net.send({ type: "attack_target", targetEntityId: target });
    else this.net.send({ type: "move_command", target: this.mouseWorld, attackMove: false });
    this.lastTouchMoveAt = performance.now();
  };

  private onTouchMove = (e: PointerEvent) => {
    if (e.pointerType !== "touch" || e.pointerId !== this.touchId) return;
    this.lastTouchAt = performance.now();
    if (Math.hypot(e.clientX - this.mouse.x, e.clientY - this.mouse.y) < 14) return;
    if (this.lastTouchAt - this.lastTouchMoveAt < 150) return;
    this.lastTouchMoveAt = this.lastTouchAt;
    this.aimAt(e);
    this.net.send({ type: "move_command", target: this.mouseWorld, attackMove: false });
  };

  private onTouchUp = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    this.lastTouchAt = performance.now();
    if (e.pointerId === this.touchId) this.touchId = null;
  };

  /** Nearest enemy within reach: champions first, then monsters and minions. */
  private nearestEnemy(range: number): { id: string; pos: Vec2 } | null {
    const snap = this.snapshot;
    const self = snap?.self;
    if (!snap || !self) return null;
    const near = (list: { id: string; pos: Vec2 }[]) => {
      let best: { id: string; pos: Vec2 } | null = null;
      let bestDist = range;
      for (const x of list) {
        const d = dist(x.pos, self.pos);
        if (d <= bestDist) {
          bestDist = d;
          best = { id: x.id, pos: { x: x.pos.x, y: x.pos.y } };
        }
      }
      return best;
    };
    return (
      near(snap.champions.filter((c) => c.team !== this.selfTeam && c.alive)) ??
      near([...snap.jungleMonsters, ...snap.minions.filter((m) => m.team !== this.selfTeam)])
    );
  }

  /** An ability tapped on screen aims itself at the nearest enemy; with nobody in reach, the next tap aims it. */
  private tapAbility(slot: AbilityKey) {
    if (this.castMode?.slot === slot) {
      this.castMode = null;
      this.overlay.indicator = null;
      return;
    }
    const ability = this.selfDef?.abilities[slot];
    const enemy = ability ? this.nearestEnemy(ability.range ?? 700) : null;
    if (enemy) {
      this.mouseWorld = enemy.pos;
      this.hoverEntityId = enemy.id;
    } else {
      this.hoverEntityId = null;
    }
    this.beginCast(slot, false);
    if (!this.castMode) return;
    if (enemy) this.executeCast(slot);
    else this.hud.showToast("Tap where to aim");
  }

  private tapSummoner(slot: 1 | 2) {
    this.hoverEntityId = this.nearestEnemy(700)?.id ?? null;
    this.castSummoner(slot);
  }

  private onMouseMove = (e: MouseEvent) => {
    if (this.fromTouch()) return;
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    const world = this.scene.screenToWorld(e.clientX, e.clientY);
    if (world) this.mouseWorld = world;
    if (this.pingWheelOpen) this.hud.updatePingWheelHover(e.clientX, e.clientY);
    this.updateHover();
  };

  private updateHover() {
    if (!this.snapshot) return;
    let best: string | null = null;
    let bestDist = 190;
    for (const c of this.snapshot.champions) {
      const d = dist(c.pos, this.mouseWorld);
      if (d < bestDist) {
        bestDist = d;
        best = c.id;
      }
    }
    for (const m of this.snapshot.minions) {
      const d = dist(m.pos, this.mouseWorld);
      if (d < 90 && d < bestDist) {
        bestDist = d;
        best = m.id;
      }
    }
    for (const m of this.snapshot.jungleMonsters) {
      const d = dist(m.pos, this.mouseWorld);
      if (d < (m.isEpic ? 320 : 130) && d < bestDist) {
        bestDist = d;
        best = m.id;
      }
    }
    for (const s of this.snapshot.structures) {
      if (!s.alive) continue;
      const d = dist(s.pos, this.mouseWorld);
      if (d < 220 && d < bestDist) {
        bestDist = d;
        best = s.id;
      }
    }
    this.hoverEntityId = best;
    this.overlay.hoveredEntityId = best;
  }

  private onMouseDown = (e: MouseEvent) => {
    if (this.fromTouch()) return;
    if ((e.target as HTMLElement).closest(".shop, .modal, .hud-bottom, .minimap-wrap, .chat-input, .hud-top")) return;
    if (this.settings.isOpen()) return;

    if (e.button === 2) {
      // Right click: move, or attack the hovered enemy.
      this.castMode = null;
      this.overlay.indicator = null;
      const target = this.hoverEntityId ? this.findEnemyTarget(this.hoverEntityId) : null;
      if (target) this.net.send({ type: "attack_target", targetEntityId: target });
      else this.net.send({ type: "move_command", target: this.mouseWorld, attackMove: false });
      return;
    }

    if (e.button === 0) {
      if (this.pingWheelOpen) return;
      if (this.castMode) {
        this.executeCast(this.castMode.slot);
        return;
      }
      if (this.keysDown.has(this.settings.state.keybinds.attackMove)) {
        this.net.send({ type: "move_command", target: this.mouseWorld, attackMove: true });
      }
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (this.pingWheelOpen && e.button === 0) {
      const kind = this.hud.updatePingWheelHover(e.clientX, e.clientY);
      if (kind) this.net.send({ type: "ping", kind: kind as never, pos: this.mouseWorld });
      this.hud.hidePingWheel();
      this.pingWheelOpen = false;
    }
  };

  private onWheel = (e: WheelEvent) => {
    if ((e.target as HTMLElement).closest(".shop, .modal, .chat-log, .champ-grid")) return;
    e.preventDefault();
    this.scene.zoom = Math.max(0.55, Math.min(1.9, this.scene.zoom + Math.sign(e.deltaY) * 0.1));
    this.settings.state.cameraZoom = this.scene.zoom;
    this.settings.save();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.hud.chatFocused) return;
    if (this.settings.isOpen()) {
      if (e.code === "Escape") this.settings.close();
      return;
    }
    const kb = this.settings.state.keybinds;
    this.keysDown.add(e.code);

    // Ability level-ups take Ctrl+key (LoL convention).
    if (e.ctrlKey) {
      const map: Record<string, AbilityKey> = { [kb.abilityQ]: "Q", [kb.abilityW]: "W", [kb.abilityE]: "E", [kb.abilityR]: "R" };
      const slot = map[e.code];
      if (slot) {
        e.preventDefault();
        this.net.send({ type: "level_up_ability", slot });
        return;
      }
    }

    switch (e.code) {
      case kb.abilityQ:
        this.beginCast("Q", e.shiftKey);
        return;
      case kb.abilityW:
        this.beginCast("W", e.shiftKey);
        return;
      case kb.abilityE:
        this.beginCast("E", e.shiftKey);
        return;
      case kb.abilityR:
        this.beginCast("R", e.shiftKey);
        return;
      case kb.summoner1:
        this.castSummoner(1);
        return;
      case kb.summoner2:
        this.castSummoner(2);
        return;
      case kb.recall:
        this.net.send({ type: "recall" });
        audio.play("recall");
        return;
      case kb.shop:
        this.hud.toggleShop();
        return;
      case kb.stop:
        if (e.shiftKey) {
          this.net.send({ type: "surrender_vote" });
          this.hud.showToast("Surrender vote cast");
        } else {
          this.net.send({ type: "stop_command" });
        }
        return;
      case kb.scoreboard:
        e.preventDefault();
        this.hud.toggleScoreboard(true);
        return;
      case kb.chat:
        e.preventDefault();
        this.hud.openChat();
        return;
      case kb.cameraLock:
        this.cameraLocked = !this.cameraLocked;
        this.settings.state.cameraLocked = this.cameraLocked;
        this.settings.save();
        this.hud.showToast(this.cameraLocked ? "Camera locked" : "Camera unlocked");
        return;
      case kb.ping:
        if (!this.pingWheelOpen) {
          this.pingWheelOpen = true;
          this.hud.showPingWheel(this.mouse.x, this.mouse.y);
        }
        return;
      case "Escape":
        if (this.castMode) {
          this.castMode = null;
          this.overlay.indicator = null;
        } else if (this.hud.shopOpen) {
          this.hud.toggleShop(false);
        } else {
          this.openSettings();
        }
        return;
      case "Space":
        // Hold to centre on the champion.
        if (this.snapshot?.self) this.scene.focus.set(this.snapshot.self.pos.x, 0, this.snapshot.self.pos.y);
        return;
      case kb.trinket:
        this.net.send({ type: "use_trinket" });
        return;
    }

    // Item hotkeys 1-6
    const itemKeys = [kb.item1, kb.item2, kb.item3, kb.item4, kb.item5, kb.item6];
    const idx = itemKeys.indexOf(e.code);
    if (idx >= 0 && this.snapshot?.self) {
      const itemId = this.snapshot.self.items[idx]?.itemId;
      if (itemId) this.net.useItem(itemId, this.mouseWorld);
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.code);
    const kb = this.settings.state.keybinds;
    if (e.code === kb.scoreboard) this.hud.toggleScoreboard(false);
    if (e.code === kb.ping && this.pingWheelOpen) {
      const kind = this.hud.updatePingWheelHover(this.mouse.x, this.mouse.y);
      if (kind) this.net.send({ type: "ping", kind: kind as never, pos: this.mouseWorld });
      this.hud.hidePingWheel();
      this.pingWheelOpen = false;
    }
  };

  private findEnemyTarget(entityId: string): string | null {
    const snap = this.snapshot;
    if (!snap) return null;
    const champ = snap.champions.find((c) => c.id === entityId);
    if (champ) return champ.team !== this.selfTeam ? champ.id : null;
    const minion = snap.minions.find((m) => m.id === entityId);
    if (minion) return minion.team !== this.selfTeam ? minion.id : null;
    const monster = snap.jungleMonsters.find((m) => m.id === entityId);
    if (monster) return monster.id;
    const structure = snap.structures.find((s) => s.id === entityId);
    if (structure) return structure.team !== this.selfTeam && structure.alive ? structure.id : null;
    return null;
  }

  /** Enters targeting mode, or fires immediately for self-cast abilities. */
  private beginCast(slot: AbilityKey, selfCast: boolean) {
    const def = this.selfDef;
    const self = this.snapshot?.self;
    if (!def || !self) return;
    if (self.abilityRanks[slot] <= 0) {
      audio.play("error");
      return;
    }
    if (self.cooldowns[slot] > 0.05) {
      audio.play("error");
      return;
    }
    const ability = def.abilities[slot];

    if (ability.castType === "self" || ability.castType === "toggle" || selfCast) {
      this.net.send({ type: "cast_ability", slot });
      this.castMode = null;
      this.overlay.indicator = null;
      audio.bark(def.id, "ability");
      return;
    }
    if (ability.castType === "targeted") {
      // Targeted abilities fire at the hovered unit immediately if one is under the cursor.
      const target = this.hoverEntityId;
      if (target) {
        this.net.send({ type: "cast_ability", slot, targetEntityId: target, targetPos: this.mouseWorld });
        audio.bark(def.id, "ability");
        this.castMode = null;
        this.overlay.indicator = null;
        return;
      }
    }
    this.castMode = {
      slot,
      castType: ability.castType,
      range: ability.range ?? 700,
      radius: ability.radius ?? 90
    };
  }

  private executeCast(slot: AbilityKey) {
    const def = this.selfDef;
    if (!def) return;
    const ability = def.abilities[slot];
    const payload: { type: "cast_ability"; slot: AbilityKey; targetPos?: Vec2; targetEntityId?: string } = {
      type: "cast_ability",
      slot,
      targetPos: this.mouseWorld
    };
    if (ability.castType === "targeted" && this.hoverEntityId) payload.targetEntityId = this.hoverEntityId;
    this.net.send(payload);
    audio.bark(def.id, "ability");
    this.castMode = null;
    this.overlay.indicator = null;
  }

  private castSummoner(slot: 1 | 2) {
    const self = this.snapshot?.self;
    if (!self) return;
    const spellId = self.summoners[slot - 1];
    const needsTarget = spellId === "ignite" || spellId === "exhaust" || spellId === "smite";
    this.net.send({
      type: "cast_summoner",
      slot,
      targetPos: this.mouseWorld,
      targetEntityId: needsTarget ? this.hoverEntityId ?? undefined : undefined
    });
  }

  private openSettings() {
    this.settings.open(this.container, {
      inGame: true,
      onSurrender: () => this.net.send({ type: "surrender_vote" }),
      onQuit: () => this.onQuit()
    });
  }

  // ------------------------------------------------------------------- loop

  private loop = () => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    this.updateCameraPan(dt);
    this.entities.update(dt);
    this.vfx.update(dt);
    this.fog.update(dt);
    this.overlay.update(dt);
    this.updateCastIndicator();

    this.scene.updateCamera(dt);
    this.scene.render();
    this.overlay.draw(this.snapshot);

    if (this.snapshot) {
      this.hud.update(
        this.snapshot,
        dt,
        { x: this.scene.focus.x, y: this.scene.focus.z },
        this.selfTeam,
        this.scene.zoom
      );
    }
  };

  private updateCastIndicator() {
    if (!this.castMode || !this.snapshot?.self) {
      this.overlay.indicator = null;
      return;
    }
    const self = this.snapshot.self;
    const color = "rgb(120, 200, 255)";
    if (this.castMode.castType === "skillshot_circle") {
      const d = dist(self.pos, this.mouseWorld);
      const clamped =
        d <= this.castMode.range
          ? this.mouseWorld
          : {
              x: self.pos.x + ((this.mouseWorld.x - self.pos.x) / d) * this.castMode.range,
              y: self.pos.y + ((this.mouseWorld.y - self.pos.y) / d) * this.castMode.range
            };
      this.overlay.indicator = {
        kind: "circle",
        x: self.pos.x,
        y: self.pos.y,
        tx: clamped.x,
        ty: clamped.y,
        radius: this.castMode.radius,
        range: this.castMode.range,
        color
      };
    } else if (this.castMode.castType === "skillshot_cone") {
      this.overlay.indicator = {
        kind: "cone",
        x: self.pos.x,
        y: self.pos.y,
        tx: this.mouseWorld.x,
        ty: this.mouseWorld.y,
        radius: this.castMode.radius,
        range: this.castMode.range,
        color
      };
    } else {
      this.overlay.indicator = {
        kind: "line",
        x: self.pos.x,
        y: self.pos.y,
        tx: this.mouseWorld.x,
        ty: this.mouseWorld.y,
        radius: this.castMode.radius,
        range: this.castMode.range,
        color
      };
    }
  }

  private updateCameraPan(dt: number) {
    const self = this.snapshot?.self;
    if (this.cameraLocked && self) {
      const target = new THREE.Vector3(self.pos.x, 0, self.pos.y);
      this.scene.focus.lerp(target, Math.min(1, dt * 12));
      return;
    }
    if (!this.settings.state.edgePan) return;
    const margin = 26;
    const speed = 2600 * this.scene.zoom * dt;
    let dx = 0;
    let dz = 0;
    if (this.mouse.x < margin) dx -= speed;
    if (this.mouse.x > window.innerWidth - margin) dx += speed;
    if (this.mouse.y < margin) dz -= speed;
    if (this.mouse.y > window.innerHeight - margin) dz += speed;
    if (dx !== 0 || dz !== 0) {
      this.scene.focus.x = Math.max(0, Math.min(MAP_SIZE, this.scene.focus.x + dx));
      this.scene.focus.z = Math.max(0, Math.min(MAP_SIZE, this.scene.focus.z + dz));
    }
  }
}
