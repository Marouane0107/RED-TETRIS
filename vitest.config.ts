import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    alias: { "@red-tetris/shared": fileURLToPath(new URL("./shared/src/index.ts", import.meta.url)) },
    coverage: {
      provider: "v8",
      include: ["{client,server,shared}/src/**/*.{js,jsx,ts,tsx}"],
      reporter: ["text", "html", "lcov"],
      thresholds: { statements: 70, functions: 70, lines: 70, branches: 50 },
    },
  },
});
