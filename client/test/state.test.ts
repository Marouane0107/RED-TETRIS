import type { GameResult, PlayerGameState, RoomState, SpectrumState } from "@red-tetris/shared";
import { describe, expect, it } from "vitest";
import { clientReducer, initialClientState } from "../src/state/gameReducer";

const lobbyRoom: RoomState = {
  room: "practice",
  hostId: "p1",
  players: [{ id: "p1", name: "Ada", status: "waiting" }],
  phase: "lobby",
  mode: null,
  roundId: null,
};

const runningRoom: RoomState = {
  room: "practice",
  hostId: "p1",
  players: [
    { id: "p1", name: "Ada", status: "playing" },
    { id: "p2", name: "Grace", status: "playing" },
  ],
  phase: "running",
  mode: "multiplayer",
  roundId: "round-1",
};

const playerSnapshot: PlayerGameState = {
  roundId: "round-1",
  playerId: "p1",
  board: [],
  activePiece: null,
  pieceIndex: 0,
  status: "playing",
};

const spectraSnapshot: SpectrumState = {
  roundId: "round-1",
  opponents: [{ id: "p2", name: "Grace", heights: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0] }],
};

const resultSnapshot: GameResult = {
  roundId: "round-1",
  mode: "multiplayer",
  winner: { id: "p1", name: "Ada" },
};

describe("clientReducer", () => {
  it("starts in connecting state with empty gameplay", () => {
    expect(initialClientState.ui.connectionStatus).toBe("connecting");
    expect(initialClientState.gameplay.room).toBeNull();
    expect(initialClientState.gameplay.player).toBeNull();
  });

  it("tracks connection transitions and clears gameplay on disconnect", () => {
    const connected = clientReducer(initialClientState, { type: "connection:connected" });
    expect(connected.ui.connectionStatus).toBe("connected");

    const joined = clientReducer(connected, {
      type: "room:joined",
      player: { id: "p1", name: "Ada" },
      room: runningRoom,
      result: null,
    });
    expect(joined.gameplay.roundId).toBe("round-1");

    const disconnected = clientReducer(joined, {
      type: "connection:disconnected",
      error: "transport close",
    });
    expect(disconnected.ui.connectionStatus).toBe("disconnected");
    expect(disconnected.ui.connectionError).toBe("transport close");
    expect(disconnected.gameplay.room).toBeNull();
    expect(disconnected.gameplay.player).toBeNull();
  });

  it("updates round-scoped state and ignores stale round messages", () => {
    let state = clientReducer(initialClientState, {
      type: "room:joined",
      player: { id: "p1", name: "Ada" },
      room: lobbyRoom,
      result: null,
    });
    state = clientReducer(state, { type: "room:updated", room: runningRoom });
    state = clientReducer(state, { type: "player:updated", state: playerSnapshot });
    state = clientReducer(state, { type: "spectra:updated", spectra: spectraSnapshot });
    state = clientReducer(state, { type: "game:finished", result: resultSnapshot });

    expect(state.gameplay.playerState).toEqual(playerSnapshot);
    expect(state.gameplay.opponents).toEqual(spectraSnapshot.opponents);
    expect(state.gameplay.result).toEqual(resultSnapshot);

    const withStalePlayer = clientReducer(state, {
      type: "player:updated",
      state: { ...playerSnapshot, roundId: "round-0" },
    });
    expect(withStalePlayer).toBe(state);

    const withWrongPlayer = clientReducer(state, {
      type: "player:updated",
      state: { ...playerSnapshot, playerId: "p2" },
    });
    expect(withWrongPlayer).toBe(state);

    const withStaleSpectra = clientReducer(state, {
      type: "spectra:updated",
      spectra: { ...spectraSnapshot, roundId: "round-0" },
    });
    expect(withStaleSpectra).toBe(state);

    const withStaleResult = clientReducer(state, {
      type: "game:finished",
      result: { ...resultSnapshot, roundId: "round-0" },
    });
    expect(withStaleResult).toBe(state);

    const nextRound: RoomState = { ...runningRoom, roundId: "round-2" };
    const resetOnNewRound = clientReducer(state, { type: "room:updated", room: nextRound });
    expect(resetOnNewRound.gameplay.roundId).toBe("round-2");
    expect(resetOnNewRound.gameplay.playerState).toBeNull();
    expect(resetOnNewRound.gameplay.opponents).toEqual([]);
    expect(resetOnNewRound.gameplay.result).toBeNull();
  });

  it("stores request errors and resets session cleanly", () => {
    const withError = clientReducer(initialClientState, {
      type: "request:error",
      error: { code: "NAME_TAKEN", message: "Name already in use." },
    });
    expect(withError.ui.requestError?.code).toBe("NAME_TAKEN");

    const reset = clientReducer(withError, { type: "session:reset" });
    expect(reset).toEqual(initialClientState);
  });
});
