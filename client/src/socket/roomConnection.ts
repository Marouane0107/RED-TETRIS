import type { PlayerAction, Reply, RoundId, Ruleset } from "@red-tetris/shared";
import type { ClientAction, PendingCommand } from "../state/gameReducer";
import type { GameSocket } from "./socketClient";

export const ACK_TIMEOUT_MS = 2000;

export type DispatchAction = (action: ClientAction) => void;

export interface RoomConnectionOptions {
  readonly socket: GameSocket;
  readonly room: string;
  readonly playerName: string;
  readonly dispatch: DispatchAction;
  readonly ackTimeoutMs?: number;
}

export interface RoomConnectionController {
  readonly dispose: () => void;
  readonly start: () => void;
  readonly restart: () => void;
  readonly selectRuleset: (ruleset: Ruleset) => void;
  readonly act: (roundId: RoundId, action: PlayerAction) => void;
}

/**
 * Wires one Socket.IO connection to the reducer. Registers every server
 * listener before connecting, joins the room on each connect, and returns a
 * controller whose start/restart commands share the connection's lifecycle.
 * All async callbacks are guarded by a `disposed` flag so a late ack from a
 * stale socket or route can never update a newer session.
 */
export function connectToRoom(options: RoomConnectionOptions): RoomConnectionController {
  const { socket, room, playerName, dispatch, ackTimeoutMs = ACK_TIMEOUT_MS } = options;
  let disposed = false;
  let connected = false;
  let commandPending = false;
  let joinGeneration = 0;

  const join = (): void => {
    if (disposed) return;
    const generation = ++joinGeneration;
    dispatch({ type: "admission:joining" });
    socket
      .timeout(ackTimeoutMs)
      .emitWithAck("room:join", { room, playerName })
      .then((reply) => {
        if (disposed || generation !== joinGeneration) return;
        if (reply.ok) {
          dispatch({ type: "room:joined", player: reply.player, room: reply.room, result: reply.result });
        } else {
          dispatch({ type: "admission:rejected", error: reply.error });
        }
      })
      .catch(() => {
        if (disposed || generation !== joinGeneration) return;
        dispatch({ type: "admission:timeout" });
      });
  };

  const act = (roundId: RoundId, action: PlayerAction): void => {
    if (disposed || !connected) return;
    // Fire-and-forget: authoritative snapshots, not acknowledgements, drive the
    // board. A timeout does not prove the action failed, so it is never retried;
    // a late ack from an older round or connection cannot change any state here.
    socket.timeout(ackTimeoutMs).emitWithAck("player:action", { roundId, action }).catch(() => {
      // Swallow accepted, rejected, and timed-out acknowledgements.
    });
  };

  const send = (command: PendingCommand, emit: () => Promise<Reply>): void => {
    if (disposed || !connected || commandPending) return;
    const generation = joinGeneration;
    commandPending = true;
    dispatch({ type: "command:started", command });
    emit()
      .then((reply) => {
        if (disposed || generation !== joinGeneration) return;
        commandPending = false;
        dispatch({ type: "command:finished" });
        if (!reply.ok) dispatch({ type: "request:error", error: reply.error });
      })
      .catch(() => {
        if (disposed || generation !== joinGeneration) return;
        commandPending = false;
        dispatch({ type: "command:finished" });
        dispatch({ type: "command:timeout" });
      });
  };

  const disconnect = (error: string): void => {
    if (disposed) return;
    connected = false;
    commandPending = false;
    joinGeneration++;
    dispatch({ type: "connection:disconnected", error });
  };

  socket.on("connect", () => {
    if (disposed) return;
    connected = true;
    commandPending = false;
    dispatch({ type: "connection:connected" });
    join();
  });
  socket.on("connect_error", (error) => disconnect(error.message));
  socket.on("disconnect", disconnect);
  socket.on("room:state", (roomState) => {
    if (disposed) return;
    dispatch({ type: "room:updated", room: roomState });
  });
  socket.on("player:state", (state) => {
    if (disposed) return;
    dispatch({ type: "player:updated", state });
  });
  socket.on("opponents:spectra", (spectra) => {
    if (disposed) return;
    dispatch({ type: "spectra:updated", spectra });
  });
  socket.on("game:result", (result) => {
    if (disposed) return;
    dispatch({ type: "game:finished", result });
  });

  socket.connect();

  return {
    dispose: () => {
      disposed = true;
      socket.removeAllListeners();
      socket.disconnect();
    },
    start: () => send("start", () => socket.timeout(ackTimeoutMs).emitWithAck("game:start")),
    restart: () => send("restart", () => socket.timeout(ackTimeoutMs).emitWithAck("game:restart")),
    selectRuleset: (ruleset) => send("ruleset", () => socket.timeout(ackTimeoutMs).emitWithAck("room:ruleset", { ruleset })),
    act,
  };
}
