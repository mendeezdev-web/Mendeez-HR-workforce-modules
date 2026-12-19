// Parity of WHO sees and does what on the Admin and IT desk: live's viewerFor (finance-dashboard/api/_lib/requests.js)
// against the new app's rules (lib/desk-access-rules.ts). Live decides from a person's directory entry; the new app from
// the role on /access. So each kind of live login is paired with the new role that person is meant to have (ROLE_FOR).
//
//  1. Role-level cases saved from live (always runs, no email addresses in the repo): fixtures/access-cases.json.
//  2. The real people (opt in): PARITY_LIVE_DIR=<finance-dashboard> PARITY_USERS_FILE=<json from scripts/parity/dump-users.mjs>
//     compares each real login on both sides by email, and prints differences with the address masked.
//
// DIFFERENCES: a difference between the two that is known, with its reason. Each one is checked to still exist, so a fixed
// or stale entry fails the test, and a new difference not listed here fails it too.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PLACES } from "@/lib/constants";
import { modulesOf } from "@/lib/access-roles";
import { deskAccessRule, mayActRule } from "@/lib/desk-access-rules";
import cases from "@/lib/parity/fixtures/access-cases.json";
import { runLiveAccess } from "@/lib/parity/live-access-runner.mjs";

type Caps = { sees: string; raise: string; acts: boolean };

/** The new role (and shop / desk-owner flag) that each kind of live login corresponds to. */
export const ROLE_FOR: Record<string, { role: string; shop?: string; listedOwner?: boolean }> = {
  "ASM / retail": { role: "area_manager" },
  "Audit Manager / all": { role: "auditor" },
  "CEO / all (admin)": { role: "owner" },
  "Consultant / all (admin)": { role: "owner" },
  "Creative / creative": { role: "creative" },
  "Creative & Marketing / creative": { role: "creative" },
  "Desk owner named in the settings": { role: "hr", listedOwner: true },
  "Director / all (admin)": { role: "owner" },
  "Ecommerce / ecom": { role: "ecom_ops" },
  "Finance / all": { role: "finance" },
  "Finance Consultant / finance": { role: "finance" },
  "Known login without a profile": { role: "hr" },
  "Not a Mendeez login": { role: "" },
  "Planning / planning": { role: "planning" },
  "Product/Refunds / retail": { role: "production" },
  "Store manager": { role: "outlet", shop: PLACES[0].code },
  "Systems Coordinator / all": { role: "head_read" },
  "Tech & AI / all": { role: "techmaster" },
  "Warehouse / warehouse": { role: "warehouse" },
};

/** Known differences, by label. Each says what live does, what the new app does, and why it is left or to be decided. */
export const DIFFERENCES: Record<string, string> = {
  "Tech & AI / all": "Live: a read-only head-office viewer (cannot act, raises for offices only). New: techmaster is complete access, so it acts and raises anywhere. Deliberate (CEO's ruling that techmaster has complete access); confirm for this module.",
  "Audit Manager / all": "Live: sees the whole book (department all). New: the auditor role is not a reader, so it sees only requests it raised. Decide whether auditors should read the book.",
  "Creative / creative": "Live: the ad agency's login is refused (not a known user). New: it exists as a creative login, which opens the Admin screen and sees its own requests. Remove the Admin screen from that login or accept.",
};

/** The role opens the Admin screen at all (the owner opens every screen). */
const opensDesk = (role: string) => role === "owner" || modulesOf(role).includes("admin-desk");

function newCaps(label: string): Caps {
  const m = ROLE_FOR[label];
  if (!m) throw new Error(`No new-app role is paired with the live login kind "${label}". Add it to ROLE_FOR.`);
  if (!m.role || !opensDesk(m.role)) return { sees: "none", raise: "none", acts: false };
  const places = PLACES.map((p) => ({ code: p.code, name: p.name }));
  const a = deskAccessRule({ role: m.role, shop: m.shop || "", listedOwner: !!m.listedOwner, places });
  const sees = a.codes ? "shop" : a.ownOnly ? "own" : "all";
  const raise = a.raisePlaces.length === places.length ? "all" : m.shop ? "shop" : "offices";
  return { sees, raise, acts: mayActRule({ active: true, role: m.role, listedOwner: !!m.listedOwner }) };
}

const differs = (a: Caps, b: Caps) => a.sees !== b.sees || a.raise !== b.raise || a.acts !== b.acts;

describe("desk access parity: each kind of live login against the new role", () => {
  for (const c of cases.cases) {
    const known = DIFFERENCES[c.label];
    it(known ? `${c.label} (known difference)` : c.label, () => {
      const now = newCaps(c.label);
      if (known) expect(differs(c.caps as Caps, now)).toBe(true);
      else expect(now).toEqual(c.caps);
    });
  }
  it("pairs every kind of live login (no label is left unmapped, none is stale)", () => {
    const labels = cases.cases.map((c) => c.label).sort();
    expect(Object.keys(ROLE_FOR).sort()).toEqual(labels);
    for (const k of Object.keys(DIFFERENCES)) expect(labels).toContain(k);
  });
});

const liveDir = process.env.PARITY_LIVE_DIR;
const usersFile = process.env.PARITY_USERS_FILE;
const mask = (e: string) => e.replace(/^(.{2}).*(@.*)$/, "$1…$2");
describe.skipIf(!liveDir || !usersFile)("desk access parity: the real people", () => {
  it("every login on both sides gets the same access, or is a listed difference", async () => {
    const dump = JSON.parse(fs.readFileSync(usersFile as string, "utf8")) as { users: { email: string; role: string; shop_code: string; active: boolean }[]; requestsConfig: { owners?: string[] } };
    const users = dump.users;
    const liveCfg = JSON.parse(fs.readFileSync(path.join(liveDir as string, "data/app/requests_config.json"), "utf8")) as { owners?: string[] };
    const lower = (list?: string[]) => (list || []).map((e) => String(e).toLowerCase()).sort();
    const newOwners = new Set(lower(dump.requestsConfig.owners));
    const live = (await runLiveAccess(liveDir, liveCfg)) as { email: string; label: string; caps: Caps }[];
    const byEmail = new Map(live.map((p) => [p.email.toLowerCase(), p]));
    const places = PLACES.map((p) => ({ code: p.code, name: p.name }));
    const diffs: string[] = [];
    // the desk owners are a setting on each side: they must name the same people
    const a1 = lower(liveCfg.owners), a2 = [...newOwners];
    for (const e of a1) if (!newOwners.has(e)) diffs.push(`desk owner ${mask(e)}: named in live, not in the new settings`);
    for (const e of a2) if (!a1.includes(e)) diffs.push(`desk owner ${mask(e)}: named in the new settings, not in live`);
    let compared = 0;
    for (const u of users.filter((x) => x.active)) {
      const l = byEmail.get(u.email.toLowerCase());
      if (!l) continue;
      const shop = PLACES.some((p) => p.code === u.shop_code) ? u.shop_code : "";
      if (!opensDesk(u.role)) {
        if (l.caps.sees !== "none" && !DIFFERENCES[l.label]) diffs.push(`${mask(u.email)} (${l.label} -> ${u.role}): live ${JSON.stringify(l.caps)}, the new role does not open the Admin screen`);
        compared++;
        continue;
      }
      const listedOwner = newOwners.has(u.email.toLowerCase());
      const a = deskAccessRule({ role: u.role, shop, listedOwner, places });
      const now: Caps = { sees: a.codes ? "shop" : a.ownOnly ? "own" : "all", raise: a.raisePlaces.length === places.length ? "all" : shop ? "shop" : "offices", acts: mayActRule({ active: true, role: u.role, listedOwner }) };
      compared++;
      if (differs(l.caps, now) && !DIFFERENCES[l.label]) diffs.push(`${mask(u.email)} (${l.label} -> ${u.role}): live ${JSON.stringify(l.caps)}, new ${JSON.stringify(now)}`);
    }
    console.log(`compared ${compared} logins present on both sides`);
    expect(diffs).toEqual([]);
  });
});
