import { describe, expect, it } from "vitest";
import { diffMonth, diffRosters, monthStamp, syncedDoc } from "./roster-sync-rules";

const OCEAN = "00100010003";
const DHA = "00100010001";

describe("diffMonth", () => {
  it("is the same when shops match, whatever the staff order or the extra fields", () => {
    const old = { at: "2026-12-04 15:37", by: "Faraz", shops: { [OCEAN]: { manager: "0265", staff: ["0213", "0155"] } } };
    const live = { at: "2026-12-04 15:37", shops: { [OCEAN]: { manager: "0265", staff: ["0155", "0213"] } } };
    const d = diffMonth("2026-12", old, live);
    expect(d.status).toBe("same");
    expect(d.people).toEqual([]);
    expect(d.oldBy).toBe("Faraz");
  });

  it("is new when mendeez-live has no such month", () => {
    const d = diffMonth("2026-12", { at: "x", shops: { [DHA]: { manager: "0261", staff: ["0240"] } } }, undefined);
    expect(d.status).toBe("new");
    expect(d.people).toEqual([
      { code: "0240", from: "", to: DHA, fromManager: false, toManager: false },
      { code: "0261", from: "", to: DHA, fromManager: false, toManager: true },
    ]);
  });

  it("lists who moved and who became manager", () => {
    const live = { at: "2026-12-01 10:00", shops: { [DHA]: { manager: null, staff: ["0240", "0261"] }, [OCEAN]: { manager: "0265", staff: ["0213"] } } };
    const old = { at: "2026-12-04 15:37", shops: { [DHA]: { manager: "0261", staff: ["0240", "0213"] }, [OCEAN]: { manager: "0265", staff: [] } } };
    const d = diffMonth("2026-12", old, live);
    expect(d.status).toBe("changed");
    expect(d.editedHere).toBe(false);
    expect(d.people).toEqual([
      { code: "0213", from: OCEAN, to: DHA, fromManager: false, toManager: false },
      { code: "0261", from: DHA, to: DHA, fromManager: false, toManager: true },
    ]);
  });

  it("warns when mendeez-live saved the month after the old app did", () => {
    const old = { at: "2026-12-04 15:37", shops: { [DHA]: { manager: "0261", staff: [] } } };
    const live = { at: "2026-12-05 09:12:44", shops: { [DHA]: { manager: null, staff: ["0261"] } } };
    expect(diffMonth("2026-12", old, live).editedHere).toBe(true);
    // the same minute is not later
    expect(diffMonth("2026-12", old, { ...live, at: "2026-12-04 15:37:59" }).editedHere).toBe(false);
  });

  it("counts a shop missing on one side as empty, and reports the manager flags", () => {
    const old = { at: "a", shops: { [DHA]: { manager: null, staff: ["0173"], manager_pending: { name: "Ali" } }, [OCEAN]: { manager: null, staff: [], no_manager: true } } };
    const live = { at: "a", shops: { [DHA]: { manager: null, staff: ["0173"] } } };
    const d = diffMonth("2026-12", old, live);
    expect(d.status).toBe("changed");
    expect(d.people).toEqual([]);
    expect(d.flags.map((f) => f.shop + " " + f.text)).toEqual([`${DHA} New manager waiting for a GTech code: Ali`, `${OCEAN} Marked as having no manager`]);
  });

  it("is only_here when the old app has no such month", () => {
    expect(diffMonth("2027-01", undefined, { at: "a", shops: {} }).status).toBe("only_here");
  });
});

describe("monthStamp", () => {
  it("ignores order and the at/by fields, and changes when a placement does", () => {
    const a = { at: "1", by: "x", shops: { [OCEAN]: { manager: "1", staff: ["2", "3"] }, [DHA]: { manager: null, staff: [] } } };
    const b = { at: "2", shops: { [DHA]: { manager: null, staff: [] }, [OCEAN]: { manager: "1", staff: ["3", "2"] } } };
    expect(monthStamp(a)).toBe(monthStamp(b));
    expect(monthStamp(a)).not.toBe(monthStamp({ shops: { ...b.shops, [OCEAN]: { manager: "1", staff: ["3"] } } }));
    expect(monthStamp(a)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("diffRosters and syncedDoc", () => {
  it("covers both sides newest first and keeps the old month's fields when saving", () => {
    const old = { "2026-11": { at: "a", shops: {} }, "2026-12": { at: "b", shops: { [DHA]: { manager: null, staff: [], no_manager: true } } } };
    const live = { "2026-11": { at: "a", shops: {} }, "2027-01": { at: "c", shops: {} } };
    expect(diffRosters(old, live).map((d) => `${d.month} ${d.status}`)).toEqual(["2027-01 only_here", "2026-12 new", "2026-11 same"]);
    expect(syncedDoc(old["2026-12"])).toEqual({ at: "b", shops: { [DHA]: { manager: null, staff: [], no_manager: true } } });
  });
});
