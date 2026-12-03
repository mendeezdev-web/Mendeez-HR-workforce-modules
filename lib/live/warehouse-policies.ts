import { readAppConfig } from "@/lib/live/app-config";

const STATUS: Record<string, string> = {
  approved: "Live and binding",
  draft: "Draft",
  needs_input: "Not written yet",
};

type Raw = Record<string, unknown>;
type Gap = { field: string; prompt: string };
type Policy = {
  id: string;
  title: string;
  status: string;
  label: string;
  version: number;
  rule: string;
  lines: string[];
  gaps: Gap[];
  chosen: string;
  options: { key: string; title: string; chosen: boolean }[];
  why: string;
  evidence: string[];
};

type Pack = { updated: string; policies: Policy[] };

function text(value: unknown, max = 500) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (raw.includes("@")) return "";
  return raw.slice(0, max);
}

function money(line: string) {
  return /\bpkr\b|\brs\b|\$|inventory value/i.test(line);
}

function paragraphs(value: unknown) {
  return String(value ?? "")
    .split(/\n+/)
    .map((line) => line.replace(/^[\s·•\-]+/, "").replace(/\s+/g, " ").trim())
    .filter((line) => line && !/^-- \d+ of \d+ --$/.test(line) && !line.includes("@") && !money(line))
    .slice(0, 80);
}

async function load(): Promise<Pack | null> {
  try {
    const file = await readAppConfig<Raw>("policy_warehouse");
    if (!file) return null;
    const policies = (Array.isArray(file.policies) ? file.policies as Raw[] : []).map((row) => {
      const gaps = (Array.isArray(row.gaps) ? row.gaps as Raw[] : [])
        .filter((gap) => text(gap.answer, 20) === "")
        .map((gap) => ({ field: text(gap.field, 80), prompt: text(gap.prompt, 400) }))
        .filter((gap) => gap.field || gap.prompt);
      const advice = (row.recommendation || {}) as Raw;
      const decision = text(advice.decision, 8);
      const options = (Array.isArray(advice.options) ? advice.options as Raw[] : []).map((option) => ({
        key: text(option.key, 8),
        title: text(option.title, 80),
        chosen: text(option.key, 8) === decision && decision !== "",
      })).filter((option) => option.title);
      const history = Array.isArray(row.history) ? row.history as Raw[] : [];
      const chosen = text(history[history.length - 1]?.change, 200) || (options.find((option) => option.chosen) ? `Chosen: ${options.find((option) => option.chosen)?.title}` : "");
      const sources = Array.isArray(row.sources) ? row.sources as Raw[] : [];
      const written = sources.flatMap((source) => paragraphs(source.text));
      const status = text(row.status, 20);
      return {
        id: text(row.id, 24),
        title: text(row.title, 80) || text(row.id, 24),
        status,
        label: STATUS[status] || status || "—",
        version: Number(row.version) || 0,
        rule: text(row.rule, 500),
        lines: written,
        gaps,
        chosen,
        options,
        why: text(advice.why, 500),
        evidence: (Array.isArray(advice.evidence) ? advice.evidence as unknown[] : []).map((line) => text(line, 240)).filter((line) => line && !money(line)),
      };
    }).sort((a, b) => b.gaps.length - a.gaps.length || a.title.localeCompare(b.title));
    return { updated: text(file.updated, 10), policies };
  } catch {
    return null;
  }
}

export async function getWarehousePolicies() {
  const empty = { updated: "", error: "", live: 0, total: 0, blanks: 0, policies: [] as Policy[] };
  const pack = await load();
  if (!pack) return { ...empty, error: "The warehouse rules are not on this server." };
  return {
    ...empty,
    updated: pack.updated,
    live: pack.policies.filter((row) => row.status === "approved").length,
    total: pack.policies.length,
    blanks: pack.policies.reduce((sum, row) => sum + row.gaps.length, 0),
    policies: pack.policies,
  };
}
