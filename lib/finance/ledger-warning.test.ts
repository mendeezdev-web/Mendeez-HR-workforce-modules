import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Every screen or file that reads the ledger's month shows profit, so each must carry the "before month-end close" warning.
const APP = path.resolve(__dirname, "../../app");
const files = (fs.readdirSync(APP, { recursive: true }) as string[]).filter((f) => /\.(tsx|ts)$/.test(f)).map((f) => ({ f: f.split(path.sep).join("/"), src: fs.readFileSync(path.join(APP, f), "utf8") }));
const reads = files.filter((x) => /\b(getGlMonth|getGlForMonth|ceoSnapshot)\(/.test(x.src));

describe("ledger profit on screen", () => {
  it("finds the screens that read it", () => {
    expect(reads.map((x) => x.f).sort()).toEqual(["ceo/page.tsx", "finance/ledger/page.tsx", "finance/pl/page.tsx", "finance/reports/export/route.ts", "finance/reports/page.tsx"]);
  });
  it("each carries the warning, and the year view of profit and loss too", () => {
    for (const x of reads) expect(/<LedgerWarning|\$\{BEFORE_CLOSE\}/.test(x.src), x.f).toBe(true);
    expect(files.find((x) => x.f === "finance/pl/page.tsx")!.src.match(/<LedgerWarning/g)).toHaveLength(2);
  });
  it("no tile or row calls the ledger's figure plain net", () => {
    for (const x of reads) expect(/label="(Net|Gross margin|Operating profit)"|<TableCell>(Ledger net|Net)<|"Net",/.test(x.src), x.f).toBe(false);
  });
});
