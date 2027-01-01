import { describe, expect, it } from "vitest";
import { type AgentPerson, agentJson, isClear, mergeAgents, nameMatch, readActions, readAssignments, readChecks, readSummary } from "@/lib/workforce/meeting-agents";

const people: AgentPerson[] = [
  { email: "ali@example.test", name: "Ali Raza", job: "Accountant", department: "Finance", inMeeting: true, open: 2 },
  { email: "sara@example.test", name: "Sara Khan", job: "Designer", department: "Marketing", inMeeting: true, open: 0 },
  { email: "ali2@example.test", name: "Ali Ahmed", job: "Rider", department: "Ops", inMeeting: false, open: 1 },
];
const known = new Set(people.map((p) => p.email));

describe("what an agent answers", () => {
  it("is read as a JSON object, with or without a fence", () => {
    expect(agentJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(agentJson("[1,2]")).toBeNull();
    expect(agentJson("Sure! Here is the summary")).toBeNull();
  });
  it("gives a summary and the decisions, or nothing", () => {
    expect(readSummary('{"summary":" We met. ","decisions":["Open on Sunday", 4, ""]}')).toEqual({ summary: "We met.", decisions: ["Open on Sunday"] });
    expect(readSummary('{"summary":""}')).toBeNull();
    expect(readSummary("no")).toBeNull();
  });
  it("numbers the things to do, and trusts neither the date nor the priority", () => {
    const raw = JSON.stringify({ actions: [
      { text: "Send the report", who: "Ali", due: "2027-01-08", priority: "URGENT", quote: "I will send it" },
      { text: "", who: "Sara" },
      { text: "Book the hall", due: "Friday", priority: "asap" },
      "nonsense",
    ] });
    expect(readActions(raw)).toEqual([
      { n: 1, text: "Send the report", who: "Ali", due: "2027-01-08", priority: "urgent", quote: "I will send it" },
      { n: 2, text: "Book the hall", who: "", due: "", priority: "medium", quote: "" },
    ]);
    expect(readActions('{"actions":"none"}')).toBeNull();
  });
  it("drops an owner the app does not know, and is never sure of nobody", () => {
    const raw = JSON.stringify({ tasks: [
      { n: 1, owner: "ALI@example.test", sure: "High", why: "named" },
      { n: 2, owner: "stranger@example.test", sure: "high" },
      { n: 3, owner: "sara@example.test", sure: "certain" },
      { n: 0, owner: "sara@example.test" },
    ] });
    expect(readAssignments(raw, known)).toEqual([
      { n: 1, owner: "ali@example.test", sure: "high", why: "named" },
      { n: 2, owner: "", sure: "low", why: "" },
      { n: 3, owner: "sara@example.test", sure: "low", why: "" },
    ]);
  });
  it("reads the checks, keeping only a plain true", () => {
    expect(readChecks('{"checks":[{"n":1,"keep":true},{"n":2,"keep":"true","same_as":1,"why":"said twice"}]}')).toEqual([
      { n: 1, keep: true, sameAs: 0, why: "" },
      { n: 2, keep: false, sameAs: 1, why: "said twice" },
    ]);
  });
});

describe("nameMatch", () => {
  it("fits a whole name, or a part only one person has", () => {
    expect(nameMatch("Ali Raza", people)).toBe("ali@example.test");
    expect(nameMatch("sara", people)).toBe("sara@example.test");
    expect(nameMatch("Mr. Khan", people)).toBe("sara@example.test");
  });
  it("fits nobody when two people share the name, or none has it", () => {
    expect(nameMatch("Ali", people)).toBe("");
    expect(nameMatch("Bilal", people)).toBe("");
    expect(nameMatch("", people)).toBe("");
  });
});

describe("the orchestrator's merge", () => {
  const action = (n: number, who = "") => ({ n, text: `Thing ${n}`, who, due: "", priority: "medium" as const, quote: `quote ${n}` });
  const actions = [action(1, "Ali Raza"), action(2, "Sara"), action(3, "Ali Raza"), action(4)];

  it("drops what the checking agent did not find, and a thing said twice", () => {
    const merged = mergeAgents(
      actions,
      [{ n: 1, owner: "ali@example.test", sure: "high", why: "named" }, { n: 4, owner: "", sure: "low", why: "nobody named" }],
      [{ n: 1, keep: true, sameAs: 0, why: "" }, { n: 2, keep: false, sameAs: 0, why: "only an idea" }, { n: 3, keep: true, sameAs: 1, why: "" }, { n: 4, keep: true, sameAs: 0, why: "" }],
      people,
    );
    expect(merged.map((a) => a.text)).toEqual(["Thing 1", "Thing 4"]);
    expect(merged[0]).toMatchObject({ owner: "ali@example.test", sure: "high", checked: true, quote: "quote 1" });
    expect(merged[1]).toMatchObject({ owner: "", sure: "low", checked: true });
    expect(merged.map(isClear)).toEqual([true, false]);
  });
  it("keeps everything, unchecked, when the checking agent did not answer", () => {
    const merged = mergeAgents(actions, [{ n: 1, owner: "ali@example.test", sure: "high", why: "" }], null, people);
    expect(merged).toHaveLength(4);
    expect(merged.every((a) => !a.checked)).toBe(true);
    expect(merged.some(isClear)).toBe(false);
  });
  it("falls back to the name that was said when the assigning agent did not answer, and is never sure of it", () => {
    const merged = mergeAgents(actions, null, actions.map((a) => ({ n: a.n, keep: true, sameAs: 0, why: "" })), people);
    expect(merged.map((a) => [a.owner, a.sure])).toEqual([["ali@example.test", "medium"], ["sara@example.test", "medium"], ["ali@example.test", "medium"], ["", "low"]]);
    expect(merged.some(isClear)).toBe(false);
  });
  it("keeps a thing the checking agent said nothing about, unchecked", () => {
    const merged = mergeAgents([action(1)], [], [], people);
    expect(merged).toHaveLength(1);
    expect(merged[0].checked).toBe(false);
  });
});
