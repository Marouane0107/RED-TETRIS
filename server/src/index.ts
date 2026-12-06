import { fileURLToPath } from "node:url";
import { createServer } from "./app.ts";
import { ScoreStore } from "./scores.ts";

const port = Number(process.env.PORT ?? 3000);
const directory = process.env.SCORES_DIR || fileURLToPath(new URL("../../.scores/", import.meta.url));
const { httpServer, close } = createServer(undefined, undefined, new ScoreStore(directory));

function shutdown(): void {
  void close().catch((error: unknown) => {
    console.error("Could not shut down cleanly:", error);
    process.exitCode = 1;
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

httpServer.listen(port, () => {
  console.log(`Red Tetris server: http://localhost:${port}`);
});
