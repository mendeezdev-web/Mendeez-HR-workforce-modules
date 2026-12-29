import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// Shops, the retail desk, the warehouse and production see pieces and tag prices, never cost or margin. This reads every
// loader their pages use, and fails when one mentions a cost or margin field.
const ROOT = path.resolve(__dirname, "..");
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const bare = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/"(?:[^"\\\n]|\\.)*"/g, '""');

it("no cost or margin in what the shop, retail, warehouse and production pages load", () => {
  const loaders = new Set<string>();
  for (const area of ["outlets", "retail", "warehouse", "production"])
    for (const f of walk(path.join(ROOT, "app", area)).filter((f) => /\.tsx?$/.test(f)))
      for (const m of fs.readFileSync(f, "utf8").matchAll(/@\/lib\/live\/([\w-]+)"/g)) loaders.add(m[1]);
  expect(loaders.size).toBeGreaterThan(30);
  // it keeps the cost for the CEO's list and strips it from what pages get: lib/data-exposure.test.ts checks that
  loaders.delete("warehouse-air");
  const found = [...loaders].flatMap((name) => {
    const src = bare(fs.readFileSync(path.join(ROOT, "lib/live", `${name}.ts`), "utf8"));
    return [...src.matchAll(/\b(prime_?cost|cost\w*|\w*_cost|\w*margin\w*)\b/gi)].map((m) => `${name}: ${m[1]}`);
  });
  expect([...new Set(found)]).toEqual([]);
});
