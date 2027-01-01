// What the meeting agents answer, checked, and how their answers are put together. Pure: the calls to Gemini and the
// order the agents run in are in lib/services/meeting-agents.ts.
//
//   the summary agent   writes the meeting up and lists what was decided
//   the action agent    finds what somebody has to do, with the name that was said and the words it rests on
//   the assigning agent picks the person for each thing from the people list, and says how sure it is
//   the checking agent  reads the transcript again and says which of the things were really asked for
//
// Nothing an agent says is taken on trust: an email must be one the app knows, a date a real date, and a thing the
// checking agent did not find in the transcript is dropped.
import { TASK_PRIORITIES } from "@/lib/constants";
import type { Task, WfActionItem } from "@/lib/types";

export type FoundAction = { n: number; text: string; who: string; due: string; priority: Task["priority"]; quote: string };
export type Assignment = { n: number; owner: string; sure: "high" | "medium" | "low"; why: string };
export type Check = { n: number; keep: boolean; sameAs: number; why: string };
export type AgentPerson = { email: string; name: string; job: string; department: string; inMeeting: boolean; open: number };
export type MergedAction = Pick<WfActionItem, "text" | "owner" | "due"> & Required<Pick<WfActionItem, "priority" | "sure" | "why" | "quote" | "checked">>;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
const whole = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** The object an agent answered with, or null when the answer is not JSON. A ```json fence around it is allowed. */
export function agentJson(raw: string): Record<string, unknown> | null {
  try {
    const out: unknown = JSON.parse(raw.replace(/^\s*```(?:json)?/, "").replace(/```\s*$/, "").trim());
    return out && typeof out === "object" && !Array.isArray(out) ? (out as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function readSummary(raw: string): { summary: string; decisions: string[] } | null {
  const o = agentJson(raw);
  const summary = text(o?.summary, 4000);
  if (!summary) return null;
  const decisions = (Array.isArray(o?.decisions) ? o.decisions : []).map((d) => text(d, 400)).filter(Boolean).slice(0, 30);
  return { summary, decisions };
}

/** The things to do, renumbered 1, 2, 3 in the order given so the later agents and the orchestrator agree on the numbers. */
export function readActions(raw: string): FoundAction[] | null {
  const o = agentJson(raw);
  if (!o || !Array.isArray(o.actions)) return null;
  return list(o.actions)
    .map((a) => {
      const due = text(a.due, 10);
      const priority = text(a.priority, 10).toLowerCase() as Task["priority"];
      return {
        text: text(a.text, 300),
        who: text(a.who, 80),
        due: /^\d{4}-\d{2}-\d{2}$/.test(due) && !Number.isNaN(Date.parse(`${due}T12:00:00Z`)) ? due : "",
        priority: (TASK_PRIORITIES as readonly string[]).includes(priority) ? priority : ("medium" as const),
        quote: text(a.quote, 300),
      };
    })
    .filter((a) => a.text)
    .slice(0, 40)
    .map((a, i) => ({ n: i + 1, ...a }));
}

/** Who each thing is for. An owner that is not one of the `known` emails becomes nobody, and nobody is never "high". */
export function readAssignments(raw: string, known: ReadonlySet<string>): Assignment[] | null {
  const o = agentJson(raw);
  if (!o || !Array.isArray(o.tasks)) return null;
  return list(o.tasks)
    .map((t) => {
      const email = text(t.owner, 120).toLowerCase();
      const owner = known.has(email) ? email : "";
      const said = text(t.sure, 10).toLowerCase();
      const sure: Assignment["sure"] = !owner ? "low" : said === "high" || said === "medium" ? said : "low";
      return { n: whole(t.n), owner, sure, why: text(t.why, 200) };
    })
    .filter((t) => t.n > 0);
}

export function readChecks(raw: string): Check[] | null {
  const o = agentJson(raw);
  if (!o || !Array.isArray(o.checks)) return null;
  return list(o.checks)
    .map((c) => ({ n: whole(c.n), keep: c.keep === true, sameAs: whole(c.same_as), why: text(c.why, 200) }))
    .filter((c) => c.n > 0);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * The one person a said name points to, by the name alone: the whole name, or a first or last name that only one
 * person has. "" when it fits nobody or more than one. Used when the assigning agent did not answer.
 */
export function nameMatch(who: string, people: Pick<AgentPerson, "email" | "name">[]): string {
  const said = norm(who);
  if (!said) return "";
  const exact = people.filter((p) => norm(p.name) === said);
  if (exact.length === 1) return exact[0].email;
  const part = people.filter((p) => norm(p.name).split(" ").some((w) => w.length > 2 && said.split(" ").includes(w)));
  return part.length === 1 ? part[0].email : "";
}

/**
 * The orchestrator's last step: one list from the three answers. `checks` null means the checking agent did not answer:
 * everything is kept, and marked as not checked. `assignments` null means the assigning agent did not answer: a said
 * name that fits exactly one person is used, as "medium", and the rest have nobody.
 */
export function mergeAgents(actions: FoundAction[], assignments: Assignment[] | null, checks: Check[] | null, people: AgentPerson[]): MergedAction[] {
  const checkOf = new Map((checks || []).map((c) => [c.n, c]));
  const ownerOf = new Map((assignments || []).map((a) => [a.n, a]));
  const kept = new Set<number>();
  const out: MergedAction[] = [];
  for (const a of actions) {
    const check = checkOf.get(a.n);
    if (checks && check && (!check.keep || (check.sameAs > 0 && check.sameAs !== a.n && kept.has(check.sameAs)))) continue;
    kept.add(a.n);
    const given = ownerOf.get(a.n);
    const byName = given ? "" : nameMatch(a.who, people);
    const owner = given?.owner || byName;
    out.push({
      text: a.text,
      owner,
      due: a.due,
      priority: a.priority,
      sure: !owner ? "low" : given ? given.sure : "medium",
      why: given?.why || (byName ? `"${a.who}" was named in the meeting` : a.who ? `"${a.who}" was named, but does not match one person` : "Nobody was named"),
      quote: a.quote,
      checked: !!check?.keep,
    });
  }
  return out;
}

/** Clear enough to become a task without a person looking first: an owner the assigning agent was sure of, and the checking agent found it in the transcript. */
export const isClear = (a: Pick<WfActionItem, "owner" | "sure" | "checked">) => !!a.owner && a.sure === "high" && !!a.checked;
