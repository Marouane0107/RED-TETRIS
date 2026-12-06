import type { GameResult, PlayerGameState, RoomState, SpectrumState } from "@red-tetris/shared";
import { describe, expect, it } from "vitest";
import { canPlay, clientReducer, initialClientState, type ClientState } from "../src/state/gameReducer";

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

  it("rejects previous-round and other-player scores after a restart", () => {
    let state = clientReducer(initialClientState, {
      type: "room:joined", player: { id: "p1", name: "Ada" }, room: runningRoom, result: null,
    });
    state = clientReducer(state, { type: "player:updated", state: { ...playerSnapshot, score: 800 } });
    expect(state.gameplay.playerState?.score).toBe(800);
    state = clientReducer(state, { type: "room:updated", room: { ...runningRoom, roundId: "round-2" } });
    expect(state.gameplay.playerState).toBeNull();
    state = clientReducer(state, { type: "player:updated", state: { ...playerSnapshot, roundId: "round-2", score: 0 } });
    expect(state.gameplay.playerState?.score).toBe(0);
    expect(clientReducer(state, { type: "player:updated", state: { ...playerSnapshot, score: 800 } })).toBe(state);
    expect(clientReducer(state, { type: "player:updated", state: { ...playerSnapshot, roundId: "round-2", playerId: "p2", score: 300 } })).toBe(state);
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

  it("tracks the admission lifecycle from idle through joining to admitted", () => {
    const joining = clientReducer(initialClientState, { type: "admission:joining" });
    expect(joining.ui.admission).toBe("joining");

    const admitted = clientReducer(joining, {
      type: "room:joined",
      player: { id: "p1", name: "Ada" },
      room: lobbyRoom,
      result: null,
    });
    expect(admitted.ui.admission).toBe("admitted");
    expect(admitted.ui.admissionError).toBeNull();
  });

  it("records admission rejection and timeout distinctly", () => {
    const rejected = clientReducer(initialClientState, {
      type: "admission:rejected",
      error: { code: "NAME_TAKEN", message: "Name already in use." },
    });
    expect(rejected.ui.admission).toBe("rejected");
    expect(rejected.ui.admissionError?.code).toBe("NAME_TAKEN");
    expect(rejected.ui.admissionTimedOut).toBe(false);

    const timedOut = clientReducer(initialClientState, { type: "admission:timeout" });
    expect(timedOut.ui.admission).toBe("rejected");
    expect(timedOut.ui.admissionError).toBeNull();
    expect(timedOut.ui.admissionTimedOut).toBe(true);
  });

  it("tracks pending commands and clears them on finish, error, or timeout", () => {
    const started = clientReducer(initialClientState, { type: "command:started", command: "start" });
    expect(started.ui.pendingCommand).toBe("start");
    expect(started.ui.requestError).toBeNull();

    expect(clientReducer(started, { type: "command:finished" }).ui.pendingCommand).toBeNull();

    const errored = clientReducer(started, {
      type: "request:error",
      error: { code: "NOT_HOST", message: "Only the host can start." },
    });
    expect(errored.ui.pendingCommand).toBeNull();
    expect(errored.ui.requestError?.code).toBe("NOT_HOST");

    const timedOut = clientReducer(started, { type: "command:timeout" });
    expect(timedOut.ui.pendingCommand).toBeNull();
    expect(timedOut.ui.commandTimedOut).toBe(true);
  });

  it("resets admission and pending state on disconnect", () => {
    let state = clientReducer(initialClientState, {
      type: "room:joined",
      player: { id: "p1", name: "Ada" },
      room: runningRoom,
      result: null,
    });
    state = clientReducer(state, { type: "command:started", command: "start" });

    const disconnected = clientReducer(state, { type: "connection:disconnected", error: "transport close" });
    expect(disconnected.ui.admission).toBe("idle");
    expect(disconnected.ui.pendingCommand).toBeNull();
    expect(disconnected.ui.admissionError).toBeNull();
    expect(disconnected.gameplay.player).toBeNull();
    expect(disconnected.gameplay.room).toBeNull();
  });

  it("preserves the final authoritative board when the round finishes", () => {
    let state = clientReducer(initialClientState, {
      type: "room:joined",
      player: { id: "p1", name: "Ada" },
      room: runningRoom,
      result: null,
    });
    state = clientReducer(state, { type: "player:updated", state: playerSnapshot });

    const finishedRoom: RoomState = { ...runningRoom, phase: "finished" };
    state = clientReducer(state, { type: "room:updated", room: finishedRoom });
    state = clientReducer(state, { type: "game:finished", result: resultSnapshot });

    expect(state.gameplay.playerState).toEqual(playerSnapshot);
    expect(state.gameplay.result).toEqual(resultSnapshot);
  });
});

describe("canPlay", () => {
  const playableUi = {
    connectionStatus: "connected" as const,
    connectionError: null,
    admission: "admitted" as const,
    admissionError: null,
    admissionTimedOut: false,
    requestError: null,
    commandTimedOut: false,
    pendingCommand: null,
  };

  function playable(gameplay: Partial<ClientState["gameplay"]> = {}): ClientState {
    return {
      gameplay: {
        player: { id: "p1", name: "Ada" },
        room: runningRoom,
        roundId: "round-1",
        playerState: playerSnapshot,
        opponents: [],
        result: null,
        ...gameplay,
      },
      ui: playableUi,
    };
  }

  it("is disabled until transport, admission, and round state are all ready", () => {
    expect(canPlay(initialClientState)).toBe(false);
    expect(canPlay(playable())).toBe(true);
  });

  it("requires a connected transport and completed admission", () => {
    expect(canPlay({ ...playable(), ui: { ...playableUi, connectionStatus: "disconnected" } })).toBe(false);
    expect(canPlay({ ...playable(), ui: { ...playableUi, admission: "joining" } })).toBe(false);
    expect(canPlay({ ...playable(), ui: { ...playableUi, admission: "rejected" } })).toBe(false);
  });

  it("requires a current player, a running phase, and a round id", () => {
    expect(canPlay(playable({ player: null }))).toBe(false);
    expect(canPlay(playable({ room: lobbyRoom }))).toBe(false);
    expect(canPlay(playable({ room: { ...runningRoom, phase: "finished" } }))).toBe(false);
    expect(canPlay(playable({ roundId: null }))).toBe(false);
  });

  it("requires a matching, playing snapshot and distinguishes phase from status", () => {
    expect(canPlay(playable({ playerState: null }))).toBe(false);
    expect(canPlay(playable({ playerState: { ...playerSnapshot, roundId: "round-0" } }))).toBe(false);
    expect(canPlay(playable({ playerState: { ...playerSnapshot, playerId: "p2" } }))).toBe(false);
    expect(canPlay(playable({ playerState: { ...playerSnapshot, status: "eliminated" } }))).toBe(false);
    expect(canPlay(playable({ playerState: { ...playerSnapshot, status: "won" } }))).toBe(false);
    expect(canPlay(playable({ playerState: { ...playerSnapshot, status: "playing" } }))).toBe(true);
  });

  it("keeps Invisible keyboard input enabled without an active piece in the snapshot", () => {
    expect(canPlay(playable({ playerState: { ...playerSnapshot, activePiece: null } }))).toBe(true);
  });
});
