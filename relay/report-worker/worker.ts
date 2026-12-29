// The Cloudflare Worker (spec 71): wires handle.ts to Cloudflare's rate limit
// and to GitHub's "create an issue". The token lives only in the Worker's
// secrets. See README.md to deploy.

import { handle, type Issue } from "./handle";

interface Env {
  /** Secret: a fine-grained token, Issues read and write on the one repository. */
  GITHUB_TOKEN: string;
  /** "owner/name" of the private repository for reports. */
  REPORT_REPO: string;
  /** The rate limit binding in wrangler.toml. */
  LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

async function createIssue(env: Env, issue: Issue): Promise<number> {
  const response = await fetch(`https://api.github.com/repos/${env.REPORT_REPO}/issues`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "User-Agent": "coinleak-report-relay",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify(issue),
  });
  if (response.status !== 201) throw new Error("github");
  const { number } = (await response.json()) as { number?: unknown };
  if (typeof number !== "number") throw new Error("github");
  return number;
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> =>
    handle(request, {
      allow: async (ip) => (await env.LIMIT.limit({ key: ip })).success,
      createIssue: (issue) => createIssue(env, issue),
    }),
};
