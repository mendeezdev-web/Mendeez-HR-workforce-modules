import { describe, expect, it } from "vitest";
import { nextQuestionId, questionView, readNewQuestion } from "./questions";

describe("nextQuestionId", () => {
  it("numbers after the highest numeric id", () => {
    expect(nextQuestionId(["1", "15", "9", "x-3"])).toBe("16");
    expect(nextQuestionId([])).toBe("1");
  });
});

describe("readNewQuestion", () => {
  const base = { to_email: "Finance1@Mendeez.com", to_name: "Shoaib", topic: "", text: "What is the 10% uplift in rule 4?", context: "" };

  it("accepts a question and lower-cases the address", () => {
    expect(readNewQuestion(base)).toMatchObject({ ok: true, value: { to_email: "finance1@mendeez.com" } });
  });

  it("needs a person and a real question", () => {
    expect(readNewQuestion({ ...base, to_email: " " })).toEqual({ ok: false, error: "who" });
    expect(readNewQuestion({ ...base, text: "why?" })).toEqual({ ok: false, error: "text" });
  });
});

describe("questionView", () => {
  it("never carries the phone number", () => {
    const v = questionView({ id: 1, to_name: "Shoaib", to_phone: "923000000000", text: "Q", status: "sent" });
    expect(JSON.stringify(v)).not.toContain("923000000000");
    expect(v).toMatchObject({ to: "Shoaib", status: "sent" });
  });
});
