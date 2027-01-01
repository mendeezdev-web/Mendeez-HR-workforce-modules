// Reading a meeting transcript with several Gemini agents and one orchestrator. Server-only.
//
// The orchestrator is this file's code, not a model: it decides which agent runs when, what each one is given, what
// happens when one does not answer, and it is the only thing that writes anything. The agents only read and answer.
//
//   step 1, together:  the summary agent and the action agent each read the transcript
//   step 2, together:  the assigning agent picks a person for each thing the action agent found (it sees the people,
//                      their jobs and how many open tasks each has, and never the transcript), and the checking agent
//                      reads the transcript again and says which of the things were really asked for
//   step 3:            the orchestrator puts the answers together (lib/workforce/meeting-agents.ts mergeAgents)
//
// One agent failing does not lose the others' work: without the checking agent everything is kept and marked as not
// checked, without the assigning agent only a name that fits exactly one person is used. Only "missing-key", and the
// summary and the action agent both failing, stop the run.
import { MEETING_AGENT_PROMPTS } from "@/lib/constants";
import type { WfAgentStep } from "@/lib/types";
import { geminiGenerate } from "@/lib/api/gemini";
import { type AgentPerson, type MergedAction, mergeAgents, readActions, readAssignments, readChecks, readSummary } from "@/lib/workforce/meeting-agents";

export type MeetingAgentsRun = { summary: string; decisions: string[]; actions: MergedAction[]; steps: WfAgentStep[] };

const TIMEOUT_MS = 110_000;

/** Runs one agent and reads its answer. null when it did not answer in a usable form; throws only "missing-key". */
export async function runAgent<T>(name: WfAgentStep["agent"], system: string, steps: WfAgentStep[], user: string, maxTokens: number, read: (raw: string) => T | null, note: (out: T) => string): Promise<T | null> {
  const started = Date.now();
  try {
    const out = read(await geminiGenerate({ system, user, json: true, maxTokens, timeoutMs: TIMEOUT_MS }));
    steps.push({ agent: name, ok: out !== null, ms: Date.now() - started, note: out !== null ? note(out) : "Answered, but not in a form that could be used" });
    return out;
  } catch (e) {
    const word = e instanceof Error ? e.message : "";
    if (word === "missing-key") throw e;
    console.warn(`[agents] the ${name} agent did not answer:`, word);
    steps.push({ agent: name, ok: false, ms: Date.now() - started, note: word === "blocked" ? "Stopped by Google's safety filter" : /timeout|abort/i.test(word) ? "Took too long to answer" : "Did not answer" });
    return null;
  }
}

export const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** The people list as the assigning agent reads it: a line a person. */
export const peopleLines = (people: AgentPerson[]) =>
  people.map((p) => `${p.name} <${p.email}>${p.job ? `, ${p.job}` : ""}${p.department ? `, ${p.department}` : ""}${p.inMeeting ? ", in the meeting" : ""}, ${many(p.open, "open task")}`).join("\n");

const agent = <T>(name: keyof typeof MEETING_AGENT_PROMPTS, steps: WfAgentStep[], user: string, maxTokens: number, read: (raw: string) => T | null, note: (out: T) => string) =>
  runAgent(name, MEETING_AGENT_PROMPTS[name], steps, user, maxTokens, read, note);

export async function runMeetingAgents(input: { title: string; when: string; day: string; agenda: string; transcript: string; people: AgentPerson[] }): Promise<MeetingAgentsRun> {
  const steps: WfAgentStep[] = [];
  const known = new Set(input.people.map((p) => p.email));
  const meeting = `Meeting: ${input.title}\nDate: ${input.when} (${input.day})\nAgenda: ${input.agenda || "none given"}`;
  const withTranscript = `${meeting}\n\nTranscript:\n${input.transcript}`;

  const [summary, found] = await Promise.all([
    agent("summary", steps, withTranscript, 2500, readSummary, (s) => `Wrote the summary and ${many(s.decisions.length, "decision")}`),
    agent("actions", steps, withTranscript, 8000, readActions, (a) => `Found ${many(a.length, "thing")} to do`),
  ]);
  if (!summary && !found) throw new Error("ai-failed");

  let actions: MergedAction[] = [];
  if (found?.length) {
    const tasks = found.map((a) => `${a.n}. ${a.text}${a.who ? ` (name said: ${a.who})` : " (no name said)"}`).join("\n");
    const [assignments, checks] = await Promise.all([
      agent("assign", steps, `${meeting}\n\nTasks:\n${tasks}\n\nPeople:\n${peopleLines(input.people)}`, 5000, (raw) => readAssignments(raw, known), (a) => `Picked a person for ${a.filter((x) => x.owner).length} of ${found.length}`),
      agent("check", steps, `${withTranscript}\n\nTasks to check:\n${found.map((a) => `${a.n}. ${a.text}`).join("\n")}`, 5000, readChecks, (c) => `Found ${c.filter((x) => x.keep).length} of ${found.length} in the transcript`),
    ]);
    actions = mergeAgents(found, assignments, checks, input.people);
  }
  return { summary: summary?.summary || "", decisions: summary?.decisions || [], actions, steps };
}
