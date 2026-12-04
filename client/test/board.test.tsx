import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  TETRIMINOS,
  getPieceCells,
  type ActivePiece,
  type Board as BoardGrid,
  type Cell,
  type Rotation,
} from "@red-tetris/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Board, projectBoardCells } from "../src/components/Board";

function createEmptyBoard(): Cell[][] {
  return Array.from({ length: BOARD_HEIGHT }, () =>
    Array.from({ length: BOARD_WIDTH }, (): Cell => 0),
  );
}

describe("Board", () => {
  it("renders exactly 200 cells for an empty or null board", () => {
    const html = renderToStaticMarkup(<Board board={null} activePiece={null} />);
    const cellMatches = html.match(/class="board-cell /g) ?? [];
    const emptyMatches = html.match(/cell-empty/g) ?? [];

    expect(cellMatches).toHaveLength(BOARD_WIDTH * BOARD_HEIGHT);
    expect(emptyMatches).toHaveLength(200);
    expect(html).not.toMatch(/<(canvas|svg|table)\b/i);
  });

  it("renders settled Tetrimino cells and penalty cells distinctly", () => {
    const board = createEmptyBoard();
    board[18][0] = "T";
    board[18][1] = "I";
    board[19].fill("penalty");

    const html = renderToStaticMarkup(<Board board={board} activePiece={null} />);

    expect(html).toContain('data-row="18" data-col="0" data-cell="T"');
    expect(html).toContain("cell-piece cell-piece-t cell-settled");
    expect(html).toContain('data-row="18" data-col="1" data-cell="I"');
    expect(html).toContain("cell-piece cell-piece-i cell-settled");
    expect(html.match(/cell-penalty/g) ?? []).toHaveLength(10);
  });

  it("projects all 7 Tetriminos across all 28 rotation states using shared getPieceCells", () => {
    const rotations: readonly Rotation[] = [0, 1, 2, 3];

    for (const shape of TETRIMINOS) {
      for (const rotation of rotations) {
        const piece: ActivePiece = { shape, rotation, column: 3, row: 5 };
        const expectedCells = getPieceCells(piece);
        const projected = projectBoardCells(null, piece);
        const activeProjected = projected.filter((cell) => cell.isActive);

        expect(activeProjected).toHaveLength(expectedCells.length);
        for (const pos of expectedCells) {
          const match = activeProjected.find(
            (cell) => cell.row === pos.row && cell.column === pos.column,
          );
          expect(match).toBeDefined();
          expect(match?.value).toBe(shape);
        }
      }
    }
  });

  it("clips active piece cells outside visible board boundaries and preserves settled/penalty cells", () => {
    const board = createEmptyBoard();
    board[0][0] = "J";
    board[1][0] = "penalty";

    // Place I piece horizontally at row 0, column -1 so one cell is out of bounds (col -1)
    // and col 0 overlaps settled "J"
    const piece: ActivePiece = { shape: "I", rotation: 0, column: -1, row: -1 };
    const snapshotBefore: BoardGrid = board.map((row) => [...row]);

    const html = renderToStaticMarkup(<Board board={board} activePiece={piece} />);

    // Settled cell at (0, 0) and penalty at (1, 0) remain preserved
    expect(html).toContain('data-row="0" data-col="0" data-cell="J"');
    expect(html).toContain('data-row="1" data-col="0" data-cell="penalty"');
    // Visible active cells of I at row 0: columns 1 and 2
    expect(html).toContain('data-row="0" data-col="1" data-cell="I" data-active="true"');
    expect(html).toContain('data-row="0" data-col="2" data-cell="I" data-active="true"');
    // Still exactly 200 cells total
    expect(html.match(/class="board-cell /g) ?? []).toHaveLength(200);
    // Input board was not mutated
    expect(board).toEqual(snapshotBefore);
  });
});
