import { describe, expect, it } from "vitest";
import { addLesson, lessonsDoc, lessonsForChecker } from "@/lib/upload-lessons";

describe("upload lessons", () => {
  it("reads a missing or broken document as empty", () => {
    expect(lessonsDoc(null)).toEqual({ next_id: 1, lessons: [] });
    expect(lessonsDoc({ lessons: "x" })).toEqual({ next_id: 1, lessons: [] });
  });
  it("adds a lesson with the next id and rejects a too-short one", () => {
    const one = addLesson(lessonsDoc(null), { by: "a", batch: 3, text: "  Never write  free delivery in titles ", at: "t" });
    expect(one.ok).toBe(true);
    if (!one.ok) return;
    expect(one.doc.lessons[0]).toMatchObject({ id: 1, batch: 3, text: "Never write free delivery in titles" });
    expect(one.doc.next_id).toBe(2);
    expect(addLesson(one.doc, { by: "a", batch: 3, text: "no", at: "t" })).toEqual({ ok: false, error: "short" });
  });
  it("sends only the latest 40 to the checker", () => {
    let doc = lessonsDoc(null);
    for (let i = 0; i < 50; i++) {
      const r = addLesson(doc, { by: "a", batch: 1, text: `lesson number ${i}`, at: "t" });
      if (r.ok) doc = r.doc;
    }
    const lines = lessonsForChecker(doc);
    expect(lines).toHaveLength(40);
    expect(lines[39]).toBe("- lesson number 49");
  });
});
