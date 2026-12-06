import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TETRIMINOS, type Board, type GameResult, type PlayerAction, type PlayerGameState, type Ruleset } from "@red-tetris/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as engine from "../src/engine/index.ts";
import { Game } from "../src/game.ts";
import { createPieceSequence, Piece } from "../src/piece.ts";
import { Player } from "../src/player.ts";
import { ScoreStore, type RecordedScore } from "../src/scores.ts";

describe("round piece distribution", () => {
  it("uses the engine's immutable spawn data", () => {
    const piece = new Piece("T");
    expect(piece.initial).toEqual({ shape: "T", rotation: 0, column: 3, row: 0 });
    expect(Object.isFrozen(piece.initial)).toBe(true);
  });

  it("extends one sequence in complete shuffled bags and reuses previously drawn pieces", () => {
    const random = vi.fn(() => 0);
    const pieceAt = createPieceSequence(random);
    const first = pieceAt(0);
    expect(first.initial.shape).toBe("J");
    expect(random).toHaveBeenCalledTimes(6);

    pieceAt(14);
    for (const offset of [0, 7, 14]) {
      const bag = Array.from({ length: 7 }, (_, index) => pieceAt(offset + index).initial.shape);
      expect(bag).toEqual(["J", "L", "O", "S", "T", "Z", "I"]);
      expect([...bag].sort()).toEqual(TETRIMINOS);
    }
    expect(pieceAt(0)).toBe(first);
    expect(random).toHaveBeenCalledTimes(18);
  });
});

describe("Player", () => {
  it("consumes the shared sequence at an independent pace and resets to index zero", () => {
    const pieceAt = createPieceSequence(() => 0);
    const first = new Player("first", "Ada", "practice");
    const second = new Player("second", "Grace", "practice");
    expect(first.room).toBe("practice");
    expect(first.snapshot()).toBeNull();
    expect(first.act("hardDrop")).toBe(false);
    first.tick(pieceAt);

    first.reset("round", pieceAt);
    second.reset("round", pieceAt);
    expect(first.snapshot()?.activePiece).toEqual(second.snapshot()?.activePiece);
    expect(first.act("hardDrop")).toBe(true);
    expect(first.act("hardDrop")).toBe(false);
    first.tick(pieceAt);
    expect(first.snapshot()).toMatchObject({ pieceIndex: 1, playerId: "first", activePiece: pieceAt(1).initial });
    expect(second.snapshot()).toMatchObject({ pieceIndex: 0, playerId: "second", activePiece: pieceAt(0).initial });
    second.act("hardDrop");
    second.tick(pieceAt);
    expect(second.snapshot()?.activePiece).toEqual(first.snapshot()?.activePiece);

    first.reset("restart", createPieceSequence(() => 0.99));
    expect(first.snapshot()).toMatchObject({ roundId: "restart", pieceIndex: 0, activePiece: { shape: "I" } });
    expect(first.snapshot()?.board.flat().every((cell) => cell === 0)).toBe(true);
  });
});

describe("Game", () => {
  it.each([
    ["classic", 500, false], ["speed", 250, false], ["invisible", 500, true],
  ] as const)("ticks %s at %i ms and preserves authoritative locking", (ruleset, interval, hidden) => {
    vi.useFakeTimers();
    const player = vi.fn<(state: PlayerGameState) => void>();
    const game = new Game("rules", { room: vi.fn(), player, spectra: vi.fn(), result: vi.fn() }, () => 0.99);
    game.join("host", "Ada");
    expect(game.selectRuleset("host", ruleset)).toEqual({ ok: true });
    const start = game.begin("host", "lobby");
    if (!start.ok) throw new Error(start.error.message);
    const { roundId } = start;
    expect(game.selectRuleset("host", "classic")).toMatchObject({ error: { code: "INVALID_PHASE" } });
    game.publishPlayer("host");
    expect(player.mock.lastCall?.[0]?.activePiece).toEqual(hidden ? null : { shape: "I", rotation: 0, column: 3, row: 0 });
    expect(game.act("host", { roundId, action: "hardDrop" })).toEqual({ ok: true });
    vi.advanceTimersByTime(interval - 1);
    expect(player).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(player.mock.lastCall?.[0]).toMatchObject({ pieceIndex: 1, status: "playing" });
    expect(player.mock.lastCall?.[0]?.board[19]?.slice(3, 7)).toEqual(["I", "I", "I", "I"]);
    expect(player.mock.lastCall?.[0]?.activePiece).toEqual(hidden ? null : { shape: "J", rotation: 0, column: 3, row: 0 });
    if (ruleset === "classic") {
      expect(game.roomSnapshot()).toEqual({ room: "rules", hostId: "host", players: [{ id: "host", name: "Ada", status: "playing" }], phase: "running", mode: "solo", roundId });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("runs solo at 500 ms, locks on the next tick, stops at top-out and guards a restarted round", () => {
    vi.useFakeTimers();
    const timers = vi.spyOn(globalThis, "setInterval");
    const players: PlayerGameState[] = [];
    const results: GameResult[] = [];
    const random = vi.fn(() => 0.99);
    const game = new Game("practice", {
      room: vi.fn(), player: (state) => players.push(state), spectra: vi.fn(), result: (_recipients, result) => results.push(result),
    }, random);
    game.join("solo", "Ada");
    const start = game.begin("solo", "lobby");
    expect(start.ok).toBe(true);
    if (!start.ok) throw new Error(start.error.message);
    const { roundId } = start;
    const oldCallback = timers.mock.calls[0]?.[0];
    expect(game.roomSnapshot()).toMatchObject({ phase: "running", mode: "solo", roundId });
    expect(game.begin("solo", "lobby")).toMatchObject({ ok: false, error: { code: "INVALID_PHASE" } });
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(499);
    expect(players).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(players.at(-1)?.activePiece?.row).toBe(1);

    expect(game.act("solo", { roundId, action: "hardDrop" })).toEqual({ ok: true });
    expect(game.act("solo", { roundId, action: "moveLeft" })).toEqual({ ok: true });
    game.publishPlayer("solo");
    expect(players.at(-1)).toMatchObject({ pieceIndex: 0, activePiece: { row: 18, column: 2 } });
    expect(players.at(-1)?.board.flat().every((cell) => cell === 0)).toBe(true);
    vi.advanceTimersByTime(500);
    expect(players.at(-1)).toMatchObject({ pieceIndex: 1, activePiece: { shape: "J", row: 0 } });
    expect(players.at(-1)?.board[19]?.slice(2, 6)).toEqual(["I", "I", "I", "I"]);

    for (let tick = 0; tick < 20 && game.roomSnapshot().phase === "running"; tick++) {
      game.act("solo", { roundId, action: "hardDrop" });
      vi.advanceTimersByTime(500);
    }
    expect(game.roomSnapshot()).toMatchObject({ phase: "finished", players: [{ id: "solo", status: "eliminated" }] });
    expect(results).toEqual([{ mode: "solo", roundId, eliminatedPlayerId: "solo" }]);
    expect(vi.getTimerCount()).toBe(0);
    expect(game.act("solo", { roundId, action: "moveRight" })).toMatchObject({ error: { code: "PLAYER_ELIMINATED" } });

    const randomCalls = random.mock.calls.length;
    const restart = game.begin("solo", "finished");
    expect(restart).toMatchObject({ ok: true, roundId: expect.not.stringMatching(roundId) });
    expect(random).toHaveBeenCalledTimes(randomCalls + 6);
    expect(game.act("solo", { roundId, action: "moveRight" })).toMatchObject({ error: { code: "STALE_ROUND" } });
    game.publishPlayer("solo");
    expect(players.at(-1)).toMatchObject({ pieceIndex: 0, activePiece: { row: 0 }, status: "playing" });
    const published = players.length;
    oldCallback?.();
    expect(players).toHaveLength(published);
    game.remove("solo");
    expect(game.empty).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts both players at the same index and ends on a host forfeit", () => {
    vi.useFakeTimers();
    const player = vi.fn<(state: PlayerGameState) => void>();
    const result = vi.fn();
    const game = new Game("pair", { room: vi.fn(), player, spectra: vi.fn(), result }, () => 0.99);
    game.join("host", "Ada");
    game.join("guest", "Grace");
    const started = game.begin("host", "lobby");
    if (!started.ok) throw new Error(started.error.message);
    game.publishPlayers();
    expect(player.mock.calls.map(([state]) => state.activePiece)).toEqual(Array(2).fill({ shape: "I", row: 0, column: 3, rotation: 0 }));
    game.remove("host");
    expect(game.roomSnapshot()).toMatchObject({ hostId: "guest", mode: "multiplayer", phase: "finished" });
    expect(player).toHaveBeenLastCalledWith(expect.objectContaining({ playerId: "guest", status: "won", activePiece: null }));
    expect(result).toHaveBeenCalledExactlyOnceWith(["guest"], { roundId: started.roundId, mode: "multiplayer", winner: { id: "guest", name: "Grace" } });
    expect(vi.getTimerCount()).toBe(0);
  });

  function multiplayer(boards: readonly Board[], ruleset: Ruleset = "classic", room = "multi", record?: (entries: readonly RecordedScore[]) => void) {
    const createGame = engine.createGame;
    const seeded = vi.spyOn(engine, "createGame");
    for (const board of boards) seeded.mockImplementationOnce(() => ({ ...createGame(), board }));

    const states = new Map<string, PlayerGameState>();
    const result = vi.fn();
    const spectra = vi.fn();
    const scores = vi.fn(record);
    const game = new Game(room, { room: vi.fn(), player: (state) => states.set(state.playerId, state), spectra, result, scores }, () => 0.99);
    const members = ["first", "second", "third"].slice(0, boards.length);
    for (const id of members) game.join(id, id);
    if (ruleset !== "classic") expect(game.selectRuleset("first", ruleset)).toEqual({ ok: true });
    const start = game.begin("first", "lobby");
    if (!start.ok) throw new Error(start.error.message);
    const { roundId } = start;
    game.publishPlayers();
    seeded.mockRestore();

    const act = (id: string, ...actions: PlayerAction[]) => {
      for (const action of actions) expect(game.act(id, { roundId, action })).toEqual({ ok: true });
    };
    return { game, states, result, spectra, roundId, act, scores };
  }

  function clearFixture(count: number): Board {
    return engine.createBoard().map((line, row) => row < 20 - count ? line : line.map((_, column) => column === 5 ? 0 : "J"));
  }

  it.each([[0, 0], [1, 100], [2, 300], [3, 500], [4, 800]])("awards %i cleared lines exactly once (%i points)", (lines, points) => {
    const seeded = vi.spyOn(engine, "createGame").mockReturnValueOnce({ ...engine.createGame(), board: clearFixture(lines) });
    const player = new Player("host", "Ada", "score");
    const pieceAt = createPieceSequence(() => 0.99);
    player.reset("round", pieceAt, "speed");
    seeded.mockRestore();
    expect(player.snapshot()?.score).toBe(0);
    player.act("rotate");
    player.act("softDrop");
    player.act("hardDrop");
    player.act("hardDrop");
    expect(player.snapshot()?.score).toBe(0);
    expect(player.tick(pieceAt)).toBe(Math.max(0, lines - 1));
    expect(player.snapshot()?.score).toBe(points);
    player.tick(pieceAt);
    player.penalize(1);
    expect(player.snapshot()?.score).toBe(points);
  });

  it("preserves a terminal clear's points without choosing the higher scorer as winner and resets on restart", () => {
    vi.useFakeTimers();
    const terminalBoard = clearFixture(1).map((line, row) => row === 0 ? line.map((cell, column) => column === 3 ? "T" as const : cell) : line);
    const { game, states, result, roundId, act, scores } = multiplayer([terminalBoard, engine.createBoard()], "invisible");
    const isolated = multiplayer([engine.createBoard(), engine.createBoard()], "speed", "other");
    act("first", "rotate", "hardDrop");
    vi.advanceTimersByTime(500);
    expect(states.get("first")).toMatchObject({ status: "eliminated", score: 100, activePiece: null });
    expect(states.get("second")).toMatchObject({ status: "won", score: 0 });
    expect(result).toHaveBeenCalledExactlyOnceWith(["first", "second"], {
      mode: "multiplayer", roundId, winner: { id: "second", name: "second" },
    });
    expect([...isolated.states.values()].map(({ score }) => score)).toEqual([0, 0]);
    expect(isolated.result).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(states.get("first")?.score).toBe(100);
    expect(scores).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ playerId: "first", score: 100, roundId, ruleset: "invisible", mode: "multiplayer" })]);
    expect(game.begin("first", "finished")).toMatchObject({ ok: true });
    game.publishPlayers();
    expect([...states.values()].map(({ score }) => score)).toEqual([0, 0]);
  });

  it.each([["speed", 2], ["speed", 1], ["classic", 2]] as const)("does not record a departing scorer in %s with %i members", (ruleset, members) => {
    vi.useFakeTimers();
    const boards = members === 1 ? [clearFixture(1)] : [clearFixture(1), engine.createBoard()];
    const { game, act, states, scores } = multiplayer(boards, ruleset);
    act("first", "rotate", "hardDrop");
    vi.advanceTimersByTime(500);
    expect(states.get("first")?.score).toBe(ruleset === "classic" ? undefined : 100);
    expect(scores).not.toHaveBeenCalled();
    game.remove("first");
    expect(scores).not.toHaveBeenCalled();
  });

  it("retains both scores when two rounds finish on the same tick", async () => {
    vi.useFakeTimers();
    const directory = await mkdtemp(join(tmpdir(), "red-tetris-concurrent-rounds-"));
    const store = new ScoreStore(directory);
    const writes: Promise<void>[] = [];
    const record = (entries: readonly RecordedScore[]) => { writes.push(store.record(entries)); };
    try {
      const terminal = clearFixture(1).map((line, row) => row === 0 ? line.map((cell, column) => column === 3 ? "T" as const : cell) : line);
      const first = multiplayer([terminal, engine.createBoard()], "speed", "first-room", record);
      const second = multiplayer([terminal, engine.createBoard()], "speed", "second-room", record);
      first.act("first", "rotate", "hardDrop");
      second.act("first", "rotate", "hardDrop");
      vi.advanceTimersByTime(250);
      expect(writes).toHaveLength(2);
      await Promise.all(writes);
      const { entries } = await store.list("speed", "multiplayer");
      expect(entries.map(({ score }) => score)).toEqual([100, 100]);
      expect(entries.map(({ roundId }) => roundId).sort()).toEqual([first.roundId, second.roundId].sort());
    } finally {
      await store.flush();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each([1, 2, 3, 4])("fans out the penalty for a %i-line clear exactly once, without penalizing the source", (count) => {
    vi.useFakeTimers();
    const { game, states, spectra, result, act } = multiplayer([clearFixture(count), engine.createBoard(), engine.createBoard()]);
    act("first", "rotate", "hardDrop");
    act("second", "softDrop", "softDrop", "softDrop");
    act("third", "hardDrop");
    vi.advanceTimersByTime(500);

    const penalties = (id: string) => states.get(id)?.board.filter((row) => row.every((cell) => cell === "penalty"));
    expect(penalties("first")).toHaveLength(0);
    expect(states.get("first")).not.toHaveProperty("score");
    expect(states.get("first")?.board.flat().filter((cell) => cell !== 0)).toHaveLength(4 - count);
    for (const id of ["second", "third"]) expect(penalties(id)).toHaveLength(count - 1);
    expect(states.get("second")).toMatchObject({ pieceIndex: 0, activePiece: { row: 5 - count } });
    expect(states.get("third")).toMatchObject({ pieceIndex: 1, activePiece: { row: 0 } });
    expect(states.get("third")?.board[20 - count]?.slice(3, 7)).toEqual(Array(4).fill("I"));
    expect(spectra).toHaveBeenCalledWith("first", expect.objectContaining({ opponents: [
      { id: "second", name: "second", heights: Array(10).fill(count - 1) },
      { id: "third", name: "third", heights: [count - 1, count - 1, count - 1, count, count, count, count, count - 1, count - 1, count - 1] },
    ] }));
    vi.advanceTimersByTime(500);
    for (const id of ["second", "third"]) expect(penalties(id)).toHaveLength(count - 1);
    expect(result).not.toHaveBeenCalled();
    for (const id of ["first", "second", "third"]) game.remove(id);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("skips the pending lock of a player knocked out by an earlier clear in the same tick", () => {
    vi.useFakeTimers();
    const threatened = clearFixture(4).map((line, row) => row === 0 ? line.map((_, column) => column === 0 ? "T" as const : 0) : line);
    const { game, states, result, roundId, act } = multiplayer([clearFixture(4), threatened, engine.createBoard()]);
    act("first", "rotate", "hardDrop");
    act("second", "rotate", "hardDrop");
    act("third", "softDrop", "softDrop", "softDrop");
    vi.advanceTimersByTime(500);
    expect(states.get("second")).toMatchObject({ status: "eliminated", activePiece: null, pieceIndex: 0 });
    expect(states.get("second")?.board.slice(-3)).toEqual(Array(3).fill(Array(10).fill("penalty")));
    expect(states.get("third")).toMatchObject({ status: "playing", activePiece: { row: 1 } });
    expect(result).not.toHaveBeenCalled();
    expect(game.act("second", { roundId, action: "hardDrop" })).toMatchObject({ error: { code: "PLAYER_ELIMINATED" } });
    const eliminated = states.get("second");
    vi.advanceTimersByTime(500);
    expect(states.get("second")).toBe(eliminated);
    game.remove("third");
    expect(result).toHaveBeenCalledExactlyOnceWith(["first", "second"], {
      mode: "multiplayer", roundId, winner: { id: "first", name: "first" },
    });
    game.remove("first");
    expect(game.roomSnapshot()).toMatchObject({ hostId: "second", phase: "finished" });
    expect(result).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resolves two would-be same-tick spawn knockouts in join order, without inventing a draw", () => {
    vi.useFakeTimers();
    const board = engine.createBoard().map((line, row) => row === 0 ? line.map((_, column) => column === 3 ? "T" as const : 0) : line);
    const { game, states, result, roundId, act } = multiplayer([board, board]);
    act("first", "hardDrop");
    act("second", "hardDrop");
    vi.advanceTimersByTime(500);
    expect(states.get("first")).toMatchObject({ status: "eliminated", activePiece: null });
    expect(states.get("second")).toMatchObject({ status: "won", board, pieceIndex: 0, activePiece: null });
    expect(result).toHaveBeenCalledExactlyOnceWith(["first", "second"], {
      mode: "multiplayer", roundId, winner: { id: "second", name: "second" },
    });
    expect(game.act("second", { roundId, action: "hardDrop" })).toMatchObject({ error: { code: "INVALID_PHASE" } });
    expect(vi.getTimerCount()).toBe(0);
  });
});
