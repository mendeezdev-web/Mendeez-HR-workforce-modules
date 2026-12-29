// What each record type of the old dashboard looks like in the old files and in the new tables. Pure: no files, no
// network. run.mjs reads and writes; compare.mjs decides what is missing.
//
// Each type gives: files (what to read from the old dashboard), reads (what to read from the new database), old() and
// now() that turn both into records, and store() that turns the missing records into rows. A type without store() is
// only checked. Everything stored says so: `imported` in the document, or IMPORTER in the updated_by column.
import { fieldsThatDiffer, plan } from "./compare.mjs";

export const IMPORTER = "old dashboard import";
export const SHOPS = { "00100010001": "DHA", "00100010002": "Badar", "00100010003": "Ocean", "00100010004": "Atrium", "00100010008": "Tariq Road", "00100010009": "Lucky One", "00100010017": "Square One", "00100010018": "Malir", "00100010023": "Dolmen" };

const mark = (id, at) => ({ from: "old dashboard", old_id: id, at });
const monthOf = (v) => (/^\d{4}-\d{2}/.test(String(v || "")) ? String(v).slice(0, 7) : "");
const tidy = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const count = (v) => Object.keys(v || {}).length;

// ---- photo walks and their defects ----

/** A defect whose number means another defect in the new app keeps its old number with "-old" behind it. */
export const oldDefectId = (id) => (id.endsWith("-old") ? id : `${id}-old`);

// The same defect when it was opened at the same second, or when shop, day, station and wording agree.
const defectSign = (d) => [d.opened_at ? `${d.store}|at|${d.opened_at}` : "", `${d.store}|${d.date}|${d.station || ""}|${tidy(d.text)}`];
const defectRecord = (d, id = d.id) => ({ id, shop: d.store, month: monthOf(d.date), sums: { open: d.status === "closed" ? 0 : 1, closed: d.status === "closed" ? 1 : 0 }, sign: defectSign(d), doc: { ...d, id } });

/** Old number -> new number, for the defects that have to be stored under another one. */
export function renamedDefects(oldDefects, newRows) {
  const { clash } = plan(oldDefects.map((d) => defectRecord(d)), newRows.map((r) => defectRecord(r.doc, r.id)), oldDefectId);
  return new Map(clash.map((c) => [c.old.id, c.id]));
}

/** A defect that names other defects (it came back, or was merged) has to name them by the number they have here. */
function renameInside(d, names) {
  if (!names.size) return d;
  const out = { ...d };
  if (names.has(d.recurrence_of)) out.recurrence_of = names.get(d.recurrence_of);
  if (Array.isArray(d.merged_ids)) out.merged_ids = d.merged_ids.map((id) => names.get(id) || id);
  return out;
}

const renameInAttempt = (a, names) => (Array.isArray(a?.rechecks) ? { ...a, rechecks: a.rechecks.map((r) => (names.has(r?.id) ? { ...r, id: names.get(r.id) } : r)) } : a);

/** The walk with its re-checks pointing at the right defects. Photo links stay as they are, for the later file copy. */
export function renameInWalk(walk, names) {
  if (!names.size) return walk;
  const stations = Object.fromEntries(Object.entries(walk.stations || {}).map(([k, s]) => [k, { ...s, ...(s.attempts ? { attempts: s.attempts.map((a) => renameInAttempt(a, names)) } : {}), ...(s.final ? { final: renameInAttempt(s.final, names) } : {}) }]));
  return { ...walk, stations };
}

const photosOf = (w) => Object.values(w.stations || {}).reduce((n, s) => n + (s.attempts || []).length, 0);
// one shop walks once a day, so two walks of a day are told apart by when they were started
const walkRecord = (w, id = w.id) => ({ id, shop: w.store, month: monthOf(w.date), sums: { finished: w.status === "done" ? 1 : 0, photos: photosOf(w) }, sign: [`${w.store}|${w.started_at || ""}`], doc: w });

const words = (s) => new Set(tidy(s).split(" ").filter((w) => w.length > 3));
/** The same rule as similar() in lib/photo-walk/verdict.ts, which this script cannot load. A test keeps them equal. */
export function similar(a, b) {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return false;
  if (A.size < 2 || B.size < 2) return A.size === B.size && [...A].every((w) => B.has(w));
  return [...A].filter((w) => B.has(w)).length / Math.min(A.size, B.size) >= 0.6;
}

const defects = {
  title: "Photo walk defects",
  files: ["data/app/photo_walk_defects.json"],
  reads: { defects: { table: "app_photo_walk_defects", select: "id,doc,version", key: "id" } },
  old: (f, n) => {
    const list = f["data/app/photo_walk_defects.json"].defects;
    const names = renamedDefects(list, n.defects);
    return list.map((d) => defectRecord(renameInside(d, names)));
  },
  now: (n) => n.defects.map((r) => ({ ...defectRecord(r.doc, r.id), edited: r.version > 1 })),
  renamed: oldDefectId,
  notes: (result, n) => {
    const open = result.add.filter((r) => r.doc.status !== "closed");
    const twins = open.filter((r) => n.defects.some((x) => x.doc.store === r.shop && x.doc.status !== "closed" && (x.doc.station || "") === (r.doc.station || "") && similar(x.doc.text, r.doc.text)));
    return open.length ? [`${open.length} of the defects to add are not closed, so they will show in the shops' lists. ${twins.length} of those look like one the new app already has open at the same station.`] : [];
  },
  store: (add, n, at) => [{ kind: "insert", table: "app_photo_walk_defects", key: "id", batch: 100, rows: add.map((r) => ({ id: r.id, shop_code: r.shop, status: r.doc.status, updated_by: IMPORTER, doc: { ...r.doc, id: r.id, imported: mark(r.oldId || r.id, at) } })) }],
};

const walks = {
  title: "Photo walks",
  files: ["data/app/photo_walks/", "data/app/photo_walk_defects.json"],
  // a walk is about 90 KB
  reads: { walks: { table: "app_photo_walks", select: "id,doc,version", key: "id", page: 50 }, defects: defects.reads.defects },
  old: (f, n) => {
    const names = renamedDefects(f["data/app/photo_walk_defects.json"].defects, n.defects);
    return Object.entries(f).filter(([path]) => path.startsWith("data/app/photo_walks/")).flatMap(([, file]) => Object.values(file.walks || {})).map((w) => walkRecord(renameInWalk(w, names)));
  },
  now: (n) => n.walks.map((r) => ({ ...walkRecord(r.doc, r.id), edited: r.version > 1 })),
  clashNote: "both apps have a walk of this shop and day. The new app's is kept, and the old one is not stored",
  store: (add, n, at) => [{ kind: "insert", table: "app_photo_walks", key: "id", batch: 5, rows: add.map((r) => ({ id: r.id, shop_code: r.shop, walk_date: r.doc.date, updated_by: IMPORTER, doc: { ...r.doc, imported: mark(r.id, at) } })) }],
};

// ---- stock counts (self audit) ----

const dayRecord = (shop, d) => ({ id: `${shop}|${d.date}`, shop, month: monthOf(d.date), sums: { cards_counted: count(d.counts), days_closed: d.status === "closed" ? 1 : 0 }, doc: d });
const booksOf = (f) => Object.entries(f).filter(([path]) => /\/self_audit\/\d{11}(_\d{4}-\d{2})?\.json$/.test(path)).map(([path, doc]) => ({ key: path.split("/").pop().replace(".json", ""), doc }));

const counts = {
  title: "Stock counts (self audit)",
  files: ["data/app/self_audit/"],
  reads: { audits: { table: "app_self_audit_docs", select: "key,shop,month,doc,updated_at", key: "key", page: 10 } },
  // only days that are over: today's plan belongs to the app the shop is counting in
  old: (f, n, today) => booksOf(f).filter((b) => b.doc.days).flatMap((b) => Object.values(b.doc.days).filter((d) => d.date < today).map((d) => dayRecord(b.key.slice(0, 11), d))),
  now: (n) => n.audits.filter((r) => r.doc.days).flatMap((r) => Object.values(r.doc.days).map((d) => dayRecord(r.shop, d))),
  explain: ({ old, now }) => (count(old.doc.counts) && !count(now.doc.counts) ? "counted in the old app only" : !count(old.doc.counts) && count(now.doc.counts) ? "counted in the new app only" : ""),
  notes: (result, n, f) => {
    // Never added: an open variance goes back to the shop as a recount the next morning (buildPlan in lib/self-audit-rules.ts).
    const here = new Map(n.audits.flatMap((r) => r.doc.variances || []).map((v) => [v.id, v]));
    const all = booksOf(f).flatMap((b) => b.doc.variances || []);
    const missing = all.filter((v) => !here.has(v.id));
    const changed = all.filter((v) => here.has(v.id) && fieldsThatDiffer(v, here.get(v.id)).length);
    return [
      `Variances, checked but never added: ${all.length} in the old app, ${missing.length} of them not in the new one (${missing.filter((v) => v.status === "open").length} open), ${changed.length} different.`,
      ...missing.map((v) => `variance not in the new app: ${v.id} (${v.status}, ${v.diff} pieces)`),
      ...changed.map((v) => `variance differs: ${v.id} (old ${v.status}, new ${here.get(v.id).status}, fields ${fieldsThatDiffer(v, here.get(v.id)).join(", ")})`),
    ];
  },
  store: (add, n, at) => {
    const docs = new Map(n.audits.map((r) => [r.key, r]));
    const byDoc = new Map();
    for (const r of add) byDoc.set(`${r.shop}_${r.month}`, [...(byDoc.get(`${r.shop}_${r.month}`) || []), r]);
    return [...byDoc].map(([key, list]) => {
      const { shop, month } = list[0];
      const held = docs.get(key);
      const days = Object.fromEntries(list.map((r) => [r.doc.date, { ...r.doc, imported: mark(r.id, at) }]));
      if (!held) return { kind: "insert", table: "app_self_audit_docs", key: "key", batch: 1, rows: [{ key, shop, month, doc: { store: shop, month, days } }] };
      // the days already there win, and the row is only saved when nobody saved it since it was read
      return { kind: "patch", table: "app_self_audit_docs", what: key, match: { key, updated_at: held.updated_at }, body: { doc: { ...held.doc, days: { ...days, ...held.doc.days } } } };
    });
  },
};

// ---- finance questions, costs, tasks ----

const questionRecord = (q, id = String(q.id)) => ({ id, shop: "", month: monthOf(q.sent_at || q.queued_at || q.send_after), sums: { answered: q.answer ? 1 : 0 }, sign: [tidy(q.text)], doc: { ...q, id: String(q.id) } });

const questions = {
  title: "Finance questions",
  files: ["data/app/questions.json"],
  reads: { questions: { table: "app_questions", select: "id,doc,version", key: "id" } },
  old: (f) => f["data/app/questions.json"].questions.map((q) => questionRecord(q)),
  now: (n) => n.questions.map((r) => ({ ...questionRecord(r.doc, r.id), edited: r.version > 1 })),
  store: (add, n, at) => [{ kind: "insert", table: "app_questions", key: "id", batch: 100, rows: add.map((r) => ({ id: r.id, status: r.doc.status || "open", updated_by: IMPORTER, doc: { ...r.doc, id: Number(r.id), imported: mark(r.id, at) } })) }],
};

const costRecord = (c, id = c.barcode) => ({ id, shop: "", month: "", sums: { cost: c.cost ?? 0, retail: c.retail ?? 0 }, doc: { barcode: c.barcode, cost: c.cost ?? null, retail: c.retail ?? null } });

const costs = {
  title: "Cost overrides",
  files: ["data/cost_overrides.json"],
  reads: { costs: { table: "app_cost_overrides", select: "id,doc,version", key: "id" } },
  old: (f) => {
    const { costs: cost, retail } = f["data/cost_overrides.json"];
    return Object.keys({ ...cost, ...retail }).map((barcode) => costRecord({ barcode, cost: cost[barcode], retail: retail[barcode] }));
  },
  now: (n) => n.costs.map((r) => ({ ...costRecord({ barcode: r.id, ...r.doc }, r.id), edited: r.version > 1 })),
  explain: ({ old, now }) => `cost ${old.doc.cost} / ${now.doc.cost}, retail ${old.doc.retail} / ${now.doc.retail}`,
  store: (add, n, at) => [{ kind: "insert", table: "app_cost_overrides", key: "id", batch: 500, rows: add.map((r) => ({ id: r.id, sku: r.id, updated_by: IMPORTER, doc: { ...r.doc, imported: mark(r.id, at) } })) }],
};

const lower = (v) => String(v || "").trim().toLowerCase();
const taskRecord = (id, t) => ({ id, shop: "", month: monthOf(t.at), sums: { open: t.status === "done" ? 0 : 1, done: t.status === "done" ? 1 : 0 }, sign: [tidy(t.title)], doc: t });
const TASK_FIELDS = ["title", "description", "notes", "team", "owner", "assigned_by", "due", "priority", "status", "response_type", "sheet_url", "answer"];

const tasks = {
  title: "Tasks",
  files: ["data/tasks.json"],
  reads: { tasks: { table: "app_tasks", select: `id,at,${TASK_FIELDS.join(",")}`, key: "id" } },
  old: (f) =>
    f["data/tasks.json"].tasks.map((t) => {
      const doc = { title: t.title, description: t.description || "", notes: t.notes || "", team: t.department || "general", owner: lower(t.assigned_to), assigned_by: lower(t.assigned_by), due: String(t.due_date || "").slice(0, 10), priority: t.priority, status: t.status, response_type: t.response_type || "none", sheet_url: t.sheet_url || "", answer: t.answer || "" };
      return { ...taskRecord(String(t.id), { ...doc, at: t.created_at }), doc, row: { at: t.created_at, created_by: lower(t.created_by), updated_at: t.updated_at || t.created_at, completed_at: t.completed_at || null, answered_at: t.answered_at || null, answered_by: lower(t.answered_by) } };
    }),
  now: (n) => n.tasks.map((r) => ({ ...taskRecord(r.id, r), doc: Object.fromEntries(TASK_FIELDS.map((k) => [k, k === "owner" || k === "assigned_by" ? lower(r[k]) : (r[k] ?? "")])) })),
  explain: ({ old, now }) => (old.doc.status !== now.doc.status ? `status ${old.doc.status} / ${now.doc.status}` : ""),
  // app_tasks has no document to put the mark in, so the mark is the name in updated_by
  store: (add) => [{ kind: "insert", table: "app_tasks", key: "id", batch: 100, rows: add.map((r) => ({ id: r.id, ...r.doc, ...r.row, updated_by: IMPORTER })) }],
};

// ---- purchase orders waiting for approval ----

const approvalRecord = (po, r) => ({ id: po, shop: "", month: monthOf(r.at), sums: { rupees: Number(r.amount) || 0 }, doc: { amount: Math.round(Number(r.amount) || 0) }, row: r });

/**
 * In the old app Ata had approved these three and they waited for the finance head. The new app keeps exactly that state
 * (first_by + first_at, status pending), so what is carried over is Ata's own recorded approval with its date, and the
 * finance head still decides. An order without that record comes over as waiting for Ata.
 */
const approvals = {
  title: "Purchase orders waiting for approval",
  files: ["data/approvals.json"],
  reads: { approvals: { table: "app_approvals", select: "id,amount,status,raised_at,gtech_po,first_by", key: "id", missing: "Run supabase/migrations/0021_approval_chain.sql first." } },
  old: (f) =>
    f["data/approvals.json"].approvals.filter((a) => a.status === "pending" && a.type === "po").map((a) => {
      const x = a.fields || {};
      const byAta = a.stage === "finance_review" && x.owner_approved_at && x.owner_approved_email;
      return approvalRecord(x.gtech_po_id, { number: a.id, title: a.title, amount: a.amount_pkr, at: a.raised_at, made_by: x.generated_by || "planning", first_by: byAta ? lower(x.owner_approved_email) : "", first_at: byAta ? x.owner_approved_at : null });
    }),
  // a cancelled request does not stand in the way: the database allows one live request per order
  now: (n) => n.approvals.filter((r) => r.gtech_po && r.status !== "cancelled").map((r) => approvalRecord(r.gtech_po, { ...r, at: r.raised_at })),
  notes: (result) => [
    ...result.add.map((r) => `${r.id}: Rs ${r.sums.rupees}, ${r.row.first_by ? `Ata approved it in the old app on ${r.row.first_at.slice(0, 10)}, would wait for the finance head` : "would wait for Ata"}`),
    ...(result.add.length ? ["Look in GTech first: an order that was released or cancelled there since should not be carried over. Name the orders to carry over with --po POD-000001,POD-000002."] : []),
  ],
  mustName: "po",
  store: (add) => [{ kind: "insert", table: "app_approvals", key: "id", batch: 1, rows: add.map((r) => ({ id: `old-${r.row.number}`, type: "po", title: r.row.title.slice(0, 160), amount: r.doc.amount, note: `From GTech, made by ${r.row.made_by}. Carried over from the old dashboard, request ${r.row.number}.`, status: "pending", raised_by: "gtech", raised_at: r.row.at, first_by: r.row.first_by, first_at: r.row.first_at, gtech_po: r.id })) }],
};

// ---- commission history ----

export const OLD_COMMISSION_KEY = "commission_old_policy";
const PAY = ["ladder", "bounty", "manager_pay", "till_cash", "head_office_total", "staff", "managers"];
const paid = (month, s) => ({ id: month, shop: "", month, sums: { till_cash: s.till_cash, head_office: s.head_office_total }, doc: Object.fromEntries(PAY.map((k) => [k, s[k]])) });
const paidOld = (month, m) => ({ id: month, shop: "", month, sums: { till_cash: m.total_till_cash, head_office: 0 }, doc: m });

const commission = {
  title: "Commission history",
  files: ["data/commission_history.json"],
  reads: { closed: { table: "app_commission_history", select: "month,summary", key: "month" }, config: { table: "app_config", select: "key,value", key: "key", where: `key=eq.${OLD_COMMISSION_KEY}` } },
  old: (f, n) =>
    Object.entries(f["data/commission_history.json"].months).map(([month, m]) =>
      m.policy === "commission_v2"
        ? { ...paid(month, m.summary), addable: false, why: "a month under today's policy: scripts/import-live-commission-history.mjs adds it" }
        : // one document holds the old months, so once it exists this script leaves all of it alone
          { ...paidOld(month, m), ...(n.config.length ? { addable: false, why: `${OLD_COMMISSION_KEY} exists without this month` } : {}) },
    ),
  now: (n) => [...n.closed.map((r) => paid(r.month, r.summary)), ...Object.entries(n.config[0]?.value?.months || {}).map(([month, m]) => paidOld(month, m))],
  // Not in app_commission_history: those rows are full statements in today's shape, and the Commission page opens them.
  store: (add, n, at, f) => {
    const { note, old_policy } = f["data/commission_history.json"];
    return [{ kind: "insert", table: "app_config", key: "key", batch: 1, rows: [{ key: OLD_COMMISSION_KEY, updated_by: IMPORTER, value: { note, old_policy, months: Object.fromEntries(add.map((r) => [r.month, r.doc])), imported: mark("commission_history", at) } }] }];
  },
};

// ---- targets: checked only ----

const targetRecords = (months) => Object.entries(months || {}).flatMap(([month, m]) => (m.retail?.stores || []).map((s) => ({ id: `${month}|${s.code}`, shop: s.code, month, sums: { target: s.target }, doc: { target: s.target, staff: Object.fromEntries((s.staff || []).map((p) => [p.code, p.t100])) }, addable: false, why: "targets are never imported: they are entered and approved on the targets screen" })));

const targets = {
  title: "Shop targets",
  files: ["data/targets.json"],
  reads: { config: { table: "app_config", select: "key,value", key: "key", where: "key=eq.targets" } },
  old: (f) => targetRecords(f["data/targets.json"].months),
  now: (n) => targetRecords(n.config[0]?.value?.months),
  notes: (result, n, f, today) => {
    const [y, m] = today.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    const say = (months) => (months?.[next] ? "has targets" : "has NO targets");
    return [`${next}: the old dashboard ${say(f["data/targets.json"].months)}, the new one ${say(n.config[0]?.value?.months)}.`];
  },
};

/** In the order they are run: defects before walks, so a walk can name a defect by the number it got here. */
export const TYPES = { defects, walks, counts, questions, costs, tasks, approvals, commission, targets };
