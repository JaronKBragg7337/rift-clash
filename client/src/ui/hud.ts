import {
  ChampionDefinition,
  ChampionSnapshot,
  GameSnapshot,
  ItemDefinition,
  KillFeedEvent,
  Role,
  ScoreboardEntry,
  Team
} from "@riftclash/shared";
import { audio } from "../audio/audio";
import { abilityIcon, championPortrait, itemIcon } from "./icons";
import { Minimap } from "./minimap";
import { Settings } from "./settings";

export type AbilityKey = "Q" | "W" | "E" | "R";

export interface HudCallbacks {
  onBuyItem: (itemId: string) => void;
  onSellItem: (slot: number) => void;
  onUseItem: (itemId: string) => void;
  onLevelUpAbility: (slot: AbilityKey) => void;
  onChat: (text: string, teamOnly: boolean) => void;
  onMinimapClick: (world: { x: number; y: number }, rightClick: boolean) => void;
  onSurrender: () => void;
  onOpenSettings: () => void;
  onAbility: (slot: AbilityKey) => void;
  onSummoner: (slot: 1 | 2) => void;
  onRecall: () => void;
}

/** A phone or tablet: fingers, no keyboard. */
const TOUCH = window.matchMedia("(hover: none) and (pointer: coarse)").matches;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class Hud {
  root: HTMLElement;
  minimap = new Minimap();

  private topBar!: HTMLElement;
  private scoreOrder!: HTMLElement;
  private scoreChaos!: HTMLElement;
  private timerEl!: HTMLElement;
  private objectivesEl!: HTMLElement;
  private killFeedEl!: HTMLElement;
  private hpFill!: HTMLElement;
  private hpLabel!: HTMLElement;
  private mpFill!: HTMLElement;
  private mpLabel!: HTMLElement;
  private xpFill!: HTMLElement;
  private portraitImg!: HTMLImageElement;
  private levelEl!: HTMLElement;
  private abilitySlots = new Map<string, HTMLElement>();
  private itemSlots: HTMLElement[] = [];
  private trinketSlot!: HTMLElement;
  private statsEl!: HTMLElement;
  private goldEl!: HTMLElement;
  private csEl!: HTMLElement;
  private kdaEl!: HTMLElement;
  private scoreboardEl!: HTMLElement;
  private chatLog!: HTMLElement;
  private chatInput!: HTMLInputElement;
  private shopEl!: HTMLElement;
  private shopItemsEl!: HTMLElement;
  private shopDetailEl!: HTMLElement;
  private shopGoldEl!: HTMLElement;
  private respawnEl!: HTMLElement;
  private toastEl: HTMLElement | null = null;
  private surrenderBanner!: HTMLElement;
  private pingWheel!: HTMLElement;

  private champions = new Map<string, ChampionDefinition>();
  private items = new Map<string, ItemDefinition>();
  private recommended: string[] = [];
  private selfDef: ChampionDefinition | null = null;
  private lastSnapshot: GameSnapshot | null = null;
  private shopCategory = "recommended";
  private selectedShopItem: ItemDefinition | null = null;
  private killFeedItems: { el: HTMLElement; expires: number }[] = [];

  private tappedItem: string | null = null;
  private shopAfford = -1;

  chatFocused = false;
  scoreboardVisible = false;
  shopOpen = false;

  constructor(
    container: HTMLElement,
    private cb: HudCallbacks,
    private settings: Settings
  ) {
    this.root = el("div", "hud");
    container.appendChild(this.root);
    this.build();
  }

  setData(champions: ChampionDefinition[], items: ItemDefinition[]) {
    for (const c of champions) this.champions.set(c.id, c);
    for (const i of items) this.items.set(i.id, i);
  }

  setSelfChampion(championId: string, role: Role, recommended: string[]) {
    this.selfDef = this.champions.get(championId) ?? null;
    this.recommended = recommended;
    if (this.selfDef) {
      this.portraitImg.src = championPortrait(this.selfDef, 128);
      this.buildAbilityIcons();
    }
    void role;
  }

  // ------------------------------------------------------------------ build

  private build() {
    // ---- top bar
    this.topBar = el("div", "hud-top");
    this.scoreOrder = el("span", "hud-score order", "0");
    this.scoreChaos = el("span", "hud-score chaos", "0");
    this.timerEl = el("span", "hud-timer", "0:00");
    this.objectivesEl = el("div", "hud-objectives");
    const settingsBtn = el("button", "", "⚙");
    settingsBtn.style.padding = "3px 9px";
    settingsBtn.onclick = () => this.cb.onOpenSettings();
    this.topBar.append(this.scoreOrder, this.timerEl, this.scoreChaos, this.objectivesEl, settingsBtn);
    this.root.appendChild(this.topBar);

    // ---- kill feed
    this.killFeedEl = el("div", "kill-feed");
    this.root.appendChild(this.killFeedEl);

    // ---- bottom panel
    const bottom = el("div", "hud-bottom");

    const portraitWrap = el("div", "player-portrait-wrap");
    this.portraitImg = el("img", "player-portrait") as HTMLImageElement;
    this.levelEl = el("div", "player-level", "1");
    portraitWrap.append(this.portraitImg, this.levelEl);

    const bars = el("div", "bars-column");
    const hpBar = el("div", "bar");
    this.hpFill = el("div", "fill hp");
    this.hpLabel = el("div", "label", "0 / 0");
    hpBar.append(this.hpFill, this.hpLabel);
    const mpBar = el("div", "bar");
    this.mpFill = el("div", "fill mp");
    this.mpLabel = el("div", "label", "0 / 0");
    mpBar.append(this.mpFill, this.mpLabel);
    const xpBar = el("div", "bar small");
    this.xpFill = el("div", "fill xp");
    xpBar.append(this.xpFill);
    bars.append(hpBar, mpBar, xpBar);

    const abilityRow = el("div", "abilities-row");
    for (const key of ["Q", "W", "E", "R"] as AbilityKey[]) {
      const slot = el("div", "ability-slot unlearned");
      slot.dataset.key = key;
      const glyph = el("div", "glyph", key);
      const keyLabel = el("div", "key", key);
      const rank = el("div", "rank", "");
      const cd = el("div", "cd");
      cd.style.display = "none";
      const lvl = el("div", "levelup", "+");
      lvl.style.display = "none";
      lvl.onclick = (e) => {
        e.stopPropagation();
        this.cb.onLevelUpAbility(key);
        audio.play("ui_click");
      };
      slot.append(glyph, keyLabel, rank, cd, lvl);
      slot.onclick = () => this.cb.onAbility(key);
      abilityRow.appendChild(slot);
      this.abilitySlots.set(key, slot);
    }
    for (const s of ["summoner1", "summoner2"]) {
      const slot = el("div", "ability-slot summoner");
      const glyph = el("div", "glyph", "");
      glyph.style.fontSize = "16px";
      const keyLabel = el("div", "key", s === "summoner1" ? "D" : "F");
      const cd = el("div", "cd");
      cd.style.display = "none";
      cd.style.fontSize = "13px";
      slot.append(glyph, keyLabel, cd);
      slot.onclick = () => this.cb.onSummoner(s === "summoner1" ? 1 : 2);
      abilityRow.appendChild(slot);
      this.abilitySlots.set(s, slot);
    }

    this.statsEl = el("div", "stats-column");

    const itemsGrid = el("div", "items-grid");
    for (let i = 0; i < 6; i++) {
      const slot = el("div", "item-slot");
      slot.dataset.slot = String(i);
      slot.onclick = () => {
        const snap = this.lastSnapshot?.self;
        const id = snap?.items[i]?.itemId;
        if (id) this.cb.onUseItem(id);
      };
      slot.oncontextmenu = (e) => {
        e.preventDefault();
        if (this.shopOpen) this.cb.onSellItem(i);
      };
      itemsGrid.appendChild(slot);
      this.itemSlots.push(slot);
    }
    this.trinketSlot = el("div", "trinket-slot", "👁");
    const itemsWrap = el("div");
    itemsWrap.style.display = "flex";
    itemsWrap.style.gap = "4px";
    itemsWrap.style.alignItems = "center";
    itemsWrap.append(itemsGrid, this.trinketSlot);

    bottom.append(portraitWrap, bars, abilityRow, this.statsEl, itemsWrap);
    this.root.appendChild(bottom);

    // ---- resources readout
    const res = el("div", "hud-resources");
    this.goldEl = el("div", "gold", "500 g");
    this.csEl = el("div", "", "CS 0");
    this.kdaEl = el("div", "", "0 / 0 / 0");
    res.append(this.goldEl, this.csEl, this.kdaEl);
    this.root.appendChild(res);

    // ---- buttons for a phone, where there is no keyboard
    const touchRow = el("div", "touch-row");
    const shopBtn = el("button", "", "Shop");
    shopBtn.onclick = () => this.toggleShop();
    const homeBtn = el("button", "", "Go home");
    homeBtn.onclick = () => this.cb.onRecall();
    const scoreBtn = el("button", "", "Scores");
    scoreBtn.onclick = () => this.toggleScoreboard(!this.scoreboardVisible);
    touchRow.append(shopBtn, homeBtn, scoreBtn);
    this.root.appendChild(touchRow);

    // ---- minimap
    const mmWrap = el("div", "minimap-wrap");
    mmWrap.appendChild(this.minimap.canvas);
    this.minimap.canvas.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const world = this.minimap.toWorld(e.clientX, e.clientY);
      this.cb.onMinimapClick(world, e.button === 2);
    });
    this.minimap.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    this.root.appendChild(mmWrap);

    // ---- respawn overlay
    this.respawnEl = el("div", "respawn-overlay");
    this.respawnEl.style.display = "none";
    this.root.appendChild(this.respawnEl);

    // ---- scoreboard
    this.scoreboardEl = el("div", "scoreboard");
    this.scoreboardEl.style.display = "none";
    if (TOUCH) this.scoreboardEl.onclick = () => this.toggleScoreboard(false);
    this.root.appendChild(this.scoreboardEl);

    // ---- chat
    const chatBox = el("div", "chat-box");
    this.chatLog = el("div", "chat-log");
    this.chatInput = el("input", "chat-input") as HTMLInputElement;
    this.chatInput.placeholder = "Team chat… (Enter to send, Esc to cancel)";
    this.chatInput.maxLength = 160;
    this.chatInput.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        const text = this.chatInput.value.trim();
        if (text) this.cb.onChat(text, true);
        this.closeChat();
      } else if (e.key === "Escape") {
        this.closeChat();
      }
    };
    chatBox.append(this.chatLog, this.chatInput);
    this.root.appendChild(chatBox);

    // ---- surrender banner
    this.surrenderBanner = el("div", "surrender-banner");
    this.surrenderBanner.style.display = "none";
    this.root.appendChild(this.surrenderBanner);

    // ---- ping wheel
    this.pingWheel = el("div", "ping-wheel");
    this.pingWheel.style.display = "none";
    this.root.appendChild(this.pingWheel);

    // ---- shop
    this.buildShop();

    // ---- hints
    const hints = el(
      "div",
      "hint-bar",
      TOUCH
        ? "Tap the ground to walk · tap an enemy to attack · tap an ability to use it"
        : "Right-click move · A+click attack-move · Q W E R abilities · D F summoners · B recall · P shop · Tab scoreboard · Enter chat · G ping · Y lock camera"
    );
    this.root.appendChild(hints);
  }

  private buildAbilityIcons() {
    if (!this.selfDef) return;
    for (const key of ["Q", "W", "E", "R"] as AbilityKey[]) {
      const slot = this.abilitySlots.get(key);
      if (!slot) continue;
      const def = this.selfDef.abilities[key];
      const glyph = slot.querySelector(".glyph") as HTMLElement;
      glyph.textContent = "";
      slot.style.backgroundImage = `url(${abilityIcon(def.id, def.castType, this.selfDef.visual.primaryColor, 64)})`;
      slot.style.backgroundSize = "cover";
      slot.title = `${def.name}\n${def.description}`;
    }
  }

  private buildShop() {
    this.shopEl = el("div", "shop");
    this.shopEl.style.display = "none";
    const header = el("div", "shop-header");
    const h = el("h3", "", "SHOP");
    this.shopGoldEl = el("div", "", "500 gold");
    this.shopGoldEl.style.color = "var(--gold-bright)";
    const close = el("button", "", TOUCH ? "Close" : "Close (P)");
    close.onclick = () => this.toggleShop(false);
    header.append(h, this.shopGoldEl, close);

    const body = el("div", "shop-body");
    const cats = el("div", "shop-cats");
    const categories: [string, string][] = [
      ["recommended", "Recommended"],
      ["all", "All Items"],
      ["AD", "Attack Damage"],
      ["AP", "Ability Power"],
      ["Tank", "Defense"],
      ["Attack Speed", "Attack Speed"],
      ["Crit", "Critical Strike"],
      ["Movement", "Boots"],
      ["Support", "Support"],
      ["consumable", "Consumables"]
    ];
    for (const [id, label] of categories) {
      const c = el("div", "shop-cat" + (id === this.shopCategory ? " active" : ""), label);
      c.onclick = () => {
        this.shopCategory = id;
        cats.querySelectorAll(".shop-cat").forEach((x) => x.classList.remove("active"));
        c.classList.add("active");
        this.renderShopItems();
        audio.play("ui_click");
      };
      cats.appendChild(c);
    }

    this.shopItemsEl = el("div", "shop-items");
    this.shopDetailEl = el("div", "shop-detail");
    this.shopDetailEl.innerHTML = "<p style='color:var(--text-dim)'>Select an item to see its details.</p>";
    body.append(cats, this.shopItemsEl, this.shopDetailEl);

    const footer = el("div", "shop-footer");
    footer.append(
      el("span", "", TOUCH ? "Tap an item to read it, tap again to buy" : "Left-click to buy · right-click an owned item to sell"),
      el("span", "", "You must be near your fountain to shop")
    );
    (footer.children[0] as HTMLElement).style.color = "var(--text-dim)";
    (footer.children[0] as HTMLElement).style.fontSize = "11px";
    (footer.children[1] as HTMLElement).style.color = "var(--text-dim)";
    (footer.children[1] as HTMLElement).style.fontSize = "11px";

    this.shopEl.append(header, body, footer);
    this.root.appendChild(this.shopEl);
  }

  private renderShopItems() {
    this.shopItemsEl.innerHTML = "";
    const gold = this.lastSnapshot?.self?.gold ?? 0;
    let list: ItemDefinition[] = [];
    const all = [...this.items.values()].filter((i) => i.tier !== "trinket");
    if (this.shopCategory === "recommended") {
      list = this.recommended.map((id) => this.items.get(id)).filter((x): x is ItemDefinition => !!x);
    } else if (this.shopCategory === "all") {
      list = all;
    } else if (this.shopCategory === "consumable") {
      list = all.filter((i) => i.tier === "consumable");
    } else if (this.shopCategory === "Movement") {
      list = all.filter((i) => i.tier === "boots");
    } else {
      list = all.filter((i) => i.tags.includes(this.shopCategory as never));
    }
    list.sort((a, b) => a.cost - b.cost);

    for (const item of list) {
      const cell = el("div", "shop-item" + (gold >= item.cost ? " affordable" : "") + (this.tappedItem === item.id ? " picked" : ""));
      cell.style.backgroundImage = `url(${itemIcon(item, 64)})`;
      cell.style.backgroundSize = "cover";
      const cost = el("div", "cost", String(item.cost));
      cell.appendChild(cost);
      cell.title = item.name;
      cell.onmouseenter = () => {
        this.selectedShopItem = item;
        this.renderShopDetail(item);
        audio.play("ui_hover");
      };
      cell.onclick = () => {
        if (TOUCH && this.tappedItem !== item.id) {
          this.tappedItem = item.id;
          this.selectedShopItem = item;
          this.renderShopDetail(item);
          this.shopItemsEl.querySelectorAll(".picked").forEach((x) => x.classList.remove("picked"));
          cell.classList.add("picked");
          return;
        }
        this.cb.onBuyItem(item.id);
      };
      this.shopItemsEl.appendChild(cell);
    }
  }

  private renderShopDetail(item: ItemDefinition) {
    const statLines: string[] = [];
    const s = item.stats;
    const push = (label: string, v: number | undefined, suffix = "") => {
      if (v === undefined || v === 0) return;
      const val = suffix === "%" ? Math.round(v * 100) : Math.round(v);
      statLines.push(`+${val}${suffix} ${label}`);
    };
    push("Attack Damage", s.attackDamage);
    push("Ability Power", s.abilityPower);
    push("Health", s.hp);
    push("Mana", s.mp);
    push("Armor", s.armor);
    push("Magic Resist", s.mr);
    push("Attack Speed", s.attackSpeed, "%");
    push("Critical Strike", s.critChance, "%");
    push("Life Steal", s.lifesteal, "%");
    push("Ability Haste", s.cdr, "%");
    push("Tenacity", s.tenacity, "%");
    push("Armor Pen", s.armorPen);
    push("Magic Pen", s.magicPen);
    push("Magic Pen", s.magicPenPercent, "%");
    if (s.moveSpeed) statLines.push(s.moveSpeed < 1 ? `+${Math.round(s.moveSpeed * 100)}% Move Speed` : `+${s.moveSpeed} Move Speed`);

    const components = item.buildsFrom
      .map((id) => this.items.get(id)?.name)
      .filter(Boolean)
      .join(", ");

    this.shopDetailEl.innerHTML = `
      <h4>${item.name}</h4>
      <div style="color:var(--gold-bright);margin-bottom:8px">${item.cost} gold · ${item.tier}</div>
      <div class="stat-line">${statLines.join("<br>") || "&nbsp;"}</div>
      ${item.passive ? `<div class="passive"><b>Passive — ${item.passive.name}:</b> ${item.passive.description}</div>` : ""}
      ${item.active ? `<div class="passive"><b>Active — ${item.active.name}</b> (${item.active.cooldown}s): ${item.active.description}</div>` : ""}
      ${components ? `<div class="passive"><b>Builds from:</b> ${components}</div>` : ""}
    `;
  }

  toggleShop(open?: boolean) {
    this.shopOpen = open ?? !this.shopOpen;
    this.shopEl.style.display = this.shopOpen ? "flex" : "none";
    if (this.shopOpen) {
      this.renderShopItems();
      audio.play("ui_click");
    }
  }

  toggleScoreboard(show: boolean) {
    this.scoreboardVisible = show;
    this.scoreboardEl.style.display = show ? "block" : "none";
    if (show && this.lastSnapshot) this.renderScoreboard(this.lastSnapshot.scoreboard, this.lastSnapshot.selfId);
  }

  openChat() {
    this.chatFocused = true;
    this.chatInput.classList.add("active");
    this.chatInput.focus();
  }

  closeChat() {
    this.chatFocused = false;
    this.chatInput.value = "";
    this.chatInput.classList.remove("active");
    this.chatInput.blur();
  }

  addChatMessage(name: string, text: string, team: Team, isSystem = false) {
    const msg = el("div", "chat-msg");
    if (isSystem) {
      msg.innerHTML = `<span style="color:var(--gold-bright)">${escapeHtml(text)}</span>`;
    } else {
      const color = team === "order" ? "#8fc8ff" : "#ffa8a8";
      msg.innerHTML = `<span class="who" style="color:${color}">${escapeHtml(name)}:</span> ${escapeHtml(text)}`;
    }
    this.chatLog.appendChild(msg);
    while (this.chatLog.children.length > 12) this.chatLog.removeChild(this.chatLog.firstChild!);
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  addKillFeedEvent(ev: KillFeedEvent, selfTeam: Team) {
    const item = el("div", "kill-feed-item");
    if (ev.type === "kill") {
      item.classList.add(ev.team === "order" ? "order" : "chaos");
      const assists = ev.assistIds && ev.assistIds.length > 0 ? ` (+${ev.assistIds.length})` : "";
      item.textContent = `${ev.killerName ?? "?"} ⚔ ${ev.victimName ?? "?"}${assists}`;
    } else if (ev.type === "objective") {
      item.classList.add("objective");
      item.textContent = ev.text ?? ev.objective ?? "";
    } else if (ev.type === "structure") {
      item.classList.add(ev.team === "order" ? "order" : "chaos");
      item.textContent = ev.text ?? "Structure destroyed";
    } else {
      item.textContent = ev.text ?? "";
    }
    this.killFeedEl.appendChild(item);
    this.killFeedItems.push({ el: item, expires: performance.now() + 7000 });
    while (this.killFeedItems.length > 6) {
      const old = this.killFeedItems.shift();
      old?.el.remove();
    }
    void selfTeam;
  }

  showToast(text: string, durationMs = 2600) {
    if (this.toastEl) this.toastEl.remove();
    this.toastEl = el("div", "toast", text);
    this.root.appendChild(this.toastEl);
    const target = this.toastEl;
    window.setTimeout(() => {
      if (target.parentElement) target.remove();
      if (this.toastEl === target) this.toastEl = null;
    }, durationMs);
  }

  showSurrenderVote(votes: number, needed: number) {
    this.surrenderBanner.style.display = "block";
    this.surrenderBanner.textContent = `Surrender vote: ${votes} / ${needed} — press Shift+S to vote yes`;
    window.setTimeout(() => (this.surrenderBanner.style.display = "none"), 6000);
  }

  // ------------------------------------------------------------ ping wheel

  showPingWheel(screenX: number, screenY: number) {
    this.pingWheel.innerHTML = "";
    this.pingWheel.style.display = "block";
    this.pingWheel.style.left = `${screenX}px`;
    this.pingWheel.style.top = `${screenY}px`;
    const options: [string, string][] = [
      ["danger", "⚠"],
      ["on_my_way", "➤"],
      ["missing", "?"],
      ["assist", "✚"],
      ["objective", "◆"],
      ["retreat", "⮈"]
    ];
    options.forEach(([kind, glyph], i) => {
      const a = (i / options.length) * Math.PI * 2 - Math.PI / 2;
      const opt = el("div", "ping-option", glyph);
      opt.dataset.kind = kind;
      opt.style.left = `${110 + Math.cos(a) * 78}px`;
      opt.style.top = `${110 + Math.sin(a) * 78}px`;
      opt.title = kind.replace(/_/g, " ");
      this.pingWheel.appendChild(opt);
    });
  }

  updatePingWheelHover(screenX: number, screenY: number): string | null {
    if (this.pingWheel.style.display === "none") return null;
    const rect = this.pingWheel.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = screenX - cx;
    const dy = screenY - cy;
    let best: string | null = null;
    if (Math.hypot(dx, dy) > 34) {
      let bestDist = Infinity;
      for (const child of Array.from(this.pingWheel.children) as HTMLElement[]) {
        const r = child.getBoundingClientRect();
        const d = Math.hypot(screenX - (r.left + r.width / 2), screenY - (r.top + r.height / 2));
        child.classList.remove("hot");
        if (d < bestDist) {
          bestDist = d;
          best = child.dataset.kind ?? null;
        }
      }
      for (const child of Array.from(this.pingWheel.children) as HTMLElement[]) {
        if (child.dataset.kind === best) child.classList.add("hot");
      }
    } else {
      for (const child of Array.from(this.pingWheel.children) as HTMLElement[]) child.classList.remove("hot");
    }
    return best;
  }

  hidePingWheel() {
    this.pingWheel.style.display = "none";
  }

  // ---------------------------------------------------------------- update

  update(snap: GameSnapshot, dt: number, camFocus: { x: number; y: number }, selfTeam: Team, zoom: number) {
    this.lastSnapshot = snap;
    const self = snap.self;

    // Timer & score
    const mins = Math.floor(snap.timeSec / 60);
    const secs = Math.floor(snap.timeSec % 60);
    this.timerEl.textContent = `${mins}:${String(secs).padStart(2, "0")}`;
    const orderKills = snap.scoreboard.filter((s) => s.team === "order").reduce((a, s) => a + s.kills, 0);
    const chaosKills = snap.scoreboard.filter((s) => s.team === "chaos").reduce((a, s) => a + s.kills, 0);
    this.scoreOrder.textContent = String(orderKills);
    this.scoreChaos.textContent = String(chaosKills);
    this.renderObjectives(snap);

    // Minimap
    this.minimap.updateFog(snap.visibleTileMask);
    this.minimap.draw(snap, selfTeam, camFocus, dt, 2400 * zoom);

    // Kill feed expiry
    const now = performance.now();
    for (let i = this.killFeedItems.length - 1; i >= 0; i--) {
      if (this.killFeedItems[i].expires < now) {
        this.killFeedItems[i].el.remove();
        this.killFeedItems.splice(i, 1);
      }
    }

    if (!self) return;

    // Bars
    this.hpFill.style.width = `${Math.max(0, (self.hp / self.maxHp) * 100)}%`;
    this.hpLabel.textContent = `${Math.round(self.hp)} / ${Math.round(self.maxHp)}`;
    if (self.maxMp > 0) {
      this.mpFill.style.width = `${Math.max(0, (self.mp / self.maxMp) * 100)}%`;
      this.mpLabel.textContent = `${Math.round(self.mp)} / ${Math.round(self.maxMp)}`;
      this.mpFill.parentElement!.style.display = "block";
    } else {
      this.mpFill.parentElement!.style.display = "none";
    }
    const xpProgress = self.xpToNext > 0 ? Math.min(1, self.xp / self.xpToNext) : 1;
    this.xpFill.style.width = `${xpProgress * 100}%`;
    this.levelEl.textContent = String(self.level);

    // Abilities
    for (const key of ["Q", "W", "E", "R"] as AbilityKey[]) {
      const slot = this.abilitySlots.get(key)!;
      const rank = self.abilityRanks[key];
      const cd = self.cooldowns[key];
      slot.classList.toggle("unlearned", rank <= 0);
      slot.classList.toggle("ready", rank > 0 && cd <= 0);
      const cdEl = slot.querySelector(".cd") as HTMLElement;
      if (cd > 0.05) {
        cdEl.style.display = "flex";
        cdEl.textContent = cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1);
      } else {
        cdEl.style.display = "none";
      }
      const rankEl = slot.querySelector(".rank") as HTMLElement;
      rankEl.textContent = rank > 0 ? "•".repeat(rank) : "";
      const lvlEl = slot.querySelector(".levelup") as HTMLElement;
      const maxRank = key === "R" ? 3 : 5;
      const canLevel = this.canLevelAbility(self, key, maxRank);
      lvlEl.style.display = canLevel ? "flex" : "none";
    }
    for (const [idx, key] of [["summoner1", 0], ["summoner2", 1]] as [string, number][]) {
      const slot = this.abilitySlots.get(idx)!;
      const cd = idx === "summoner1" ? self.cooldowns.summoner1 : self.cooldowns.summoner2;
      const glyph = slot.querySelector(".glyph") as HTMLElement;
      glyph.textContent = summonerGlyph(self.summoners[key]);
      slot.title = self.summoners[key];
      slot.classList.toggle("ready", cd <= 0);
      const cdEl = slot.querySelector(".cd") as HTMLElement;
      if (cd > 0.05) {
        cdEl.style.display = "flex";
        cdEl.textContent = String(Math.ceil(cd));
      } else {
        cdEl.style.display = "none";
      }
    }

    // Items
    for (let i = 0; i < 6; i++) {
      const slotEl = this.itemSlots[i];
      const itemId = self.items[i]?.itemId;
      if (itemId) {
        const def = this.items.get(itemId);
        slotEl.classList.add("filled");
        slotEl.style.backgroundImage = def ? `url(${itemIcon(def, 48)})` : "";
        slotEl.style.backgroundSize = "cover";
        slotEl.title = def ? `${def.name}${def.active ? " (click to use)" : ""}` : "";
      } else {
        slotEl.classList.remove("filled");
        slotEl.style.backgroundImage = "";
        slotEl.title = "";
      }
    }
    this.trinketSlot.title = self.trinket.itemId ?? "No trinket";

    // Stats
    this.statsEl.innerHTML = `
      <span>AD <b>${self.attackDamage}</b></span>
      <span>AP <b>${self.abilityPower}</b></span>
      <span>AR <b>${self.armor}</b></span>
      <span>MR <b>${self.mr}</b></span>
      <span>AS <b>${self.attackSpeed.toFixed(2)}</b></span>
      <span>MS <b>${self.moveSpeed}</b></span>`;

    this.goldEl.textContent = `${Math.round(self.gold)} g`;
    this.csEl.textContent = `CS ${self.cs}`;
    this.kdaEl.textContent = `${self.kills} / ${self.deaths} / ${self.assists}`;
    this.shopGoldEl.textContent = `${Math.round(self.gold)} gold`;

    // Respawn overlay
    if (!self.alive) {
      const remaining = self.respawnAtTick ? Math.max(0, (self.respawnAtTick - snap.tick) / 30) : 0;
      this.respawnEl.style.display = "block";
      this.respawnEl.innerHTML = `<div class="big">${remaining.toFixed(1)}</div><div class="small">RESPAWNING</div>`;
    } else {
      this.respawnEl.style.display = "none";
    }

    if (this.scoreboardVisible) this.renderScoreboard(snap.scoreboard, snap.selfId);
    // Redrawing the shelf every frame would swallow clicks, so only when something became (un)affordable.
    if (this.shopOpen) {
      const afford = [...this.items.values()].filter((i) => self.gold >= i.cost).length;
      if (afford !== this.shopAfford) {
        this.shopAfford = afford;
        this.renderShopItems();
      }
    }
  }

  private canLevelAbility(self: ChampionSnapshot, key: AbilityKey, maxRank: number): boolean {
    // Mirrors the server rule: R at 6/11/16, basics capped at ceil(level/2).
    const points = self.level - (self.abilityRanks.Q + self.abilityRanks.W + self.abilityRanks.E + self.abilityRanks.R);
    if (points <= 0) return false;
    const rank = self.abilityRanks[key];
    if (rank >= maxRank) return false;
    if (key === "R") return self.level >= [6, 11, 16][rank];
    return rank < Math.ceil(self.level / 2);
  }

  private renderObjectives(snap: GameSnapshot) {
    const o = snap.objectives;
    const chip = (label: string, color: string, value: string) =>
      `<div class="obj-chip"><span class="dot" style="background:${color}"></span>${label} ${value}</div>`;
    const fmt = (tick: number | null) => {
      if (tick === null) return "UP";
      const secs = Math.max(0, (tick - snap.tick) / 30);
      return `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;
    };
    const orderDrakes = (o.dragonSoulsOrder ?? []).length;
    const chaosDrakes = (o.dragonSoulsChaos ?? []).length;
    this.objectivesEl.innerHTML =
      chip("Dragon", "#ff8a4a", fmt(o.dragonAliveAt)) +
      chip("Baron", "#b070ff", fmt(o.baronAliveAt)) +
      `<div class="obj-chip" title="Drakes taken">🐉 <span style="color:var(--order)">${orderDrakes}</span>–<span style="color:var(--chaos)">${chaosDrakes}</span></div>`;
  }

  private renderScoreboard(entries: ScoreboardEntry[], selfId: string) {
    const rows = (team: Team) =>
      entries
        .filter((e) => e.team === team)
        .map((e) => {
          const def = this.champions.get(e.championId);
          const items = e.items
            .map((i) => {
              const it = i.itemId ? this.items.get(i.itemId) : null;
              return `<div class="sb-item" style="background-image:url(${it ? itemIcon(it, 24) : ""});background-size:cover" title="${it?.name ?? ""}"></div>`;
            })
            .join("");
          return `<tr class="${team} ${e.playerId === selfId ? "me" : ""}">
            <td><img src="${def ? championPortrait(def, 48) : ""}" style="width:26px;height:26px;border-radius:3px;vertical-align:middle;margin-right:6px">${escapeHtml(e.playerName)}</td>
            <td style="text-transform:capitalize;color:var(--text-dim)">${e.role}</td>
            <td>${e.level}</td>
            <td>${e.kills} / ${e.deaths} / ${e.assists}</td>
            <td>${e.cs}</td>
            <td>${(e.gold / 1000).toFixed(1)}k</td>
            <td>${(e.damageDealt / 1000).toFixed(1)}k</td>
            <td>${e.visionScore}</td>
            <td><div class="sb-items">${items}</div></td>
          </tr>`;
        })
        .join("");

    this.scoreboardEl.innerHTML = `
      <table>
        <thead><tr><th>Player</th><th>Role</th><th>Lvl</th><th>K/D/A</th><th>CS</th><th>Gold</th><th>Damage</th><th>Vis</th><th>Items</th></tr></thead>
        <tbody>
          <tr><td colspan="9" class="team-header" style="color:var(--order)">ORDER</td></tr>
          ${rows("order")}
          <tr><td colspan="9" class="team-header" style="color:var(--chaos)">CHAOS</td></tr>
          ${rows("chaos")}
        </tbody>
      </table>`;
  }

  destroy() {
    this.root.remove();
  }
}

function summonerGlyph(id: string): string {
  const glyphs: Record<string, string> = {
    flash: "⚡",
    ignite: "🔥",
    smite: "⚔",
    heal: "✚",
    barrier: "🛡",
    exhaust: "⏳",
    ghost: "👻",
    cleanse: "✦",
    teleport: "⊕"
  };
  return glyphs[id] ?? "?";
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
