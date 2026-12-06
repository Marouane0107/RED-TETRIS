import { randomUUID } from "node:crypto";
import type {
  GameResult, JoinRoomSuccess, PlayerActionRequest, PlayerGameState, Reply, RequestErrorCode, RoomMode, RoomName, RoomState, RoundId, Ruleset, SpectrumState,
} from "@red-tetris/shared";
import { getSpectrum } from "./engine/index.ts";
import { createPieceSequence, type PieceAt } from "./piece.ts";
import { Player } from "./player.ts";
import type { RecordedScore } from "./scores.ts";

const GRAVITY_MS = { classic: 500, speed: 250, invisible: 500 } as const satisfies Record<Ruleset, number>;

type RunningRound = {
  readonly phase: "running";
  readonly id: RoundId;
  readonly mode: RoomMode;
  readonly ruleset: Ruleset;
  readonly participants: readonly string[];
  readonly pieceAt: PieceAt;
};
type Round = RunningRound | { readonly phase: "finished"; readonly result: GameResult; readonly ruleset: Ruleset };

export interface GameOutput {
  scores?: (entries: readonly RecordedScore[]) => void;
  room: (recipients: string[], state: RoomState) => void;
  player: (state: PlayerGameState) => void;
  spectra: (recipient: string, state: SpectrumState) => void;
  result: (recipients: string[], result: GameResult) => void;
}

export function reject(code: RequestErrorCode, message: string): Extract<Reply, { ok: false }> {
  return { ok: false, error: { code, message } };
}

export class Game {
  readonly room: RoomName;
  readonly #output: GameOutput;
  readonly #random: () => number;
  readonly #players = new Map<string, Player>();
  #round: Round | null = null;
  #nextRuleset: Ruleset = "classic";
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor(room: RoomName, output: GameOutput, random = Math.random) {
    this.room = room;
    this.#output = output;
    this.#random = random;
  }

  get empty(): boolean {
    return this.#players.size === 0;
  }

  join(socketId: string, name: string): Reply<JoinRoomSuccess> {
    if (this.#players.has(socketId)) return reject("ALREADY_JOINED", "This socket has already joined a room.");
    if (this.#round?.phase === "running") return reject("ROUND_RUNNING", "Wait for the current round to finish.");
    for (const player of this.#players.values()) {
      if (player.identity.name === name) return reject("NAME_TAKEN", "That player name is already in use in this room.");
    }

    const player = new Player(socketId, name, this.room);
    this.#players.set(socketId, player);
    return { ok: true, player: player.identity, room: this.roomSnapshot(), result: this.#round?.result ?? null };
  }

  remove(socketId: string): void {
    if (!this.#players.delete(socketId)) return;
    if (this.empty) {
      this.#stopGravity();
      this.#round = null;
      this.#nextRuleset = "classic";
      return;
    }
    if (this.#round?.phase === "running" && this.#checkWinner(this.#round)) {
      this.#publishFinish();
      return;
    }
    this.publishRoom();
    this.publishSpectra();
  }

  selectRuleset(socketId: string, ruleset: Ruleset): Reply {
    if (!this.#players.has(socketId)) return reject("NOT_JOINED", "Join a room first.");
    if (socketId !== this.#hostId()) return reject("NOT_HOST", "Only the host can choose a ruleset.");
    if (this.#round?.phase === "running") return reject("INVALID_PHASE", "Choose a ruleset between rounds.");
    this.#nextRuleset = ruleset;
    return { ok: true };
  }

  begin(socketId: string, expectedPhase: "lobby" | "finished"): Reply<{ roundId: RoundId }> {
    const player = this.#players.get(socketId);
    if (!player) return reject("NOT_JOINED", "Join a room first.");
    if (socketId !== this.#hostId()) return reject("NOT_HOST", "Only the host can start or restart a round.");
    if ((this.#round?.phase ?? "lobby") !== expectedPhase) {
      return reject("INVALID_PHASE", "This command is not available in the current room phase.");
    }
    const round: RunningRound = {
      phase: "running",
      id: randomUUID(),
      mode: this.#players.size === 1 ? "solo" : "multiplayer",
      ruleset: this.#nextRuleset,
      participants: [...this.#players.keys()],
      pieceAt: createPieceSequence(this.#random),
    };
    for (const participant of this.#players.values()) participant.reset(round.id, round.pieceAt, round.ruleset);
    this.#round = round;
    this.#timer = setInterval(() => this.#tick(round), GRAVITY_MS[round.ruleset]);
    return { ok: true, roundId: round.id };
  }

  act(socketId: string, request: PlayerActionRequest): Reply {
    const player = this.#players.get(socketId);
    if (!player) return reject("NOT_JOINED", "Join a room first.");
    const round = this.#round;
    if (!round) return reject("INVALID_PHASE", "No round has started.");
    const roundId = round.phase === "running" ? round.id : round.result.roundId;
    if (request.roundId !== roundId) return reject("STALE_ROUND", "This action targets a different round.");
    if (player.snapshot()?.status === "eliminated") return reject("PLAYER_ELIMINATED", "This player has been eliminated.");
    if (round.phase !== "running") return reject("INVALID_PHASE", "No round is running.");
    return player.act(request.action) ? { ok: true } : reject("ACTION_BLOCKED", "This action cannot move the current piece.");
  }

  roomSnapshot(): RoomState {
    const common = {
      room: this.room,
      hostId: this.#hostId(),
      ...(this.#nextRuleset === "classic" ? {} : { nextRuleset: this.#nextRuleset }),
      players: Array.from(this.#players.values(), (player) => ({
        ...player.identity,
        status: this.#playerSnapshot(player)?.status ?? "waiting" as const,
      })),
    };
    if (!this.#round) return { ...common, phase: "lobby", mode: null, roundId: null };
    const roundId = this.#round.phase === "running" ? this.#round.id : this.#round.result.roundId;
    const mode = this.#round.phase === "running" ? this.#round.mode : this.#round.result.mode;
    const { phase, ruleset } = this.#round;
    return { ...common, phase, mode, roundId, ...(ruleset === "classic" ? {} : { ruleset }) };
  }

  publishRoom(): void {
    this.#output.room([...this.#players.keys()], this.roomSnapshot());
  }

  publishPlayer(socketId: string): void {
    const player = this.#players.get(socketId);
    const state = player && this.#playerSnapshot(player);
    if (state) this.#output.player(state);
  }

  publishPlayers(): void {
    for (const socketId of this.#players.keys()) this.publishPlayer(socketId);
  }

  publishSpectra(recipient?: string): void {
    const round = this.#round;
    if (!round) return;
    const roundId = round.phase === "running" ? round.id : round.result.roundId;
    const mode = round.phase === "running" ? round.mode : round.result.mode;
    const opponents = mode === "solo" ? [] : Array.from(this.#players.values()).flatMap((player) => {
      const state = player.snapshot();
      return state?.roundId === roundId ? [{ ...player.identity, heights: getSpectrum(state.board) }] : [];
    });
    for (const socketId of recipient === undefined ? this.#players.keys() : [recipient]) {
      this.#output.spectra(socketId, { roundId, opponents: opponents.filter(({ id }) => id !== socketId) });
    }
  }

  #playerSnapshot(player: Player): PlayerGameState | null {
    const state = player.snapshot();
    if (!state) return null;
    if (this.#round?.phase === "running" && this.#round.ruleset === "invisible") {
      return { ...state, activePiece: null };
    }
    if (this.#round?.phase !== "finished") return state;
    const { result } = this.#round;
    return result.mode === "multiplayer" && result.winner.id === state.playerId
      ? { ...state, status: "won", activePiece: null }
      : state;
  }

  #hostId(): string {
    return this.#players.keys().next().value!;
  }

  #tick(round: RunningRound): void {
    if (this.#round !== round) return;

    const updated = new Set<string>();
    let boardChanged = false;
    let eliminated = false;
    for (const socketId of round.participants) {
      const player = this.#players.get(socketId);
      const before = player?.snapshot();
      if (!player || before?.status !== "playing") continue;

      const penalties = player.tick(round.pieceAt);
      const after = player.snapshot()!;
      updated.add(socketId);
      boardChanged ||= after.board !== before.board;
      if (after.status === "eliminated") {
        eliminated = true;
        if (round.mode === "solo") {
          this.#finish(round, { roundId: round.id, mode: "solo", eliminatedPlayerId: socketId });
          return;
        }
        if (this.#checkWinner(round)) break;
      }

      if (round.mode !== "multiplayer" || penalties === 0) continue;
      for (const opponentId of round.participants) {
        if (opponentId === socketId) continue;
        const opponent = this.#players.get(opponentId);
        if (!opponent || opponent.snapshot()?.status !== "playing") continue;
        opponent.penalize(penalties);
        updated.add(opponentId);
        boardChanged = true;
        if (opponent.snapshot()?.status === "eliminated") {
          eliminated = true;
          if (this.#checkWinner(round)) break;
        }
      }
      if (this.#round !== round) break;
    }

    if (this.#round !== round) {
      this.#publishFinish();
      return;
    }
    for (const socketId of updated) this.publishPlayer(socketId);
    if (eliminated) this.publishRoom();
    if (boardChanged || eliminated) this.publishSpectra();
  }

  #checkWinner(round: RunningRound): boolean {
    if (round.mode !== "multiplayer") return false;

    const survivors = Array.from(this.#players.values()).filter((player) => player.snapshot()?.status === "playing");
    if (survivors.length !== 1) return false;

    this.#end(round, { roundId: round.id, mode: "multiplayer", winner: survivors[0]!.identity });
    return true;
  }

  #end(round: RunningRound, result: GameResult): void {
    this.#stopGravity();
    this.#round = { phase: "finished", result, ruleset: round.ruleset };
    const { id: roundId, ruleset, mode } = round;
    if (ruleset === "classic" || !this.#output.scores) return;

    const finishedAt = new Date().toISOString();
    const entries = round.participants.flatMap((playerId) => {
      const player = this.#players.get(playerId);
      const score = player?.snapshot()?.score;
      return player && score !== undefined && score > 0
        ? [{ playerId, playerName: player.identity.name, score, roundId, ruleset, mode, finishedAt }]
        : [];
    });
    if (entries.length) this.#output.scores(entries);
  }

  #finish(round: RunningRound, result: GameResult): void {
    this.#end(round, result);
    this.#publishFinish();
  }

  #publishFinish(): void {
    if (this.#round?.phase !== "finished") return;
    this.publishPlayers();
    this.publishRoom();
    this.publishSpectra();
    this.#output.result([...this.#players.keys()], this.#round.result);
  }

  #stopGravity(): void {
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
  }
}
