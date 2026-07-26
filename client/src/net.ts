import { io, Socket } from "socket.io-client";
import { ClientMessage, ServerMessage, Vec2 } from "@riftclash/shared";
import { GameTransport, SnapshotPayload } from "./transport";

export type { SnapshotPayload, VfxEvent, FloatingNumber } from "./transport";

/** Talks to a real Socket.io game server (LAN or a hosted instance). */
export class NetClient implements GameTransport {
  private socket: Socket;
  private serverHandlers: ((msg: ServerMessage) => void)[] = [];
  private snapshotHandlers: ((payload: SnapshotPayload) => void)[] = [];
  readonly isLocal = false;
  connected = false;

  constructor(url?: string) {
    this.socket = io(url ?? "", { transports: ["websocket"], autoConnect: true });
    this.socket.on("connect", () => {
      this.connected = true;
    });
    this.socket.on("disconnect", () => {
      this.connected = false;
    });
    this.socket.on("msg", (msg: ServerMessage) => {
      for (const h of this.serverHandlers) h(msg);
    });
    this.socket.on("snapshot", (payload: SnapshotPayload) => {
      for (const h of this.snapshotHandlers) h(payload);
    });
  }

  onMessage(h: (msg: ServerMessage) => void) {
    this.serverHandlers.push(h);
  }

  onSnapshot(h: (payload: SnapshotPayload) => void) {
    this.snapshotHandlers.push(h);
  }

  send(msg: ClientMessage) {
    this.socket.emit("msg", msg);
  }

  useItem(itemId: string, targetPos?: Vec2, targetEntityId?: string) {
    this.socket.emit("use_item", { itemId, targetPos, targetEntityId });
  }

  get id(): string {
    return this.socket.id ?? "";
  }

  dispose() {
    this.socket.disconnect();
  }
}
