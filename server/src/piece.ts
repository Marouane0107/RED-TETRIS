import { TETRIMINOS, type ActivePiece, type Tetrimino } from "@red-tetris/shared";
import { createPiece } from "./engine/pieces.ts";

export class Piece {
  readonly initial: ActivePiece;

  constructor(shape: Tetrimino) {
    this.initial = Object.freeze(createPiece(shape));
  }
}

export type PieceAt = (index: number) => Piece;

export function createPieceSequence(random: () => number): PieceAt {
  const sequence: Piece[] = [];

  return (index) => {
    while (sequence.length <= index) {
      const bag = [...TETRIMINOS];
      for (let last = bag.length - 1; last > 0; last--) {
        const swap = Math.floor(random() * (last + 1));
        [bag[last], bag[swap]] = [bag[swap]!, bag[last]!];
      }
      sequence.push(...bag.map((shape) => new Piece(shape)));
    }
    return sequence[index]!;
  };
}
