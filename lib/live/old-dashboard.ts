// Reads files of the old dashboard (finance-dashboard) straight from its GitHub repository, read-only, so finance can
// bring its saved data across from a screen (bank statements and bank book, courier runs). Nothing here writes to GitHub.
// Server-only. Uses GITHUB_PAT, GITHUB_REPO ("owner/name") and GITHUB_BRANCH, like lib/live/roster-sync.ts. A caller can name
// another key: the daily tie-out uses OLD_DASHBOARD_READ_TOKEN, which can only read, when that is set.

function settings(key: string) {
  const token = process.env[key]?.trim();
  const repo = process.env.GITHUB_REPO?.trim();
  const branch = process.env.GITHUB_BRANCH?.trim() || "main";
  if (!token || !repo) throw new Error(`The GitHub settings (${key}, GITHUB_REPO) are not set on this server, so the old dashboard cannot be read.`);
  return { token, repo, branch };
}

async function call(path: string, accept: string, key = "GITHUB_PAT"): Promise<Response> {
  const { token, repo, branch } = settings(key);
  const url = `https://api.github.com/repos/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "mendeez-live" },
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new Error("GitHub could not be reached. Try again in a minute.");
  }
  if (res.status === 401 || res.status === 403) throw new Error(`GitHub refused the token in ${key}. It needs read access to the old dashboard's repository.`);
  return res;
}

/** The file names (and sizes) in one folder of the old dashboard. Empty when the folder is not there. */
export async function oldList(dir: string): Promise<{ name: string; size: number }[]> {
  const res = await call(dir, "application/vnd.github+json");
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`GitHub answered ${res.status}. Try again in a minute.`);
  const j = (await res.json()) as unknown;
  return Array.isArray(j) ? j.filter((x) => x && x.type === "file").map((x) => ({ name: String(x.name), size: Number(x.size) || 0 })) : [];
}

/** One JSON file of the old dashboard. Null when it does not exist. */
export async function oldJson<T>(path: string, key?: string): Promise<T | null> {
  const res = await call(path, "application/vnd.github.raw+json", key);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}. Try again in a minute.`);
  try {
    return JSON.parse((await res.text()).replace(/^﻿/, "")) as T;
  } catch {
    throw new Error(`${path} in the old dashboard is not valid JSON.`);
  }
}
