import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ClientToServerEvents, ServerToClientEvents } from "@red-tetris/shared";
import express from "express";
import { Server } from "socket.io";

const clientDist = fileURLToPath(new URL("../../client/dist/", import.meta.url));

export function createServer(staticDirectory = clientDist) {
  const app = express();

  app.use(express.static(staticDirectory, { index: false }));
  app.use("/assets", (_request, response) => {
    response.sendStatus(404);
  });
  app.get(["/", "/:room/:playerName"], (_request, response) => {
    response.sendFile(join(staticDirectory, "index.html"));
  });

  const httpServer = createHttpServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    serveClient: false,
  });

  return { httpServer, io };
}
