// Self-login on israeli-bank-scrapers 6.12.2, one mechanism for every provider:
// the library's own scraper for the company, with login() replaced (open the
// login page, wait for the user) and terminate() wrapped, then its own download.
// Every use of library internals lives in this file. Recheck it on upgrade.

import { createRequire } from "node:module";
import type { BrowserContext, Frame, HTTPRequest, Page, PuppeteerLifeCycleEvent } from "puppeteer";
import type { ScraperOptions, ScraperScrapingResult } from "israeli-bank-scrapers";
import type * as BaseModule from "israeli-bank-scrapers/lib/scrapers/base-scraper-with-browser.js";
import type * as DefinitionsModule from "israeli-bank-scrapers/lib/definitions.js";
import type * as ErrorsModule from "israeli-bank-scrapers/lib/scrapers/errors.js";
import type * as FactoryModule from "israeli-bank-scrapers/lib/scrapers/factory.js";
import { CodedError, type ErrorCode } from "@shared/errors";
import { isEnabledProvider, type EnabledProviderId } from "@shared/providers";
import { isAllowedHost } from "./allowlist";
import { codeForThrown } from "./errors";

// The library is CommonJS without an exports map; require keeps its default
// exports intact in Node, Electron, vitest and tsx alike.
const cjsRequire = createRequire(import.meta.url);
const { BaseScraperWithBrowser, LoginResults } = cjsRequire(
  "israeli-bank-scrapers/lib/scrapers/base-scraper-with-browser.js",
) as typeof BaseModule;
const { CompanyTypes } = cjsRequire("israeli-bank-scrapers/lib/definitions.js") as typeof DefinitionsModule;
const { ScraperErrorTypes } = cjsRequire("israeli-bank-scrapers/lib/scrapers/errors.js") as typeof ErrorsModule;
const createLibraryScraper = (cjsRequire("israeli-bank-scrapers/lib/scrapers/factory.js") as typeof FactoryModule)
  .default;

export const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const POLL_MS = 500;
const MAX_NAV_REPORTS = 10;

/** Copy of the library's SSO_AUTHORIZATION_REQUEST_ENDPOINT (visa-cal.js L31). */
export const CAL_SSO_URL = "https://connect.cal-online.co.il/col-rest/calconnect/authentication/SSO";
/** The login form Leumi's own login opens (leumi.js L218); its loginUrl (L20) is the marketing site. */
export const LEUMI_LOGON_URL = "https://hb2.bankleumi.co.il/authenticate/logon";

/**
 * Self-login has no credentials. The library builds form-fill values from
 * this object in getLoginOptions(); we never fill a form, so it stays empty.
 */
const NO_CREDENTIALS = Object.freeze({}) as never;

type LoginOptions = BaseModule.LoginOptions;
/** One entry of the library's possibleResults lists. */
export type SuccessCondition = string | RegExp | ((options?: { page?: Page }) => Promise<boolean>);

export interface SelfLoginHooks {
  /** Rejects when the sync must stop: window closed, cancelled, blocked navigation. */
  stopped: Promise<never>;
  onWaitingForLogin(): void;
  /** The login page answered with an HTTP error, often a bot check the user can solve (spec 64). The window stays open. */
  onLoginPageError?(httpStatus: number): void;
  onLoggedIn(): void;
  /** A main-frame navigation during the login wait, masked; at most 10 per sync (spec 70). */
  onLoginNavigation?(place: LoginPlace): void;
  /** The wait ended without a login: where the tab was last, masked (spec 70). */
  onLoginStopped?(place: LoginPlace & { ready: "yes" | "no" | "none" }): void;
  /** Our own failure during login. The library only sees a generic failure. */
  onLoginFailed(code: ErrorCode): void;
  /** The library starts its own cleanup (it closes its tab), after the download. */
  onFinishing?(): void;
  loginTimeoutMs?: number;
  pollMs?: number;
}

export interface SelfLoginScraper {
  scrape(): Promise<ScraperScrapingResult>;
}

/** Where the user logs in and what logged in looks like. */
export interface LoginPlan {
  loginUrl: string;
  waitUntil?: PuppeteerLifeCycleEvent;
  /** The user agent the library's own login sets, so tokens match its API calls. */
  userAgent?: string;
  /** Any one of these means logged in: the library's own Success list. */
  success: readonly SuccessCondition[];
  /** Opened once logged in, before the download, when the user ended up on another site: the library's API calls run from this page. */
  thenOpen?: string;
}

/**
 * The library scraper as self-login uses it. In the library's types these
 * members are protected (page, login, terminate) or untyped (baseUrl,
 * authorization); base-scraper-with-browser.js and the provider files, 6.12.2.
 */
interface LibraryScraper {
  page: Page;
  scrape(credentials: never): Promise<ScraperScrapingResult>;
  login(credentials: never): Promise<ScraperScrapingResult>;
  terminate(success: boolean): Promise<void>;
  navigateTo(url: string, waitUntil?: PuppeteerLifeCycleEvent): Promise<void>;
  getLoginOptions(credentials: never): LoginOptions;
}

/** Watches the login and hands the library what its own login would have captured. */
interface Capture {
  loggedIn(): void;
  dispose(): void;
}

/** Where one provider's self-login differs from the plain one. */
interface ProviderLogin {
  /** Our own plan. Default: the library's getLoginOptions(). */
  plan?(scraper: LibraryScraper): LoginPlan;
  /** Must also hold before login counts: what the library's own login waited for. */
  ready?(page: Page): Promise<boolean>;
  capture?(scraper: LibraryScraper): Capture;
}

/** A URL without its query and one trailing slash, and without its hash unless `keepHash`. */
function comparable(url: string, keepHash: boolean): string {
  const [beforeHash = "", ...hash] = url.toLowerCase().split("#");
  const trim = (part: string): string => (part.split("?")[0] ?? "").replace(/\/$/, "");
  return keepHash && hash.length > 0 ? `${trim(beforeHash)}#${trim(hash.join("#"))}` : trim(beforeHash);
}

/** The library's getKeyByValue() rules, but a string ignores what comparable() drops (spec 70). */
async function matches(condition: SuccessCondition, url: string, page: Page, keepHash: boolean): Promise<boolean> {
  if (condition instanceof RegExp) return condition.test(url);
  if (typeof condition === "string") return comparable(url, keepHash) === comparable(condition, keepHash);
  try {
    // The library passes { page, value } although its type only names page.
    return await condition({ page, value: url } as { page: Page });
  } catch {
    return false;
  }
}

async function holds(check: ((page: Page) => Promise<boolean>) | undefined, page: Page): Promise<boolean> {
  if (!check) return true;
  try {
    return await check(page);
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The tab's URL at one poll, and the ready check's answer (null: no check). */
export interface LoginPoll {
  url: string;
  ready: boolean | null;
}

/** Polls the tab's URL until it matches the provider's success result (and `ready` holds). */
export async function waitForLogin(
  page: Page,
  conditions: readonly SuccessCondition[],
  stopped: Promise<never>,
  timeoutMs = LOGIN_TIMEOUT_MS,
  pollMs = POLL_MS,
  ready?: (page: Page) => Promise<boolean>,
  onPoll?: (poll: LoginPoll) => void,
): Promise<void> {
  if (conditions.length === 0) throw new CodedError("BANK_CHANGED");
  // Discount and Yahav name their home page in the hash: there it has to match.
  const keepHash = conditions.some((c) => typeof c === "string" && c.includes("#"));
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const url = page.url();
    // Asked on every page, so a stuck login can say whether the page was ready.
    const isReady = ready ? await holds(ready, page) : null;
    onPoll?.({ url, ready: isReady });
    if (isReady !== false) {
      for (const condition of conditions) {
        if (await matches(condition, url, page, keepHash)) return;
      }
    }
    const left = deadline - Date.now();
    if (left <= 0) throw new CodedError("LOGIN_TIMEOUT");
    await Promise.race([sleep(Math.min(pollMs, left)), stopped]);
  }
}

/** A place in the sync window that is safe to log. */
export interface LoginPlace {
  host: string;
  path: string;
}

const MAX_SEGMENTS = 6;
const MAX_SEGMENT_LENGTH = 40;
const MAX_PATH_LENGTH = 120;

/** A path segment without account numbers, tokens or encoded text. */
function maskSegment(segment: string): string {
  // ";jsessionid=..." and the like carry a session token.
  const name = segment.split(";")[0] ?? "";
  if (name.length > MAX_SEGMENT_LENGTH || /[%@]/.test(name)) return "*";
  return name.replace(/\d+/g, "#").replace(/[^A-Za-z#_.~-]/g, "_");
}

/** Host and masked path only: never the query, the hash or a host outside the provider's allowlist. */
export function loginPlace(provider: EnabledProviderId, url: string): LoginPlace {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { host: "other", path: "/" };
  }
  // about:, data: and the like keep their whole content in the "path".
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return { host: "other", path: "/" };
  const segments = parsed.pathname.split("/").filter((s) => s !== "");
  const kept = segments.slice(0, MAX_SEGMENTS).map(maskSegment);
  if (segments.length > MAX_SEGMENTS) kept.push("...");
  return {
    host: isAllowedHost(provider, parsed.hostname) ? parsed.hostname : "other",
    path: `/${kept.join("/")}`.slice(0, MAX_PATH_LENGTH),
  };
}

/** Reports the bank tab's own navigations until the returned function is called. */
function watchNavigations(page: Page, provider: EnabledProviderId, hooks: SelfLoginHooks): () => void {
  let left = MAX_NAV_REPORTS;
  const onNavigated = (frame: Frame): void => {
    if (left <= 0 || frame !== page.mainFrame()) return;
    left -= 1;
    hooks.onLoginNavigation?.(loginPlace(provider, frame.url()));
  };
  page.on("framenavigated", onNavigated);
  return () => page.off("framenavigated", onNavigated);
}

/** The library's own login page and success list, from getLoginOptions(). */
function libraryPlan(scraper: LibraryScraper): LoginPlan {
  const options = scraper.getLoginOptions(NO_CREDENTIALS);
  return {
    loginUrl: options.loginUrl,
    waitUntil: options.waitUntil,
    userAgent: options.userAgent,
    success: options.possibleResults[LoginResults.Success] ?? [],
  };
}

async function hasElement(page: Page, selector: string): Promise<boolean> {
  const handle = await page.$(selector);
  if (!handle) return false;
  void handle.dispose().catch(() => {});
  return true;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Isracard and Amex override login() with API calls that post the password
 * (base-isracard-amex.js L331-409), so the library has no login page plan.
 * The user logs in on the page that login() opens (L343) instead; any page
 * of the personal area after it means logged in, and the download then uses
 * the page's session cookies (fetchGetWithinPage, L104 and L188).
 */
function isracardAmexPlan(scraper: LibraryScraper): LoginPlan {
  const baseUrl = (scraper as unknown as { baseUrl?: unknown }).baseUrl;
  if (typeof baseUrl !== "string" || !baseUrl.startsWith("https://")) throw new CodedError("BANK_CHANGED");
  return {
    loginUrl: `${baseUrl}/personalarea/Login`,
    success: [new RegExp(`^${escapeRegExp(baseUrl)}/personalarea/(?!login)`, "i")],
  };
}

/** Isracard's new site, where a login now lands (seen 2026-12-05); any page there except a login page. */
export const ISRACARD_NEW_SITE = /^https:\/\/web\.isracard\.co\.il\/(?!.*login)/i;

/**
 * Isracard now sends a logged-in user to its new site, but the library's API
 * calls still go to the old one (base-isracard-amex.js L328) from the page:
 * open the old site again before the download.
 */
function isracardPlan(scraper: LibraryScraper): LoginPlan {
  const plan = isracardAmexPlan(scraper);
  const baseUrl = String((scraper as unknown as { baseUrl: string }).baseUrl);
  return {
    ...plan,
    success: [...plan.success, ISRACARD_NEW_SITE],
    thenOpen: `${baseUrl}/services/ProxyRequestHandler.ashx`,
  };
}

/**
 * The library's own login reads the Authorization header of the SSO request
 * the login frame makes (visa-cal.js L262-283). Capture it the same way; if it
 * is empty, the library falls back to the token in sessionStorage (L238-244).
 */
function captureCalToken(scraper: LibraryScraper): Capture {
  let token = "";
  const page = scraper.page;
  const onRequest = (request: HTTPRequest): void => {
    if (request.url() !== CAL_SSO_URL) return;
    token = String(request.headers()["authorization"] ?? "").trim() || token;
  };
  page.on("request", onRequest);
  return {
    loggedIn() {
      // Same field the library's postAction sets (visa-cal.js L209, L283).
      if (token) (scraper as unknown as { authorization?: string }).authorization = token;
    },
    dispose() {
      page.off("request", onRequest);
    },
  };
}

/** Any page of the bank's host except its login, password and error flow. */
const HAPOALIM_AFTER_LOGIN = /^https:\/\/login\.bankhapoalim\.co\.il\/(?!ng-portals\/auth|authenticate|cgi-bin|mcp)/i;

/**
 * The home page's URL is not stable (a user report: logged in, never seen), so
 * any page past the login counts once the app data the download waits for first
 * is there (getRestContext, hapoalim.js). The library's own URLs stay.
 */
const HAPOALIM: ProviderLogin = {
  plan: (scraper) => {
    const plan = libraryPlan(scraper);
    return { ...plan, success: [...plan.success, HAPOALIM_AFTER_LOGIN] };
  },
  ready: async (page) =>
    (await page.evaluate("typeof window.bnhpApp?.restContext === 'string' && window.bnhpApp.restContext !== ''")) ===
    true,
};

/** The library's login page and success list are enough. */
const PLAIN: ProviderLogin = {};

/** Every provider CoinLeak can sync. Evidence for each: docs/banks/<id>.md. */
const PROVIDER_LOGIN: Readonly<Record<EnabledProviderId, ProviderLogin>> = {
  discount: PLAIN,
  mercantile: PLAIN,
  hapoalim: HAPOALIM,
  beinleumi: PLAIN,
  massad: PLAIN,
  otsarHahayal: PLAIN,
  pagi: PLAIN,
  yahav: PLAIN,
  max: PLAIN,
  beyahadBishvilha: PLAIN,
  visaCal: { capture: captureCalToken },
  leumi: { plan: (scraper) => ({ ...libraryPlan(scraper), loginUrl: LEUMI_LOGON_URL }) },
  // The URL can match before the account menu exists; the library's postLogin
  // waits for it (mizrahi.js L36, L182) and fetchData clicks it first (L196).
  mizrahi: { ready: (page) => hasElement(page, "#dropdownBasic") },
  // Its success URL is the public home page; the download needs the token the
  // login stores (behatsdaa.js L56, L73). Only its presence is read.
  behatsdaa: { ready: async (page) => (await page.evaluate("Boolean(localStorage.getItem('userToken'))")) === true },
  isracard: { plan: isracardPlan },
  amex: { plan: isracardAmexPlan },
};

/** The status in the library's navigateTo() error (base-scraper-with-browser.js), or null for any other failure. */
export function httpErrorStatus(e: unknown): number | null {
  const status = e instanceof Error ? /^Failed to navigate to url .* status code: (\d{3})$/.exec(e.message)?.[1] : undefined;
  return status ? Number(status) : null;
}

async function openLoginPage(scraper: LibraryScraper, plan: LoginPlan, hooks: SelfLoginHooks): Promise<void> {
  try {
    await scraper.navigateTo(plan.loginUrl, plan.waitUntil);
  } catch (e) {
    const status = httpErrorStatus(e);
    // No page at all (no network, a blocked host) still ends the sync.
    if (status === null) throw e;
    hooks.onLoginPageError?.(status);
  }
}

async function selfLogin(
  provider: EnabledProviderId,
  scraper: LibraryScraper,
  hooks: SelfLoginHooks,
): Promise<ScraperScrapingResult> {
  const login = PROVIDER_LOGIN[provider];
  const page = scraper.page;
  let capture: Capture | undefined;
  let lastPoll: LoginPoll | undefined;
  try {
    const plan = login.plan ? login.plan(scraper) : libraryPlan(scraper);
    capture = login.capture?.(scraper);
    if (plan.userAgent) await page.setUserAgent(plan.userAgent);
    // The library fixes a 1024x768 viewport; give the user a normal window instead.
    await page.setViewport(null);
    const stopWatching = watchNavigations(page, provider, hooks);
    try {
      await openLoginPage(scraper, plan, hooks);
      hooks.onWaitingForLogin();
      await waitForLogin(page, plan.success, hooks.stopped, hooks.loginTimeoutMs, hooks.pollMs, login.ready, (poll) => {
        lastPoll = poll;
      });
    } finally {
      stopWatching();
    }
    if (plan.thenOpen && new URL(page.url()).origin !== new URL(plan.thenOpen).origin) {
      // If it fails, the download's own requests fail and say so.
      await page.goto(plan.thenOpen, { waitUntil: "domcontentloaded" }).catch(() => {});
    }
    capture?.loggedIn();
    hooks.onLoggedIn();
    return { success: true };
  } catch (e) {
    const code = codeForThrown(e);
    // From the last poll: a closed window can no longer be asked.
    if (lastPoll && (code === "LOGIN_TIMEOUT" || code === "LOGIN_CANCELLED")) {
      const ready = lastPoll.ready === null ? "none" : lastPoll.ready ? "yes" : "no";
      hooks.onLoginStopped?.({ ...loginPlace(provider, lastPoll.url), ready });
    }
    hooks.onLoginFailed(code);
    return { success: false, errorType: ScraperErrorTypes.General };
  } finally {
    capture?.dispose();
  }
}

export interface LibraryOptionsInput {
  context: BrowserContext;
  preparePage: (page: Page) => Promise<void>;
  startDate: Date;
}

/** The only options we hand the library. No credentials, screenshots, raw data or verbose logs. */
export function libraryOptions(provider: EnabledProviderId, input: LibraryOptionsInput): ScraperOptions {
  return {
    companyId: CompanyTypes[provider],
    startDate: input.startDate,
    browserContext: input.context,
    preparePage: input.preparePage,
    combineInstallments: false,
    verbose: false,
    includeRawTransaction: false,
  };
}

/**
 * With DEBUG set, the library's `debug` logger prints whole API responses,
 * transactions included (visa-cal.js fetchData). Switch it off for the
 * instance the library itself resolves.
 */
export function silenceLibraryDebugLog(): void {
  const libraryRequire = createRequire(cjsRequire.resolve("israeli-bank-scrapers"));
  (libraryRequire("debug") as { disable(): string }).disable();
}

/**
 * The library's scraper for the company (its factory), changed on the
 * instance only: login() waits for the user instead of filling the form, and
 * terminate() tells us before the library closes its tab
 * (base-scraper-with-browser.js L94, L258).
 */
export function createSelfLoginScraper(
  provider: EnabledProviderId,
  input: LibraryOptionsInput,
  hooks: SelfLoginHooks,
): SelfLoginScraper {
  if (!isEnabledProvider(provider)) throw new CodedError("BAD_REQUEST");
  silenceLibraryDebugLog();
  const created: unknown = createLibraryScraper(libraryOptions(provider, input));
  // A scraper without a browser logs in from Node with the password: never ours.
  if (!(created instanceof BaseScraperWithBrowser)) throw new CodedError("BAD_REQUEST");
  const scraper = created as unknown as LibraryScraper;
  const terminate = scraper.terminate.bind(scraper);
  scraper.terminate = async (success) => {
    hooks.onFinishing?.();
    await terminate(success);
  };
  scraper.login = () => selfLogin(provider, scraper, hooks);
  return { scrape: () => scraper.scrape(NO_CREDENTIALS) };
}
