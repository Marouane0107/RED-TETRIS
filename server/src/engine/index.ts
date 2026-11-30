import { BOARD_HEIGHT, BOARD_WIDTH, type ActivePiece, type Board, type Cell, type PlayerAction, type Rotation, type Tetrimino } from "@red-tetris/shared";
import { canPlace, clearLines, createBoard, placePiece } from "./board.ts";
import { createPiece } from "./pieces.ts";

export { createBoard, getSpectrum } from "./board.ts";
export { getPieceCells } from "./pieces.ts";

type FallingState = {
  readonly status: "falling";
  readonly board: Board;
  readonly activePiece: ActivePiece;
  readonly lockPending: boolean;
};

export type EngineState = FallingState | {
  readonly status: "awaitingPiece" | "gameOver";
  readonly board: Board;
  readonly activePiece: null;
  readonly lockPending: false;
};

export interface GravityResult {
  readonly state: EngineState;
  readonly clearedLines: number;
  readonly penaltyLines: number;
}

export function createGame(): EngineState {
  return { status: "awaitingPiece", board: createBoard(), activePiece: null, lockPending: false };
}

function gameOver(board: Board): EngineState {
  return { status: "gameOver", board, activePiece: null, lockPending: false };
}

function moveDown(piece: ActivePiece): ActivePiece {
  return { ...piece, row: piece.row + 1 };
}

function withPiece(board: Board, activePiece: ActivePiece): FallingState {
  return { status: "falling", board, activePiece, lockPending: !canPlace(board, moveDown(activePiece)) };
}

export function spawnPiece(state: EngineState, shape: Tetrimino): EngineState {
  if (state.status !== "awaitingPiece") return state;

  const piece = createPiece(shape);
  return canPlace(state.board, piece) ? withPiece(state.board, piece) : gameOver(state.board);
}

function dropToBottom(board: Board, piece: ActivePiece): ActivePiece {
  let landing = piece;
  let candidate = moveDown(landing);
  while (canPlace(board, candidate)) {
    landing = candidate;
    candidate = moveDown(landing);
  }
  return landing;
}

function actionTarget(state: FallingState, action: PlayerAction): ActivePiece {
  const { activePiece: piece, board } = state;
  switch (action) {
    case "moveLeft": return { ...piece, column: piece.column - 1 };
    case "moveRight": return { ...piece, column: piece.column + 1 };
    case "rotate": return piece.shape === "O" ? piece : { ...piece, rotation: ((piece.rotation + 1) % 4) as Rotation };
    case "softDrop": return moveDown(piece);
    case "hardDrop": return dropToBottom(board, piece);
  }
}

export function applyAction(state: EngineState, action: PlayerAction): EngineState {
  if (state.status !== "falling") return state;

  const target = actionTarget(state, action);
  if (target === state.activePiece || !canPlace(state.board, target)) return state;
  return withPiece(state.board, target);
}

export function tickGravity(state: EngineState): GravityResult {
  if (state.status !== "falling") return { state, clearedLines: 0, penaltyLines: 0 };
  if (!state.lockPending) {
    return { state: withPiece(state.board, moveDown(state.activePiece)), clearedLines: 0, penaltyLines: 0 };
  }

  const { board, clearedLines } = clearLines(placePiece(state.board, state.activePiece));
  return {
    state: { status: "awaitingPiece", board, activePiece: null, lockPending: false },
    clearedLines,
    penaltyLines: Math.max(0, clearedLines - 1),
  };
}

export function insertPenaltyLines(state: EngineState, count: number): EngineState {
  if (!Number.isSafeInteger(count) || count <= 0 || state.status === "gameOver") return state;

  const shift = Math.min(count, BOARD_HEIGHT);
  const board = [
    ...state.board.slice(shift),
    ...Array.from({ length: shift }, () => Array<Cell>(BOARD_WIDTH).fill("penalty")),
  ];
  if (count > BOARD_HEIGHT || state.board.slice(0, shift).some((line) => line.some((cell) => cell !== 0))) {
    return gameOver(board);
  }
  if (state.status !== "falling") return { ...state, board };

  const piece = { ...state.activePiece, row: state.activePiece.row - shift };
  return canPlace(board, piece) ? withPiece(board, piece) : gameOver(board);
}
