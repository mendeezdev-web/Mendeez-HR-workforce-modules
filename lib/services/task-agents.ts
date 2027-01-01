// Turning what a manager wrote into tasks for people, with several Gemini agents and one orchestrator. Server-only.
//
// The orchestrator is this file's code, not a model, as it is for a meeting (lib/services/meeting-agents.ts): it decides
// which agent runs when and what each one is given, and nothing is written by an agent.
//
//   step 1:            the planning agent splits the manager's words into tasks
//   step 2, together:  the assigning agent picks a person for each task (it sees the people, their jobs and how many
//                      open tasks each has), and the checking agent reads the manager's words again and says which of
//                      the tasks they really ask for
//   step 3:            the orchestrator puts the answers together (lib/workforce/meeting-agents.ts mergeAgents)
//
// Without the planning agent there is nothing to go on, so the run stops ("ai-failed"). Without the checking agent every
// task is kept and marked as not checked; without the assigning agent only a name that fits exactly one person is used.
import { TASK_AGENT_PROMPTS } from "@/lib/constants";
import type { WfAgentStep } from "@/lib/types";
import { many, peopleLines, runAgent } from "@/lib/services/meeting-agents";
import { type AgentPerson, type MergedAction, mergeAgents, readActions, readAssignments, readChecks } from "@/lib/workforce/meeting-agents";

export type TaskAgentsRun = { actions: MergedAction[]; steps: WfAgentStep[] };

export async function runTaskAgents(input: { brief: string; today: string; people: AgentPerson[] }): Promise<TaskAgentsRun> {
  const steps: WfAgentStep[] = [];
  const known = new Set(input.people.map((p) => p.email));
  const weekday = new Date(`${input.today}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const asked = `Today: ${input.today} (${weekday})\n\nWhat the manager wrote:\n${input.brief}`;

  const found = await runAgent("plan", TASK_AGENT_PROMPTS.plan, steps, asked, 6000, readActions, (a) => `Split it into ${many(a.length, "task")}`);
  if (!found) throw new Error("ai-failed");
  if (!found.length) return { actions: [], steps };

  const tasks = found.map((a) => `${a.n}. ${a.text}${a.who ? ` (name written: ${a.who})` : " (no name written)"}`).join("\n");
  const [assignments, checks] = await Promise.all([
    runAgent("assign", TASK_AGENT_PROMPTS.assign, steps, `Tasks:\n${tasks}\n\nPeople:\n${peopleLines(input.people)}`, 5000, (raw) => readAssignments(raw, known), (a) => `Picked a person for ${a.filter((x) => x.owner).length} of ${found.length}`),
    runAgent("check", TASK_AGENT_PROMPTS.check, steps, `${asked}\n\nTasks to check:\n${found.map((a) => `${a.n}. ${a.text}`).join("\n")}`, 5000, readChecks, (c) => `Found ${c.filter((x) => x.keep).length} of ${found.length} in what was written`),
  ]);
  return { actions: mergeAgents(found, assignments, checks, input.people), steps };
}
