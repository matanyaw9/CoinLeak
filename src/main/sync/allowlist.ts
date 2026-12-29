// Which hosts the sync browser may reach, per provider. Pure: the browser
// launcher applies it twice (CDP request interception and host resolver rules).
// Every entry is explained in docs/banks/<provider>.md.

import type { EnabledProviderId } from "@shared/providers";

/**
 * Host suffixes: `telebank.co.il` allows itself and any `*.telebank.co.il`.
 * Only the provider's own domains: login page, logged-in site, and the API
 * its download calls from inside the page. Ads, analytics, session
 * recorders, fonts and widgets stay blocked.
 */
export const ALLOWED_HOSTS: Readonly<Record<EnabledProviderId, readonly string[]>> = {
  discount: ["telebank.co.il", "discountbank.co.il"],
  mercantile: ["telebank.co.il", "mercantile.co.il"],
  visaCal: ["cal-online.co.il"],
  hapoalim: ["bankhapoalim.co.il"],
  leumi: ["bankleumi.co.il", "leumi.co.il"],
  mizrahi: ["mizrahi-tefahot.co.il"],
  beinleumi: ["fibi.co.il"],
  massad: ["bankmassad.co.il"],
  otsarHahayal: ["bankotsar.co.il"],
  pagi: ["pagi.co.il"],
  yahav: ["yahav.co.il"],
  max: ["max.co.il"],
  isracard: ["isracard.co.il"],
  amex: ["americanexpress.co.il"],
  beyahadBishvilha: ["hist.org.il"],
  behatsdaa: ["behatsdaa.org.il"],
};

/** A CAPTCHA service a login may load: one host, and only these path prefixes. */
export interface CaptchaService {
  host: string;
  /** Also every subdomain of the host. */
  subdomains: boolean;
  paths: readonly string[];
}

/**
 * The CAPTCHA services every provider may load, so a CAPTCHA never blocks a
 * login (spec 73). The user solves it; CoinLeak never solves or reads it.
 * Google serves ads and analytics on the same hosts, so only /recaptcha/.
 */
export const CAPTCHA_SERVICES: readonly CaptchaService[] = [
  { host: "www.google.com", subdomains: false, paths: ["/recaptcha/"] },
  { host: "www.gstatic.com", subdomains: false, paths: ["/recaptcha/"] },
  { host: "www.recaptcha.net", subdomains: false, paths: ["/recaptcha/"] },
  { host: "hcaptcha.com", subdomains: true, paths: ["/"] },
  // Cloudflare Turnstile.
  { host: "challenges.cloudflare.com", subdomains: false, paths: ["/"] },
];

/**
 * Paths blocked even on the provider's own hosts. Isracard and Amex serve an
 * automation detector the library's own login aborts too
 * (base-isracard-amex.js L335-337, israeli-bank-scrapers 6.12.2).
 */
export const BLOCKED_PATHS: Readonly<Partial<Record<EnabledProviderId, readonly string[]>>> = {
  isracard: ["detector-dom.min.js"],
  amex: ["detector-dom.min.js"],
};

/** Schemes that never leave the machine. */
const LOCAL_SCHEMES = new Set(["data:", "blob:", "about:"]);

function own<T>(table: Readonly<Partial<Record<EnabledProviderId, T>>>, provider: EnabledProviderId): T | undefined {
  return Object.hasOwn(table, provider) ? table[provider] : undefined;
}

export function isAllowedHost(provider: EnabledProviderId, hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (own(ALLOWED_HOSTS, provider) ?? []).some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function isCaptchaUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return CAPTCHA_SERVICES.some(
    (service) =>
      (host === service.host || (service.subdomains && host.endsWith(`.${service.host}`))) &&
      service.paths.some((path) => url.pathname.startsWith(path)),
  );
}

/** True when the sync browser may load this URL for this provider. */
export function isAllowedUrl(provider: EnabledProviderId, url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (LOCAL_SCHEMES.has(parsed.protocol)) return true;
  if (parsed.protocol !== "https:" || parsed.port !== "") return false;
  if ((own(BLOCKED_PATHS, provider) ?? []).some((part) => parsed.pathname.toLowerCase().includes(part))) return false;
  return isAllowedHost(provider, parsed.hostname) || isCaptchaUrl(parsed);
}

/** What a blocked request is counted under: the host only, never path or query. */
export function blockedLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname || parsed.protocol;
  } catch {
    return "invalid-url";
  }
}

/**
 * Chromium `--host-resolver-rules`: every name fails to resolve except the
 * provider's and the CAPTCHA services. Backstop for traffic CDP interception
 * cannot see (WebSockets, background requests).
 */
export function hostResolverRules(provider: EnabledProviderId): string {
  const exclusions = ALLOWED_HOSTS[provider].flatMap((s) => [`EXCLUDE ${s}`, `EXCLUDE *.${s}`]);
  const captcha = CAPTCHA_SERVICES.flatMap(({ host, subdomains }) =>
    subdomains ? [`EXCLUDE ${host}`, `EXCLUDE *.${host}`] : [`EXCLUDE ${host}`],
  );
  return ["MAP * ~NOTFOUND", ...exclusions, ...captcha].join(", ");
}

/** Counts blocked requests by label. */
export class BlockedCounter {
  readonly #counts = new Map<string, number>();

  add(url: string): void {
    const label = blockedLabel(url);
    this.#counts.set(label, (this.#counts.get(label) ?? 0) + 1);
  }

  snapshot(): Record<string, number> {
    return Object.fromEntries([...this.#counts].sort(([a], [b]) => a.localeCompare(b)));
  }
}
