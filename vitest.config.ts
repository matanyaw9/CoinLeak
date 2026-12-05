import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@core": resolve("src/core"),
      "@shared": resolve("src/shared"),
      "@": resolve("src/renderer/src"),
    },
  },
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "scripts/**/*.test.ts"],
    environment: "node",
    // Tests that build the Demo profile take several seconds on the Windows CI runner.
    testTimeout: 30_000,
  },
});
