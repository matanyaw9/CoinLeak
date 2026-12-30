// The report relay's rules (spec 71): which requests it takes, and the issue
// each becomes. A plain function of the request, with the rate limit and the
// GitHub call passed in, so it is tested without Cloudflare or the network.
// It never logs anything and never passes GitHub's words on.

const MAX_BODY_BYTES = 70 * 1024;
const FIRST_LINE = "CoinLeak troubleshooting report";
const VERSION = /^[0-9A-Za-z.+-]{1,20}$/;

export interface Issue {
  title: string;
  body: string;
  labels: string[];
}

export interface Deps {
  /** False when this address sent too much. */
  allow(ip: string): Promise<boolean>;
  /** Files the issue and returns its number. */
  createIssue(issue: Issue): Promise<number>;
}

interface Report {
  report: string;
  note: string;
  version: string;
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/report") return refuse(404);
  if (!(await deps.allow(request.headers.get("cf-connecting-ip") ?? "unknown"))) return refuse(429);
  const sent = await readReport(request);
  if (!sent) return refuse(400);
  try {
    return Response.json({ id: await deps.createIssue(toIssue(sent)) });
  } catch {
    return refuse(502);
  }
}

const refuse = (status: number): Response => new Response(null, { status });

/** The body, or null when it is too big or not a CoinLeak report. */
async function readReport(request: Request): Promise<Report | null> {
  // The declared size first, so a huge body is not read at all.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_BODY_BYTES) return null;
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  const { report, note, version } = (body ?? {}) as Partial<Record<keyof Report, unknown>>;
  if (typeof report !== "string" || typeof note !== "string" || typeof version !== "string") return null;
  if (!report.startsWith(FIRST_LINE) || !VERSION.test(version)) return null;
  return { report, note, version };
}

/** The first failure code in the report's log, leaving out an earlier send of a report. */
function firstFailure(report: string): string | null {
  for (const line of report.split("\n")) {
    const code = /failed\b.* code=([A-Z_]{1,40})\b/.exec(line)?.[1];
    if (code && !code.startsWith("REPORT_")) return code;
  }
  return null;
}

function toIssue({ report, note, version }: Report): Issue {
  // A fence longer than any run of backticks inside, so the report stays in its block.
  const longest = Math.max(0, ...(report.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  const block = `${fence}text\n${report.replace(/\n$/, "")}\n${fence}\n`;
  return {
    title: `Report ${version}: ${firstFailure(report) ?? "no error"}`,
    body: note.trim() ? `${note.trim()}\n\n${block}` : block,
    labels: ["report"],
  };
}
