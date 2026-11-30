import type { ActivePiece, Tetrimino } from "@red-tetris/shared";

const spawnOffsets = {
  I: [[0, 1], [1, 1], [2, 1], [3, 1]],
  J: [[0, 0], [0, 1], [1, 1], [2, 1]],
  L: [[2, 0], [0, 1], [1, 1], [2, 1]],
  O: [[1, 0], [2, 0], [1, 1], [2, 1]],
  S: [[1, 0], [2, 0], [0, 1], [1, 1]],
  T: [[1, 0], [0, 1], [1, 1], [2, 1]],
  Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
} as const satisfies Record<Tetrimino, readonly (readonly [number, number])[]>;

type Position = Pick<ActivePiece, "column" | "row">;

export function createPiece(shape: Tetrimino): ActivePiece {
  return { shape, rotation: 0, column: 3, row: 0 };
}

export function getPieceCells(piece: ActivePiece): readonly Position[] {
  const pivot = piece.shape === "I" ? 1.5 : 1;
  const turns = piece.shape === "O" ? 0 : piece.rotation;

  return spawnOffsets[piece.shape].map(([offsetColumn, offsetRow]) => {
    let column: number = offsetColumn;
    let row: number = offsetRow;
    for (let turn = 0; turn < turns; turn++) {
      [column, row] = [2 * pivot - row, column];
    }
    return { column: column + piece.column, row: row + piece.row };
  });
}
