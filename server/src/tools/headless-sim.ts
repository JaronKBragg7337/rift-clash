/**
 * Runs a full 10-bot match with no client attached and prints a summary.
 * Usage: npx tsx src/tools/headless-sim.ts [maxMinutes]
 */
import { ROLES, Role, TICK_RATE, Team } from "@riftclash/shared";
import { CHAMPIONS } from "../game/champions";
import { GameSession, PlayerSlotConfig } from "../game/session";
import { ticksToSec } from "../game/match";

const maxMinutes = Number(process.argv[2] ?? 40);
const difficulty = (process.argv[3] ?? "medium") as "easy" | "medium" | "hard";

function buildSlots(): PlayerSlotConfig[] {
  const slots: PlayerSlotConfig[] = [];
  const taken = new Set<string>();
  let i = 0;
  for (const team of ["order", "chaos"] as Team[]) {
    for (const role of ROLES as readonly Role[]) {
      const pool = CHAMPIONS.filter((c) => c.roles.includes(role) && !taken.has(c.id));
      const pick = (pool.length > 0 ? pool : CHAMPIONS.filter((c) => !taken.has(c.id)))[0];
      taken.add(pick.id);
      slots.push({
        playerId: `bot${i}`,
        playerName: `${team[0].toUpperCase()}-${role}`,
        team,
        role,
        championId: pick.id,
        isBot: true,
        botDifficulty: difficulty
      });
      i++;
    }
  }
  return slots;
}

const session = new GameSession("headless", buildSlots(), difficulty);
const maxTicks = maxMinutes * 60 * TICK_RATE;

const t0 = Date.now();
let ticks = 0;
const structureLog: string[] = [];
let lastLoggedMinute = -1;

while (!session.match.finished && ticks < maxTicks) {
  session.step();
  ticks++;

  const minute = Math.floor(ticksToSec(session.match.tick) / 60);
  if (minute !== lastLoggedMinute && minute % 5 === 0) {
    lastLoggedMinute = minute;
    const m = session.match;
    const towers = { order: 0, chaos: 0 };
    for (const s of m.structures) if (s.alive && s.structureType.includes("tower")) towers[s.team]++;
    const avgLevel = (team: Team) => {
      const cs = m.champions.filter((c) => c.team === team);
      return (cs.reduce((a, c) => a + c.level, 0) / cs.length).toFixed(1);
    };
    console.log(
      `[${String(minute).padStart(2, "0")}:00] kills ${m.teamKills.order}-${m.teamKills.chaos} | ` +
        `towers ${towers.order}-${towers.chaos} | lvl ${avgLevel("order")}-${avgLevel("chaos")} | ` +
        `gold ${Math.round(m.teamGold.order)}-${Math.round(m.teamGold.chaos)} | ` +
        `minions ${m.minions.length} monsters ${m.monsters.filter((x) => x.alive).length} proj ${m.projectiles.length}`
    );
  }

  // Drain accumulated snapshot buffers so memory doesn't grow unbounded.
  if (ticks % 60 === 0) {
    session.match.pendingVfx.length = 0;
    session.match.pendingNumbers.length = 0;
    session.match.pendingEvents.length = 0;
  }
}

const elapsed = (Date.now() - t0) / 1000;
const simSeconds = ticksToSec(session.match.tick);

console.log("\n=== RESULT ===");
console.log(`Winner: ${session.match.winner ?? "none (time limit)"}`);
console.log(`Game length: ${Math.floor(simSeconds / 60)}m ${Math.round(simSeconds % 60)}s (${ticks} ticks)`);
console.log(`Wall time: ${elapsed.toFixed(1)}s -> ${(ticks / elapsed).toFixed(0)} ticks/sec (realtime needs ${TICK_RATE})`);
console.log(`Speed factor: ${(ticks / elapsed / TICK_RATE).toFixed(1)}x realtime`);

console.log("\nScoreboard:");
const sb = session.buildScoreboard();
sb.sort((a, b) => (a.team === b.team ? b.kills - a.kills : a.team < b.team ? -1 : 1));
console.log(
  "team     role      champion         lvl  K/D/A      CS   gold   dmg     vision"
);
for (const s of sb) {
  console.log(
    `${s.team.padEnd(8)} ${s.role.padEnd(9)} ${s.championId.padEnd(16)} ${String(s.level).padStart(2)}   ` +
      `${s.kills}/${s.deaths}/${s.assists}`.padEnd(10) +
      ` ${String(s.cs).padStart(4)} ${String(s.gold).padStart(6)} ${String(s.damageDealt).padStart(7)} ${String(s.visionScore).padStart(5)}`
  );
}

console.log("\nBot decision breakdown (% of decisions):");
for (const bot of session.bots) {
  const total = Object.values(bot.stateCounts).reduce((a, b) => a + b, 0) || 1;
  const parts = Object.entries(bot.stateCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k, v]) => `${k} ${((v / total) * 100).toFixed(0)}%`)
    .join("  ");
  console.log(`  ${bot.champ.team.padEnd(6)} ${bot.champ.role.padEnd(8)} ${parts}`);
}

const m = session.match;
console.log("\nObjectives:");
console.log(`  Dragons: order ${session.jungle.dragonsKilled.order.join(",") || "-"} | chaos ${session.jungle.dragonsKilled.chaos.join(",") || "-"}`);
console.log(`  Soul: ${session.jungle.soulTeam ?? "none"} ${session.jungle.soulType ?? ""}`);
console.log(`  Herald taken: ${session.jungle.heraldTaken}`);
const towerCount = (team: Team) => m.structures.filter((s) => s.team === team && s.structureType.includes("tower") && !s.alive).length;
console.log(`  Towers destroyed: order lost ${towerCount("order")}, chaos lost ${towerCount("chaos")}`);
console.log(`  Total events: ${m.events.length}`);
void structureLog;
