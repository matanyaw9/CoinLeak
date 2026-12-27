// spec 42 A: each About button asks main for its own fixed page by name, and a
// refused call is said in a toast.

import { isValidElement, type ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_MESSAGES } from "@shared/errors";
import { s } from "@/strings";
import { ApiError, call } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { AboutCard, type UpdateControls } from "./about-section";

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), call: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

type Props = { children?: ReactNode; onClick?: () => void };

/** Every Button in the card, with the words on it and what pressing it does. */
function buttons(node: ReactNode): { words: string; press: () => void }[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement<Props>(node)) return [];
  const { children, onClick } = node.props;
  if (node.type !== Button) return buttons(children);
  const words = [children].flat().filter((c) => typeof c === "string").join("");
  return [{ words, press: () => onClick?.() }];
}

const onReport = vi.fn();
const onWhatsNew = vi.fn();
const onCheck = vi.fn();
const controls: UpdateControls = { supported: true, busy: false, autoCheck: true, line: null, onAutoCheck: vi.fn(), onCheck };
const card = () => buttons(AboutCard({ version: "1.2.3", onReport, onWhatsNew, updates: controls }));

beforeEach(() => {
  vi.mocked(call).mockReset().mockResolvedValue(null);
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.info).mockReset();
  onReport.mockReset();
  onCheck.mockReset();
});

describe("About CoinLeak", () => {
  it.each([
    [s.about.allVersions, "releases"],
    [s.about.feedback, "feedback"],
    [s.about.star, "star"],
  ])("%s opens its fixed page", (words, link) => {
    card()
      .find((b) => b.words === words)
      ?.press();
    expect(vi.mocked(call).mock.calls).toEqual([["app:openLink", { link }]]);
  });

  it("has these buttons and no others", () => {
    expect(card().map((b) => b.words)).toEqual([s.whatsNew.open, s.about.updates, s.about.allVersions, s.about.feedback, s.about.star, s.about.report]);
  });

  it("opens the troubleshooting report without asking main for anything yet", () => {
    card()
      .find((b) => b.words === s.about.report)
      ?.press();
    expect(onReport).toHaveBeenCalledOnce();
    expect(vi.mocked(call)).not.toHaveBeenCalled();
  });

  it("says the coded message when the page cannot be opened", async () => {
    vi.mocked(call).mockRejectedValue(new ApiError({ code: "BAD_REQUEST", message: ERROR_MESSAGES.BAD_REQUEST }));
    card()
      .find((b) => b.words === s.about.allVersions)
      ?.press();
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(ERROR_MESSAGES.BAD_REQUEST));
  });
});

describe("spec 51: update controls", () => {
  it("Check for updates asks the window to check, and does not open a page itself", () => {
    card()
      .find((b) => b.words === s.about.updates)
      ?.press();
    expect(onCheck).toHaveBeenCalledOnce();
    expect(vi.mocked(call)).not.toHaveBeenCalled();
  });
});

/** All the plain text in a rendered tree. */
function texts(node: ReactNode): string[] {
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (!isValidElement<Props>(node)) return [];
  return texts(node.props.children);
}

describe("spec 53: About on Linux", () => {
  it("an AppImage (supported) shows the same controls as Windows, without the download hint", () => {
    const words = texts(AboutCard({ version: "1.2.3", onReport, onWhatsNew, updates: controls }));
    expect(words).toContain(s.about.autoCheck);
    expect(words).not.toContain(s.about.updatesHint);
  });

  it("any other Linux run (unsupported) keeps the Releases page way and says so", () => {
    const words = texts(AboutCard({ version: "1.2.3", onReport, onWhatsNew, updates: { ...controls, supported: false } }));
    expect(words).toContain(s.about.updatesHint);
    const press = buttons(AboutCard({ version: "1.2.3", onReport, onWhatsNew, updates: { ...controls, supported: false } }));
    expect(press.map((b) => b.words)).toContain(s.about.allVersions);
  });
});

describe("spec 60: a build made on this Mac", () => {
  const mac = () => AboutCard({ version: "1.2.3", onReport, onWhatsNew, updates: controls, macBuild: true });

  afterEach(() => vi.unstubAllGlobals());

  it("says to run the install command again, and shows it, in place of the update rows", () => {
    const words = texts(mac());
    expect(words).toContain(s.about.macBuild);
    expect(words).toContain(s.about.macCommand);
    expect(words).not.toContain(s.about.autoCheck);
    expect(words).not.toContain(s.about.updatesHint);
    expect(buttons(mac()).map((b) => b.words)).toEqual([s.whatsNew.open, s.about.macCopy, s.about.feedback, s.about.star, s.about.report]);
  });

  const pressCopy = () =>
    buttons(mac())
      .find((b) => b.words === s.about.macCopy)
      ?.press();

  it("Copy asks main to copy its command, sending no text, and says Copied", async () => {
    pressCopy();
    expect(vi.mocked(call).mock.calls).toEqual([["app:copyInstallCommand", undefined]]);
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith(s.about.macCopied));
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("a failed copy selects the command and says which keys copy it", async () => {
    vi.mocked(call).mockRejectedValue(new ApiError({ code: "UNKNOWN", message: ERROR_MESSAGES.UNKNOWN }));
    const element = {};
    const selectAllChildren = vi.fn();
    vi.stubGlobal("document", { getElementById: () => element });
    vi.stubGlobal("window", { getSelection: () => ({ selectAllChildren }) });
    pressCopy();
    await vi.waitFor(() => expect(toast.info).toHaveBeenCalledWith(s.about.macSelected));
    expect(selectAllChildren).toHaveBeenCalledWith(element);
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("a test build (owner, 2026-12-13)", () => {
  it("never offers updates and says to update with git, naming the commit", () => {
    const card = AboutCard({ version: "1.2.3", onReport, onWhatsNew, updates: controls, testBuild: { commit: "abc1234+" } });
    const words = texts(card);
    expect(words).toContain(s.about.testBuild("abc1234+"));
    expect(words).not.toContain(s.about.autoCheck);
    expect(buttons(card).map((b) => b.words)).not.toContain(s.about.updates);
  });
});
