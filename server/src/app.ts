import { createServer as createHttpServer } from "node:http";
import type { Socket } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ClientToServerEvents, ServerToClientEvents } from "@red-tetris/shared";
import express from "express";
import { Server } from "socket.io";
import { registerRooms } from "./rooms.ts";
import type { ScoreStore } from "./scores.ts";

const clientDist = fileURLToPath(new URL("../../client/dist/", import.meta.url));

export function createServer(staticDirectory = clientDist, random = Math.random, scores?: ScoreStore) {
  const app = express();
  let closing: Promise<void> | undefined;

  app.get("/api/bonus/leaderboard", async (request, response) => {
    const { ruleset, mode } = request.query;
    response.set("Cache-Control", "no-store");
    if ((ruleset !== "speed" && ruleset !== "invisible") || (mode !== "solo" && mode !== "multiplayer")) {
      response.status(400).json({ error: "Expected ruleset=speed|invisible and mode=solo|multiplayer" });
      return;
    }
    try {
      if (!scores) throw new Error("Score store not configured");
      response.json(await scores.list(ruleset, mode));
    } catch {
      response.status(503).json({ error: "Leaderboard unavailable" });
    }
  });

  app.use(express.static(staticDirectory, { index: false }));
  app.use("/assets", (_request, response) => {
    response.sendStatus(404);
  });
  app.get(["/", "/:room/:playerName"], (_request, response) => {
    response.sendFile(join(staticDirectory, "index.html"));
  });

  const httpServer = createHttpServer(app);
  const connections = new Set<Socket>();
  httpServer.on("connection", (connection) => {
    connections.add(connection);
    connection.once("close", () => connections.delete(connection));
  });
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    serveClient: false,
  });
  registerRooms(io, random, (entries) => {
    if (closing || !scores) return;
    void scores.record(entries).catch((error: unknown) => console.error("Could not persist bonus scores:", error));
  });

  function close(): Promise<void> {
    closing ??= Promise.resolve().then(async () => {
      const deadline = setTimeout(() => {
        for (const connection of connections) connection.destroy();
      }, 1_000);
      deadline.unref();
      try {
        await io.close();
      } finally {
        clearTimeout(deadline);
        await scores?.flush();
      }
    });
    return closing;
  }

  return { httpServer, io, close };
}
