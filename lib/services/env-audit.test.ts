import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { UNUSED_SECRETS, presentUnusedSecrets } from "@/lib/services/env-audit";

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) sources(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !full.endsWith(path.join("services", "env-audit.ts"))) out.push(full);
  }
  return out;
}

describe("unused secrets list", () => {
  it("names only secrets that no code reads", () => {
    const files = ["lib", "app", "components"].flatMap((d) => sources(path.join(process.cwd(), d))).concat(["instrumentation.ts", "next.config.ts"].map((f) => path.join(process.cwd(), f)));
    const text = files.map((f) => readFileSync(f, "utf8")).join("\n");
    for (const s of UNUSED_SECRETS) expect(text.includes(s.name), `${s.name} is read by the code: take it off the list`).toBe(false);
  });
  it("reports only names that are present and not empty", () => {
    expect(presentUnusedSecrets({ SUPABASE_ACCESS_TOKEN: "x", LOGIN_PASSWORD: " ", AUTH_SECRET: "y" }).map((s) => s.name)).toEqual(["SUPABASE_ACCESS_TOKEN"]);
  });
});
