import { once } from "node:events";
import type { ClientToServerEvents, ServerToClientEvents } from "@red-tetris/shared";
import { io, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer } from "../../server/src/app.ts";
import { connectToRoom } from "../src/socket/roomConnection";
import { canPlay, clientReducer, initialClientState, type ClientAction, type ClientState } from "../src/state/gameReducer";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

interface JoinedClient {
  readonly socket: Client;
  readonly controller: ReturnType<typeof connectToRoom>;
  readonly actions: ClientAction[];
  readonly getState: () => ClientState;
}

function createDispatcher(): { dispatch: (action: ClientAction) => void; actions: ClientAction[]; getState: () => ClientState } {
  let state = initialClientState;
  const actions: ClientAction[] = [];
  return {
    dispatch: (action) => {
      actions.push(action);
      state = clientReducer(state, action);
    },
    actions,
    getState: () => state,
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("room connection over Socket.IO", () => {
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

  function createClient(): Client {
    const socket: Client = io(origin, { transports: ["websocket"], autoConnect: false, reconnection: false });
    clients.push(socket);
    return socket;
  }

  async function join(room: string, playerName: string): Promise<JoinedClient> {
    const socket = createClient();
    const { dispatch, actions, getState } = createDispatcher();
    const controller = connectToRoom({ socket, room, playerName, dispatch });
    await waitFor(() => getState().ui.admission === "admitted");
    return { socket, controller, actions, getState };
  }

  async function disconnect(socket: Client): Promise<void> {
    const id = socket.id!;
    const serverSocket = server.io.sockets.sockets.get(id)!;
    const disconnected = once(serverSocket, "disconnect");
    socket.disconnect();
    await disconnected;
  }

  it("registers listeners, connects, and admits on a successful join", async () => {
    const { socket, actions, getState } = await join("practice", "Ada");

    expect(getState().gameplay.player).toEqual({ id: socket.id, name: "Ada" });
    expect(getState().gameplay.room).toMatchObject({
      room: "practice",
      phase: "lobby",
      mode: null,
      roundId: null,
      hostId: socket.id,
    });
    expect(getState().gameplay.result).toBeNull();

    const types = actions.map((action) => action.type);
    expect(types.indexOf("connection:connected")).toBeGreaterThanOrEqual(0);
    expect(types.indexOf("connection:connected")).toBeLessThan(types.indexOf("admission:joining"));
    expect(types.indexOf("admission:joining")).toBeLessThan(types.indexOf("room:joined"));
  });

  it("rejects a duplicate player name without mutating the room", async () => {
    await join("practice", "Ada");
    const second = createClient();
    const secondState = createDispatcher();
    connectToRoom({ socket: second, room: "practice", playerName: "Ada", dispatch: secondState.dispatch });

    await waitFor(() => secondState.getState().ui.admission === "rejected");
    expect(secondState.getState().ui.admissionError).toMatchObject({ code: "NAME_TAKEN" });
    expect(secondState.getState().gameplay.room).toBeNull();
  });

  it("publishes membership and transfers the host when the host disconnects", async () => {
    const host = await join("practice", "Ada");
    const second = await join("practice", "Grace");

    expect(second.getState().gameplay.room?.players.map((player) => player.name)).toEqual(["Ada", "Grace"]);
    expect(second.getState().gameplay.room?.hostId).toBe(host.socket.id);

    await disconnect(host.socket);

    await waitFor(() => second.getState().gameplay.room?.hostId === second.socket.id);
    expect(second.getState().gameplay.room?.players.map((player) => player.name)).toEqual(["Grace"]);
  });

  it("starts an authoritative round with ordered snapshots", async () => {
    const host = await join("practice", "Ada");
    const before = host.actions.length;
    host.controller.start();

    await waitFor(() => host.getState().gameplay.room?.phase === "running");

    const playerState = host.getState().gameplay.playerState;
    expect(playerState?.playerId).toBe(host.socket.id);
    expect(playerState?.pieceIndex).toBe(0);
    expect(playerState?.activePiece).toMatchObject({ shape: "I", column: 3, row: 0 });

    const types = host.actions.slice(before).map((action) => action.type);
    expect(types).toContain("command:started");
    expect(types).toContain("command:finished");
    // The start acknowledgement clears the pending command; the authoritative
    // round is established by the room:state snapshot that precedes the
    // private player:state snapshot, never by the acknowledgement itself.
    expect(types.indexOf("command:started")).toBeLessThan(types.indexOf("command:finished"));
    expect(types.indexOf("room:updated")).toBeLessThan(types.indexOf("player:updated"));
    expect(host.getState().gameplay.roundId).toBe(playerState?.roundId);
  });

  it("rejects a non-host start and a new join during a running round", async () => {
    const host = await join("practice", "Ada");
    const second = await join("practice", "Grace");

    second.controller.start();
    await waitFor(() => second.getState().ui.requestError !== null);
    expect(second.getState().ui.requestError?.code).toBe("NOT_HOST");

    host.controller.start();
    await waitFor(() => host.getState().gameplay.room?.phase === "running");

    const late = createClient();
    const lateState = createDispatcher();
    connectToRoom({ socket: late, room: "practice", playerName: "Linus", dispatch: lateState.dispatch });
    await waitFor(() => lateState.getState().ui.admission === "rejected");
    expect(lateState.getState().ui.admissionError?.code).toBe("ROUND_RUNNING");
  });

  it("clears session state on disconnection and re-admits on a fresh connection", async () => {
    const host = await join("practice", "Ada");
    await disconnect(host.socket);
    await waitFor(() => host.getState().ui.connectionStatus === "disconnected");

    expect(host.getState().gameplay.player).toBeNull();
    expect(host.getState().gameplay.room).toBeNull();
    expect(host.getState().ui.admission).toBe("idle");

    const fresh = createClient();
    const freshState = createDispatcher();
    connectToRoom({ socket: fresh, room: "practice", playerName: "Ada", dispatch: freshState.dispatch });
    await waitFor(() => freshState.getState().ui.admission === "admitted");
    expect(freshState.getState().gameplay.player?.id).toBe(fresh.id);
  });

  it("applies keyboard actions through authoritative snapshots", async () => {
    const host = await join("practice", "Ada");
    host.controller.start();
    await waitFor(() => host.getState().gameplay.room?.phase === "running");
    const roundId = host.getState().gameplay.roundId!;

    expect(host.getState().gameplay.playerState?.activePiece).toMatchObject({ column: 3, row: 0 });

    host.controller.act(roundId, "moveLeft");
    await waitFor(() => host.getState().gameplay.playerState?.activePiece?.column === 2);

    host.controller.act(roundId, "moveRight");
    await waitFor(() => host.getState().gameplay.playerState?.activePiece?.column === 3);

    host.controller.act(roundId, "softDrop");
    await waitFor(() => host.getState().gameplay.playerState?.activePiece?.row === 1);

    host.controller.act(roundId, "hardDrop");
    await waitFor(() => host.getState().gameplay.playerState?.activePiece?.row === 18);
  });

  it("disables gameplay input after disconnect", async () => {
    const host = await join("practice", "Ada");
    host.controller.start();
    await waitFor(() => host.getState().gameplay.room?.phase === "running");
    expect(canPlay(host.getState())).toBe(true);

    await disconnect(host.socket);
    await waitFor(() => host.getState().ui.connectionStatus === "disconnected");
    expect(canPlay(host.getState())).toBe(false);
    expect(host.getState().gameplay.player).toBeNull();
  });

  it("restores gameplay eligibility after a restart", async () => {
    const host = await join("practice", "Ada");
    const guest = await join("practice", "Grace");
    host.controller.start();
    await waitFor(() => host.getState().gameplay.room?.phase === "running");
    const firstRoundId = host.getState().gameplay.roundId;
    expect(canPlay(host.getState())).toBe(true);

    await disconnect(guest.socket);
    await waitFor(() => host.getState().gameplay.room?.phase === "finished");
    expect(canPlay(host.getState())).toBe(false);

    host.controller.restart();
    await waitFor(() => host.getState().gameplay.room?.phase === "running");
    await waitFor(() => canPlay(host.getState()));
    expect(host.getState().gameplay.roundId).not.toBe(firstRoundId);
  });
});
