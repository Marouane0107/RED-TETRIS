import { once } from "node:events";
import type { ClientToServerEvents, GameResult, JoinRoomSuccess, PlayerGameState, Reply, RoomState, ServerToClientEvents } from "@red-tetris/shared";
import { io, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer } from "../src/app.ts";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

function nextRoom(socket: Client): Promise<RoomState> {
  return new Promise((resolve) => socket.once("room:state", resolve));
}

function nextPlayer(socket: Client): Promise<PlayerGameState> {
  return new Promise((resolve) => socket.once("player:state", resolve));
}

describe("authoritative rooms over Socket.IO", () => {
  const clients: Client[] = [];
  let server: ReturnType<typeof createServer>;
  let origin: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    server = createServer(undefined, () => 0.99);
    const listening = once(server.httpServer, "listening");
    server.httpServer.listen(0, "127.0.0.1");
    await listening;
    const address = server.httpServer.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP server");
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    try {
      for (const client of clients.splice(0)) client.disconnect();
      await server.io.close();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  async function connect(): Promise<Client> {
    const socket: Client = io(origin, { transports: ["websocket"], autoConnect: false, reconnection: false });
    clients.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
      socket.connect();
    });
    return socket;
  }

  async function joinRoom(socket: Client, room: string, playerName: string) {
    const published = nextRoom(socket);
    const reply: Reply<JoinRoomSuccess> = await socket.timeout(1_000).emitWithAck("room:join", { room, playerName });
    if (!reply.ok) throw new Error(reply.error.message);
    expect(await published).toEqual(reply.room);
    return reply;
  }

  async function disconnect(socket: Client) {
    const id = socket.id!;
    const disconnected = once(server.io.sockets.sockets.get(id)!, "disconnect");
    socket.disconnect();
    await disconnected;
  }

  it("validates wire payloads, enforces membership, and does not execute commands without an ack", async () => {
    const socket = await connect();
    const raw = socket as Socket;
    const invalid = { ok: false, error: { code: "INVALID_REQUEST" } };
    for (const payload of [null, [], {}, { room: 42, playerName: "Ada" }, { room: "practice", playerName: "Ada", board: [] }]) {
      expect(await raw.timeout(1_000).emitWithAck("room:join", payload)).toMatchObject(invalid);
    }
    for (const room of ["Assets", "socket.io", "practice/extra", "a\\b", "\troom", "   ", ".", "..", "x".repeat(33)]) {
      expect(await socket.timeout(1_000).emitWithAck("room:join", { room, playerName: "Ada" })).toMatchObject(invalid);
    }
    expect(await socket.timeout(1_000).emitWithAck("room:join", { room: "practice", playerName: "bad/name" })).toMatchObject(invalid);
    expect(await raw.timeout(1_000).emitWithAck("game:start", {})).toMatchObject(invalid);
    expect(await raw.timeout(1_000).emitWithAck("game:restart", {}, {})).toMatchObject(invalid);
    expect(await raw.timeout(1_000).emitWithAck("room:join")).toMatchObject(invalid);
    expect(await socket.timeout(1_000).emitWithAck("game:start")).toMatchObject({ error: { code: "NOT_JOINED" } });
    expect(await socket.timeout(1_000).emitWithAck("player:action", { roundId: "round", action: "hardDrop" }))
      .toMatchObject({ error: { code: "NOT_JOINED" } });
    for (const payload of [null, { roundId: "bad id", action: "hardDrop" }, { roundId: "round", action: "teleport" }, {
      roundId: "round", action: "hardDrop", playerId: "other",
    }]) {
      expect(await raw.timeout(1_000).emitWithAck("player:action", payload)).toMatchObject(invalid);
    }

    raw.emit("room:join", { room: "practice", playerName: "Ignored" });
    const joined = await joinRoom(socket, " practice ", " Ada ");
    expect(joined).toMatchObject({ player: { name: "Ada" }, room: { room: "practice", phase: "lobby" } });
    raw.emit("game:start");
    expect(await socket.timeout(1_000).emitWithAck("player:action", { roundId: "round", action: "hardDrop" }))
      .toMatchObject({ error: { code: "INVALID_PHASE" } });
    expect(await socket.timeout(1_000).emitWithAck("game:restart")).toMatchObject({ error: { code: "INVALID_PHASE" } });
    expect(await socket.timeout(1_000).emitWithAck("room:join", { room: "elsewhere", playerName: "Ada" }))
      .toMatchObject({ error: { code: "ALREADY_JOINED" } });
  });

  it("isolates rooms, enforces unique names and host authorization, and cleans up a forfeited round", async () => {
    const [host, second, third, other, late] = await Promise.all([connect(), connect(), connect(), connect(), connect()]);
    const firstJoin = await joinRoom(host, "one", "Ada");
    const otherJoin = await joinRoom(other, "two", "Ada");
    const unrelated = vi.fn();
    other.on("room:state", unrelated);
    other.on("player:state", unrelated);
    expect(await second.timeout(1_000).emitWithAck("room:join", { room: "one", playerName: " Ada " }))
      .toMatchObject({ error: { code: "NAME_TAKEN" } });
    const secondJoin = await joinRoom(second, "one", "Grace");
    const thirdJoin = await joinRoom(third, "one", "Lin");
    expect(firstJoin.room.hostId).toBe(host.id);
    expect(secondJoin.room.hostId).toBe(host.id);
    expect(thirdJoin.room.players.map(({ name }) => name)).toEqual(["Ada", "Grace", "Lin"]);
    expect(otherJoin.room.hostId).toBe(other.id);
    expect(await second.timeout(1_000).emitWithAck("game:start")).toMatchObject({ error: { code: "NOT_HOST" } });
    expect(await second.timeout(1_000).emitWithAck("game:restart")).toMatchObject({ error: { code: "NOT_HOST" } });
    expect(await host.timeout(1_000).emitWithAck("game:start")).toMatchObject({ error: { code: "INVALID_PHASE" } });

    const transferred = Promise.all([nextRoom(second), nextRoom(third)]);
    await disconnect(host);
    for (const room of await transferred) {
      expect(room).toMatchObject({ hostId: second.id, players: [{ name: "Grace" }, { name: "Lin" }] });
    }
    const alone = nextRoom(second);
    await disconnect(third);
    expect(await alone).toMatchObject({ hostId: second.id, players: [{ name: "Grace" }] });

    const privateState = nextPlayer(second);
    expect(await second.timeout(1_000).emitWithAck("game:start")).toMatchObject({ ok: true });
    expect(await privateState).toMatchObject({ playerId: second.id, pieceIndex: 0 });
    expect(unrelated).not.toHaveBeenCalled();
    const otherState = nextPlayer(other);
    expect(await other.timeout(1_000).emitWithAck("game:start")).toMatchObject({ ok: true });
    expect(await otherState).toMatchObject({ playerId: other.id, pieceIndex: 0 });
    expect(vi.getTimerCount()).toBe(2);
    expect(await late.timeout(1_000).emitWithAck("room:join", { room: "one", playerName: "New" }))
      .toMatchObject({ error: { code: "ROUND_RUNNING" } });

    const result = vi.fn();
    other.on("game:result", result);
    await disconnect(second);
    expect(vi.getTimerCount()).toBe(1);
    const next = nextPlayer(other);
    vi.advanceTimersByTime(500);
    expect(await next).toMatchObject({ playerId: other.id, activePiece: { row: 1 } });
    const fresh = await joinRoom(late, "one", "Grace");
    expect(fresh).toMatchObject({ room: { phase: "lobby", roundId: null, hostId: late.id }, result: null });
    expect(result).not.toHaveBeenCalled();
  });

  it("publishes ordered snapshots through a real solo round, line clear, top-out and restart", async () => {
    const socket = await connect();
    const { player } = await joinRoom(socket, "solo", "Ada");
    const order: string[] = [];
    socket.on("room:state", (room) => order.push(room.phase));
    socket.on("player:state", (state) => order.push(state.status));
    const results: GameResult[] = [];
    socket.on("game:result", (result) => { results.push(result); order.push("result"); });
    const first = nextPlayer(socket);
    const roundId = await new Promise<string>((resolve, reject) => {
      socket.timeout(1_000).emit("game:start", (error, reply) => {
        if (error) return reject(error);
        if (!reply.ok) return reject(new Error(reply.error.message));
        order.push("ack");
        resolve(reply.roundId);
      });
    });
    expect(await first).toMatchObject({ roundId, pieceIndex: 0, activePiece: { shape: "I", column: 3, row: 0 } });
    expect(order).toEqual(["ack", "running", "playing"]);

    async function act(action: Parameters<ClientToServerEvents["player:action"]>[0]["action"]) {
      const next = nextPlayer(socket);
      expect(await socket.timeout(1_000).emitWithAck("player:action", { roundId, action })).toEqual({ ok: true });
      return next;
    }
    async function tick() {
      const next = nextPlayer(socket);
      vi.advanceTimersByTime(500);
      return next;
    }

    expect((await tick()).activePiece?.row).toBe(1);
    expect((await act("softDrop")).activePiece?.row).toBe(2);
    expect((await act("rotate")).activePiece?.rotation).toBe(1);
    await act("rotate");
    await act("rotate");
    await act("rotate");
    await act("moveLeft");
    await act("moveLeft");
    const dropped = await act("hardDrop");
    expect(dropped.board.flat().every((cell) => cell === 0)).toBe(true);
    expect((await act("moveLeft")).activePiece).toMatchObject({ row: 18, column: 0 });
    expect(await socket.timeout(1_000).emitWithAck("player:action", { roundId, action: "moveLeft" }))
      .toMatchObject({ error: { code: "ACTION_BLOCKED" } });
    expect(await tick()).toMatchObject({ pieceIndex: 1, activePiece: { shape: "J", row: 0 } });
    await act("moveRight");
    await act("hardDrop");
    expect(await tick()).toMatchObject({ pieceIndex: 2, activePiece: { shape: "L" } });
    for (let step = 0; step < 4; step++) await act("moveRight");
    await act("hardDrop");
    const cleared = await tick();
    expect(cleared.pieceIndex).toBe(3);
    expect(cleared.board.flat().filter((cell) => cell !== 0)).toEqual(["J", "L"]);

    const finished = new Promise<GameResult>((resolve) => socket.once("game:result", resolve));
    for (let step = 0; step < 25; step++) {
      const actionReply = await socket.timeout(1_000).emitWithAck("player:action", { roundId, action: "hardDrop" });
      if (!actionReply.ok) expect(actionReply.error.code).toBe("ACTION_BLOCKED");
      if ((await tick()).status === "eliminated") break;
    }
    expect(await finished).toEqual({ mode: "solo", roundId, eliminatedPlayerId: player.id });
    expect(order.slice(-3)).toEqual(["eliminated", "finished", "result"]);
    expect(vi.getTimerCount()).toBe(0);
    expect(await socket.timeout(1_000).emitWithAck("player:action", { roundId, action: "softDrop" }))
      .toMatchObject({ error: { code: "PLAYER_ELIMINATED" } });
    const guest = await connect();
    expect((await joinRoom(guest, "solo", "Guest")).result).toEqual(results[0]);
    expect(await socket.timeout(1_000).emitWithAck("game:restart")).toMatchObject({ error: { code: "INVALID_PHASE" } });
    await disconnect(guest);

    const reset = nextPlayer(socket);
    const restart = await Promise.all([
      socket.timeout(1_000).emitWithAck("game:restart"),
      socket.timeout(1_000).emitWithAck("game:restart"),
    ]);
    expect(restart[0]).toMatchObject({ ok: true });
    expect(restart[1]).toMatchObject({ error: { code: "INVALID_PHASE" } });
    const restarted = await reset;
    expect(restarted.roundId).not.toBe(roundId);
    expect(restarted.pieceIndex).toBe(0);
    expect(restarted.board.flat().every((cell) => cell === 0)).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    expect(await socket.timeout(1_000).emitWithAck("player:action", { roundId, action: "moveRight" }))
      .toMatchObject({ error: { code: "STALE_ROUND" } });
    expect(results).toHaveLength(1);
  });
});
