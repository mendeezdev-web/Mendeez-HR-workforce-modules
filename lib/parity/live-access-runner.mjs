// Runs the LIVE dashboard's own "who is asking" rule (viewerFor in finance-dashboard/api/_lib/requests.js, read only) for
// every kind of login live knows, and reduces each to what the admin desk cares about: what it sees of the request book,
// where it may raise a request, and whether it may act on one. Used by scripts/parity/gen-access-fixtures.mjs (committed
// cases, labelled by role, no emails) and by the opt-in real-people check in lib/parity/access-parity.test.ts.
import { pathToFileURL } from "node:url";
import path from "node:path";

const load = (liveDir, rel) => import(pathToFileURL(path.join(liveDir, rel)).href);

/** What live's viewer object means for the desk: sees all / one shop / own only / nothing, raises anywhere / for offices / for its shop. */
export function capsOf(viewer, officeCodes) {
  if (!viewer) return { sees: "none", raise: "none", acts: false };
  const sees = viewer.store ? "shop" : viewer.staff ? "own" : "all";
  const raise = viewer.store ? "shop" : viewer.raise.length > officeCodes.length ? "all" : "offices";
  return { sees, raise, acts: !!viewer.manage };
}

export async function liveModules(liveDir) {
  const [req, roles, om] = await Promise.all([load(liveDir, "api/_lib/requests.js"), load(liveDir, "api/_lib/roles.js"), load(liveDir, "api/_lib/outlet_managers.js")]);
  return { req, roles, om };
}

/** Every login live names (its directory, its store managers) plus the two kinds that come from settings, with their caps. */
export async function runLiveAccess(liveDir, cfgRaw) {
  const { req, roles, om } = await liveModules(liveDir);
  const cfg = req.config(cfgRaw || {});
  const officeCodes = req.OFFICE_CODES;
  const out = [];
  for (const [email, p] of Object.entries(roles.DIRECTORY)) {
    const label = `${p.role} / ${p.department}${roles.isAdmin(email) ? " (admin)" : ""}`;
    out.push({ email, label, caps: capsOf(req.viewerFor(email, cfg), officeCodes) });
  }
  for (const email of Object.keys(om.OUTLET_MANAGERS)) out.push({ email, label: "Store manager", caps: capsOf(req.viewerFor(email, cfg), officeCodes) });
  // a login that is a known user but has no profile (HR and others), and the desk owner named in the settings
  out.push({ email: "hr@mendeez.com", label: "Known login without a profile", caps: capsOf(req.viewerFor("hr@mendeez.com", cfg), officeCodes) });
  const deskOwner = "desk-owner@example.test";
  out.push({ email: deskOwner, label: "Desk owner named in the settings", caps: capsOf(req.viewerFor(deskOwner, req.config({ ...(cfgRaw || {}), owners: [deskOwner] })), officeCodes) });
  out.push({ email: "stranger@example.test", label: "Not a Mendeez login", caps: capsOf(req.viewerFor("stranger@example.test", cfg), officeCodes) });
  return out;
}
