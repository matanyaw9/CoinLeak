import { describe, expect, it } from "vitest";
import { buildInfo, featureName, type Git } from "./build-info";

/** A git that knows these answers, by subcommand, and fails on the rest. */
function fakeGit(answers: Record<string, string>): Git {
  return (...args) => {
    const key = args.includes("--merges") ? "merges" : (args[0] ?? "");
    const answer = answers[key];
    if (answer === undefined) throw new Error("git failed");
    return answer;
  };
}

const answers = {
  "rev-parse": "abc1234",
  log: "2026-03-05",
  "rev-list": "18",
  status: "",
  merges: "Merge feat/blue: Blue buttons (spec 9)",
};

const noTag = { "rev-parse": "abc1234", log: "2026-03-05", status: " M a.ts", merges: "" };

describe("build info", () => {
  it("reads the commit, count, day and last feature", () => {
    expect(buildInfo("1.2.3", fakeGit(answers))).toEqual({
      commit: "abc1234",
      edited: false,
      commits: 18,
      date: "2026-03-05",
      feature: "Blue buttons (spec 9)",
    });
  });

  it("counts from the tag of this version", () => {
    const asked: string[][] = [];
    buildInfo("1.2.3", (...args) => {
      asked.push(args);
      return fakeGit(answers)(...args);
    });
    expect(asked).toContainEqual(["rev-list", "--count", "v1.2.3..HEAD"]);
  });

  it("has no count without the version's tag, and says when files were edited", () => {
    expect(buildInfo("9.9.9", fakeGit(noTag))).toMatchObject({ commits: null, edited: true });
  });

  it("is null without git", () => {
    expect(buildInfo("1.2.3", fakeGit({}))).toBeNull();
  });

  it("names a feature only from a merge that has words", () => {
    expect(featureName("Merge branch 'dev' into x")).toBeNull();
    expect(featureName(null)).toBeNull();
  });
});
