import type { ActivePiece, Tetrimino } from "@red-tetris/shared";

export { getPieceCells } from "@red-tetris/shared";

export function createPiece(shape: Tetrimino): ActivePiece {
  return { shape, rotation: 0, column: 3, row: 0 };
}
