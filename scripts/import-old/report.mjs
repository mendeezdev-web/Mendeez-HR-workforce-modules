// The "numbers match" page of one record type, and the same in the terminal. Pure: run.mjs prints and saves it.
// Only record numbers, field names, counts and sums are shown; no names, phone numbers or messages.
import { changedFields, numbersMatch, totals } from "./compare.mjs";
import { SHOPS } from "./records.mjs";

const num = (n) => Math.round(n || 0).toLocaleString("en-US");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const shopName = (code) => SHOPS[code] || code;

/** Everything the page says, as plain data. */
export function report(type, result, { today, oldDate, notes = [] }) {
  const t = totals(result);
  const sums = [...new Set([...Object.keys(t.all.oldSums), ...Object.keys(t.all.nowSums)])];
  const ok = numbersMatch(t);
  const missing = result.add.length;
  const kept = result.clash.filter((c) => !c.id).length;
  const why = [missing && `${missing} still to add`, kept && `${kept} not stored, the number is taken`, result.cannot.length && `${result.cannot.length} missing that this script does not add`, result.differs.length && `${result.differs.length} changed in one of the two apps`].filter(Boolean);
  const verdict = ok ? `The numbers match.${result.differs.length ? ` ${result.differs.length} records differ in other fields; see below.` : ""}` : `The numbers do not match yet: ${why.join(", ")}.`;
  const groups = [
    ["To add", result.add.map((r) => (r.oldId ? `${r.id} (old number ${r.oldId}, which is another record in the new app)` : r.id))],
    ["Number used twice", result.clash.map((c) => `${c.old.id}: ${c.id ? `another record in the new app, so the old one is stored as ${c.id}` : type.clashNote || "another record in the new app, so the old one is not stored"}`)],
    ["Missing, not added by this script", result.cannot.map((r) => `${r.id}: ${r.why}`)],
    ["Different, left as they are", result.differs.map((d) => `${d.old.id}: ${d.fields.join(", ")}${type.explain?.(d) ? ` (old / new: ${type.explain(d)})` : ""}${d.now.edited ? " [edited in the new app]" : ""}`)],
    ["Notes", notes],
  ].filter(([, list]) => list.length);
  return { title: type.title, today, oldDate, ok, verdict, sums, rows: t.rows, all: t.all, fields: changedFields(result), groups };
}

const cells = (r, sums) => [r.month, shopName(r.shop), num(r.old), num(r.now), num(r.missing), num(r.differs), ...sums.flatMap((k) => [num(r.oldSums[k]), num(r.nowSums[k])])];
const heads = (sums) => ["Month", "Shop", "Old", "In the new app", "Missing", "Different", ...sums.flatMap((k) => [`${k.replace(/_/g, " ")}, old`, `${k.replace(/_/g, " ")}, new`])];

/** For the terminal. Long lists stop at `max` lines; the page has all of them. */
export function asText(r, max = 25) {
  const table = [heads(r.sums), ...r.rows.map((x) => cells(x, r.sums)), cells(r.all, r.sums)];
  const width = table[0].map((_, i) => Math.max(...table.map((row) => row[i].length)));
  const lines = [`== ${r.title} ==`, `Old dashboard as of ${r.oldDate}.`, "", ...table.map((row) => row.map((c, i) => (i < 2 ? c.padEnd(width[i]) : c.padStart(width[i]))).join("  "))];
  if (r.fields.length) lines.push("", `Fields that differ: ${r.fields.map(([f, n]) => `${f} ${n}`).join(", ")}`);
  for (const [name, list] of r.groups) lines.push("", `${name}: ${list.length}`, ...list.slice(0, max).map((x) => `  ${x}`), ...(list.length > max ? [`  and ${list.length - max} more, on the page made with --out`] : []));
  return [...lines, "", r.verdict].join("\n");
}

const STYLE = `@page{size:A4;margin:18mm}body{font:10.5pt/1.45 "Segoe UI",Arial,sans-serif;color:#1c1c1c}h1{font-size:19pt;margin:0 0 2pt}h2{font-size:12.5pt;margin:15pt 0 4pt}.d{color:#666}table{border-collapse:collapse;width:100%;margin:6pt 0}td,th{border:1px solid #ccc;padding:3pt 5pt;text-align:right}td:nth-child(-n+2),th:nth-child(-n+2){text-align:left}th{background:#f1f1ee}tr{break-inside:avoid}tr:last-child{font-weight:600}.box{border:1px solid #c98a00;background:#fff8e6;padding:7pt 10pt;margin:9pt 0}.ok{border-color:#3b8a3e;background:#f0f8f0}`;

export function asPage(r) {
  const row = (tag, list) => `<tr>${list.map((c) => `<${tag}>${esc(c)}</${tag}>`).join("")}</tr>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(r.title)}: old against new</title><style>${STYLE}</style>
<h1>${esc(r.title)}: old against new</h1><p class="d">Checked on ${esc(r.today)}. Old dashboard as of ${esc(r.oldDate)}.</p>
<div class="box${r.ok ? " ok" : ""}"><b>${esc(r.verdict)}</b></div>
<table>${row("th", heads(r.sums))}${r.rows.map((x) => row("td", cells(x, r.sums))).join("")}${row("td", cells(r.all, r.sums))}</table>
${r.fields.length ? `<p>Fields that differ: ${esc(r.fields.map(([f, n]) => `${f} ${n}`).join(", "))}</p>` : ""}
${r.groups.map(([name, list]) => `<h2>${esc(name)}: ${list.length}</h2><ul>${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`).join("\n")}</html>
`;
}
