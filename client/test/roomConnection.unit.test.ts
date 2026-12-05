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
