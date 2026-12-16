import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sqlText } from "@/lib/services/sql";
import { readReportQuery } from "@/lib/live/retail-reports";
import { isDay } from "@/lib/services/dates";

// The GTech reporting queries are built as text. The rule that keeps them safe: a value that goes inside quotes is
// never written as '${value}' by hand; it goes through sqlText(), which doubles apostrophes so the value cannot end
// its own quotes. This test reads every source file that talks to GTech and fails when a hand-quoted value appears,
// so a new query cannot quietly skip the rule.

const ROOT = process.cwd();
const TALKS_TO_GTECH = /gtechRows|gtechBatch|getPool|\.query\(/;
const HAND_QUOTED = /'\$\{[^}]*\}'/;

// Hand-quoted values that are not SQL. Each entry is "file: text that the line contains".
const NOT_SQL = ["lib/live/ecom-board.ts: updated_at:>="]; // a Shopify order search, not a GTech query

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

describe("GTech query text", () => {
  const files = [...sources("lib"), ...sources("app")].filter((f) => f !== "lib/constants.ts" && TALKS_TO_GTECH.test(readFileSync(join(ROOT, f), "utf8")));

  it("finds the files that talk to GTech", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it("never quotes a value by hand: every quoted value goes through sqlText()", () => {
    const found: string[] = [];
    for (const file of files) {
      readFileSync(join(ROOT, file), "utf8").split(/\r?\n/).forEach((line, i) => {
        if (!HAND_QUOTED.test(line)) return;
        if (NOT_SQL.some((ok) => ok.startsWith(file + ": ") && line.includes(ok.slice(file.length + 2)))) return;
        found.push(`${file}:${i + 1}  ${line.trim().slice(0, 120)}`);
      });
    }
    expect(found).toEqual([]);
  });

  it("keeps the shared query pieces in lib/constants.ts free of outside values", () => {
    // constants are fixed text; the only things built into them are other constants (UPPER_CASE names)
    const bad = readFileSync(join(ROOT, "lib/constants.ts"), "utf8").split(/\r?\n/).filter((line) => /'\$\{(?![A-Z0-9_]+\})[^}]*\}'/.test(line) && /SELECT|WHERE|FROM| IN \(|Location|BillDate/.test(line));
    expect(bad).toEqual([]);
  });
});

describe("values that reach a query from the address bar", () => {
  const ATTACK = "x' OR 1=1; DROP TABLE SalesBI; --";

  it("sqlText keeps an attack inside the quotes", () => {
    const quoted = sqlText(ATTACK);
    // every apostrophe inside is doubled, so the only single apostrophes are the first and the last character
    expect(quoted.slice(1, -1).replace(/''/g, "")).not.toContain("'");
  });

  it("a date is only ever YYYY-MM-DD", () => {
    expect(isDay("2026-12-17")).toBe(true);
    for (const bad of [ATTACK, "2026-12-17'--", "2026-12-17 OR 1=1", "", undefined]) expect(isDay(bad)).toBe(false);
  });

  it("the retail reports ignore a shop or a date that is not a real one", () => {
    const q = readReportQuery({ view: ATTACK, period: "custom", cmp: ATTACK, shop: ATTACK, from: ATTACK, to: "2026-12-17'; --" });
    expect(q.shop).toBe("");
    expect(isDay(q.from)).toBe(true);
    expect(isDay(q.to)).toBe(true);
    expect(isDay(q.cfrom)).toBe(true);
    expect(isDay(q.cto)).toBe(true);
  });

  it("the retail reports refuse a shop outside the person's territory", () => {
    const q = readReportQuery({ shop: "00100010001" }, ["00100010003"]);
    expect(q.shop).toBe("");
    expect(q.within).toEqual(["00100010003"]);
  });
});
