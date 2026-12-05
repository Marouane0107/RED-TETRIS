import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  getPieceCells,
  type ActivePiece,
  type Board as BoardGrid,
  type Cell,
} from "@red-tetris/shared";

export interface DisplayCell {
  readonly row: number;
  readonly column: number;
  readonly value: Cell;
  readonly isActive: boolean;
}

export interface BoardProps {
  readonly board: BoardGrid | null;
  readonly activePiece: ActivePiece | null;
}

function toCellKey(row: number, column: number): string {
  return `${row}:${column}`;
}

export function projectBoardCells(
  board: BoardGrid | null,
  activePiece: ActivePiece | null,
): readonly DisplayCell[] {
  const activePositions = new Set<string>();

  if (activePiece !== null) {
    for (const { row, column } of getPieceCells(activePiece)) {
      if (
        Number.isInteger(row) &&
        Number.isInteger(column) &&
        row >= 0 &&
        row < BOARD_HEIGHT &&
        column >= 0 &&
        column < BOARD_WIDTH
      ) {
        activePositions.add(toCellKey(row, column));
      }
    }
  }

  const cells: DisplayCell[] = [];

  for (let row = 0; row < BOARD_HEIGHT; row += 1) {
    const sourceRow = board?.[row];
    for (let column = 0; column < BOARD_WIDTH; column += 1) {
      const settledValue: Cell = sourceRow?.[column] ?? 0;
      const isActive =
        settledValue === 0 &&
        activePiece !== null &&
        activePositions.has(toCellKey(row, column));

      cells.push({
        row,
        column,
        value: isActive ? activePiece.shape : settledValue,
        isActive,
      });
    }
  }

  return cells;
}

function getCellClassName(cell: DisplayCell): string {
  if (cell.value === 0) {
    return "board-cell cell-empty";
  }
  if (cell.value === "penalty") {
    return "board-cell cell-penalty";
  }
  const activeClass = cell.isActive ? " cell-active" : " cell-settled";
  return `board-cell cell-piece cell-piece-${cell.value.toLowerCase()}${activeClass}`;
}

export function Board({ board, activePiece }: BoardProps) {
  const cells = projectBoardCells(board, activePiece);

  return (
    <div
      className="tetris-board"
      aria-label="Tetris playfield"
      data-board-width={BOARD_WIDTH}
      data-board-height={BOARD_HEIGHT}
    >
      {cells.map((cell) => (
        <div
          key={toCellKey(cell.row, cell.column)}
          className={getCellClassName(cell)}
          data-row={cell.row}
          data-col={cell.column}
          data-cell={String(cell.value)}
          data-active={cell.isActive ? "true" : undefined}
        />
      ))}
    </div>
  );
}
