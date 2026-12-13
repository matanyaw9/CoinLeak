import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const release = process.env["COINLEAK_RELEASE"] === "1";

/** The short commit this build is made from, "+" when it has uncommitted changes; null in releases or without git. */
function commit(): string | null {
  if (release) return null;
  try {
    const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return git("rev-parse", "--short", "HEAD") + (git("status", "--porcelain", "--untracked-files=no") ? "+" : "");
  } catch {
    return null;
  }
}

const alias = {
  "@core": resolve("src/core"),
  "@shared": resolve("src/shared"),
};

export default defineConfig({
  main: {
    resolve: { alias },
    // True only in builds made by the release workflow (it sets COINLEAK_RELEASE=1); every other build shows "dev"
    // and the commit it was built from, and never updates itself (it is tested with git).
    define: { __COINLEAK_RELEASE__: JSON.stringify(release), __COINLEAK_COMMIT__: JSON.stringify(commit()) },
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
