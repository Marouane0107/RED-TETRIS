import type {
  ClientToServerEvents, JoinRoomRequest, PlayerAction, PlayerActionRequest, Reply, ServerToClientEvents,
} from "@red-tetris/shared";
import type { Server } from "socket.io";
import { Game, reject, type GameOutput } from "./game.ts";

type GameServer = Server<ClientToServerEvents, ServerToClientEvents>;

const actions = new Set<PlayerAction>(["moveLeft", "moveRight", "rotate", "softDrop", "hardDrop"]);
const reservedRooms = new Set(["assets", "socket.io"]);

function hasFields<Fields extends string>(value: unknown, ...fields: Fields[]): value is Record<Fields, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));
}

function parseName(value: unknown): string | null {
  if (typeof value !== "string" || /[\\/\p{Cc}]/u.test(value)) return null;
  const name = value.trim();
  if (name.length === 0 || name.length > 32 || name === "." || name === "..") return null;
  return name;
}

function parseJoin(value: unknown): JoinRoomRequest | null {
  if (!hasFields(value, "room", "playerName")) return null;
  const room = parseName(value.room);
  const playerName = parseName(value.playerName);
  if (!room || !playerName || reservedRooms.has(room.toLowerCase())) return null;
  return { room, playerName };
}

function isAction(value: unknown): value is PlayerAction {
  return typeof value === "string" && actions.has(value as PlayerAction);
}

function parseAction(value: unknown): PlayerActionRequest | null {
  if (!hasFields(value, "roundId", "action")) return null;
  const { roundId, action } = value;
  if (typeof roundId !== "string" || !/^[^\s\p{Cc}]{1,128}$/u.test(roundId) || !isAction(action)) return null;
  return { roundId, action };
}

function receive(count: number, handle: (payload: unknown, ack: (reply: Reply) => void) => void) {
  return (...args: unknown[]) => {
    const ack = args.pop();
    if (typeof ack !== "function") return;
    if (args.length !== count) {
      ack(reject("INVALID_REQUEST", "Unexpected arguments for this command."));
      return;
    }
    handle(args[0], (reply) => ack(reply));
  };
}

export function registerRooms(io: GameServer, random = Math.random, scores?: GameOutput["scores"]): void {
  const rooms = new Map<string, Game>();
  const output: GameOutput = {
    scores,
    room: (recipients, state) => io.to(recipients).emit("room:state", state),
    player: (state) => io.to(state.playerId).emit("player:state", state),
    spectra: (recipient, state) => io.to(recipient).emit("opponents:spectra", state),
    result: (recipients, result) => io.to(recipients).emit("game:result", result),
  };

  io.on("connection", (socket) => {
    let membership: Game | null = null;

    socket.on("room:join", receive(1, (payload, ack) => {
      const request = parseJoin(payload);
      if (!request) return ack(reject("INVALID_REQUEST", "Provide a valid room and player name."));
      if (!socket.connected) return ack(reject("NOT_JOINED", "Connect before joining a room."));
      if (membership) return ack(reject("ALREADY_JOINED", "This socket has already joined a room."));

      const game = rooms.get(request.room) ?? new Game(request.room, output, random);
      const reply = game.join(socket.id, request.playerName);
      if (reply.ok) {
        rooms.set(request.room, game);
        membership = game;
      }
      ack(reply);
      if (reply.ok) {
        game.publishRoom();
        game.publishSpectra(socket.id);
      }
    }));

    const begin = (phase: "lobby" | "finished") => receive(0, (_payload, ack) => {
      if (!socket.connected || !membership) return ack(reject("NOT_JOINED", "Join a room first."));
      const reply = membership.begin(socket.id, phase);
      ack(reply);
      if (reply.ok) {
        membership.publishRoom();
        membership.publishPlayers();
        membership.publishSpectra();
      }
    });

    socket.on("game:start", begin("lobby"));
    socket.on("game:restart", begin("finished"));
    socket.on("room:ruleset", receive(1, (payload, ack) => {
      if (!hasFields(payload, "ruleset") ||
          (payload.ruleset !== "classic" && payload.ruleset !== "speed" && payload.ruleset !== "invisible")) {
        return ack(reject("INVALID_REQUEST", "Choose Classic, Speed, or Invisible."));
      }
      if (!socket.connected || !membership) return ack(reject("NOT_JOINED", "Join a room first."));
      const reply = membership.selectRuleset(socket.id, payload.ruleset);
      ack(reply);
      if (reply.ok) membership.publishRoom();
    }));
    socket.on("player:action", receive(1, (payload, ack) => {
      const request = parseAction(payload);
      if (!request) return ack(reject("INVALID_REQUEST", "Provide a round ID and a valid action."));
      if (!socket.connected || !membership) return ack(reject("NOT_JOINED", "Join a room first."));
      const reply = membership.act(socket.id, request);
      ack(reply);
      if (reply.ok) membership.publishPlayer(socket.id);
    }));

    socket.on("disconnect", () => {
      if (!membership) return;
      membership.remove(socket.id);
      if (membership.empty) rooms.delete(membership.room);
      membership = null;
    });
  });
}
