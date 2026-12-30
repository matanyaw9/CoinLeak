import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import pkg from "./package.json" with { type: "json" };
import { buildInfo } from "./scripts/build-info";

const release = process.env["COINLEAK_RELEASE"] === "1";

const alias = {
  "@core": resolve("src/core"),
  "@shared": resolve("src/shared"),
};

export default defineConfig({
  main: {
    resolve: { alias },
    // True only in builds made by the release workflow (it sets COINLEAK_RELEASE=1); every other build shows "dev"
    // and what it was built from (scripts/build-info.ts), and never updates itself (it is tested with git).
    // __COINLEAK_REPORT_URL__: the relay "Send report" posts to (spec 71); empty means the build cannot send.
    define: {
      __COINLEAK_RELEASE__: JSON.stringify(release),
      __COINLEAK_BUILD__: JSON.stringify(release ? null : buildInfo(pkg.version)),
      __COINLEAK_REPORT_URL__: JSON.stringify(process.env["COINLEAK_REPORT_URL"] ?? ""),
    },
    build: { externalizeDeps: true },
  },
  preload: {
    resolve: { alias },
    // Sandboxed preloads must be CommonJS.
    build: {
      externalizeDeps: false,
      rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    resolve: { alias: { ...alias, "@": resolve("src/renderer/src") } },
    plugins: [react(), tailwindcss()],
  },
});
