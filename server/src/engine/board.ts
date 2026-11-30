import { BOARD_HEIGHT, BOARD_WIDTH, type ActivePiece, type Board, type Cell } from "@red-tetris/shared";
import { getPieceCells } from "./pieces.ts";

function emptyRow(): readonly Cell[] {
  return Array<Cell>(BOARD_WIDTH).fill(0);
}

export function createBoard(): Board {
  return Array.from({ length: BOARD_HEIGHT }, emptyRow);
}

export function canPlace(board: Board, piece: ActivePiece): boolean {
  return getPieceCells(piece).every(({ column, row }) => board[row]?.[column] === 0);
}

export function placePiece(board: Board, piece: ActivePiece): Board {
  const cells = getPieceCells(piece);
  return board.map((line, row) => {
    const onRow = cells.filter((cell) => cell.row === row);
    return onRow.length === 0 ? line : line.map((cell, column) =>
      onRow.some((position) => position.column === column) ? piece.shape : cell,
    );
  });
}

export function clearLines(board: Board): { readonly board: Board; readonly clearedLines: number } {
  const remaining = board.filter((line) => line.some((cell) => cell === 0 || cell === "penalty"));
  const clearedLines = BOARD_HEIGHT - remaining.length;
  if (clearedLines === 0) return { board, clearedLines };

  return { board: [...Array.from({ length: clearedLines }, emptyRow), ...remaining], clearedLines };
}

export function getSpectrum(board: Board): readonly number[] {
  return Array.from({ length: BOARD_WIDTH }, (_, column) => {
    const highest = board.findIndex((line) => line[column] !== 0);
    return highest === -1 ? 0 : BOARD_HEIGHT - highest;
  });
}
