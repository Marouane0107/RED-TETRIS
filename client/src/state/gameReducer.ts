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
  readonly requestError: RequestError | null;
}

export interface ClientState {
  readonly gameplay: GameplayState;
  readonly ui: UiState;
}

export type ClientAction =
  | { readonly type: "connection:connecting" }
  | { readonly type: "connection:connected" }
  | { readonly type: "connection:disconnected"; readonly error?: string | null }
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
  requestError: null,
};

export const initialClientState: ClientState = {
  gameplay: initialGameplayState,
  ui: initialUiState,
};

export function clientReducer(state: ClientState, action: ClientAction): ClientState {
  switch (action.type) {
    case "connection:connecting":
      return {
        ...state,
        ui: { ...state.ui, connectionStatus: "connecting", connectionError: null },
      };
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
          requestError: null,
        },
      };
    case "request:error":
      return {
        ...state,
        ui: { ...state.ui, requestError: action.error },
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
        ui: { ...state.ui, requestError: null },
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
