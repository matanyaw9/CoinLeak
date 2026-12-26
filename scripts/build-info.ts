// What a build that is not a release says about itself: the commit, how many
// commits since the version's release, the day of the last one, and the last
// feature merged. Read from git once, by electron.vite.config.ts.

import { execFileSync } from "node:child_process";
import type { DevBuild } from "../src/shared/types";

/** Runs git and returns its output, trimmed. Throws when git does. */
export type Git = (...args: string[]) => string;

const runGit: Git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/** Null without git or outside a checkout. */
export function buildInfo(version: string, git: Git = runGit): DevBuild | null {
  const ask = (...args: string[]): string | null => {
    try {
      return git(...args) || null;
    } catch {
      return null;
    }
  };
  const commit = ask("rev-parse", "--short", "HEAD");
  const date = ask("log", "-1", "--format=%cs");
  if (!commit || !date) return null;
  // Null when the version has no tag here: not released yet, or tags not fetched.
  const commits = ask("rev-list", "--count", `v${version}..HEAD`);
  return {
    commit,
    edited: ask("status", "--porcelain", "--untracked-files=no") !== null,
    commits: commits === null ? null : Number(commits),
    date,
    feature: featureName(ask("log", "-1", "--merges", "--first-parent", "--format=%s")),
  };
}

/** "Merge feat/sync-all: Sync all (spec 63)" is "Sync all (spec 63)"; a merge with no words of its own is null. */
export function featureName(subject: string | null): string | null {
  return /^Merge [^:]+: (.+)$/.exec(subject ?? "")?.[1] ?? null;
}
