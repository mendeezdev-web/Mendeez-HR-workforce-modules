import { expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ dbSelect: vi.fn(), dbUpdate: vi.fn(), dbInsert: vi.fn(), eq: (v: string) => `eq.${v}` }));
vi.mock("@/lib/api/db", () => db);
import { defectAction } from "@/lib/records/photo-defects";

const close = (id: string) => defectAction({ id, action: "close", by: "ho@mendeez.com", canCloseDefects: true });

it("closes a defect brought over under its own number, and refuses any other shape", async () => {
  db.dbSelect.mockResolvedValue([{ id: "D-018-0733-old", version: 1, doc: { id: "D-018-0733-old", store: "00100010018", status: "open" } }]);
  db.dbUpdate.mockResolvedValue([{ id: "D-018-0733-old" }]);
  expect((await close("D-018-0733-old")).status).toBe("closed");
  await expect(close("D-018-0733-new")).rejects.toThrow("Unknown defect");
});
