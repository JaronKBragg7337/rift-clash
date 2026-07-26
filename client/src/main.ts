import "./styles.css";
import { ChampionDefinition, ItemDefinition, LobbyState, PostGameStats, Role, ServerMessage, Team } from "@riftclash/shared";
import { CHAMPIONS } from "@riftclash/sim/game/champions";
import { CHAMPION_BUILD_OVERRIDES, ITEMS, RECOMMENDED_BUILDS } from "@riftclash/sim/game/items/data";
import { audio } from "./audio/audio";
import { GameController } from "./game";
import { LocalHost } from "./local-host";
import { NetClient } from "./net";
import { GameTransport } from "./transport";
import { ChampSelectScreen, LoadingScreen, MainMenu, PostGameScreen } from "./ui/screens";
import { Settings } from "./ui/settings";

type Phase = "menu" | "champ_select" | "loading" | "in_game" | "post_game";

/** `?server=wss://host:port` points the client at a hosted multiplayer server. */
function remoteServerUrl(): string | null {
  const param = new URLSearchParams(window.location.search).get("server");
  if (param) return param;
  // When served by the game server itself, same-origin sockets work directly.
  if (import.meta.env.DEV) return "";
  return null;
}

class App {
  private container: HTMLElement;
  private transport: GameTransport | null = null;
  private settings = new Settings();
  private menu: MainMenu;
  private champSelect: ChampSelectScreen;
  private loading: LoadingScreen;
  private postGame: PostGameScreen;
  private game: GameController | null = null;

  private champions: ChampionDefinition[] = CHAMPIONS;
  private items: ItemDefinition[] = ITEMS;
  private itemMap = new Map<string, ItemDefinition>();

  private phase: Phase = "menu";
  private myTeam: Team = "order";
  private myRole: Role = "mid";
  private myChampionId = "";

  constructor() {
    this.container = document.getElementById("app")!;
    for (const i of this.items) this.itemMap.set(i.id, i);

    this.menu = new MainMenu(this.container, {
      onPlayVsBots: (name, difficulty) => this.joinLobby(name, true, difficulty),
      onPlayMultiplayer: (name) => this.joinLobby(name, false, "medium"),
      onOpenSettings: () => this.settings.open(this.container, { inGame: false })
    });

    this.champSelect = new ChampSelectScreen(this.container, {
      onPickRole: (role) => {
        this.myRole = role;
        this.transport?.send({ type: "pick_role", role });
      },
      onPickChampion: (id) => {
        this.myChampionId = id;
        this.transport?.send({ type: "pick_champion", championId: id });
      },
      onReady: (ready) => this.transport?.send({ type: "ready", ready }),
      onLeave: () => window.location.reload()
    });
    this.champSelect.setChampions(this.champions);

    this.loading = new LoadingScreen(this.container);
    this.postGame = new PostGameScreen(this.container, () => window.location.reload());

    this.setPhase("menu");

    // Dev-only handle for inspecting live match state from the console.
    if (import.meta.env.DEV) (window as unknown as { rift: App }).rift = this;
  }

  /** Multiplayer needs a real server; vs-bots runs entirely in this tab. */
  private createTransport(vsBots: boolean): GameTransport | null {
    if (vsBots) return new LocalHost();
    const url = remoteServerUrl();
    if (url === null) {
      this.menu.showNotice(
        "This build is served as a static site, so there is no multiplayer server to join. " +
          "Play vs Bots runs fully in your browser. To play with friends, run the Node server " +
          "(npm start) and open it with ?server=ws://<host>:3001"
      );
      return null;
    }
    return new NetClient(url);
  }

  private joinLobby(name: string, vsBots: boolean, difficulty: "easy" | "medium" | "hard") {
    audio.init();
    audio.resume();

    const transport = this.createTransport(vsBots);
    if (!transport) return;
    this.transport = transport;
    transport.onMessage((msg) => this.handleServerMessage(msg));
    transport.onSnapshot((payload) => {
      this.game?.applySnapshot(payload.snapshot, payload.vfx, payload.numbers);
    });

    audio.setMusicPhase("champ_select");
    this.champSelect.setSelfId(transport.id);
    transport.send({ type: "join_lobby", playerName: name, vsBots, fillBotsCount: 9 });
    if (vsBots) transport.send({ type: "set_bot_difficulty", difficulty });
    this.setPhase("champ_select");
  }

  private setPhase(phase: Phase) {
    this.phase = phase;
    this.menu.show(phase === "menu");
    this.champSelect.show(phase === "champ_select");
    this.loading.show(phase === "loading");
    this.postGame.show(phase === "post_game");
  }

  private handleServerMessage(msg: ServerMessage) {
    switch (msg.type) {
      case "lobby_update": {
        this.champSelect.setSelfId(this.transport?.id ?? "");
        this.champSelect.update(msg.lobby);
        const me = msg.lobby.slots.find((s) => s.playerId === this.transport?.id);
        if (me) {
          this.myTeam = me.team;
          if (me.role) this.myRole = me.role;
          if (me.championId) this.myChampionId = me.championId;
        }
        if (msg.lobby.phase === "loading" && this.phase === "champ_select") {
          this.loading.setLobby(msg.lobby as LobbyState, this.champions);
          this.setPhase("loading");
        }
        break;
      }
      case "match_countdown":
        this.loading.setProgress(1 - msg.seconds / 3);
        break;
      case "game_start":
        this.myChampionId = msg.championId;
        this.myTeam = msg.team;
        this.startGame();
        break;
      case "chat_message":
        this.game?.onChatMessage(msg.playerName, msg.text, msg.team);
        break;
      case "ping_broadcast":
        this.game?.onPing(msg.pos, msg.kind, msg.team);
        break;
      case "surrender_update":
        this.game?.onSurrenderUpdate(msg.votes, msg.needed);
        break;
      case "game_over":
        this.showPostGame(msg.stats);
        break;
      case "paused":
        this.game?.hud.showToast("Game paused");
        break;
      case "resumed":
        this.game?.hud.showToast("Game resumed");
        break;
      case "error":
        console.warn("server error:", msg.message);
        break;
    }
  }

  private startGame() {
    this.loading.setProgress(1);
    this.setPhase("in_game");
    if (!this.game && this.transport) {
      this.game = new GameController(this.container, this.transport, this.settings, () => window.location.reload());
      this.game.setStaticData(this.champions, this.items);
    }
    this.game?.start(this.myChampionId, this.myTeam, this.myRole, this.recommendedBuild());
  }

  private recommendedBuild(): string[] {
    const byRole = RECOMMENDED_BUILDS[this.myRole];
    const override = CHAMPION_BUILD_OVERRIDES[this.myChampionId];
    const core = override?.core ?? byRole?.core ?? [];
    return [...(byRole?.starter ?? []), ...core, ...(byRole?.situational ?? [])];
  }

  private showPostGame(stats: PostGameStats) {
    this.game?.stop();
    audio.setMusicPhase(stats.winningTeam === this.myTeam ? "victory" : "defeat");
    audio.play(stats.winningTeam === this.myTeam ? "victory" : "defeat");
    this.postGame.render(stats, this.myTeam, this.champions, this.itemMap as never);
    this.setPhase("post_game");
  }
}

new App();
