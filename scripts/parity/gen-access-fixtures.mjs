// Writes lib/parity/fixtures/access-cases.json: what the LIVE dashboard's viewerFor answers for each kind of login, by role
// label only (no email addresses are written). Run again only if live's rules change on purpose:
//   node scripts/parity/gen-access-fixtures.mjs "<path to finance-dashboard>"
import fs from "node:fs";
import { runLiveAccess } from "../../lib/parity/live-access-runner.mjs";

const liveDir = process.argv[2];
if (!liveDir) throw new Error("Give the path of the finance-dashboard folder.");
const people = await runLiveAccess(liveDir, { owners: [] });
const seen = new Map();
for (const p of people) seen.set(p.label + "|" + JSON.stringify(p.caps), { label: p.label, caps: p.caps });
const cases = [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
fs.writeFileSync(new URL("../../lib/parity/fixtures/access-cases.json", import.meta.url), JSON.stringify({ about: "What live's viewerFor (api/_lib/requests.js) answers per kind of login. Role labels only. Regenerate with scripts/parity/gen-access-fixtures.mjs.", cases }, null, 1));
for (const c of cases) console.log(c.label.padEnd(48), JSON.stringify(c.caps));
