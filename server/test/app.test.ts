import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ClientToServerEvents, ServerToClientEvents } from "@red-tetris/shared";
import { io, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../src/app.ts";

describe("HTTP and Socket.IO foundation", () => {
  const html = '<!doctype html><script type="module" src="/assets/app.js"></script>';
  const asset = 'export const title = "Red Tetris";';
  let directory: string | undefined;
  let server: ReturnType<typeof createServer> | undefined;
  let origin: string;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "red-tetris-test-"));
    server = createServer(directory);
    await mkdir(join(directory, "assets"));
    await writeFile(join(directory, "index.html"), html);
    await writeFile(join(directory, "assets/app.js"), asset);

    const listening = once(server.httpServer, "listening");
    server.httpServer.listen(0, "127.0.0.1");
    await listening;
    const address = server.httpServer.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP server");
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await server?.io.close();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it.each(["/", "/practice/Ada%20Lovelace"])("serves the SPA for %s", async (path) => {
    const response = await fetch(origin + path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toBe(html);
  });

  it("serves JavaScript assets without sending the SPA for missing assets", async () => {
    const response = await fetch(`${origin}/assets/app.js`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("javascript");
    expect(await response.text()).toBe(asset);
    expect((await fetch(`${origin}/assets/missing.js`)).status).toBe(404);
  });

  it.each(["polling", "websocket"])("connects over %s", async (transport) => {
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(origin, {
      autoConnect: false,
      reconnection: false,
      transports: [transport],
      timeout: 2_000,
    });

    try {
      await new Promise<void>((resolve, reject) => {
        socket.once("connect", resolve);
        socket.once("connect_error", reject);
        socket.connect();
      });
      expect(socket.connected).toBe(true);
      const joined = await socket.timeout(1_000).emitWithAck("room:join", { room: "practice", playerName: "Ada" });
      expect(joined).toMatchObject({
        ok: true,
        player: { name: "Ada" },
        room: { room: "practice", phase: "lobby" },
        result: null,
      });
    } finally {
      socket.disconnect();
    }
  });

  it("closes even if an HTTP response never finishes", async () => {
    const instance = createServer();
    instance.httpServer.removeAllListeners("request");
    instance.httpServer.on("request", (_request, response) => response.write("pending"));
    const listening = once(instance.httpServer, "listening");
    instance.httpServer.listen(0, "127.0.0.1");
    await listening;
    const address = instance.httpServer.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP server");

    const request = get(`http://127.0.0.1:${address.port}/`);
    try {
      const [response] = await once(request, "response");
      const disconnected = once(request, "close");
      response.on("error", () => {});
      await instance.close();
      await disconnected;
      expect(instance.httpServer.listening).toBe(false);
    } finally {
      request.destroy();
      await instance.close();
    }
  });
});
