export const BOARD_WIDTH = 10;
export const BOARD_HEIGHT = 20;
export const TETRIMINOS = ["I", "J", "L", "O", "S", "T", "Z"] as const;

export { getPieceCells } from "./piece-geometry.js";

export type RoomName = string;
export type PlayerId = string;
export type RoundId = string;
export type RoomMode = "solo" | "multiplayer";
export type Ruleset = "classic" | "speed" | "invisible";
export type BonusRuleset = Exclude<Ruleset, "classic">;

export interface LeaderboardEntry {
  readonly playerName: string;
  readonly score: number;
  readonly roundId: RoundId;
  readonly finishedAt: string;
}

export interface LeaderboardResponse {
  readonly ruleset: BonusRuleset;
  readonly mode: RoomMode;
  readonly entries: readonly LeaderboardEntry[];
}
export type Tetrimino = (typeof TETRIMINOS)[number];
export type Cell = 0 | Tetrimino | "penalty";
export type Board = readonly (readonly Cell[])[];
export type Rotation = 0 | 1 | 2 | 3;

export interface ActivePiece {
  readonly shape: Tetrimino;
  readonly rotation: Rotation;
  readonly column: number;
  readonly row: number;
}

export interface PlayerIdentity {
  readonly id: PlayerId;
  readonly name: string;
}

export interface PlayerSummary extends PlayerIdentity {
  readonly status: "waiting" | "playing" | "eliminated" | "won";
}

export type RoomState = {
  readonly room: RoomName;
  readonly hostId: PlayerId;
  readonly players: readonly PlayerSummary[];
  readonly nextRuleset?: Ruleset;
} & (
  | { readonly phase: "lobby"; readonly roundId: null; readonly mode: null }
  | { readonly phase: "running" | "finished"; readonly roundId: RoundId; readonly mode: RoomMode; readonly ruleset?: Ruleset }
);

export interface PlayerGameState {
  readonly roundId: RoundId;
  readonly playerId: PlayerId;
  readonly board: Board;
  readonly activePiece: ActivePiece | null;
  readonly pieceIndex: number;
  readonly score?: number;
  readonly status: Exclude<PlayerSummary["status"], "waiting">;
}

export interface OpponentSpectrum extends PlayerIdentity {
  readonly heights: readonly number[];
}

export interface SpectrumState {
  readonly roundId: RoundId;
  readonly opponents: readonly OpponentSpectrum[];
}

export type GameResult = { readonly roundId: RoundId } & (
  | { readonly mode: "solo"; readonly eliminatedPlayerId: PlayerId }
  | { readonly mode: "multiplayer"; readonly winner: PlayerIdentity }
);

export interface JoinRoomRequest {
  readonly room: RoomName;
  readonly playerName: string;
}

export interface JoinRoomSuccess {
  readonly player: PlayerIdentity;
  readonly room: RoomState;
  readonly result: GameResult | null;
}

export type PlayerAction = "moveLeft" | "moveRight" | "rotate" | "softDrop" | "hardDrop";

export interface PlayerActionRequest {
  readonly roundId: RoundId;
  readonly action: PlayerAction;
}

export type RequestErrorCode =
  | "INVALID_REQUEST"
  | "ALREADY_JOINED"
  | "NAME_TAKEN"
  | "ROUND_RUNNING"
  | "NOT_JOINED"
  | "NOT_HOST"
  | "INVALID_PHASE"
  | "STALE_ROUND"
  | "PLAYER_ELIMINATED"
  | "ACTION_BLOCKED";

export interface RequestError {
  readonly code: RequestErrorCode;
  readonly message: string;
}

export type Reply<Success extends object = object> =
  | ({ readonly ok: true } & Success)
  | { readonly ok: false; readonly error: RequestError };

export interface ClientToServerEvents {
  "room:join": (request: JoinRoomRequest, ack: (reply: Reply<JoinRoomSuccess>) => void) => void;
  "room:ruleset": (request: { readonly ruleset: Ruleset }, ack: (reply: Reply) => void) => void;
  "game:start": (ack: (reply: Reply<{ readonly roundId: RoundId }>) => void) => void;
  "game:restart": (ack: (reply: Reply<{ readonly roundId: RoundId }>) => void) => void;
  "player:action": (request: PlayerActionRequest, ack: (reply: Reply) => void) => void;
}

export interface ServerToClientEvents {
  "room:state": (state: RoomState) => void;
  "player:state": (state: PlayerGameState) => void;
  "opponents:spectra": (state: SpectrumState) => void;
  "game:result": (result: GameResult) => void;
}
