// Sending a report (spec 71): one POST to the fixed address, a session that
// can reach nothing else, and no trace of what the relay said.

import { describe, expect, it, vi } from "vitest";
import { canSend, lockRelaySession, postReport, RelayError, REPORT_URL, type Relay } from "./report-relay";

vi.mock("electron", () => ({ session: {} }));

const URL_ = "https://relay.example.test/report";
const BODY = { report: "CoinLeak troubleshooting report\n", note: "n", version: "0.1.0" };

const relay = (answer: () => Promise<Response>): Relay & { fetch: ReturnType<typeof vi.fn<Relay["fetch"]>> } => ({
  url: URL_,
  fetch: vi.fn<Relay["fetch"]>(answer),
});

const failure = async (r: Relay, timeoutMs?: number): Promise<unknown> => postReport(r, BODY, timeoutMs).catch((e: unknown) => e);

describe("postReport", () => {
  it("posts the body as JSON to the relay's address, following no redirect, and returns the number", async () => {
    const r = relay(() => Promise.resolve(Response.json({ id: 12 })));
    expect(await postReport(r, BODY)).toBe(12);
    expect(r.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = r.fetch.mock.lastCall ?? ["", {}];
    expect(url).toBe(URL_);
    expect(init).toMatchObject({ method: "POST", redirect: "error", credentials: "omit" });
    expect(JSON.parse(String(init.body))).toEqual(BODY);
  });

  it("fails with the status only when the relay refuses", async () => {
    const error = await failure(relay(() => Promise.resolve(new Response("secret text", { status: 429 }))));
    expect(error).toBeInstanceOf(RelayError);
    expect((error as RelayError).status).toBe(429);
    expect(String(error)).not.toContain("secret");
  });

  it.each([{}, { id: "12" }, { id: 0 }, { id: 1.5 }, null])("fails on an answer without a report number: %j", async (answer) => {
    expect(await failure(relay(() => Promise.resolve(Response.json(answer))))).toBeInstanceOf(RelayError);
  });

  it("gives up when no answer comes in time", async () => {
    expect(await failure(relay(() => new Promise<Response>(() => undefined)), 10)).toBeInstanceOf(RelayError);
  });
});

describe("canSend", () => {
  it("needs an https address, and this build without the env has none", () => {
    expect(canSend(URL_)).toBe(true);
    for (const url of ["", "not a url", "http://relay.example.test/report", "file:///tmp/x"]) expect(canSend(url), url).toBe(false);
    expect(REPORT_URL).toBe("");
  });
});

describe("lockRelaySession", () => {
  function locked(url: string): (asked: string) => boolean {
    let listener: ((details: { url: string }, callback: (r: { cancel: boolean }) => void) => void) | undefined;
    lockRelaySession(
      {
        setPermissionRequestHandler: () => undefined,
        setPermissionCheckHandler: () => undefined,
        webRequest: { onBeforeRequest: (l: typeof listener) => (listener = l) },
      } as never,
      url,
    );
    return (asked) => {
      let cancel = true;
      listener?.({ url: asked }, (r) => (cancel = r.cancel));
      return !cancel;
    };
  }

  it("lets only the exact relay address through", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const allows = locked(URL_);
    expect(allows(URL_)).toBe(true);
    for (const url of [
      "https://relay.example.test/other",
      "https://relay.example.test/report?x=1",
      "http://relay.example.test/report",
      "https://relay.example.test.evil.test/report",
      "https://evil.test/report",
      "https://api.github.com/repos",
    ]) {
      expect(allows(url), url).toBe(false);
    }
  });

  it("lets nothing through without an address", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(locked("")("https://evil.test/")).toBe(false);
  });
});
