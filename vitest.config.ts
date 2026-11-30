import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["{client,server,shared}/src/**/*.{js,jsx,ts,tsx}"],
      reporter: ["text", "html", "lcov"],
      thresholds: { statements: 70, functions: 70, lines: 70, branches: 50 },
    },
  },
});
