import { once } from "node:events";
import type { ClientToServerEvents, GameResult, JoinRoomSuccess, PlayerGameState, Reply, RoomState, ServerToClientEvents, SpectrumState } from "@red-tetris/shared";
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

  it.each([
    ["classic", 500], ["speed", 250], ["invisible", 500],
  ] as const)("runs multiplayer %s with validated selection and a fresh ruleset on restart", async (ruleset, interval) => {
    const [host, guest] = await Promise.all([connect(), connect()]);
    expect(await host.timeout(1_000).emitWithAck("room:ruleset", { ruleset })).toMatchObject({ error: { code: "NOT_JOINED" } });
    await joinRoom(host, "rules", "Ada");
    await joinRoom(guest, "rules", "Grace");
    const raw = host as Socket;
    for (const payload of [null, { ruleset: "turbo" }, { ruleset, gravity: 1 }, { ruleset: 250 }]) {
      expect(await raw.timeout(1_000).emitWithAck("room:ruleset", payload)).toMatchObject({ error: { code: "INVALID_REQUEST" } });
    }
    expect(await guest.timeout(1_000).emitWithAck("room:ruleset", { ruleset })).toMatchObject({ error: { code: "NOT_HOST" } });
    const selected = nextRoom(guest);
    expect(await host.timeout(1_000).emitWithAck("room:ruleset", { ruleset })).toEqual({ ok: true });
    expect((await selected).nextRuleset).toBe(ruleset === "classic" ? undefined : ruleset);

    const running = nextRoom(guest);
    const initial = Promise.all([nextPlayer(host), nextPlayer(guest)]);
    const started = await host.timeout(1_000).emitWithAck("game:start");
    if (!started.ok) throw new Error(started.error.message);
    const { roundId } = started;
    const room = await running;
    expect(room).toMatchObject({ phase: "running", mode: "multiplayer", roundId });
    expect(room.phase === "running" && room.ruleset).toBe(ruleset === "classic" ? undefined : ruleset);
    const [first, second] = await initial;
    expect(first.activePiece).toEqual(ruleset === "invisible" ? null : { shape: "I", column: 3, row: 0, rotation: 0 });
    expect(second.activePiece).toEqual(first.activePiece);
    expect(await host.timeout(1_000).emitWithAck("room:ruleset", { ruleset: "speed" })).toMatchObject({ error: { code: "INVALID_PHASE" } });

    const dropped = nextPlayer(host);
    expect(await host.timeout(1_000).emitWithAck("player:action", { roundId, action: "hardDrop" })).toEqual({ ok: true });
    expect((await dropped).board.flat().every((cell) => cell === 0)).toBe(true);
    const locked = nextPlayer(host);
    vi.advanceTimersByTime(interval);
    const state = await locked;
    expect(state.pieceIndex).toBe(1);
    expect(state.board[19]?.slice(3, 7)).toEqual(["I", "I", "I", "I"]);
    if (ruleset === "invisible") expect(state.activePiece).toBeNull();

    const finished = nextRoom(host);
    await disconnect(guest);
    expect(await finished).toMatchObject({ phase: "finished", mode: "multiplayer", roundId });
    const selection = nextRoom(host);
    const nextRuleset = ruleset === "classic" ? "speed" : "classic";
    expect(await host.timeout(1_000).emitWithAck("room:ruleset", { ruleset: nextRuleset })).toEqual({ ok: true });
    const previous = await selection;
    expect(previous.phase === "finished" && previous.ruleset).toBe(ruleset === "classic" ? undefined : ruleset);
    expect(previous.nextRuleset).toBe(nextRuleset === "classic" ? undefined : nextRuleset);
    const reset = nextPlayer(host);
    const restart = await host.timeout(1_000).emitWithAck("game:restart");
    expect(restart).toMatchObject({ ok: true });
    const fresh = await reset;
    expect(fresh.roundId).not.toBe(roundId);
    expect(fresh.activePiece).toEqual({ shape: "I", column: 3, row: 0, rotation: 0 });
    expect(await host.timeout(1_000).emitWithAck("player:action", { roundId, action: "hardDrop" })).toMatchObject({ error: { code: "STALE_ROUND" } });
    expect(vi.getTimerCount()).toBe(1);
  });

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
    expect(await host.timeout(1_000).emitWithAck("game:restart")).toMatchObject({ error: { code: "INVALID_PHASE" } });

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

  it("synchronizes three players without leaking boards, transfers hosts, and restarts with two", async () => {
    const [host, second, third, outsider] = await Promise.all([connect(), connect(), connect(), connect()]);
    await joinRoom(host, "multi", "Ada");
    await joinRoom(second, "multi", "Grace");
    await joinRoom(third, "multi", "Lin");
    await joinRoom(outsider, "other", "Other");

    const nextSpectrum = (socket: Client) => new Promise<SpectrumState>((resolve) => socket.once("opponents:spectra", resolve));
    const secondId = second.id!;
    const thirdId = third.id!;
    const outsiderEvents = vi.fn();
    outsider.on("opponents:spectra", outsiderEvents).on("player:state", outsiderEvents).on("room:state", outsiderEvents);
    const ordered: string[] = [];
    third.on("room:state", (room) => ordered.push(room.phase));
    const seenPrivate = vi.fn();
    third.on("player:state", seenPrivate);

    const initial = Promise.all([host, second, third].map(nextPlayer));
    const initialSpectra = nextSpectrum(third);
    const start = await host.timeout(1_000).emitWithAck("game:start");
    if (!start.ok) throw new Error(start.error.message);
    const { roundId } = start;
    const snapshots = await initial;
    expect(snapshots.map((state) => state.playerId)).toEqual([host.id, secondId, thirdId]);
    for (const state of snapshots) expect(state).toMatchObject({ roundId, pieceIndex: 0, activePiece: snapshots[0]?.activePiece });
    expect(await initialSpectra).toEqual({ roundId, opponents: [
      { id: host.id, name: "Ada", heights: Array(10).fill(0) },
      { id: secondId, name: "Grace", heights: Array(10).fill(0) },
    ] });
    expect(ordered.at(-1)).toBe("running");
    expect(await host.timeout(1_000).emitWithAck("game:start")).toMatchObject({ error: { code: "INVALID_PHASE" } });
    const late = await connect();
    expect(await late.timeout(1_000).emitWithAck("room:join", { room: "multi", playerName: "Late" }))
      .toMatchObject({ error: { code: "ROUND_RUNNING" } });

    const spectraCount = vi.fn();
    third.on("opponents:spectra", spectraCount);
    const beforeLock = nextPlayer(host);
    expect(await host.timeout(1_000).emitWithAck("player:action", { roundId, action: "hardDrop" })).toEqual({ ok: true });
    expect((await beforeLock).board.flat().every((cell) => cell === 0)).toBe(true);
    const afterLock = Promise.all([host, second, third].map(nextPlayer));
    const updatedSpectrum = nextSpectrum(third);
    vi.advanceTimersByTime(500);
    expect((await afterLock).map(({ pieceIndex }) => pieceIndex)).toEqual([1, 0, 0]);
    expect(await updatedSpectrum).toEqual({ roundId, opponents: [
      { id: host.id, name: "Ada", heights: [0, 0, 0, 1, 1, 1, 1, 0, 0, 0] },
      { id: secondId, name: "Grace", heights: Array(10).fill(0) },
    ] });
    expect(spectraCount).toHaveBeenCalledTimes(1);

    const afterForfeit = nextRoom(third);
    const withoutHost = nextSpectrum(third);
    await disconnect(host);
    expect(await afterForfeit).toMatchObject({ phase: "running", hostId: secondId });
    expect((await withoutHost).opponents.map(({ id }) => id)).toEqual([secondId]);
    expect(vi.getTimerCount()).toBe(1);
    const finalPlayer = nextPlayer(third);
    const finalRoom = nextRoom(third);
    const result = new Promise<GameResult>((resolve) => third.once("game:result", resolve));
    await disconnect(second);
    expect(await finalPlayer).toMatchObject({ status: "won", activePiece: null });
    expect(await finalRoom).toMatchObject({ phase: "finished", mode: "multiplayer", hostId: thirdId });
    const winner = { roundId, mode: "multiplayer", winner: { id: thirdId, name: "Lin" } };
    expect(await result).toEqual(winner);
    expect(vi.getTimerCount()).toBe(0);
    expect((await joinRoom(late, "multi", "Late")).result).toEqual(winner);

    const freshBoards = Promise.all([third, late].map(nextPlayer));
    const restart = await third.timeout(1_000).emitWithAck("game:restart");
    if (!restart.ok) throw new Error(restart.error.message);
    expect(restart.roundId).not.toBe(roundId);
    for (const state of await freshBoards) {
      expect(state).toMatchObject({ roundId: restart.roundId, pieceIndex: 0, status: "playing", activePiece: snapshots[0]?.activePiece });
      expect(state.board.flat().every((cell) => cell === 0)).toBe(true);
    }
    expect(await third.timeout(1_000).emitWithAck("player:action", { roundId, action: "hardDrop" }))
      .toMatchObject({ error: { code: "STALE_ROUND" } });
    expect(seenPrivate.mock.calls.every(([state]) => state.playerId === thirdId)).toBe(true);
    expect(outsiderEvents).not.toHaveBeenCalled();
  });

  it("delivers a penalty and updated spectra after a two-line clear earned through socket actions", async () => {
    const [host, opponent] = await Promise.all([connect(), connect()]);
    await joinRoom(host, "penalties", "Ada");
    await joinRoom(opponent, "penalties", "Grace");
    const initial = Promise.all([nextPlayer(host), nextPlayer(opponent)]);
    const start = await host.timeout(1_000).emitWithAck("game:start");
    if (!start.ok) throw new Error(start.error.message);
    const { roundId } = start;

    const placements = [
      ["I", []],
      ["J", []],
      ["L", Array(3).fill("moveLeft")],
      ["O", Array(4).fill("moveRight")],
      ["S", Array(3).fill("moveLeft")],
      ["T", ["rotate", "rotate", "rotate", "moveRight", "moveRight", "moveRight"]],
    ] as const satisfies readonly (readonly [string, readonly Parameters<ClientToServerEvents["player:action"]>[0]["action"][]])[];

    let [source, recipient] = await initial;
    let spectrum: SpectrumState | undefined;
    for (const [shape, actions] of placements) {
      expect(source.activePiece?.shape).toBe(shape);
      for (const action of [...actions, "hardDrop"] as const) {
        const snapshot = nextPlayer(host);
        expect(await host.timeout(1_000).emitWithAck("player:action", { roundId, action })).toEqual({ ok: true });
        await snapshot;
      }
      const updates = Promise.all([nextPlayer(host), nextPlayer(opponent)]);
      const nextSpectrum = new Promise<SpectrumState>((resolve) => host.once("opponents:spectra", resolve));
      vi.advanceTimersByTime(500);
      [source, recipient] = await updates;
      spectrum = await nextSpectrum;
      if (shape !== "T") expect(recipient.board.flat().every((cell) => cell === 0)).toBe(true);
    }

    expect(source.pieceIndex).toBe(6);
    expect(source.board.flat()).not.toContain("penalty");
    expect(recipient.pieceIndex).toBe(0);
    expect(recipient.board.slice(0, -1).flat().every((cell) => cell === 0)).toBe(true);
    expect(recipient.board.at(-1)).toEqual(Array(10).fill("penalty"));
    expect(spectrum).toEqual({ roundId, opponents: [{ id: opponent.id, name: "Grace", heights: Array(10).fill(1) }] });

    const next = nextPlayer(opponent);
    vi.advanceTimersByTime(500);
    expect((await next).board).toEqual(recipient.board);
  });
});
