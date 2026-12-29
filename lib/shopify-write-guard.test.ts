import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { shopifyGraph } from "@/lib/api/shopify";

// Shopify is changed in one file only, lib/live/shopify-write.ts. This reads the whole app and fails if another file holds
// a Shopify change, uses the engine's own sender, or talks to the Shopify Admin address by itself.
const ROOT = path.resolve(__dirname, "..");
const ENGINE = "lib/live/shopify-write.ts";
const SENDER = "lib/api/shopify.ts";
/** Reads by itself, with its own time limits. It may not hold a change either (first test). */
const OWN_READER = "lib/live/ecom-report-snapshot.ts";

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules" || e.name.startsWith(".")) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}
// lib/testing holds the store in memory that the tests use; nothing in the app imports it (last test)
const code = ["app", "lib", "components", "hooks", "scripts"]
  .flatMap((d) => (fs.existsSync(path.join(ROOT, d)) ? walk(path.join(ROOT, d)) : []))
  .concat(fs.readdirSync(ROOT).map((f) => path.join(ROOT, f)))
  .filter((f) => /\.(tsx?|mjs|cjs|js)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes(`lib${path.sep}testing${path.sep}`))
  .map((f) => ({ name: path.relative(ROOT, f).split(path.sep).join("/"), src: fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1") }));
const having = (re: RegExp) => code.filter((f) => re.test(f.src)).map((f) => f.name).sort();

// "mutation(" with variables, "mutation Name(" or "mutation {" at the start of a query text
const CHANGE = /["'`]\s*mutation\b\s*\w*\s*[({]/;

describe("Shopify is changed in one place", () => {
  it("only the engine holds a mutation", () => {
    expect(having(CHANGE)).toEqual([ENGINE]);
  });
  it("only the engine uses the sender that allows one", () => {
    expect(having(/\bshopifySend\b/)).toEqual([SENDER, ENGINE].sort());
  });
  it("no other file calls the Shopify Admin address", () => {
    expect(having(/X-Shopify-Access-Token|\/admin\/api\//)).toEqual([SENDER, OWN_READER].sort());
  });
  it("the reader refuses a change before it sends anything", async () => {
    await expect(shopifyGraph("mutation($i:ID!){productDelete(id:$i){deletedProductId}}")).rejects.toThrow("write engine");
  });
  it("nothing in the app uses the test store", () => {
    expect(having(/@\/lib\/testing\//)).toEqual([]);
  });
  it("the check itself catches a change written any usual way", () => {
    for (const q of ['"mutation($id:ID!){x}"', "`\n  mutation Name($id: ID!) { x }`", "'mutation { x }'"]) expect(CHANGE.test(q), q).toBe(true);
  });
});
