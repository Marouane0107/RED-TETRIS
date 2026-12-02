import { getPieceCells, type ActivePiece, type Board, type Cell, type Rotation, type Tetrimino } from "@red-tetris/shared";
import { describe, expect, it } from "vitest";
import { canPlace, clearLines, createBoard, getSpectrum, placePiece } from "../src/engine/board.ts";
import { applyAction, createGame, insertPenaltyLines, spawnPiece, tickGravity, type EngineState } from "../src/engine/index.ts";
import { createPiece } from "../src/engine/pieces.ts";

const diagram = {
  I: ["..../####/..../....", "..#./..#./..#./..#.", "..../..../####/....", ".#../.#../.#../.#.."],
  J: ["#.../###./..../....", ".##./.#../.#../....", "..../###./..#./....", ".#../.#../##../...."],
  L: ["..#./###./..../....", ".#../.#../.##./....", "..../###./#.../....", "##../.#../.#../...."],
  O: [".##./.##./..../....", ".##./.##./..../....", ".##./.##./..../....", ".##./.##./..../...."],
  S: [".##./##../..../....", ".#../.##./..#./....", "..../.##./##../....", "#.../##../.#../...."],
  T: [".#../###./..../....", ".#../.##./.#../....", "..../###./.#../....", ".#../##../.#../...."],
  Z: ["##../.##./..../....", "..#./.##./.#../....", "..../##../.##./....", ".#../##../#.../...."],
} as const satisfies Record<Tetrimino, readonly [string, string, string, string]>;

const shapes = ["I", "J", "L", "O", "S", "T", "Z"] as const;
const rotations = [0, 1, 2, 3] as const satisfies readonly Rotation[];

function boardWith(...cells: readonly (readonly [column: number, row: number, value: Cell])[]): Board {
  return Object.freeze(createBoard().map((line, row) => Object.freeze(line.map((cell, column) =>
    cells.find(([atColumn, atRow]) => atColumn === column && atRow === row)?.[2] ?? cell,
  ))));
}

describe("piece geometry", () => {
  it.each(shapes)("spawns %s at the common mask origin", (shape) => {
    expect(createPiece(shape)).toEqual({ shape, rotation: 0, column: 3, row: 0 });
  });

  it.each(shapes.flatMap((shape) => rotations.map((rotation) => ({ shape, rotation }))))(
    "matches the subject diagram for $shape rotation $rotation",
    ({ shape, rotation }) => {
      const piece = Object.freeze({ ...createPiece(shape), rotation, column: 5, row: 7 });
      const expected = diagram[shape][rotation].split("/").flatMap((line, row) =>
        [...line].flatMap((cell, column) => cell === "#" ? [{ column: column + 5, row: row + 7 }] : []),
      );

      expect(getPieceCells(piece)).toHaveLength(4);
      expect(getPieceCells(piece)).toEqual(expect.arrayContaining(expected));
    },
  );
});

describe("board operations", () => {
  it("creates fresh, independently allocated 10-column by 20-row boards", () => {
    const board = createBoard();
    expect(board).toEqual(Array.from({ length: 20 }, () => Array(10).fill(0)));
    expect(createBoard()).not.toBe(board);
    expect(new Set(board).size).toBe(20);
  });

  it.each<[string, Partial<ActivePiece>]>([
    ["left wall", { column: -1 }],
    ["right wall", { column: 7 }],
    ["floor", { row: 19 }],
    ["ceiling", { rotation: 1, row: -1 }],
  ])("detects occupied piece cells beyond the %s", (_boundary, change) => {
    expect(canPlace(createBoard(), { ...createPiece("I"), ...change })).toBe(false);
  });

  it("checks occupied cells, not empty space in the mask", () => {
    const piece = { ...createPiece("I"), column: -2, rotation: 1 } as const;
    expect(canPlace(boardWith([1, 0, "Z"]), piece)).toBe(true);
    expect(canPlace(boardWith([0, 2, "T"]), piece)).toBe(false);
    expect(canPlace(boardWith([0, 2, "penalty"]), piece)).toBe(false);
  });

  it("places a legal piece without mutating cells or overwriting other blocks", () => {
    const board = boardWith([0, 19, "L"]);
    const piece = Object.freeze({ ...createPiece("O"), row: 18 });
    const placed = placePiece(board, piece);

    expect(placed).toEqual(boardWith([0, 19, "L"], [4, 18, "O"], [5, 18, "O"], [4, 19, "O"], [5, 19, "O"]));
    expect(placed[18]).not.toBe(board[18]);
    expect(board).toEqual(boardWith([0, 19, "L"]));
    expect(piece.row).toBe(18);
  });

  it("clears nonadjacent ordinary lines without clearing full penalty or mixed rows", () => {
    const full: readonly Cell[] = Object.freeze(Array<Cell>(10).fill("I"));
    const penalty: readonly Cell[] = Object.freeze(Array<Cell>(10).fill("penalty"));
    const mixed: readonly Cell[] = Object.freeze(["penalty", ...Array<Cell>(9).fill("O")]);
    const board = Object.freeze(boardWith([0, 14, "Z"], [9, 16, "S"]).map((line, row) => {
      if (row === 15 || row === 17) return full;
      if (row === 18) return mixed;
      return row === 19 ? penalty : line;
    }));

    const cleared = clearLines(board);
    expect(cleared.clearedLines).toBe(2);
    expect(cleared.board).toEqual(boardWith([0, 16, "Z"], [9, 17, "S"]).map((line, row) =>
      row === 18 ? mixed : row === 19 ? penalty : line,
    ));
    expect(cleared.board).toHaveLength(20);
    expect(board[15]).toBe(full);
    const unchanged = clearLines(cleared.board);
    expect(unchanged.clearedLines).toBe(0);
    expect(unchanged.board).toBe(cleared.board);
  });

  it("returns zero for empty columns and measures the highest settled cell including penalties", () => {
    expect(getSpectrum(createBoard())).toEqual(Array(10).fill(0));
    const board = boardWith([0, 19, "T"], [1, 0, "I"], [1, 18, "J"], [4, 14, "Z"], [9, 19, "penalty"]);
    expect(getSpectrum(board)).toEqual([1, 20, 0, 0, 6, 0, 0, 0, 0, 1]);
  });
});

function start(shape: Tetrimino, board: Board = boardWith()): EngineState {
  const state = spawnPiece(Object.freeze({ ...createGame(), board }), shape);
  if (state.activePiece) Object.freeze(state.activePiece);
  return Object.freeze(state);
}

describe("input and gravity transitions", () => {
  it("rejects inputs and ticks before spawn and prevents replacing an active piece", () => {
    const waiting = Object.freeze(createGame());
    expect(applyAction(waiting, "moveLeft")).toBe(waiting);
    expect(tickGravity(waiting)).toEqual({ state: waiting, clearedLines: 0, penaltyLines: 0 });
    const falling = start("I");
    expect(spawnPiece(falling, "O")).toBe(falling);
  });

  it("steps horizontally and blocks movement at either wall or against a block", () => {
    const state = start("I", boardWith([7, 1, "Z"]));
    expect(applyAction(state, "moveRight")).toBe(state);
    const left = [1, 2, 3].reduce((current) => applyAction(current, "moveLeft"), state);
    const right = [1, 2, 3].reduce((current) => applyAction(current, "moveRight"), start("I"));
    expect(left.activePiece?.column).toBe(0);
    expect(right.activePiece?.column).toBe(6);
    expect(applyAction(left, "moveLeft")).toBe(left);
    expect(applyAction(right, "moveRight")).toBe(right);
    expect(state.activePiece?.column).toBe(3);
  });

  it("rotates clockwise, wraps to spawn orientation and leaves O unchanged", () => {
    const original = start("T");
    let state = original;
    for (const rotation of [1, 2, 3, 0]) {
      state = applyAction(state, "rotate");
      expect(state.activePiece).toEqual({ ...createPiece("T"), rotation });
    }
    expect(state).toEqual(original);
    const square = start("O");
    expect(applyAction(square, "rotate")).toBe(square);
  });

  it("rejects rotations that would hit either wall, the floor, or a settled cell without kicks", () => {
    const vertical = applyAction(start("I"), "rotate");
    const left = Array.from({ length: 5 }).reduce<EngineState>((state) => applyAction(state, "moveLeft"), vertical);
    const right = Array.from({ length: 4 }).reduce<EngineState>((state) => applyAction(state, "moveRight"), vertical);
    const floor = applyAction(start("I"), "hardDrop");
    const blocked = start("T", boardWith([4, 2, "Z"]));

    expect(left.activePiece?.column).toBe(-2);
    expect(right.activePiece?.column).toBe(7);
    for (const state of [left, right, floor, blocked]) expect(applyAction(state, "rotate")).toBe(state);
  });

  it("moves one row per gravity tick and per soft drop, then arms locking on contact", () => {
    const original = start("O", boardWith([4, 4, "I"]));
    const first = tickGravity(original);
    expect(first).toEqual({ state: { ...original, activePiece: { ...createPiece("O"), row: 1 } }, clearedLines: 0, penaltyLines: 0 });
    const landed = applyAction(first.state, "softDrop");
    expect(landed.activePiece?.row).toBe(2);
    expect(landed.lockPending).toBe(true);
    expect(landed.board).toBe(original.board);
    expect(applyAction(landed, "softDrop")).toBe(landed);
    expect(tickGravity(landed).state.board[3]?.[4]).toBe("O");
  });

  it("lands on a gravity tick without locking until the following tick", () => {
    const state = start("O", boardWith([4, 3, "I"]));
    const { state: landed } = tickGravity(state);
    expect(landed.activePiece?.row).toBe(1);
    expect(landed.lockPending).toBe(true);
    expect(landed.board).toBe(state.board);
    const { state: locked } = tickGravity(landed);
    expect(locked.status).toBe("awaitingPiece");
    expect(locked.board[2]?.[4]).toBe("O");
  });

  it("hard-drops to the last legal row and accepts a grounded adjustment without postponing the lock", () => {
    const original = start("O");
    const landed = Object.freeze(applyAction(original, "hardDrop"));
    expect(landed.activePiece?.row).toBe(18);
    expect(landed.lockPending).toBe(true);
    expect(landed.board).toBe(original.board);
    expect(applyAction(landed, "hardDrop")).toBe(landed);
    const adjusted = applyAction(landed, "moveLeft");
    expect(adjusted.lockPending).toBe(true);
    const locked = tickGravity(adjusted);
    expect(locked).toEqual({
      state: { status: "awaitingPiece", board: boardWith([3, 18, "O"], [4, 18, "O"], [3, 19, "O"], [4, 19, "O"]), activePiece: null, lockPending: false },
      clearedLines: 0,
      penaltyLines: 0,
    });
    expect(landed.activePiece).toEqual({ ...createPiece("O"), row: 18 });
    expect(original.board).toEqual(createBoard());
    expect(spawnPiece(locked.state, "J").activePiece).toEqual(createPiece("J"));
  });

  it.each([
    { shape: "O", action: "moveRight", column: 4, row: 19 },
    { shape: "T", action: "rotate", column: 3, row: 14 },
  ] as const)("clears the deadline when $action moves $shape off its support", ({ shape, action, column, row }) => {
    const original = start(shape, boardWith([column, row, "I"]));
    const landed = applyAction(original, "hardDrop");
    const adjusted = applyAction(landed, action);
    expect(landed.lockPending).toBe(true);
    expect(landed.activePiece?.row).toBe(row - 2);
    expect(adjusted.lockPending).toBe(false);
    const { state: next } = tickGravity(adjusted);
    expect(next.activePiece?.row).toBe(row - 1);
    expect(next.board).toBe(original.board);
  });

  it("locks a grounded spawn and detects when it blocks the next shape", () => {
    const spawned = start("O", boardWith([4, 2, "I"]));
    expect(spawned.lockPending).toBe(true);
    const { state: locked } = tickGravity(spawned);
    expect(locked.activePiece).toBeNull();
    expect(locked.board[1]?.[4]).toBe("O");
    expect(spawnPiece(locked, "J").status).toBe("gameOver");
  });

  it("top-outs on a blocked spawn and leaves terminal states unchanged", () => {
    const board = boardWith([4, 0, "Z"]);
    const lost = start("O", board);
    expect(lost).toEqual({ status: "gameOver", board, activePiece: null, lockPending: false });
    expect(spawnPiece(lost, "J")).toBe(lost);
    expect(applyAction(lost, "hardDrop")).toBe(lost);
    expect(tickGravity(lost).state).toBe(lost);
    expect(insertPenaltyLines(lost, 1)).toBe(lost);
  });

  it.each([1, 2, 3, 4])("clears %i completed lines and reports only the outgoing penalties", (count) => {
    const ordinary: readonly Cell[] = Object.freeze(Array<Cell>(10).fill("J").map((cell, column) => column === 5 ? 0 : cell));
    const board = Object.freeze(boardWith().map((line, row) => row >= 20 - count ? ordinary : line));
    const landed = applyAction(applyAction(start("I", board), "rotate"), "hardDrop");
    const { state, clearedLines, penaltyLines } = tickGravity(landed);
    expect(clearedLines).toBe(count);
    expect(penaltyLines).toBe(count - 1);
    expect(state.status).toBe("awaitingPiece");
    expect(state.board.filter((line) => line.some((cell) => cell !== 0))).toHaveLength(4 - count);
    expect(state.board.some((line) => line.includes("penalty"))).toBe(false);
    expect(board[19]).toBe(ordinary);
  });
});

describe("incoming penalties", () => {
  const penaltyRow = Array<Cell>(10).fill("penalty");

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("ignores invalid or empty counts: %s", (count) => {
    const state = start("J");
    expect(insertPenaltyLines(state, count)).toBe(state);
  });

  it("shifts settled rows upward and appends solid, indestructible rows between pieces", () => {
    const board = boardWith([1, 18, "J"], [8, 19, "Z"]);
    const state = Object.freeze({ ...createGame(), board });
    const penalized = insertPenaltyLines(state, 2);
    const expected = boardWith([1, 16, "J"], [8, 17, "Z"]).map((line, row) => row >= 18 ? penaltyRow : line);

    expect(penalized).toEqual({ ...state, board: expected });
    expect(clearLines(penalized.board).clearedLines).toBe(0);
    expect(getSpectrum(penalized.board)).toEqual([2, 4, 2, 2, 2, 2, 2, 2, 3, 2]);
    expect(state.board).toEqual(boardWith([1, 18, "J"], [8, 19, "Z"]));
  });

  it("shifts a grounded piece and its support together without resetting the lock", () => {
    const original = start("O", boardWith([4, 18, "I"]));
    const landed = Object.freeze(applyAction(original, "hardDrop"));
    Object.freeze(landed.activePiece);
    const shifted = insertPenaltyLines(landed, 2);

    expect(shifted.activePiece).toEqual({ ...createPiece("O"), row: 14 });
    expect(shifted.lockPending).toBe(true);
    expect(shifted.board[16]?.[4]).toBe("I");
    expect(shifted.board.slice(-2)).toEqual([penaltyRow, penaltyRow]);
    expect(tickGravity(shifted).state.board[15]?.[4]).toBe("O");
    expect(landed.activePiece).toEqual({ ...createPiece("O"), row: 16 });
    expect(landed.board).toBe(original.board);
  });

  it("allows an active mask origin above the board if all its occupied cells fit", () => {
    const original = start("I");
    const shifted = insertPenaltyLines(original, 1);
    expect(shifted.activePiece).toEqual({ ...createPiece("I"), row: -1 });
    expect(shifted.lockPending).toBe(false);
    expect(tickGravity(shifted).state.activePiece?.row).toBe(0);
  });

  it("top-outs if a penalty pushes settled cells off the top, keeping the shifted final board", () => {
    const original = start("I", boardWith([0, 0, "J"], [1, 18, "Z"]));
    const lost = insertPenaltyLines(original, 1);
    expect(lost).toEqual({
      status: "gameOver",
      activePiece: null,
      lockPending: false,
      board: boardWith([1, 17, "Z"]).map((line, row) => row === 19 ? penaltyRow : line),
    });
    expect(original.board[0]?.[0]).toBe("J");
  });

  it("top-outs if a penalty pushes an occupied active cell off the top", () => {
    const lost = insertPenaltyLines(start("O"), 1);
    expect(lost.status).toBe("gameOver");
    expect(lost.activePiece).toBeNull();
    expect(lost.board[19]).toEqual(penaltyRow);
  });

  it("keeps the board dimensions when more penalty rows arrive than the board can hold", () => {
    const lost = insertPenaltyLines(createGame(), 21);
    expect(lost.status).toBe("gameOver");
    expect(lost.board).toEqual(Array(20).fill(penaltyRow));
  });
});
