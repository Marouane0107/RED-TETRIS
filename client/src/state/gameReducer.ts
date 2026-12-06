import type {
  GameResult,
  OpponentSpectrum,
  PlayerGameState,
  PlayerIdentity,
  RequestError,
  RoomState,
  RoundId,
  SpectrumState,
} from "@red-tetris/shared";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";
export type AdmissionStatus = "idle" | "joining" | "admitted" | "rejected";
export type PendingCommand = "start" | "restart" | "ruleset";

export interface GameplayState {
  readonly player: PlayerIdentity | null;
  readonly room: RoomState | null;
  readonly roundId: RoundId | null;
  readonly playerState: PlayerGameState | null;
  readonly opponents: readonly OpponentSpectrum[];
  readonly result: GameResult | null;
}

export interface UiState {
  readonly connectionStatus: ConnectionStatus;
  readonly connectionError: string | null;
  readonly admission: AdmissionStatus;
  readonly admissionError: RequestError | null;
  readonly admissionTimedOut: boolean;
  readonly requestError: RequestError | null;
  readonly commandTimedOut: boolean;
  readonly pendingCommand: PendingCommand | null;
}

export interface ClientState {
  readonly gameplay: GameplayState;
  readonly ui: UiState;
}

export type ClientAction =
  | { readonly type: "connection:connected" }
  | { readonly type: "connection:disconnected"; readonly error?: string | null }
  | { readonly type: "admission:joining" }
  | { readonly type: "admission:rejected"; readonly error: RequestError }
  | { readonly type: "admission:timeout" }
  | { readonly type: "command:started"; readonly command: PendingCommand }
  | { readonly type: "command:finished" }
  | { readonly type: "command:timeout" }
  | { readonly type: "request:error"; readonly error: RequestError | null }
  | {
      readonly type: "room:joined";
      readonly player: PlayerIdentity;
      readonly room: RoomState;
      readonly result: GameResult | null;
    }
  | { readonly type: "room:updated"; readonly room: RoomState }
  | { readonly type: "player:updated"; readonly state: PlayerGameState }
  | { readonly type: "spectra:updated"; readonly spectra: SpectrumState }
  | { readonly type: "game:finished"; readonly result: GameResult }
  | { readonly type: "session:reset" };

export const initialGameplayState: GameplayState = {
  player: null,
  room: null,
  roundId: null,
  playerState: null,
  opponents: [],
  result: null,
};

export const initialUiState: UiState = {
  connectionStatus: "connecting",
  connectionError: null,
  admission: "idle",
  admissionError: null,
  admissionTimedOut: false,
  requestError: null,
  commandTimedOut: false,
  pendingCommand: null,
};

export const initialClientState: ClientState = {
  gameplay: initialGameplayState,
  ui: initialUiState,
};

export function clientReducer(state: ClientState, action: ClientAction): ClientState {
  switch (action.type) {
    case "connection:connected":
      return {
        ...state,
        ui: { ...state.ui, connectionStatus: "connected", connectionError: null },
      };
    case "connection:disconnected":
      return {
        gameplay: initialGameplayState,
        ui: {
          connectionStatus: "disconnected",
          connectionError: action.error ?? null,
          admission: "idle",
          admissionError: null,
          admissionTimedOut: false,
          requestError: null,
          commandTimedOut: false,
          pendingCommand: null,
        },
      };
    case "admission:joining":
      return {
        ...state,
        ui: {
          ...state.ui,
          admission: "joining",
          admissionError: null,
          admissionTimedOut: false,
        },
      };
    case "admission:rejected":
      return {
        ...state,
        ui: {
          ...state.ui,
          admission: "rejected",
          admissionError: action.error,
          admissionTimedOut: false,
        },
      };
    case "admission:timeout":
      return {
        ...state,
        ui: {
          ...state.ui,
          admission: "rejected",
          admissionError: null,
          admissionTimedOut: true,
        },
      };
    case "command:started":
      return {
        ...state,
        ui: {
          ...state.ui,
          pendingCommand: action.command,
          requestError: null,
          commandTimedOut: false,
        },
      };
    case "command:finished":
      return {
        ...state,
        ui: { ...state.ui, pendingCommand: null },
      };
    case "command:timeout":
      return {
        ...state,
        ui: { ...state.ui, pendingCommand: null, commandTimedOut: true },
      };
    case "request:error":
      return {
        ...state,
        ui: { ...state.ui, requestError: action.error, pendingCommand: null, commandTimedOut: false },
      };
    case "room:joined":
      return {
        gameplay: {
          player: action.player,
          room: action.room,
          roundId: action.room.roundId,
          playerState: null,
          opponents: [],
          result: action.result,
        },
        ui: {
          ...state.ui,
          admission: "admitted",
          admissionError: null,
          admissionTimedOut: false,
          requestError: null,
          commandTimedOut: false,
          pendingCommand: null,
        },
      };
    case "room:updated": {
      const roundChanged = action.room.roundId !== state.gameplay.roundId;
      return {
        ...state,
        gameplay: {
          ...state.gameplay,
          room: action.room,
          roundId: action.room.roundId,
          playerState: roundChanged ? null : state.gameplay.playerState,
          opponents: roundChanged ? [] : state.gameplay.opponents,
          result: roundChanged ? null : state.gameplay.result,
        },
      };
    }
    case "player:updated": {
      if (
        action.state.roundId !== state.gameplay.roundId ||
        state.gameplay.player === null ||
        action.state.playerId !== state.gameplay.player.id
      ) {
        return state;
      }
      return {
        ...state,
        gameplay: { ...state.gameplay, playerState: action.state },
      };
    }
    case "spectra:updated": {
      if (action.spectra.roundId !== state.gameplay.roundId) return state;
      return {
        ...state,
        gameplay: { ...state.gameplay, opponents: action.spectra.opponents },
      };
    }
    case "game:finished": {
      if (action.result.roundId !== state.gameplay.roundId) return state;
      return {
        ...state,
        gameplay: { ...state.gameplay, result: action.result },
      };
    }
    case "session:reset":
      return initialClientState;
  }
}

/**
 * Gameplay input is enabled only while every admission, transport, round, and
 * player condition holds. Distinguishes the room phase (must be "running") from
 * the local player's status (must be "playing"), so an eliminated player or a
 * finished round never accepts keyboard actions.
 */
export function canPlay(state: ClientState): boolean {
  const { gameplay, ui } = state;
  if (ui.connectionStatus !== "connected") return false;
  if (ui.admission !== "admitted") return false;

  const player = gameplay.player;
  if (player === null) return false;

  const room = gameplay.room;
  if (room === null || room.phase !== "running") return false;

  const roundId = gameplay.roundId;
  if (roundId === null) return false;

  const snapshot = gameplay.playerState;
  if (snapshot === null) return false;
  if (snapshot.roundId !== roundId || snapshot.playerId !== player.id) return false;

  return snapshot.status === "playing";
}
