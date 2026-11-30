import { createServer } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);
const { httpServer } = createServer();

httpServer.listen(port, () => {
  console.log(`Red Tetris server: http://localhost:${port}`);
});
