// Dry-run copy of the admin desk's shop request book (cutover step 3). DRY by default: it only reads and reports.
//   node scripts/parity/copy-requests.mjs --live "<live repo folder>"                       (files only)
//   node --env-file=.env.local scripts/parity/copy-requests.mjs --live <folder> --read-target   (also READS the target tables)
//   ... --reverse <out folder> --read-target      writes live-shaped JSON into a LOCAL folder
//   ... --write --target-url <url> --i-know-this-is-a-test-copy --read-target   writes (guarded, see checkWriteGuards)
// It prints counts, totals and fingerprints only: never row contents. The service key is never printed.
import fs from "node:fs";
import path from "node:path";
import {
  normaliseRequest, normaliseDefect, fingerprint, summarise, planImport, planReverse, checkWriteGuards,
} from "../../lib/parity/book-copy.mjs";

const T_REQ = "app_shop_requests";
const T_DEF = "app_photo_walk_defects";
const T_CFG = "app_config";
const PAGE = 1000;

// ---- arguments ----
const argv = process.argv.slice(2);
const flag = (n) => argv.includes("--" + n);
const val = (n) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : undefined; };

function readJson(folder, name) {
  return JSON.parse(fs.readFileSync(path.join(folder, "data", "app", name), "utf8").replace(/^\uFEFF/, ""));
}

// ---- target reads (GET only) ----
const baseUrl = () => String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
async function get(query) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!baseUrl() || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_KEY are needed for --read-target.");
  const res = await fetch(`${baseUrl()}/rest/v1/${query}`, { headers: { apikey: key, authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`read of ${query.split("?")[0]} failed (${res.status})`);
  return res.json();
}
async function getAll(table, select, order) {
  const all = [];
  for (let off = 0; ; off += PAGE) {
    const rows = await get(`${table}?select=${select}&order=${order}&limit=${PAGE}&offset=${off}`);
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

// ---- write (never run by tests; only reached when every guard passes) ----
async function upsertBatches(table, rows, onConflict) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  for (let i = 0; i < rows.length; i += PAGE) {
    const res = await fetch(`${baseUrl()}/rest/v1/${table}?on_conflict=${onConflict}`, {
      method: "POST",
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows.slice(i, i + PAGE)),
    });
    if (!res.ok) throw new Error(`write to ${table} failed (${res.status})`);
  }
}

// ---- report helpers ----
const line = (s = "") => console.log(s);
function describe(title, rows, nextId) {
  const s = summarise(rows, nextId);
  line(`${title}: rows=${s.rows} cost_pkr=${s.cost_pkr} est_cost_pkr=${s.est_cost_pkr} highest_id=${s.highestId}`);
  line(`  by status: ${Object.entries(s.byStatus).sort().map(([k, v]) => k + "=" + v).join(" ") || "-"}`);
  if (s.nextId !== undefined) line(`  next_id=${s.nextId} equals highest+1: ${s.nextIdOk ? "YES" : "NO"}`);
  line(`  sha256 ${fingerprint(rows)}`);
}
function describePlan(title, plan) {
  line(`${title}: would insert ${plan.insert.length}, same (skipped) ${plan.same.length}, conflict ${plan.conflict.length}`);
  if (plan.conflict.length) line(`  conflict ids: ${plan.conflict.map((r) => r.id).join(", ")}`);
}

async function main() {
  const liveFolder = val("live");
  const readTarget = flag("read-target");
  const reverseOut = val("reverse");
  if (!liveFolder && !reverseOut) throw new Error('Give --live "<live repo folder>".');
  if (reverseOut && !readTarget) throw new Error("--reverse needs --read-target.");

  // Live side (files).
  let live = null;
  if (liveFolder) {
    const rq = readJson(liveFolder, "shop_requests.json");
    const df = readJson(liveFolder, "photo_walk_defects.json");
    const cfg = readJson(liveFolder, "requests_config.json");
    live = {
      rq, df, cfg,
      requests: (rq.requests || []).map(normaliseRequest),
      defects: (df.defects || []).map(normaliseDefect),
      settings: [{ id: "requests_config", doc: cfg }],
    };
    line(`LIVE (files in ${path.basename(path.resolve(liveFolder))})`);
    describe("requests", live.requests, rq.next_id);
    describe("findings", live.defects, undefined);
    line(`  findings next_id=${df.next_id} (a separate counter, not derived from ids)`);
    describe("settings", live.settings);
  }

  // Target side (read-only GETs).
  let target = null;
  if (readTarget) {
    const host = new URL(baseUrl()).host;
    line(`\nTARGET host: ${host} (read only)`);
    const [rq, df, cf] = await Promise.all([
      getAll(T_REQ, "id,store_code,status,doc", "id.asc"),
      getAll(T_DEF, "id,shop_code,status,doc", "id.asc"),
      get(`${T_CFG}?select=value&key=eq.requests_config`),
    ]);
    target = {
      requests: rq.map(normaliseRequest),
      defects: df.map(normaliseDefect),
      settings: cf[0] ? [{ id: "requests_config", doc: cf[0].value }] : [],
    };
    describe("requests", target.requests);
    describe("findings", target.defects);
    describe("settings", target.settings);
  }

  // Import plan (dry).
  let plans = null;
  if (live) {
    const tgt = target || { requests: [], defects: [], settings: [] };
    plans = {
      requests: planImport(live.requests, tgt.requests),
      defects: planImport(live.defects, tgt.defects),
      settings: planImport(live.settings, tgt.settings),
    };
    line(`\nPLAN${target ? "" : " (target not read: assuming an empty target)"}`);
    describePlan("requests", plans.requests);
    describePlan("findings", plans.defects);
    describePlan("settings", plans.settings);
  }

  // Reverse: live-shaped files in a local folder.
  if (reverseOut) {
    const out = path.resolve(reverseOut);
    if (out.toLowerCase().includes("finance-dashboard")) throw new Error("Refusing to write inside finance-dashboard.");
    fs.mkdirSync(out, { recursive: true });
    const rev = planReverse(target.requests, { key: "requests", liveNextId: live?.rq.next_id });
    const dRev = planReverse(target.defects, { key: "defects", liveNextId: live?.df.next_id });
    fs.writeFileSync(path.join(out, "shop_requests.json"), JSON.stringify({ schema_version: live?.rq.schema_version ?? 1, note: live?.rq.note ?? "", next_id: rev.next_id, requests: rev.requests, updated: live?.rq.updated ?? "" }, null, 2));
    fs.writeFileSync(path.join(out, "photo_walk_defects.json"), JSON.stringify({ note: live?.df.note ?? "", defects: dRev.defects, next_id: dRev.next_id }, null, 2));
    if (target.settings[0]) fs.writeFileSync(path.join(out, "requests_config.json"), JSON.stringify(target.settings[0].doc, null, 2));
    line(`\nREVERSE written to ${out}`);
    line(`  requests sha256 ${fingerprint(rev.requests.map(normaliseRequest))} (rows=${rev.requests.length}, next_id=${rev.next_id})`);
    line(`  findings sha256 ${fingerprint(dRev.defects.map(normaliseDefect))} (rows=${dRev.defects.length}, next_id=${dRev.next_id})`);
    if (live) line(`  original requests sha256 ${fingerprint(live.requests)}`);
  }

  // Write (guarded).
  if (flag("write")) {
    const conflicts = target && plans ? plans.requests.conflict.length + plans.defects.conflict.length + plans.settings.conflict.length : undefined;
    const g = checkWriteGuards({ targetUrl: val("target-url"), envUrl: process.env.SUPABASE_URL, ack: flag("i-know-this-is-a-test-copy"), conflicts });
    if (!g.ok || !live) {
      line("\nNOT WRITING:");
      for (const p of g.ok ? ["--live is needed"] : g.problems) line("  - " + p);
      process.exit(1);
    }
    await upsertBatches(T_REQ, plans.requests.insert.map((r) => ({ ...r, updated_at: new Date().toISOString() })), "id");
    await upsertBatches(T_DEF, plans.defects.insert.map((r) => ({ ...r, updated_at: new Date().toISOString() })), "id");
    // Settings row shape in app_config is an assumption: { key, value }.
    await upsertBatches(T_CFG, plans.settings.insert.map((r) => ({ key: r.id, value: r.doc })), "key");
    // Read back and compare, as the design says; leave the data as is if they differ.
    const back = (await getAll(T_REQ, "id,store_code,status,doc", "id.asc")).map(normaliseRequest);
    const ok = fingerprint(back.filter((r) => live.requests.some((l) => l.id === r.id))) === fingerprint(live.requests);
    line(`\nWRITTEN. Read-back fingerprint of live's requests ${ok ? "MATCHES" : "DIFFERS (data left as is)"}`);
  } else {
    line("\n(dry run: nothing was written)");
  }
}

main().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
