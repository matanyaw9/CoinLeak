// The relay Worker's request checks (spec 71, relay/report-worker/handle.ts),
// with the rate limit and GitHub faked. Here so the app's own test run and
// type check cover them.

import { describe, expect, it, vi } from "vitest";
import { handle, type Deps } from "../../relay/report-worker/handle";

const REPORT = "CoinLeak troubleshooting report\nLog (last 300 lines):\n";
const good = { report: REPORT, note: "I pressed Sync", version: "0.3.0" };

const post = (body: unknown, url = "https://relay.example.test/report", headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

function deps() {
  return {
    allow: vi.fn<Deps["allow"]>(() => Promise.resolve(true)),
    createIssue: vi.fn<Deps["createIssue"]>(() => Promise.resolve(12)),
  };
}

describe("the report relay", () => {
  it("files an issue and answers its number", async () => {
    const d = deps();
    const response = await handle(post(good, undefined, { "cf-connecting-ip": "203.0.113.7" }), d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: 12 });
    expect(d.allow).toHaveBeenCalledWith("203.0.113.7");
    expect(d.createIssue).toHaveBeenCalledWith({
      title: "Report 0.3.0: no error",
      body: `I pressed Sync\n\n\`\`\`text\n${REPORT}\`\`\`\n`,
      labels: ["report"],
    });
  });

  it("names the first failing code in the title, not an earlier send of a report", async () => {
    const d = deps();
    const report = [
      "CoinLeak troubleshooting report",
      "2026-12-01T10:00:00.000Z 0.3.0 report send_failed code=REPORT_SEND_FAILED",
      "2026-12-01T10:00:01.000Z 0.3.0 sync failed provider=discount stage=downloading code=BANK_CHANGED",
      "2026-12-01T10:00:02.000Z 0.3.0 ipc failed channel=sync:start code=NETWORK",
    ].join("\n");
    await handle(post({ ...good, report, note: "  " }), d);
    const issue = d.createIssue.mock.lastCall?.[0];
    expect(issue?.title).toBe("Report 0.3.0: BANK_CHANGED");
    expect(issue?.body.startsWith("```text\nCoinLeak")).toBe(true);
  });

  it("keeps a report with backticks inside its code block", async () => {
    const d = deps();
    await handle(post({ ...good, note: "", report: `${REPORT}\`\`\`\n@someone` }), d);
    expect(d.createIssue.mock.lastCall?.[0].body).toMatch(/^````text\n[\s\S]*\n````\n$/);
  });

  it("answers 404 to another method or path", async () => {
    for (const request of [
      new Request("https://relay.example.test/report"),
      new Request("https://relay.example.test/report", { method: "PUT", body: "x" }),
      post(good, "https://relay.example.test/"),
      post(good, "https://relay.example.test/report/more"),
    ]) {
      const d = deps();
      expect((await handle(request, d)).status).toBe(404);
      expect(d.createIssue).not.toHaveBeenCalled();
    }
  });

  it("answers 429 when the address sent too much", async () => {
    const d = { ...deps(), allow: () => Promise.resolve(false) };
    expect((await handle(post(good), d)).status).toBe(429);
    expect(d.createIssue).not.toHaveBeenCalled();
  });

  it.each([
    ["not JSON", "report"],
    ["null", "null"],
    ["no note", { report: REPORT, version: "0.3.0" }],
    ["a number for the report", { ...good, report: 1 }],
    ["another first line", { ...good, report: `Hello\n${REPORT}` }],
    ["a version that is not one", { ...good, version: "0.3.0\n@someone" }],
    ["too big", { ...good, note: "a".repeat(70 * 1024) }],
    ["too big in bytes", { ...good, note: "ש".repeat(36_000) }],
  ])("answers 400 to %s", async (_name, body) => {
    const d = deps();
    expect((await handle(post(body), d)).status).toBe(400);
    expect(d.createIssue).not.toHaveBeenCalled();
  });

  it("answers 400 to a declared size over the limit without reading the body", async () => {
    const d = deps();
    const request = post(good, undefined, { "content-length": String(80 * 1024) });
    expect((await handle(request, d)).status).toBe(400);
    expect(request.bodyUsed).toBe(false);
  });

  it("answers 502 without GitHub's words when GitHub fails", async () => {
    const d = { ...deps(), createIssue: () => Promise.reject(new Error("Bad credentials: ghp_secret")) };
    const response = await handle(post(good), d);
    expect(response.status).toBe(502);
    expect(await response.text()).toBe("");
  });
});
