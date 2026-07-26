import { ClientMessage, GameSnapshot, ServerMessage, Vec2 } from "@riftclash/shared";

export interface VfxEvent {
  id: string;
  kind: string;
  pos: { x: number; y: number };
  pos2?: { x: number; y: number };
  radius?: number;
  team?: string;
  entityId?: string;
  durationMs?: number;
  color?: string;
  value?: number;
}

export interface FloatingNumber {
  pos: { x: number; y: number };
  amount: number;
  type: string;
  targetId: string;
  crit: boolean;
  sourceTeam: string;
}

export interface SnapshotPayload {
  snapshot: GameSnapshot;
  vfx: VfxEvent[];
  numbers: FloatingNumber[];
}

/**
 * Both the networked client and the in-browser host implement this, so the game
 * code never needs to know whether the match is remote or local.
 */
export interface GameTransport {
  send(msg: ClientMessage): void;
  useItem(itemId: string, targetPos?: Vec2, targetEntityId?: string): void;
  onMessage(handler: (msg: ServerMessage) => void): void;
  onSnapshot(handler: (payload: SnapshotPayload) => void): void;
  readonly id: string;
  readonly isLocal: boolean;
  dispose(): void;
}
