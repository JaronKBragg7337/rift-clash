import { LobbySlot, LobbyState, ROLES, Role, Team } from "@riftclash/shared";
import { CHAMPIONS } from "../game/champions";
import { PlayerSlotConfig } from "../game/session";
import { Difficulty } from "../ai/bot";

const BOT_NAMES = [
  "Vantage", "Kestrel", "Nyx", "Orion", "Sable", "Talon", "Wren", "Zephyr",
  "Cinder", "Dusk", "Ember", "Fable", "Ghost", "Hollow", "Iris", "Jinx",
  "Lark", "Moth", "Nova", "Onyx"
];

export function championsForRole(role: Role): string[] {
  return CHAMPIONS.filter((c) => c.roles.includes(role)).map((c) => c.id);
}

export function pickBotChampion(role: Role, taken: Set<string>): string {
  const pool = championsForRole(role).filter((id) => !taken.has(id));
  const fallback = CHAMPIONS.map((c) => c.id).filter((id) => !taken.has(id));
  const list = pool.length > 0 ? pool : fallback;
  return list[Math.floor(Math.random() * list.length)] ?? CHAMPIONS[0].id;
}

export class Lobby {
  id: string;
  phase: LobbyState["phase"] = "champ_select";
  slots: LobbySlot[] = [];
  countdown: number | null = null;
  botDifficulty: Difficulty = "medium";
  createdAt = Date.now();

  constructor(id: string) {
    this.id = id;
  }

  state(): LobbyState {
    return {
      lobbyId: this.id,
      phase: this.phase,
      slots: this.slots.map((s) => ({ ...s })),
      countdown: this.countdown
    };
  }

  addHuman(playerId: string, playerName: string): LobbySlot {
    const existing = this.slots.find((s) => s.playerId === playerId);
    if (existing) return existing;
    const team: Team = this.slots.filter((s) => s.team === "order").length <= this.slots.filter((s) => s.team === "chaos").length ? "order" : "chaos";
    const slot: LobbySlot = {
      playerId,
      playerName,
      team,
      role: null,
      championId: null,
      isBot: false,
      ready: false
    };
    this.slots.push(slot);
    return slot;
  }

  removePlayer(playerId: string) {
    this.slots = this.slots.filter((s) => s.playerId !== playerId);
  }

  /** Fill both teams to 5 with bots, assigning open roles. */
  fillWithBots(difficulty: Difficulty) {
    this.botDifficulty = difficulty;
    this.slots = this.slots.filter((s) => !s.isBot);
    let botIndex = 0;
    for (const team of ["order", "chaos"] as Team[]) {
      const teamSlots = this.slots.filter((s) => s.team === team);
      const takenRoles = new Set(teamSlots.map((s) => s.role).filter(Boolean) as Role[]);
      const openRoles = ROLES.filter((r) => !takenRoles.has(r));
      const needed = 5 - teamSlots.length;
      for (let i = 0; i < needed; i++) {
        const role = openRoles[i] ?? ROLES[i % ROLES.length];
        this.slots.push({
          playerId: `bot_${this.id}_${botIndex}`,
          playerName: BOT_NAMES[botIndex % BOT_NAMES.length],
          team,
          role,
          championId: null,
          isBot: true,
          botDifficulty: difficulty,
          ready: true
        });
        botIndex++;
      }
    }
  }

  setRole(playerId: string, role: Role) {
    const slot = this.slots.find((s) => s.playerId === playerId);
    if (!slot) return;
    // Roles are unique per team.
    const conflict = this.slots.find((s) => s.team === slot.team && s.role === role && s.playerId !== playerId);
    if (conflict) {
      conflict.role = slot.role;
    }
    slot.role = role;
    if (slot.championId && !championsForRole(role).includes(slot.championId)) {
      // Keep the pick; off-role picks are allowed.
    }
  }

  setChampion(playerId: string, championId: string): boolean {
    const slot = this.slots.find((s) => s.playerId === playerId);
    if (!slot) return false;
    const taken = this.slots.some((s) => s.championId === championId && s.playerId !== playerId && s.team === slot.team);
    if (taken) return false;
    slot.championId = championId;
    return true;
  }

  setReady(playerId: string, ready: boolean) {
    const slot = this.slots.find((s) => s.playerId === playerId);
    if (slot) slot.ready = ready;
  }

  allHumansReady(): boolean {
    const humans = this.slots.filter((s) => !s.isBot);
    return humans.length > 0 && humans.every((s) => s.ready && s.championId !== null);
  }

  /** Resolve every empty pick and produce the session configuration. */
  finalize(): PlayerSlotConfig[] {
    const taken = new Set<string>();
    for (const s of this.slots) if (s.championId) taken.add(s.championId);

    const out: PlayerSlotConfig[] = [];
    for (const s of this.slots) {
      const role: Role = s.role ?? "mid";
      let championId = s.championId;
      if (!championId) {
        championId = pickBotChampion(role, taken);
        taken.add(championId);
        s.championId = championId;
      }
      out.push({
        playerId: s.playerId,
        playerName: s.playerName,
        team: s.team,
        role,
        championId,
        isBot: s.isBot,
        botDifficulty: s.botDifficulty ?? this.botDifficulty
      });
    }
    return out;
  }
}
