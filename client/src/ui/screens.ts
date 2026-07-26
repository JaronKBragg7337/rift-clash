import { ChampionDefinition, LobbySlot, LobbyState, PostGameStats, ROLES, Role, Team } from "@riftclash/shared";
import { audio } from "../audio/audio";
import { championPortrait, itemIcon } from "./icons";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---------------------------------------------------------------- MAIN MENU

export interface MenuCallbacks {
  onPlayVsBots: (name: string, difficulty: "easy" | "medium" | "hard") => void;
  onPlayMultiplayer: (name: string) => void;
  onOpenSettings: () => void;
}

export class MainMenu {
  root: HTMLElement;
  private difficulty: "easy" | "medium" | "hard" = "medium";
  private notice: HTMLElement;

  showNotice(text: string) {
    this.notice.textContent = text;
    this.notice.style.display = "block";
    audio.play("error");
  }

  constructor(container: HTMLElement, cb: MenuCallbacks) {
    this.root = el("div", "screen menu-root");
    const title = el("div", "title", "RIFT CLASH");
    const subtitle = el("div", "subtitle", "A Summoner's Rift-style MOBA");

    const nameInput = el("input", "name-input") as HTMLInputElement;
    nameInput.placeholder = "Summoner name";
    nameInput.value = localStorage.getItem("riftclash.name") ?? `Summoner${Math.floor(Math.random() * 9000 + 1000)}`;
    nameInput.maxLength = 16;

    const diffLabel = el("div", "subtitle", "Bot difficulty");
    diffLabel.style.marginTop = "4px";
    const diffRow = el("div", "difficulty-row");
    for (const d of ["easy", "medium", "hard"] as const) {
      const b = el("button", d === this.difficulty ? "active" : "", d.toUpperCase());
      b.onclick = () => {
        this.difficulty = d;
        diffRow.querySelectorAll("button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        audio.play("ui_click");
      };
      diffRow.appendChild(b);
    }

    const buttons = el("div", "menu-buttons");
    const soloBtn = el("button", "primary", "PLAY VS BOTS");
    soloBtn.onclick = () => {
      audio.init();
      audio.play("ui_click");
      localStorage.setItem("riftclash.name", nameInput.value);
      cb.onPlayVsBots(nameInput.value || "Summoner", this.difficulty);
    };
    const mpBtn = el("button", "", "MULTIPLAYER (shared lobby)");
    mpBtn.onclick = () => {
      audio.init();
      audio.play("ui_click");
      localStorage.setItem("riftclash.name", nameInput.value);
      cb.onPlayMultiplayer(nameInput.value || "Summoner");
    };
    const settingsBtn = el("button", "", "SETTINGS");
    settingsBtn.onclick = () => {
      audio.init();
      cb.onOpenSettings();
    };
    buttons.append(soloBtn, mpBtn, settingsBtn);

    const hint = el(
      "div",
      "subtitle",
      "Play vs Bots runs entirely in your browser — no server needed. Multiplayer requires a running game server."
    );
    hint.style.maxWidth = "560px";
    hint.style.textAlign = "center";
    hint.style.letterSpacing = "0.05em";
    hint.style.lineHeight = "1.7";
    hint.style.marginTop = "10px";

    this.notice = el("div", "menu-notice");
    this.notice.style.display = "none";

    this.root.append(title, subtitle, nameInput, diffLabel, diffRow, buttons, hint, this.notice);
    container.appendChild(this.root);
  }

  show(v: boolean) {
    this.root.classList.toggle("hidden", !v);
  }

  destroy() {
    this.root.remove();
  }
}

// -------------------------------------------------------------- CHAMP SELECT

export interface ChampSelectCallbacks {
  onPickRole: (role: Role) => void;
  onPickChampion: (id: string) => void;
  onReady: (ready: boolean) => void;
  onLeave: () => void;
}

export class ChampSelectScreen {
  root: HTMLElement;
  private orderCol!: HTMLElement;
  private chaosCol!: HTMLElement;
  private grid!: HTMLElement;
  private detail!: HTMLElement;
  private roleRow!: HTMLElement;
  private readyBtn!: HTMLButtonElement;
  private statusEl!: HTMLElement;
  private champions: ChampionDefinition[] = [];
  private selectedId: string | null = null;
  private previewId: string | null = null;
  private myRole: Role | null = null;
  private selfId = "";

  constructor(
    container: HTMLElement,
    private cb: ChampSelectCallbacks
  ) {
    this.root = el("div", "screen cs-root hidden");

    const header = el("div", "cs-header");
    const h = el("h2", "", "CHAMPION SELECT");
    this.statusEl = el("div", "", "Pick your role and champion");
    this.statusEl.style.color = "var(--text-dim)";
    const leave = el("button", "", "Leave");
    leave.onclick = () => cb.onLeave();
    header.append(h, this.statusEl, leave);

    const body = el("div", "cs-body");
    this.orderCol = el("div", "team-column");
    this.chaosCol = el("div", "team-column");
    const center = el("div", "cs-center");

    this.roleRow = el("div", "role-picker");
    for (const role of ROLES) {
      const b = el("button", "role-btn", role);
      b.onclick = () => {
        this.myRole = role;
        this.updateRoleButtons();
        cb.onPickRole(role);
        audio.play("ui_click");
      };
      b.dataset.role = role;
      this.roleRow.appendChild(b);
    }

    this.grid = el("div", "champ-grid");
    this.detail = el("div", "champ-detail");
    center.append(this.roleRow, this.grid, this.detail);
    body.append(this.orderCol, center, this.chaosCol);

    const footer = el("div", "cs-footer");
    this.readyBtn = el("button", "primary", "LOCK IN") as HTMLButtonElement;
    this.readyBtn.disabled = true;
    this.readyBtn.onclick = () => {
      audio.play("ui_click");
      cb.onReady(true);
      this.readyBtn.disabled = true;
      this.readyBtn.textContent = "WAITING…";
    };
    footer.appendChild(this.readyBtn);

    this.root.append(header, body, footer);
    container.appendChild(this.root);
  }

  setChampions(list: ChampionDefinition[]) {
    this.champions = list;
    this.renderGrid([]);
    if (list.length > 0) this.showDetail(list[0]);
  }

  setSelfId(id: string) {
    this.selfId = id;
  }

  show(v: boolean) {
    this.root.classList.toggle("hidden", !v);
    if (v) {
      this.readyBtn.disabled = this.selectedId === null;
      this.readyBtn.textContent = "LOCK IN";
    }
  }

  private updateRoleButtons() {
    this.roleRow.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("active", (b as HTMLElement).dataset.role === this.myRole);
    });
  }

  private renderGrid(takenIds: string[]) {
    this.grid.innerHTML = "";
    // Show role-appropriate champions first, but allow any pick.
    const sorted = [...this.champions].sort((a, b) => {
      const aFit = this.myRole && a.roles.includes(this.myRole) ? 0 : 1;
      const bFit = this.myRole && b.roles.includes(this.myRole) ? 0 : 1;
      if (aFit !== bFit) return aFit - bFit;
      return a.name.localeCompare(b.name);
    });
    for (const def of sorted) {
      const taken = takenIds.includes(def.id) && def.id !== this.selectedId;
      const card = el("div", `champ-card${this.selectedId === def.id ? " selected" : ""}${taken ? " taken" : ""}`);
      card.style.backgroundImage = `url(${championPortrait(def, 128)})`;
      card.style.backgroundSize = "cover";
      const name = el("div", "champ-card-name", def.name);
      card.appendChild(name);
      card.onmouseenter = () => {
        this.previewId = def.id;
        this.showDetail(def);
        audio.play("ui_hover");
      };
      card.onclick = () => {
        if (taken) {
          audio.play("error");
          return;
        }
        this.selectedId = def.id;
        this.cb.onPickChampion(def.id);
        this.readyBtn.disabled = false;
        audio.bark(def.id, "select");
        this.renderGrid(takenIds);
        this.showDetail(def);
      };
      this.grid.appendChild(card);
    }
    void this.previewId;
  }

  private showDetail(def: ChampionDefinition) {
    const abilities = [
      ["P", def.abilities.passive],
      ["Q", def.abilities.Q],
      ["W", def.abilities.W],
      ["E", def.abilities.E],
      ["R", def.abilities.R]
    ] as const;
    this.detail.innerHTML = `
      <img class="champ-detail-portrait" src="${championPortrait(def, 128)}">
      <div class="champ-detail-info">
        <h3>${def.name}</h3>
        <div class="champ-title">${def.title}</div>
        <div style="font-size:12px;color:var(--text-dim)">
          ${def.roles.join(" · ")} · ${def.rangeType} · ${def.resource} · difficulty ${"★".repeat(def.difficulty)}
        </div>
        <div class="ability-row">
          ${abilities
            .map(
              ([key, a]) =>
                `<div class="ability-chip"><b><span class="key">${key}</span>${a.name}</b>${a.description}</div>`
            )
            .join("")}
        </div>
      </div>`;
  }

  update(lobby: LobbyState) {
    const takenByMyTeam: string[] = [];
    const me = lobby.slots.find((s) => s.playerId === this.selfId);
    for (const s of lobby.slots) {
      if (me && s.team === me.team && s.championId && s.playerId !== this.selfId) takenByMyTeam.push(s.championId);
    }
    if (me?.role && this.myRole !== me.role) {
      this.myRole = me.role;
      this.updateRoleButtons();
    }
    this.renderGrid(takenByMyTeam);
    this.renderTeam(this.orderCol, "ORDER (blue)", lobby.slots.filter((s) => s.team === "order"), "order");
    this.renderTeam(this.chaosCol, "CHAOS (red)", lobby.slots.filter((s) => s.team === "chaos"), "chaos");

    const humans = lobby.slots.filter((s) => !s.isBot);
    const ready = humans.filter((s) => s.ready).length;
    this.statusEl.textContent =
      lobby.countdown !== null ? `Starting in ${lobby.countdown}…` : `${ready} / ${humans.length} players locked in`;
  }

  private renderTeam(col: HTMLElement, label: string, slots: LobbySlot[], team: Team) {
    col.innerHTML = "";
    col.appendChild(el("h3", "", label));
    const order: Role[] = [...ROLES];
    const sorted = [...slots].sort((a, b) => order.indexOf(a.role ?? "mid") - order.indexOf(b.role ?? "mid"));
    for (const s of sorted) {
      const row = el("div", `cs-slot ${team}${s.playerId === this.selfId ? " me" : ""}`);
      const def = s.championId ? this.champions.find((c) => c.id === s.championId) : null;
      const img = el("img", "cs-portrait") as HTMLImageElement;
      img.src = def ? championPortrait(def, 64) : transparentPixel();
      const info = el("div", "cs-slot-info");
      info.append(
        el("div", "cs-slot-name", s.playerName + (s.isBot ? " (bot)" : "")),
        el("div", "cs-slot-sub", `${s.role ?? "—"} · ${def?.name ?? (s.ready ? "picking…" : "—")}`)
      );
      const status = el("div", "", s.ready ? "✓" : "…");
      status.style.color = s.ready ? "var(--hp)" : "var(--text-dim)";
      row.append(img, info, status);
      col.appendChild(row);
    }
  }
}

function transparentPixel(): string {
  return "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
}

// ------------------------------------------------------------------ LOADING

export class LoadingScreen {
  root: HTMLElement;
  private bar!: HTMLElement;
  private teams!: HTMLElement;

  constructor(container: HTMLElement) {
    this.root = el("div", "screen loading-root hidden");
    const title = el("div", "title", "LOADING");
    title.style.fontSize = "44px";
    this.teams = el("div", "loading-teams");
    const barWrap = el("div", "loading-bar");
    this.bar = el("div");
    this.bar.style.width = "0%";
    barWrap.appendChild(this.bar);
    const tip = el("div", "subtitle", "Tip: last-hit minions for gold — only the killing blow pays");
    this.root.append(title, this.teams, barWrap, tip);
    container.appendChild(this.root);
  }

  show(v: boolean) {
    this.root.classList.toggle("hidden", !v);
  }

  setProgress(p: number) {
    this.bar.style.width = `${Math.round(p * 100)}%`;
  }

  setLobby(lobby: LobbyState, champions: ChampionDefinition[]) {
    this.teams.innerHTML = "";
    for (const team of ["order", "chaos"] as Team[]) {
      const col = el("div", "loading-team");
      col.appendChild(el("h3", "", team === "order" ? "ORDER" : "CHAOS"));
      (col.children[0] as HTMLElement).style.color = team === "order" ? "var(--order)" : "var(--chaos)";
      for (const s of lobby.slots.filter((x) => x.team === team)) {
        const def = champions.find((c) => c.id === s.championId);
        const row = el("div", "loading-player");
        const img = el("img", "cs-portrait") as HTMLImageElement;
        img.src = def ? championPortrait(def, 64) : transparentPixel();
        const info = el("div", "cs-slot-info");
        info.append(el("div", "cs-slot-name", s.playerName), el("div", "cs-slot-sub", `${s.role ?? ""} · ${def?.name ?? ""}`));
        row.append(img, info);
        col.appendChild(row);
      }
      this.teams.appendChild(col);
    }
  }
}

// ---------------------------------------------------------------- POST GAME

export class PostGameScreen {
  root: HTMLElement;

  constructor(
    container: HTMLElement,
    private onReturn: () => void
  ) {
    this.root = el("div", "screen postgame hidden");
    container.appendChild(this.root);
  }

  show(v: boolean) {
    this.root.classList.toggle("hidden", !v);
  }

  render(stats: PostGameStats, myTeam: Team, champions: ChampionDefinition[], items: Map<string, { id: string; name: string; tier: string; tags: string[]; cost: number }>) {
    const won = stats.winningTeam === myTeam;
    this.root.innerHTML = "";
    const result = el("div", `pg-result ${won ? "victory" : "defeat"}`, won ? "VICTORY" : "DEFEAT");
    const mins = Math.floor(stats.durationSec / 60);
    const secs = stats.durationSec % 60;
    const sub = el("div", "pg-sub", `Match duration ${mins}:${String(secs).padStart(2, "0")}`);

    const table = el("div", "pg-table");
    const rows = (team: Team) =>
      stats.scoreboard
        .filter((e) => e.team === team)
        .sort((a, b) => b.kills + b.assists - (a.kills + a.assists))
        .map((e) => {
          const def = champions.find((c) => c.id === e.championId);
          const isMvp = e.playerId === stats.mvpPlayerId;
          const kda = e.deaths === 0 ? "Perfect" : ((e.kills + e.assists) / e.deaths).toFixed(2);
          const itemCells = e.items
            .map((i) => {
              const it = i.itemId ? items.get(i.itemId) : null;
              return `<div class="sb-item" title="${it?.name ?? ""}" style="background-image:url(${
                it ? itemIcon(it as never, 24) : ""
              });background-size:cover"></div>`;
            })
            .join("");
          return `<tr class="${team}">
            <td><img src="${def ? championPortrait(def, 48) : ""}" style="width:28px;height:28px;border-radius:3px;vertical-align:middle;margin-right:7px">
              <span class="${isMvp ? "pg-mvp" : ""}">${e.playerName}${isMvp ? " ★ MVP" : ""}</span></td>
            <td style="text-transform:capitalize;color:var(--text-dim)">${e.role}</td>
            <td>${e.level}</td>
            <td>${e.kills} / ${e.deaths} / ${e.assists}</td>
            <td>${kda}</td>
            <td>${e.cs}</td>
            <td>${(e.gold / 1000).toFixed(1)}k</td>
            <td>${(e.damageDealt / 1000).toFixed(1)}k</td>
            <td>${(e.damageTaken / 1000).toFixed(1)}k</td>
            <td>${e.visionScore}</td>
            <td><div class="sb-items">${itemCells}</div></td>
          </tr>`;
        })
        .join("");

    table.innerHTML = `
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr>
          <th>Player</th><th>Role</th><th>Lvl</th><th>K/D/A</th><th>KDA</th><th>CS</th>
          <th>Gold</th><th>Dmg dealt</th><th>Dmg taken</th><th>Vision</th><th>Build</th>
        </tr></thead>
        <tbody>
          <tr><td colspan="11" class="team-header" style="color:var(--order)">ORDER ${
            stats.winningTeam === "order" ? "— WINNER" : ""
          }</td></tr>
          ${rows("order")}
          <tr><td colspan="11" class="team-header" style="color:var(--chaos)">CHAOS ${
            stats.winningTeam === "chaos" ? "— WINNER" : ""
          }</td></tr>
          ${rows("chaos")}
        </tbody>
      </table>`;
    // Reuse the scoreboard's table styling.
    table.classList.add("scoreboard");
    table.style.position = "static";
    table.style.transform = "none";

    const btn = el("button", "primary", "RETURN TO MENU");
    btn.style.padding = "13px 34px";
    btn.onclick = () => {
      audio.play("ui_click");
      this.onReturn();
    };

    this.root.append(result, sub, table, btn);
  }
}
