import { TETRIMINOS, type GameResult, type PlayerGameState } from "@red-tetris/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Game } from "../src/game.ts";
import { createPieceSequence, Piece } from "../src/piece.ts";
import { Player } from "../src/player.ts";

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
      room: vi.fn(), player: (state) => players.push(state), result: (_recipients, result) => results.push(result),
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
});
