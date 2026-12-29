import { describe, expect, it } from "vitest";
import { similar as appSimilar } from "@/lib/photo-walk/verdict";
import { fieldsThatDiffer, numbersMatch, plan, totals } from "../scripts/import-old/compare.mjs";
import { OLD_COMMISSION_KEY, similar, TYPES } from "../scripts/import-old/records.mjs";
import { asPage, asText, report } from "../scripts/import-old/report.mjs";

// The shapes are cut from the old dashboard's files; names, phone numbers and messages are made up or left out.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Doc = Record<string, any>;
const TODAY = "2026-12-29";
const AT = "2026-12-29 18:00:00";

/** Runs a type the way run.mjs does, and "stores" the result in memory so a second run can be tried. */
function run(key: string, files: Doc, db: Doc, pick = (r: Doc) => !!r) {
  const type = (TYPES as Doc)[key];
  const compare = () => plan(type.old(files, db, TODAY), type.now(db), type.renamed) as Doc;
  const before = compare();
  const add = before.add.filter(pick);
  const steps: Doc[] = add.length ? type.store(add, db, AT, files) : [];
  return { type, before, steps, compare };
}
const ids = (list: Doc[]) => list.map((r) => r.id);

const MALIR = "00100010018";
const defect = (id: string, over: Doc = {}): Doc => ({ id, store: MALIR, date: "2026-12-04", walk_id: `PW-${MALIR}-2026-12-04`, source: "ai", station: "maintenance1", severity: "medium", category: "maintenance", text: "Exposed unfinished ceiling with soot stains", photo: "pwalk/00100010018/2026-12-04/maintenance1-1.jpg", status: "open", opened_at: "2026-12-04 11:01:35", opened_by: "shop", last_seen: "2026-12-04", seen_count: 0, seen: [], recurrence_of: null, recurrences: 0, ...over });
const row = (doc: Doc, version = 1) => ({ id: doc.id, doc, version });
const book = (...defects: Doc[]) => ({ "data/app/photo_walk_defects.json": { defects } });

describe("comparing two records", () => {
  it("does not mind the order of keys, an empty value, or our own mark", () => {
    expect(fieldsThatDiffer({ a: { x: 1, y: [1, 2] }, b: "" }, { b: null, a: { y: [1, 2], x: 1 }, imported: { from: "x" } })).toEqual([]);
    expect(fieldsThatDiffer({ a: [1, 2] }, { a: [2, 1], c: 1 })).toEqual(["a", "c"]);
  });
});

describe("photo walk defects", () => {
  it("adds a missing one with its old number and a mark, and nothing the second time", () => {
    const db: Doc = { defects: [] };
    const r = run("defects", book(defect("D-018-0738")), db);
    const [stored] = r.steps[0].rows;
    expect(stored).toMatchObject({ id: "D-018-0738", shop_code: MALIR, status: "open", updated_by: "old dashboard import" });
    expect(stored.doc.imported).toEqual({ from: "old dashboard", old_id: "D-018-0738", at: AT });
    expect(stored.doc.photo).toBe("pwalk/00100010018/2026-12-04/maintenance1-1.jpg");
    db.defects.push(row(stored.doc));
    expect(r.compare()).toMatchObject({ add: [], differs: [], clash: [] });
  });

  it("reports one that was changed in either app and never adds or changes it", () => {
    const db = { defects: [row(defect("D-018-0700", { status: "closed", closed_at: "2026-12-20 10:00:00" }), 3)] };
    const { before, steps } = run("defects", book(defect("D-018-0700", { seen_count: 4 })), db);
    expect(steps).toEqual([]);
    expect(before.differs[0].fields).toEqual(["closed_at", "seen_count", "status"]);
    expect(before.differs[0].now.edited).toBe(true);
  });

  it("gives one whose number means another defect here its own number, once", () => {
    const mine = defect("D-018-0733", { text: "Broken hanger rail", opened_at: "2026-12-06T08:00:00.000Z", station: "floor" });
    const db: Doc = { defects: [row(mine)] };
    const r = run("defects", book(defect("D-018-0733"), defect("D-018-0740", { recurrence_of: "D-018-0733", merged_ids: ["D-018-0733", "D-018-0500"] })), db);
    expect(ids(r.steps[0].rows)).toEqual(["D-018-0733-old", "D-018-0740"]);
    expect(r.steps[0].rows[0].doc).toMatchObject({ id: "D-018-0733-old", imported: { old_id: "D-018-0733" } });
    // a defect that names it follows it to the new number
    expect(r.steps[0].rows[1].doc).toMatchObject({ recurrence_of: "D-018-0733-old", merged_ids: ["D-018-0733-old", "D-018-0500"] });
    db.defects.push(...r.steps[0].rows.map((x: Doc) => row(x.doc)));
    const again = r.compare();
    expect(again.add).toEqual([]);
    expect(again.differs).toEqual([]);
    expect(db.defects[0].doc).toEqual(mine);
  });

  it("knows the same defect after its wording or its opening time was rewritten", () => {
    const old = defect("D-018-0600");
    for (const now of [defect("D-018-0600", { text: "Ceiling not finished" }), defect("D-018-0600", { opened_at: "2026-12-04T06:01:35.000Z" })]) {
      expect(run("defects", book(old), { defects: [row(now)] }).before).toMatchObject({ clash: [], add: [] });
    }
  });

  it("says how many open ones look like a defect the new app has open already", () => {
    const db = { defects: [row(defect("D-018-0801", { text: "Unfinished ceiling exposed, soot stains visible", opened_at: "x" }))] };
    const { type, before } = run("defects", book(defect("D-018-0738"), defect("D-018-0739", { station: "floor" })), db);
    expect(type.notes(before, db)[0]).toMatch(/^2 of the defects.* 1 of those/);
  });

  it("judges likeness as the app does", () => {
    const texts = ["Exposed unfinished ceiling with soot stains", "Soot stains on the exposed ceiling", "Dust", "dust.", "Broken rail near counter", ""];
    for (const a of texts) for (const b of texts) expect(similar(a, b)).toBe(appSimilar(a, b));
  });
});

const photo = (rechecks: Doc[] = []) => ({ at: "2026-12-04 12:14:04", url: "https://store.private.blob.example/pwalk/a.jpg", pathname: "pwalk/a.jpg", access: "private", verdict: { issues: [] }, rechecks });
const walk = (over: Doc = {}): Doc => ({ id: `PW-${MALIR}-2026-12-04`, role: "manager", store: MALIR, date: "2026-12-04", started_at: "2026-12-04 12:13:49", status: "done", plan: ["facade"], stations: { facade: { key: "facade", attempts: [photo()], final: photo(), status: "done" } }, ...over });
const walkFiles = (list: Doc[], defects: Doc[] = []) => ({ "data/app/photo_walks/2026-12.json": { month: "2026-12", walks: Object.fromEntries(list.map((w) => [`${w.store}|${w.date}${w.role === "asm" ? "|asm" : ""}`, w])) }, ...book(...defects) });

describe("photo walks", () => {
  it("adds the missing ones, the shop's own and the visit, and keeps the old photo link", () => {
    const visit = walk({ id: `PWA-${MALIR}-2026-12-04`, role: "asm", started_at: "2026-12-04 15:00:00" });
    const db: Doc = { walks: [], defects: [] };
    const r = run("walks", walkFiles([walk(), visit]), db);
    expect(r.steps[0].rows.map((x: Doc) => [x.id, x.shop_code, x.walk_date])).toEqual([[`PW-${MALIR}-2026-12-04`, MALIR, "2026-12-04"], [`PWA-${MALIR}-2026-12-04`, MALIR, "2026-12-04"]]);
    expect(r.steps[0].rows[0].doc.stations.facade.final.url).toBe("https://store.private.blob.example/pwalk/a.jpg");
    db.walks.push(...r.steps[0].rows.map((x: Doc) => row(x.doc)));
    expect(r.compare()).toMatchObject({ add: [], differs: [], clash: [] });
  });

  it("leaves a day both apps walked to the new app, and says so", () => {
    const db = { walks: [row(walk({ started_at: "2026-12-04T09:00:00.000Z" }))], defects: [] };
    const { type, before } = run("walks", walkFiles([walk()]), db);
    expect(before.add).toEqual([]);
    const page = report(type, before, { today: TODAY, oldDate: "x" });
    expect(page.ok).toBe(false);
    expect(asText(page)).toContain("both apps have a walk of this shop and day");
  });

  it("points a re-check at the number the defect got here", () => {
    const now = defect("D-018-0733", { text: "Broken hanger rail", opened_at: "2026-12-06T08:00:00.000Z" });
    const checked = photo([{ id: "D-018-0733", present: true }, { id: "D-018-0001", present: false }]);
    const files = walkFiles([walk({ stations: { facade: { key: "facade", attempts: [checked], final: checked, status: "done" } } })], [defect("D-018-0733")]);
    const facade = run("walks", files, { walks: [], defects: [row(now)] }).steps[0].rows[0].doc.stations.facade;
    for (const a of [facade.final, facade.attempts[0]]) expect(ids(a.rechecks)).toEqual(["D-018-0733-old", "D-018-0001"]);
  });
});

describe("stock counts", () => {
  const day = (date: string, over: Doc = {}) => ({ date, store: MALIR, status: "closed", plan: [], counts: { "BT-0001|Navy": { M: 1 } }, results: {}, ...over });
  const month = (...days: Doc[]) => ({ store: MALIR, month: "2026-12", days: Object.fromEntries(days.map((d) => [d.date, d])) });
  const variance = (id: string, over: Doc = {}) => ({ id, store: MALIR, date: "2026-12-04", card: "BT-0001|Navy", diff: -1, status: "open", ...over });
  const files = (doc: Doc, variances: Doc[] = []) => ({ [`data/app/self_audit/${MALIR}_2026-12.json`]: doc, [`data/app/self_audit/${MALIR}.json`]: { store: MALIR, rounds: [], variances } });
  const held = (doc: Doc) => ({ key: `${MALIR}_2026-12`, shop: MALIR, month: "2026-12", doc, updated_at: "2026-12-20T10:00:00.123+00:00" });

  it("adds missing days to the month, only when nobody saved it since, and leaves the days that are there", () => {
    const mine = day("2026-12-05", { counts: {}, status: "open" });
    const db: Doc = { audits: [held(month(mine))] };
    const r = run("counts", files(month(day("2026-12-04"), day("2026-12-05"), day(TODAY))), db);
    const [step] = r.steps;
    expect(step).toMatchObject({ kind: "patch", match: { key: `${MALIR}_2026-12`, updated_at: "2026-12-20T10:00:00.123+00:00" } });
    // today's plan is not taken from the old app
    expect(Object.keys(step.body.doc.days)).toEqual(["2026-12-04", "2026-12-05"]);
    expect(step.body.doc.days["2026-12-05"]).toEqual(mine);
    expect(r.type.explain(r.before.differs[0])).toBe("counted in the old app only");
    db.audits = [held(step.body.doc)];
    expect(r.compare().add).toEqual([]);
  });

  it("makes the month when it is not there", () => {
    const { steps } = run("counts", files(month(day("2026-12-04"))), { audits: [] });
    expect(steps[0]).toMatchObject({ kind: "insert", rows: [{ key: `${MALIR}_2026-12`, shop: MALIR, month: "2026-12" }] });
  });

  it("lists variances but never adds one", () => {
    const db = { audits: [{ key: MALIR, shop: MALIR, month: null, doc: { variances: [variance("AUD-018-1", { status: "closed" })] }, updated_at: "x" }] };
    const f = files(month(), [variance("AUD-018-1"), variance("AUD-018-2")]);
    const { type, before, steps } = run("counts", f, db);
    expect(steps).toEqual([]);
    expect(type.notes(before, db, f)[0]).toContain("2 in the old app, 1 of them not in the new one (1 open), 1 different");
  });
});

describe("questions, costs and tasks", () => {
  const question = { id: 1, to_name: "Finance", text: "Is the uplift right?", status: "sent", sent_at: "2026-10-12T10:23:46.856Z" };
  it("adds a missing question and reports one answered here", () => {
    const files = { "data/app/questions.json": { questions: [question, { ...question, id: 2, text: "Another?" }] } };
    const { before, steps } = run("questions", files, { questions: [{ id: "1", version: 2, doc: { ...question, status: "answered", answer: "yes" } }] });
    expect(before.differs[0].fields).toEqual(["answer", "status"]);
    expect(steps[0].rows).toMatchObject([{ id: "2", status: "sent", doc: { id: 2, imported: { old_id: "2" } } }]);
  });

  it("compares every cost, and an empty retail price is not a difference", () => {
    const files = { "data/cost_overrides.json": { costs: { "0000002": 1000, "0000008": 514, "0000009": 514 }, retail: { "0000002": 2490, "0000008": 1990 } } };
    const db = { costs: [{ id: "0000002", version: 2, doc: { barcode: "0000002", cost: 1100, retail: 2490 } }, { id: "0000009", version: 1, doc: { barcode: "0000009", cost: 514, retail: null } }] };
    const { type, before, steps } = run("costs", files, db);
    expect(ids(before.same.map((x: Doc) => x.old))).toEqual(["0000009"]);
    expect(type.explain(before.differs[0])).toBe("cost 1000 / 1100, retail 2490 / 2490");
    expect(steps[0].rows).toMatchObject([{ id: "0000008", sku: "0000008", doc: { barcode: "0000008", cost: 514, retail: 1990 } }]);
  });

  const task = { id: 28, title: "Check the fabric", description: "", assigned_to: "A@mendeez.com", assigned_by: "b@mendeez.com", department: "planning", due_date: null, priority: "high", status: "done", response_type: "short", notes: "", created_at: "2026-06-12T14:30:00Z", created_by: "b@mendeez.com", updated_at: "2026-11-30T08:11:00.333Z", updated_by: "b@mendeez.com", completed_at: "2026-11-30T08:11:00.333Z" };
  it("reports a task closed in the old app only, and adds a missing one with its dates", () => {
    const here = { id: "28", at: "2026-06-12T14:30:00+00:00", title: "Check the fabric", description: "", notes: "", team: "planning", owner: "a@mendeez.com", assigned_by: "b@mendeez.com", due: "", priority: "high", status: "todo", response_type: "short", sheet_url: "", answer: "" };
    const { type, before, steps } = run("tasks", { "data/tasks.json": { tasks: [task, { ...task, id: 29, title: "Another" }] } }, { tasks: [here] });
    expect(before.differs[0].fields).toEqual(["status"]);
    expect(type.explain(before.differs[0])).toBe("status done / todo");
    expect(steps[0].rows).toMatchObject([{ id: "29", team: "planning", owner: "a@mendeez.com", at: task.created_at, completed_at: task.completed_at, updated_by: "old dashboard import" }]);
  });
});

describe("purchase orders", () => {
  const order = (id: number, po: string, over: Doc = {}) => ({ id, type: "po", stage: "finance_review", title: `PO ${po}`, amount_pkr: 454300, status: "pending", raised_at: "2026-08-10T12:39:53.400Z", fields: { gtech_po_id: po, generated_by: "PLANNING", owner_approved_email: "ceo@mendeez.com", owner_approved_at: "2026-08-10T12:39:53.400Z" }, ...over });
  const files = { "data/approvals.json": { approvals: [order(1, "POD-001604"), order(2, "POD-001602", { stage: "owner_review" }), order(3, "POD-001600"), order(4, "POD-001500", { status: "approved" })] } };
  it("carries over the approval that was given, with its date, and nobody else's", () => {
    const { before, steps } = run("approvals", files, { approvals: [{ id: "x", gtech_po: "POD-001600", status: "rejected", amount: 454300, raised_at: "2026-12-20" }] });
    expect(before.same).toHaveLength(1);
    expect(steps[0].rows).toMatchObject([
      { id: "old-1", gtech_po: "POD-001604", status: "pending", raised_by: "gtech", first_by: "ceo@mendeez.com", first_at: "2026-08-10T12:39:53.400Z" },
      { id: "old-2", gtech_po: "POD-001602", status: "pending", first_by: "", first_at: null },
    ]);
    expect(steps[0].rows[0]).not.toHaveProperty("decided_by");
  });
  it("adds only the orders that were named", () => {
    expect(run("approvals", files, { approvals: [] }, (r) => r.id === "POD-001604").steps[0].rows).toHaveLength(1);
  });
});

describe("commission", () => {
  const months = {
    "2026-06": { people: [{ code: "0001", l1: 8, l2: 10, l3: 3, till_cash: 20000 }], total_till_cash: 20000, earners: 1 },
    "2026-09": { policy: "commission_v2", summary: { ladder: 245000, bounty: 7270, manager_pay: 130000, till_cash: 152250, head_office_total: 382270, staff: 27, managers: 7 } },
  };
  const files = { "data/commission_history.json": { note: "old policy only", old_policy: [{ level: 1, min_bill: 19000, cash: 500 }], months } };
  it("keeps the old months as one record, and leaves a month under today's policy to its own script", () => {
    const db: Doc = { closed: [], config: [] };
    const r = run("commission", files, db);
    expect(ids(r.before.cannot)).toEqual(["2026-09"]);
    expect(r.steps[0]).toMatchObject({ table: "app_config", rows: [{ key: OLD_COMMISSION_KEY, value: { months: { "2026-06": months["2026-06"] } } }] });
    db.config = r.steps[0].rows;
    db.closed = [{ month: "2026-09", summary: months["2026-09"].summary }];
    const again = r.compare();
    expect(again).toMatchObject({ add: [], cannot: [], differs: [] });
    expect(numbersMatch(totals(again))).toBe(true);
  });
});

describe("the numbers match page", () => {
  const files = { "data/targets.json": { months: { "2026-12": { retail: { stores: [{ code: MALIR, target: 5_550_000, staff: [{ code: "0240", name: "Somebody", t100: 1_850_000 }] }] } } } } };
  it("adds up by shop and month, and shows no names", () => {
    const db = { config: [{ key: "targets", value: files["data/targets.json"] }] };
    const { type, before } = run("targets", files, db);
    const page = report(type, before, { today: TODAY, oldDate: "x", notes: type.notes(before, db, files, TODAY) });
    expect(page.ok).toBe(true);
    expect(page.rows).toMatchObject([{ month: "2026-12", shop: MALIR, old: 1, now: 1, oldSums: { target: 5_550_000 }, nowSums: { target: 5_550_000 } }]);
    const html = asPage(page);
    expect(html).toContain("2027-01: the old dashboard has NO targets, the new one has NO targets.");
    expect(html).toContain("Malir");
    expect(html).not.toContain("Somebody");
  });
  it("does not say match while a record is missing or a sum is off", () => {
    const other = structuredClone(files);
    other["data/targets.json"].months["2026-12"].retail.stores[0].target = 1;
    expect(numbersMatch(totals(run("targets", files, { config: [] }).before))).toBe(false);
    expect(numbersMatch(totals(run("targets", files, { config: [{ key: "targets", value: other["data/targets.json"] }] }).before))).toBe(false);
  });
});
