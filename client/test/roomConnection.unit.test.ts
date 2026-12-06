import type { JoinRoomSuccess, Reply } from "@red-tetris/shared";
import { describe, expect, it, vi } from "vitest";
import { connectToRoom } from "../src/socket/roomConnection";
import type { GameSocket } from "../src/socket/socketClient";
import type { ClientAction } from "../src/state/gameReducer";

type FakeEmit = (...args: unknown[]) => Promise<unknown>;

function createFakeSocket(emitWithAck: FakeEmit = () => Promise.resolve({})) {
  const handlers = new Map<string, Array<(arg: unknown) => void>>();
  const socket = {
    on: vi.fn((event: string, handler: (arg: unknown) => void) => {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
      return socket;
    }),
    connect: vi.fn(),
    removeAllListeners: vi.fn(() => {
      handlers.clear();
    }),
    disconnect: vi.fn(),
    timeout: vi.fn(() => socket),
    emitWithAck: vi.fn(emitWithAck),
  };
  const emit = (event: string, arg?: unknown): void => {
    for (const handler of handlers.get(event) ?? []) handler(arg);
  };
  return { socket: socket as unknown as GameSocket, emit };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const joinSuccess: Reply<JoinRoomSuccess> = {
  ok: true,
  player: { id: "p1", name: "Ada" },
  room: {
    room: "practice",
    hostId: "p1",
    players: [{ id: "p1", name: "Ada", status: "waiting" }],
    phase: "lobby",
    mode: null,
    roundId: null,
  },
  result: null,
};

describe("room connection lifecycle", () => {
  it("registers every listener before connecting", () => {
    const { socket } = createFakeSocket();
    const dispatch = vi.fn<(action: ClientAction) => void>();

    connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });

    const registered = socket.on.mock.calls.map((call) => call[0]);
    expect(registered).toEqual(
      expect.arrayContaining([
        "connect",
        "connect_error",
        "disconnect",
        "room:state",
        "player:state",
        "opponents:spectra",
        "game:result",
      ]),
    );

    const connectOrder = socket.connect.mock.invocationCallOrder[0]!;
    for (const order of socket.on.mock.invocationCallOrder) {
      expect(order).toBeLessThan(connectOrder);
    }
  });

  it("joins on connect and admits on a successful acknowledgement", async () => {
    const { socket, emit } = createFakeSocket(() => Promise.resolve(joinSuccess));
    const dispatch = vi.fn<(action: ClientAction) => void>();

    connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect");
    await flush();

    const types = dispatch.mock.calls.map((call) => call[0].type);
    expect(types).toEqual(["connection:connected", "admission:joining", "room:joined"]);
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "room:joined",
      player: joinSuccess.player,
      room: joinSuccess.room,
      result: null,
    });
  });

  it("marks a timed-out join acknowledgement", async () => {
    const { socket, emit } = createFakeSocket(() => Promise.reject(new Error("operation has timed out")));
    const dispatch = vi.fn<(action: ClientAction) => void>();

    connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect");
    await flush();

    expect(dispatch).toHaveBeenCalledWith({ type: "admission:timeout" });
  });

  it("ignores a late acknowledgement after dispose", async () => {
    const late = deferred<unknown>();
    const { socket, emit } = createFakeSocket(() => late.promise);
    const dispatch = vi.fn<(action: ClientAction) => void>();

    const controller = connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect");
    controller.dispose();
    late.resolve(joinSuccess);
    await flush();

    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "room:joined" }));
  });

  it("dispose removes listeners and disconnects", () => {
    const { socket } = createFakeSocket();
    const dispatch = vi.fn<(action: ClientAction) => void>();

    const controller = connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    controller.dispose();

    expect(socket.removeAllListeners).toHaveBeenCalledTimes(1);
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });

  it("prevents a duplicate command while one is pending", async () => {
    const late = deferred<unknown>();
    const { socket, emit } = createFakeSocket(() => late.promise);
    const dispatch = vi.fn<(action: ClientAction) => void>();

    const controller = connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect");
    await flush();

    controller.start();
    controller.start();

    expect(socket.emitWithAck).toHaveBeenCalledTimes(2); // one join, one start
    expect(socket.emitWithAck).toHaveBeenNthCalledWith(2, "game:start");
    expect(dispatch).toHaveBeenCalledWith({ type: "command:started", command: "start" });
  });
});

describe("room connection gameplay actions", () => {
  it("emits the player action with the current round id", () => {
    const { socket, emit } = createFakeSocket(() => Promise.resolve({ ok: true }));
    const dispatch = vi.fn<(action: ClientAction) => void>();

    const controller = connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect");
    controller.act("round-1", "moveLeft");

    expect(socket.emitWithAck).toHaveBeenLastCalledWith("player:action", {
      roundId: "round-1",
      action: "moveLeft",
    });
  });

  it("swallows accepted and rejected acknowledgements without dispatching errors", async () => {
    const { socket, emit } = createFakeSocket(() =>
      Promise.resolve({ ok: false, error: { code: "ACTION_BLOCKED", message: "cannot move" } }),
    );
    const dispatch = vi.fn<(action: ClientAction) => void>();

    const controller = connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect");
    await flush();
    const calls = dispatch.mock.calls.length;

    controller.act("round-1", "moveLeft");
    await flush();

    expect(dispatch.mock.calls.length).toBe(calls);
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "request:error" }));
  });

  it("does not retry a timed-out action", async () => {
    const emitWithAck = vi.fn(() => Promise.reject(new Error("operation has timed out")));
    const { socket, emit } = createFakeSocket(emitWithAck);
    const dispatch = vi.fn<(action: ClientAction) => void>();

    const controller = connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect");
    await flush();
    expect(socket.emitWithAck).toHaveBeenCalledTimes(1); // join only

    controller.act("round-1", "softDrop");
    await flush();

    expect(socket.emitWithAck).toHaveBeenCalledTimes(2); // join + one action, no retry
  });

  it("does not emit an action after dispose", () => {
    const { socket } = createFakeSocket();
    const dispatch = vi.fn<(action: ClientAction) => void>();

    const controller = connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    controller.dispose();
    controller.act("round-1", "moveLeft");

    expect(socket.emitWithAck).not.toHaveBeenCalled();
  });

  it("ignores a late join acknowledgement after a reconnect on the same socket", async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const emitWithAck = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { socket, emit } = createFakeSocket(emitWithAck);
    const dispatch = vi.fn<(action: ClientAction) => void>();

    connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect"); // join #1, pending
    emit("connect"); // reconnect → join #2

    second.resolve(joinSuccess);
    await flush();
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "room:joined" }));

    first.resolve({ ok: false, error: { code: "NAME_TAKEN", message: "stale" } });
    await flush();
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "admission:rejected" }));
  });

  it("blocks offline ruleset commands and ignores old command replies after reconnect", async () => {
    const stale = deferred<unknown>();
    const latest = deferred<unknown>();
    const send = vi.fn().mockResolvedValueOnce(joinSuccess).mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(joinSuccess).mockReturnValueOnce(latest.promise);
    const { socket, emit } = createFakeSocket(send);
    const dispatch = vi.fn<(action: ClientAction) => void>();
    const controller = connectToRoom({ socket, room: "practice", playerName: "Ada", dispatch });
    emit("connect");
    await flush();
    controller.selectRuleset("speed");
    controller.start();
    expect(send.mock.calls.slice(1)).toEqual([["room:ruleset", { ruleset: "speed" }]]);
    emit("disconnect", "transport close");
    controller.selectRuleset("classic");
    expect(send).toHaveBeenCalledTimes(2);

    emit("connect");
    await flush();
    controller.selectRuleset("invisible");
    dispatch.mockClear();
    stale.resolve({ ok: false, error: { code: "NOT_HOST", message: "stale" } });
    await flush();
    expect(dispatch).not.toHaveBeenCalled();
    controller.start();
    expect(send).toHaveBeenCalledTimes(4);
    latest.resolve({ ok: true });
    await flush();
    expect(dispatch.mock.calls).toEqual([[{ type: "command:finished" }]]);
  });
});
