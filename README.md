# Rift Clash

### ▶ Play it now: **https://rift-clash.vercel.app**

A browser-based, League of Legends–style MOBA. Server-authoritative simulation in Node,
3D rendering in Three.js, real-time multiplayer over Socket.IO, and a full bot roster so
you can play a complete 5v5 match solo.

Everything you see is generated at runtime — champion models, portraits, item icons, map
terrain, particle effects, and all audio are procedural. There are no binary art or sound
assets in this repository.

**The deployed site needs no backend.** The authoritative simulation has no Node
dependencies, so the exact same code that runs on the game server also runs inside your
browser tab (`client/src/local-host.ts`). Play vs Bots is therefore fully playable from a
static host; only human-vs-human multiplayer needs a running server.

---

## Quick start

```bash
cd moba
npm install
npm run dev
```

Then open **http://localhost:5174**.

That single command builds the shared package and starts both processes:

| Process | Port | Purpose |
| --- | --- | --- |
| Game server | 3001 | Authoritative simulation, bots, matchmaking, REST data endpoints |
| Vite dev server | 5174 | Client bundle with HMR, proxies `/api` and `/socket.io` to 3001 |

### Production build

```bash
npm run build   # compiles shared, server, and client
npm start       # serves the built client from the game server on :3001
```

Then open **http://localhost:3001**.

### Multiplayer

Human-vs-human needs a running game server, because WebSockets can't be hosted on a
static site. Run `npm start`, then have both players open the server URL and choose
**MULTIPLAYER**. They land in the same lobby and the remaining slots fill with bots.

To play across a network, run the production build on the host machine and connect to its
IP on port 3001. The deployed Vercel client can also be pointed at any reachable server:

```
https://rift-clash.vercel.app/?server=ws://<host-ip>:3001
```

Set a different server port with `RIFTCLASH_PORT=4000 npm start`.

### Deploying your own copy

`vercel.json` is already configured (`npm run build:web` → `client/dist`). Any static host
works — Vercel, Netlify, GitHub Pages, or an S3 bucket. There is no backend to provision
unless you want networked multiplayer.

---

## Controls

| Input | Action |
| --- | --- |
| Right click | Move / attack the unit under the cursor |
| `A` + left click | Attack-move |
| `S` | Stop |
| `Q` `W` `E` `R` | Cast abilities (click to confirm skillshots, `Esc` cancels) |
| `Shift` + ability | Self-cast |
| `Ctrl` + ability | Level up that ability |
| `D` `F` | Summoner spells |
| `1`–`6` | Use item actives |
| `7` | Use trinket (ward) |
| `B` | Recall |
| `P` | Open/close the shop (must be near your fountain to buy) |
| `Tab` (hold) | Scoreboard |
| `Enter` | Team chat |
| `G` (hold) | Ping wheel — release over an option to ping |
| `Y` | Toggle camera lock |
| `Space` | Centre camera on your champion |
| Mouse wheel | Zoom |
| `Shift`+`S` | Vote to surrender |
| `Esc` | Settings / pause menu |

All keybinds are rebindable in **Settings**.

---

## What's implemented

**Map** — A Summoner's Rift-inspired layout: three lanes, a diagonal river, four jungle
quadrants, two bases, dragon and Baron/Herald pits, brush, and terrain walls. The nav
grid, collision, pathing, and the rendered terrain are all generated from one shared map
definition, so the server and client can never disagree about geometry.

**Combat** — Server-authoritative at 30 ticks/sec with 20 Hz snapshots and client-side
interpolation. Attack windups, projectiles with swept collision, skillshots, dashes,
blinks, knockbacks, and the full crowd-control set (stun, root, silence, slow, knock-up,
suppress, taunt, fear, charm, disarm, ground). Damage uses physical/magic/true types with
armor and magic-resist mitigation, flat and percentage penetration, shields, lifesteal,
and spell vamp.

**Champions** — 16 champions, each with a passive and four abilities implemented
individually (not reskins of a shared template): hook supports, dash assassins with
mark-detonation passives, fury and energy resource systems, channelled beams, terrain-
creating walls, elemental soul-style stacking buffs, execute ultimates, and clone
ultimates. Each has distinct base stats, scaling, silhouette, and colour identity.

**Items** — 60+ items across basic/epic/legendary/mythic tiers with real build paths,
component discounts, unique passives, and active effects (stasis, cleanse, team shields,
area heals). Mythic items scale with the number of legendaries you own. Full shop UI with
categories, search by tag, recommended builds per champion and role, and selling.

**Jungle** — All six camp types per side plus scuttle crabs, on independent respawn
timers with aggro, leashing, and out-of-combat regeneration. Blue and red buffs, Rift
Herald, Baron Nashor, and elemental drakes that grant permanent stacking team buffs; the
fourth drake grants an elemental Soul. Smite is a real summoner spell with an execute
threshold that bots use to secure and steal objectives.

**Vision** — Per-team visibility with ray-cast line of sight blocked by terrain. Brush
conceals units unless the observer is inside the same brush. Stealth requires true vision
(control wards and turrets) to reveal. Wards and control wards have placement limits and
durations, and the fog of war is streamed to clients as a run-length-encoded mask.

**Bots** — Utility-driven AI that lanes, last-hits (estimating post-mitigation damage),
clears jungle camps on a route, ganks, rotates, contests objectives, defends structures
under siege, buys along a recommended build, levels abilities in a sensible order, kites
as a ranged champion, and retreats from lost fights and tower dives. Three difficulty
tiers vary reaction time, aim error, skillshot prediction, aggression, and last-hit
accuracy.

**Match flow** — Main menu → champion select with roles and unique picks → loading screen
→ match → victory/defeat → post-game scoreboard with KDA, CS, gold, damage dealt and
taken, vision score, final builds, and an MVP.

**Audio** — Everything is synthesized with the Web Audio API: ability and impact SFX, a
wind-and-wildlife ambient bed, and music that shifts between menu, laning, mid-game,
teamfight, victory, and defeat phases.

---

## Known limits

These are honest gaps, not oversights:

- **Champion "voice lines" are synthesized phrases, not voice acting.** Real VO cannot be
  generated procedurally, so each champion gets a deterministic pitched bark instead.
- **Models are procedural low-poly primitives.** There is no 3D art pipeline here, so
  champions are built from capsules, cones, and boxes with per-champion palettes and
  silhouettes rather than sculpted, rigged, and animated characters.
- **Animation is procedural** — walk cycles, attack windups, and death falls are driven by
  code, not authored animation clips.
- Multiplayer has no matchmaking service, accounts, or reconnection-to-match support. It
  is a shared lobby suitable for LAN or a small hosted instance.
- Bots are competent but not expert: they will not execute coordinated multi-champion
  engages or advanced wave management.

---

## Project structure

```
moba/
├── shared/          Types, constants, math, map definition, nav grid + A* pathfinding
│   └── src/
│       ├── map-def.ts    The Summoner's Rift-style layout (single source of truth)
│       ├── navgrid.ts    Grid rasterisation, A*, string-pulled path smoothing
│       └── net-protocol.ts
├── server/          Authoritative simulation
│   └── src/
│       ├── game/
│       │   ├── match.ts       Core effects API (damage, CC, buffs, projectiles, zones)
│       │   ├── simulate.ts    Per-tick movement, attacks, minion/monster/tower AI
│       │   ├── session.ts     Match orchestration and per-player snapshot building
│       │   ├── vision.ts      Fog of war, brush, stealth
│       │   ├── champions/     16 champion definitions + ability implementations
│       │   └── items/         Item data and passive/active implementations
│       ├── ai/bot.ts          Bot decision-making
│       └── tools/headless-sim.ts
└── client/          Three.js renderer and UI
    └── src/
        ├── render/     Scene, terrain, procedural models, VFX, fog, 2D overlay
        ├── ui/         HUD, shop, minimap, champ select, settings, post-game
        └── audio/      Web Audio synthesis
```

## Headless simulation

Run a full 10-bot match with no browser to sanity-check balance and performance:

```bash
cd moba/server
npx tsx src/tools/headless-sim.ts 45 medium
```

It prints a five-minute-interval progress log, the final scoreboard, objective control,
a bot decision breakdown, and how much faster than real time it ran (roughly 20x on a
modern desktop, which is the headroom that keeps a live match comfortably at 30 ticks/sec).

## Map validation

```bash
cd moba
node tools/validate-map.mjs
```

Verifies the nav grid is fully connected, that every structure and camp is reachable,
times representative A* queries, and prints an ASCII overview of the map.
