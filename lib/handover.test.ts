import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MODULES } from "@/lib/constants";
import { FREEZE_AREAS } from "@/lib/module-freeze";

// HANDOVER.md must name every module, every scheduled job and every setting the code reads, and every save must belong to
// a module, or NEW_APP_READONLY_MODULES would leave it open while the module looks closed.

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const code = [...files("app"), ...files("lib")].map((path) => ({ path: path.replace(/\\/g, "/"), text: readFileSync(path, "utf8") }));
const handover = readFileSync("HANDOVER.md", "utf8");
const unnamed = (names: string[]) => [...new Set(names)].filter((n) => !handover.includes(`\`${n}\``)).sort();

/** Set by Vercel, Next.js or a test run, never by a person. */
const NOT_OURS = /^(NODE_ENV|NEXT_\w+|VERCEL\w*|TZ|PARITY_\w+)$/;

describe("HANDOVER.md", () => {
  it("has a row in 'Who writes where' for every switch word", () => {
    const words = [...MODULES.map((m) => m.id as string), ...Object.keys(FREEZE_AREAS)];
    expect(words.filter((w) => !handover.includes(`\n| \`${w}\` |`))).toEqual([]);
  });

  it("lists every job under app/api/cron", () => {
    expect(readdirSync("app/api/cron").filter((job) => !handover.includes(`\n| \`${job}\` |`))).toEqual([]);
  });

  it("names every setting the code reads", () => {
    const read = code.flatMap(({ text }) => [...text.matchAll(/\benv(?:\.|\[")([A-Z][A-Z0-9_]{2,})/g)].map((m) => m[1]));
    expect(read.length).toBeGreaterThan(40);
    expect(unnamed(read.filter((n) => !NOT_OURS.test(n)))).toEqual([]);
  });
});

describe("every save belongs to a module", () => {
  // Saves that stay open on purpose: feedback has no module.
  const OPEN = ["lib/actions/feedback.ts"];

  it("a server action asks for a module, or is the person's own", () => {
    const actions = code.filter(({ text }) => /^\s*(?:\/\/[^\n]*\n)*\s*["']use server["']/.test(text));
    expect(actions.length).toBeGreaterThan(60);
    const loose = actions.filter(({ path, text }) => !OPEN.includes(path) && [...text.matchAll(/requireUser\(([^)]*)\)/g)].some((m) => !/module:|own: true|reads: true/.test(m[1])));
    expect(loose.map((a) => a.path)).toEqual([]);
  });

  it("an API route that saves names its module", () => {
    const loose = code.filter(({ text }) => [...text.matchAll(/sessionEmail\(([^)]*(?:write: true|opts)[^)]*)\)/g)].some((m) => !/module:|opts\?:/.test(m[1])));
    expect(loose.map((a) => a.path)).toEqual([]);
  });
});
