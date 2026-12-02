import type { ClientToServerEvents, ServerToClientEvents } from "@red-tetris/shared";
import { io, type Socket } from "socket.io-client";

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createGameSocket(): GameSocket {
  return io({ autoConnect: false });
}
