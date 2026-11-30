import type { PlayerAction, PlayerGameState, PlayerIdentity, RoomName, RoundId } from "@red-tetris/shared";
import { applyAction, createGame, insertPenaltyLines, spawnPiece, tickGravity, type EngineState } from "./engine/index.ts";
import type { PieceAt } from "./piece.ts";

export class Player {
  readonly identity: PlayerIdentity;
  readonly room: RoomName;
  #round: { id: RoundId; state: EngineState; pieceIndex: number } | null = null;

  constructor(socketId: string, name: string, room: RoomName) {
    this.identity = Object.freeze({ id: socketId, name });
    this.room = room;
  }

  reset(roundId: RoundId, pieceAt: PieceAt): void {
    this.#round = { id: roundId, state: spawnPiece(createGame(), pieceAt(0).initial.shape), pieceIndex: 0 };
  }

  act(action: PlayerAction): boolean {
    const round = this.#round;
    if (!round) return false;

    const next = applyAction(round.state, action);
    if (next === round.state) return false;
    round.state = next;
    return true;
  }

  tick(pieceAt: PieceAt): number {
    const round = this.#round;
    if (!round || round.state.status !== "falling") return 0;

    const { state, penaltyLines } = tickGravity(round.state);
    round.state = state;
    if (state.status === "awaitingPiece") {
      const nextIndex = round.pieceIndex + 1;
      round.state = spawnPiece(state, pieceAt(nextIndex).initial.shape);
      if (round.state.status === "falling") round.pieceIndex = nextIndex;
    }
    return penaltyLines;
  }

  penalize(count: number): void {
    const round = this.#round;
    if (round?.state.status === "falling") round.state = insertPenaltyLines(round.state, count);
  }

  snapshot(): (PlayerGameState & { status: "playing" | "eliminated" }) | null {
    const round = this.#round;
    if (!round) return null;

    return {
      roundId: round.id,
      playerId: this.identity.id,
      board: round.state.board,
      activePiece: round.state.activePiece,
      pieceIndex: round.pieceIndex,
      status: round.state.status === "gameOver" ? "eliminated" : "playing",
    };
  }
}
