// Writes lib/parity/fixtures/requests-cases.json: invented shop requests and walk findings, with what the LIVE dashboard's
// rules answer for them. Run again only if live's rules change on purpose:
//   node scripts/parity/gen-requests-fixtures.mjs "<path to finance-dashboard>"
// The data is made up (no real staff, shops' text or photos), so the file is safe to keep in the repository.
import fs from "node:fs";
import { runLive } from "../../lib/parity/live-requests-runner.mjs";

const liveDir = process.argv[2];
if (!liveDir) throw new Error("Give the path of the finance-dashboard folder.");

let seed = 20261218;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const today = "2026-12-18";
const day = (back) => new Date(Date.parse(today + "T00:00:00Z") - back * 864e5).toISOString().slice(0, 10);
const { pathToFileURL } = await import("node:url");
const liveMod = await import(pathToFileURL(liveDir + "/api/_lib/requests.js").href);
const shops = liveMod.meta().stores.map((s) => s.code).filter((c) => !c.startsWith("9")).slice(0, 4); // real shop codes
const UNKNOWN = "01029999999"; // a place neither dashboard lists: how each treats a finding from it is compared on purpose
const codes = [...shops, "90000000001", "90000000002", "90000000003"];
const cats = ["electrical", "plumbing", "ac", "it", "stationery", "packaging", "other", "safety", "store"];

const stored = [];
for (let i = 1; i <= 70; i++) {
  const status = pick(["new", "new", "new", "assigned", "assigned", "done", "done", "rejected", "cancelled"]);
  const created = day(Math.floor(rnd() * 90));
  const r = {
    id: "R-" + String(i).padStart(4, "0"), source: pick(["shop", "shop", "walk"]), store_code: pick(codes), category: pick(cats),
    item: "Test request " + i, description: "", qty: null, priority: pick(["urgent", "normal", "normal", "low"]), status,
    created_at: created + " 09:" + String(10 + (i % 50)).padStart(2, "0") + ":00", created_by: "staff" + (i % 4) + "@example.test", created_name: "Staff " + (i % 4),
    photos: [], history: [], updated_at: created + " 12:00:00",
  };
  if (status === "assigned") { r.assignee = { name: "Fixer" }; r.due = day(Math.floor(rnd() * 20) - 8); }
  if (status === "done") { r.closed_at = day(Math.floor(rnd() * 30)) + " 15:00:00"; r.cost_pkr = Math.floor(rnd() * 90000); r.vendor = { name: "Vendor " + (i % 5) }; }
  if (status === "rejected" || status === "cancelled") { if (i % 3) r.closed_at = day(Math.floor(rnd() * 80)) + " 15:00:00"; }
  if (rnd() < 0.1 && status !== "done") r.reopened_at = day(Math.floor(rnd() * 10)) + " 08:00:00";
  if (rnd() < 0.12) r.approval = { state: pick(["pending", "approved"]), amount: 50000 };
  if (r.source === "walk") { r.defect_id = "D" + i; r.walk = { status: pick(["open", "fixed_claimed", "evidence", "closed"]), seen_count: 2 }; }
  stored.push(r);
}
const defects = [];
for (let i = 1; i <= 40; i++) {
  const d = day(Math.floor(rnd() * 120));
  defects.push({
    id: "D" + (100 + i), store: pick(shops), category: pick(["maintenance", "it_pos", "safety", "other"]), severity: pick(["critical", "high", "medium", "low", "weird"]),
    status: pick(["open", "fixed_claimed", "evidence", "closed", "wontfix"]), text: "Finding " + i + (i % 7 === 0 ? " " + "long text ".repeat(20) : ""), date: d,
    opened_at: i % 3 ? d + " 10:00:00" : undefined, last_seen: d, seen_count: i % 5, photo: i % 2 ? "evidence/x.jpg" : null,
  });
}
for (const s of stored.filter((r) => r.defect_id).slice(0, 5)) defects.push({ id: s.defect_id, store: s.store_code, category: "maintenance", severity: "high", status: "evidence", text: "stored", date: day(30), last_seen: day(2), seen_count: 4 });

const variants = [
  { name: "no backlog line, closed 60 days", cfgRaw: {}, all: false },
  { name: "backlog before 1 Dec, all closed", cfgRaw: { backlog_before: "2026-12-01" }, all: true },
  { name: "faster clock", cfgRaw: { sla_days: { urgent: 1, normal: 2, low: 5 }, backlog_before: "2026-11-01" }, all: false },
];
const cases = [];
// KNOWN DIFFERENCE: a walk finding from a place neither dashboard lists. Live still lists it; the new book drops it.
{
  const one = [{ id: "D900", store: UNKNOWN, category: "maintenance", severity: "high", status: "open", text: "Finding from an unlisted place", date: day(3), last_seen: day(3), seen_count: 1 }];
  cases.push({ name: "known difference: finding from an unlisted place", knownMissingInNew: ["W-D900"], cfgRaw: {}, all: false, today, stored: [], defects: one, expected: await runLive(liveDir, { stored: [], defects: one, cfgRaw: {}, today, all: false }) });
}
for (const v of variants) cases.push({ ...v, today, stored, defects, expected: await runLive(liveDir, { stored, defects, cfgRaw: v.cfgRaw, today, all: v.all }) });
fs.writeFileSync(new URL("../../lib/parity/fixtures/requests-cases.json", import.meta.url), JSON.stringify({ about: "Invented data and the live dashboard's answers (api/_lib/requests.js). Regenerate with scripts/parity/gen-requests-fixtures.mjs.", cases }, null, 1));
console.log("cases:", cases.length, "stored:", stored.length, "defects:", defects.length, "rows (first case):", cases[0].expected.rows.length);
