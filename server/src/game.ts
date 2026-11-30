import { randomUUID } from "node:crypto";
import type {
  GameResult, JoinRoomSuccess, PlayerActionRequest, PlayerGameState, Reply, RequestErrorCode, RoomName, RoomState, RoundId,
} from "@red-tetris/shared";
import { createPieceSequence, type PieceAt } from "./piece.ts";
import { Player } from "./player.ts";

const GRAVITY_MS = 500;

type SoloResult = Extract<GameResult, { mode: "solo" }>;
type RunningRound = { readonly phase: "running"; readonly id: RoundId; readonly pieceAt: PieceAt };
type Round = RunningRound | { readonly phase: "finished"; readonly result: SoloResult };

export interface GameOutput {
  room: (recipients: string[], state: RoomState) => void;
  player: (state: PlayerGameState) => void;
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
    } else {
      this.publishRoom();
    }
  }

  begin(socketId: string, expectedPhase: "lobby" | "finished"): Reply<{ roundId: RoundId }> {
    const player = this.#players.get(socketId);
    if (!player) return reject("NOT_JOINED", "Join a room first.");
    if (socketId !== this.#hostId()) return reject("NOT_HOST", "Only the host can start or restart a round.");
    if ((this.#round?.phase ?? "lobby") !== expectedPhase) {
      return reject("INVALID_PHASE", "This command is not available in the current room phase.");
    }
    if (this.#players.size !== 1) return reject("INVALID_PHASE", "Only solo rounds are available in this phase.");

    const round: RunningRound = { phase: "running", id: randomUUID(), pieceAt: createPieceSequence(this.#random) };
    player.reset(round.id, round.pieceAt);
    this.#round = round;
    this.#timer = setInterval(() => this.#tick(round, player), GRAVITY_MS);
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
      players: Array.from(this.#players.values(), (player) => ({
        ...player.identity,
        status: player.snapshot()?.status ?? "waiting" as const,
      })),
    };
    if (!this.#round) return { ...common, phase: "lobby", mode: null, roundId: null };
    const roundId = this.#round.phase === "running" ? this.#round.id : this.#round.result.roundId;
    return { ...common, phase: this.#round.phase, mode: "solo", roundId };
  }

  publishRoom(): void {
    this.#output.room([...this.#players.keys()], this.roomSnapshot());
  }

  publishPlayer(socketId: string): void {
    const state = this.#players.get(socketId)?.snapshot();
    if (state) this.#output.player(state);
  }

  #hostId(): string {
    return this.#players.keys().next().value!;
  }

  #tick(round: RunningRound, player: Player): void {
    if (this.#round !== round) return;

    player.tick(round.pieceAt);
    const state = player.snapshot()!;
    if (state.status === "eliminated") {
      const result: SoloResult = { roundId: round.id, mode: "solo", eliminatedPlayerId: player.identity.id };
      this.#stopGravity();
      this.#round = { phase: "finished", result };
      this.#output.player(state);
      this.publishRoom();
      this.#output.result([...this.#players.keys()], result);
    } else {
      this.#output.player(state);
    }
  }

  #stopGravity(): void {
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
  }
}
