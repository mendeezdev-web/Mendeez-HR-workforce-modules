import { describe, expect, it } from "vitest";
import { productListText } from "@/lib/cron/product-list";

const live = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, title: `Boxer ${i + 1}`, by: "planning@mendeez.com", undo_of: null, status: "done" as const }));
const batch = { id: 4, label: "", prepared: { by: "t", at: "2026-12-28 18:00" }, products: [{ status: "draft" }, { status: "live" }] } as never;

describe("Ata's daily list of products", () => {
  it("names what went live, what was taken off, and what waits", () => {
    const t = productListText([...live(2), { id: 9, title: "Socks", by: "ata@mendeez.com", undo_of: 3, status: "done" }], [batch])!;
    expect(t.title).toBe("Products: 2 new on the website");
    expect(t.body).toContain("- Boxer 2");
    expect(t.body).toContain("Taken off the website again:\n- Socks");
    expect(t.body).toContain("Waiting for Sufyan: 1 product, the oldest sent 2026-12-28 18:00");
    expect(t.body).toContain("do not need to approve");
  });
  it("does not count a change that failed or was undone as live", () => {
    expect(productListText([{ ...live(1)[0], status: "failed" }, { ...live(1)[0], status: "undone" }], [])).toBeNull();
  });
  it("cuts a long day and says how many more", () => {
    const body = productListText(live(33), [])!.body;
    expect(body).toContain("- and 3 more");
    expect(body.length).toBeLessThan(4000);
  });
  it("sends nothing on a day with nothing to tell", () => expect(productListText([], [])).toBeNull());
});
