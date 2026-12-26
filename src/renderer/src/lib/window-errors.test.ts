// Spec 47: a page path becomes one of the fixed route names, and nothing else is sent.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { call } from "./api";
import { reportWindowFailure, routeNameOf } from "./window-errors";

vi.mock("./api", () => ({ call: vi.fn() }));

describe("routeNameOf", () => {
  it.each([
    ["/", "home"],
    ["", "home"],
    ["/transactions", "transactions"],
    ["/categories", "categories"],
    ["/rules", "rules"],
    ["/accounts", "accounts"],
    ["/splitwise", "splitwise"],
    ["/trash", "trash"],
    ["/settings", "settings"],
    ["/settings?shot=report", "settings"],
    ["/welcome", "welcome"],
    ["/nowhere", "other"],
    ["/other", "other"],
    ["/home", "other"],
    ["/transactions/some-private-name", "transactions"],
  ])("%s is %s", (path, name) => {
    expect(routeNameOf(path)).toBe(name);
  });
});

describe("reportWindowFailure", () => {
  beforeEach(() => {
    vi.mocked(call).mockReset();
  });

  it("sends only the kind and a route name", () => {
    vi.mocked(call).mockResolvedValue(null);
    reportWindowFailure("render");
    expect(vi.mocked(call).mock.calls).toEqual([["diag:windowError", { failure: "render", route: "other" }]]);
  });

  it("swallows a call that fails later", async () => {
    vi.mocked(call).mockRejectedValue(new Error("secret"));
    expect(() => reportWindowFailure("rejection")).not.toThrow();
    await Promise.resolve();
  });

  it("swallows a call that throws at once", () => {
    vi.mocked(call).mockImplementation(() => {
      throw new Error("secret");
    });
    expect(() => reportWindowFailure("error")).not.toThrow();
  });
});
