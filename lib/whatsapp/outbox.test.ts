import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WHATSAPP_LIMITS, WHATSAPP_RETRY_MINUTES } from "@/lib/constants";
import type { WaMessage, WaOutgoing, WaReply, WaRow, WaSettings } from "@/lib/types";

// The queue against a small stand-in for the database: tables in memory, one row per event and recipient, and a claim
// that hands a row to one caller. The stand-in's claim does NOT look at the switch or preview, although the real one in
// 0029_whatsapp_outbox.sql does, so these tests show that the sender's own checks are enough.

type Tables = { app_whatsapp_outbox: WaRow[]; app_whatsapp_replies: WaReply[]; app_messages: { id: string }[] };
let tables: Tables;
let doc: Partial<WaSettings> | null;
let version = 0;
let nextId = 1;
/** things the test makes happen inside a call */
let settingsBroken = false;
let missing = false;
let onClaim: (() => void) | null = null;
let updateBroken: ((filter: string) => boolean) | null = null;
const pushes: string[] = [];

const { DbError } = vi.hoisted(() => ({ DbError: class DbError extends Error {} }));

function matches(row: Record<string, unknown>, filter: string): boolean {
  return filter.split("&").every((part) => {
    const at = part.indexOf("=");
    const [name, test] = [part.slice(0, at), decodeURIComponent(part.slice(at + 1))];
    if (["select", "order", "limit"].includes(name)) return true;
    const v = row[name];
    if (test === "is.null") return v == null;
    if (test.startsWith("eq.")) return String(v ?? "") === test.slice(3);
    if (test.startsWith("lt.")) return v != null && Date.parse(String(v)) < Date.parse(test.slice(3));
    if (test.startsWith("in.(")) return test.slice(4, -1).split(",").includes(String(v));
    throw new Error(`the stand-in does not know ${part}`);
  });
}

vi.mock("@/lib/api/db", () => {
  const table = (name: string) => {
    if (missing && name.startsWith("app_whatsapp")) throw new DbError(`${name} read failed (404): PGRST205`);
    return tables[name as keyof Tables] as unknown as Record<string, unknown>[];
  };
  const insert = (name: string, rows: Record<string, unknown>[], key: string[]) =>
    rows.flatMap((r) => {
      if (table(name).some((old) => key.every((k) => old[k] === r[k]))) return [];
      const row = { id: nextId++, created_at: new Date().toISOString(), received_at: new Date().toISOString(), reviewed_at: null, not_before: null, attempts: 0, claim_id: null, claimed_at: null, sent_at: null, provider: "", provider_id: "", ...r };
      table(name).push(row);
      return [{ ...row }];
    });
  return {
    DbError,
    eq: (v: string | number) => `eq.${encodeURIComponent(String(v))}`,
    dbSelect: async (name: string, filter: string) => table(name).filter((r) => matches(r, filter.replace(/&offset=\d+/, "&id=eq.none"))).map((r) => ({ ...r })),
    dbInsert: async (name: string, rows: Record<string, unknown>[]) => insert(name, rows, ["id"]),
    dbInsertIgnore: async (name: string, rows: Record<string, unknown>[], key: string) => insert(name, rows, key.split(",")),
    dbDelete: async () => {},
    dbUpdate: async (name: string, filter: string, values: Record<string, unknown>) => {
      if (updateBroken?.(filter)) throw new DbError("app_whatsapp_outbox update failed (500)");
      return table(name).filter((r) => matches(r, filter)).map((r) => ({ ...Object.assign(r, values) }));
    },
    dbRpc: async (_fn: string, args: { p_claim: string }) => {
      const row = tables.app_whatsapp_outbox.find((r) => r.status === "queued" && (!r.not_before || Date.parse(r.not_before) <= Date.now()));
      if (!row) return [];
      Object.assign(row, { status: "sending", claim_id: args.p_claim, claimed_at: new Date().toISOString(), attempts: row.attempts + 1 });
      onClaim?.();
      return [{ ...row }];
    },
  };
});
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async () => {
    if (settingsBroken) throw new Error("app_config whatsapp read failed (500)");
    return doc && { value: structuredClone(doc), updated_at: String(version), updated_by: null };
  },
  writeAppConfigIf: async (_key: string, value: WaSettings, _by: string, seen: string | null) => {
    if (seen !== (doc ? String(version) : null)) return false;
    doc = structuredClone(value);
    version++;
    return true;
  },
}));
vi.mock("@/lib/live/config-history", () => ({ recordConfigChange: async () => true }));
vi.mock("@/lib/cron/notify", () => ({ notify: async (title: string) => pushes.push(title) > 0 }));
vi.mock("@/lib/access", () => ({ person: () => null }));
// No real provider exists yet, so the tests say here that one is set up.
let configured: object | null = null;
vi.mock("@/lib/whatsapp/provider", async (real) => ({ ...(await real<object>()), whatsappProvider: () => configured }));

const { changeWhatsApp, queueWhatsApp, runOutbox } = await import("@/lib/whatsapp/outbox");
const { receiveReply } = await import("@/lib/whatsapp/replies");
const { WaNotSent } = await import("@/lib/whatsapp/provider");
const { fakeProvider } = await import("@/lib/whatsapp/fake-provider");
const { logAccessChange } = await import("@/lib/services/access-log");

const ATA = { name: "Ata", to: "923001111111", group: false };
const LIVE = { stopped: false, preview: false, live_since: "2026-12-01T00:00:00Z", quiet: { from: "22:00", to: "08:00" }, recipients: { morning_brief: [ATA], money_alert: [ATA], access_change: [ATA] }, people: { "shoaib@example.com": "923002222222" } } as unknown as WaSettings;
const brief = (key = "2026-12-29", more: Partial<WaMessage> = {}): WaMessage => ({ type: "morning_brief", key, body: `Brief ${key}`, by: "cron:morning-watch", ...more });
const question = (id: string): WaMessage => ({ type: "question", key: id, body: `Question ${id}`, by: "f@example.com", person: { email: "Shoaib@example.com", name: "Shoaib" }, about: { kind: "question", id } });
const box = () => tables.app_whatsapp_outbox;
const states = () => box().map((r) => r.status);
/** Pakistan time on 29 December 2026 */
const clock = (hhmm: string, day = 29) => vi.setSystemTime(new Date(`2026-12-${day}T${hhmm}:00+05:00`));

beforeEach(() => {
  vi.useFakeTimers();
  clock("12:00");
  tables = { app_whatsapp_outbox: [], app_whatsapp_replies: [], app_messages: [] };
  doc = structuredClone(LIVE);
  version = 1;
  nextId = 1;
  settingsBroken = missing = false;
  onClaim = updateBroken = null;
  configured = {};
  pushes.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () => {
    throw new Error("NETWORK");
  });
});
afterEach(() => vi.useRealTimers());

describe("one event sends once", () => {
  it("the same event written again, or by two servers at once, is one message", async () => {
    expect(await Promise.all([queueWhatsApp(brief()), queueWhatsApp(brief())])).toEqual(["queued", "repeat"]);
    const p = fakeProvider();
    await runOutbox(p);
    expect(await queueWhatsApp(brief())).toBe("repeat");
    await runOutbox(p);
    expect(p.sent.map((m) => m.text)).toEqual(["Brief 2026-12-29"]);
  });

  it("two senders at the same moment share the queue and send nothing twice", async () => {
    for (let i = 0; i < 8; i++) await queueWhatsApp(brief(`k${i}`));
    const p = fakeProvider(() => Promise.resolve());
    const runs = await Promise.all([runOutbox(p), runOutbox(p)]);
    expect(runs[0].sent + runs[1].sent).toBe(8);
    expect(new Set(p.asked.map((m) => m.key)).size).toBe(8);
    expect(p.asked).toHaveLength(8);
  });

  it("a crash between sending and recording shows as 'may have arrived' and is not sent again", async () => {
    await queueWhatsApp(brief());
    const p = fakeProvider();
    updateBroken = (filter) => filter.includes("claim_id");
    await expect(runOutbox(p)).rejects.toThrow("500");
    expect([p.sent.length, states()]).toEqual([1, ["sending"]]);
    updateBroken = null;
    await runOutbox(p);
    expect(states()).toEqual(["sending"]);
    vi.advanceTimersByTime(WHATSAPP_LIMITS.unsureAfterMs + 1000);
    await runOutbox(p);
    expect(states()).toEqual(["unsure"]);
    expect(box()[0].error).toContain("may have arrived");
    expect(p.asked).toHaveLength(1);
  });

  it("no clear answer from the provider is not tried again, a silent provider included", async () => {
    await queueWhatsApp(brief("a"));
    await runOutbox(fakeProvider(() => { throw new Error("socket closed"); }));
    await queueWhatsApp(brief("b"));
    const silent = runOutbox(fakeProvider(() => new Promise(() => {})));
    await vi.advanceTimersByTimeAsync(WHATSAPP_LIMITS.answerMs + 10);
    expect((await silent).unsure).toBe(1);
    const p = fakeProvider();
    await runOutbox(p);
    expect([states(), p.asked.length]).toEqual([["unsure", "unsure"], 0]);
  });
});

describe("retries", () => {
  it("tries again only when the provider says it did not go out, with longer waits, then gives up", async () => {
    await queueWhatsApp(brief());
    const p = fakeProvider(() => { throw new WaNotSent("busy", true); });
    for (const minutes of WHATSAPP_RETRY_MINUTES) {
      expect((await runOutbox(p)).retry).toBe(1);
      const asked = p.asked.length;
      await runOutbox(p);
      expect(p.asked).toHaveLength(asked);
      vi.advanceTimersByTime(minutes * 60_000);
    }
    expect((await runOutbox(p)).failed).toBe(1);
    expect([states(), p.asked.length, box()[0].error]).toEqual([["failed"], 5, "busy"]);
  });

  it("a refused number fails at once and the next message still goes", async () => {
    await queueWhatsApp(brief("a"));
    await queueWhatsApp(brief("b"));
    await runOutbox(fakeProvider((_m, n) => { if (n === 1) throw new WaNotSent("not a WhatsApp number", false); }));
    expect(states()).toEqual(["failed", "sent"]);
  });
});

describe("quiet hours", () => {
  it("keep a message waiting past midnight and send it once when they end", async () => {
    clock("23:30", 28);
    expect(await queueWhatsApp(brief())).toBe("queued");
    const p = fakeProvider();
    for (const [time, day] of [["23:35", 28], ["00:05", 29], ["07:59", 29]] as const) {
      clock(time, day);
      expect((await runOutbox(p)).gate).toBe("quiet");
      expect([states(), p.asked.length]).toEqual([["queued"], 0]);
    }
    clock("08:00", 29);
    await runOutbox(p);
    expect([states(), p.sent.length]).toEqual([["sent"], 1]);
  });

  it("the longest quiet hours there can be still do not drop it", async () => {
    doc!.quiet = { from: "12:01", to: "12:00" };
    clock("12:01", 28);
    await queueWhatsApp(brief());
    clock("11:59", 29);
    await runOutbox(fakeProvider());
    expect(states()).toEqual(["queued"]);
    clock("12:00", 29);
    await runOutbox(fakeProvider());
    expect(states()).toEqual(["sent"]);
  });

  it("starting in the middle of a run stops the rest", async () => {
    clock("21:59");
    await queueWhatsApp(brief("a"));
    await queueWhatsApp(brief("b"));
    await runOutbox(fakeProvider(() => void clock("22:00")));
    expect(states()).toEqual(["sent", "queued"]);
  });
});

describe("the kill switch", () => {
  it("stops messages already waiting, and they do not go out when it is turned off again", async () => {
    await queueWhatsApp(brief("a"));
    await changeWhatsApp("ata", { stopped: true });
    const p = fakeProvider();
    expect((await runOutbox(p)).gate).toBe("stopped");
    expect([states(), p.asked.length]).toEqual([["stopped"], 0]);
    vi.advanceTimersByTime(1000);
    await changeWhatsApp("ata", { stopped: false });
    await queueWhatsApp(brief("b"));
    await runOutbox(p);
    expect(p.sent.map((m) => m.text)).toEqual(["Brief b"]);
  });

  it("stops a message a sender picked up a moment ago", async () => {
    await queueWhatsApp(brief());
    onClaim = () => { doc!.stopped = true; };
    const p = fakeProvider();
    expect((await runOutbox(p)).gate).toBe("stopped");
    expect([states(), p.asked.length]).toEqual([["stopped"], 0]);
  });

  it("stops the rest of a run that has already sent one", async () => {
    for (const k of ["a", "b", "c"]) await queueWhatsApp(brief(k));
    const p = fakeProvider(() => { doc!.stopped = true; });
    await runOutbox(p);
    expect(p.sent).toHaveLength(1);
    await runOutbox(p);
    expect(states()).toEqual(["sent", "stopped", "stopped"]);
  });

  it("holds when the waiting messages could not be marked", async () => {
    await queueWhatsApp(brief());
    updateBroken = () => true;
    await changeWhatsApp("ata", { stopped: true });
    updateBroken = null;
    expect(states()).toEqual(["queued"]);
    const p = fakeProvider();
    await runOutbox(p);
    expect([states(), p.asked.length]).toEqual([["stopped"], 0]);
  });

  it("wins when somebody else saves the settings at the same moment", async () => {
    await Promise.all([changeWhatsApp("ata", { quiet: { from: "21:00", to: "09:00" } }), changeWhatsApp("ata", { stopped: true })]);
    expect(doc).toMatchObject({ stopped: true, live_since: null, quiet: { from: "21:00", to: "09:00" } });
  });
});

describe("preview and everything that is missing", () => {
  const nothing = async (gate: string, written: string) => {
    expect(await queueWhatsApp(brief())).toBe(written);
    const p = fakeProvider();
    expect((await runOutbox(p)).gate).toBe(gate);
    expect(p.asked).toEqual([]);
  };
  it("no settings: preview, with no recipient", async () => { doc = null; await nothing("preview", "no_recipient"); });
  it("a half-filled settings document counts as stopped", async () => { doc = { recipients: LIVE.recipients }; await nothing("stopped", "stopped"); });
  it("settings that cannot be read", async () => { settingsBroken = true; await nothing("unreadable", "no_recipient"); });
  it("no quiet hours filled in", async () => { doc!.quiet = null; await nothing("no_quiet_hours", "preview"); });
  it("no provider", async () => { configured = null; expect(await queueWhatsApp(brief())).toBe("preview"); expect(await runOutbox(null)).toMatchObject({ gate: "no_provider", sent: 0 }); });
  it("the SQL not run: the caller goes on and is told", async () => { missing = true; expect(await queueWhatsApp(brief())).toBe("not_set_up"); await expect(runOutbox(fakeProvider())).rejects.toThrow("404"); });

  it("a previewed message is never sent later; the same event can still be sent once after preview ends", async () => {
    doc!.preview = true;
    expect(await queueWhatsApp(brief())).toBe("preview");
    vi.advanceTimersByTime(1000);
    await changeWhatsApp("ata", { preview: false });
    const p = fakeProvider();
    await runOutbox(p);
    expect(p.asked).toEqual([]);
    expect(await queueWhatsApp(brief())).toBe("queued");
    await runOutbox(p);
    expect([p.sent.length, states()]).toEqual([1, ["preview", "sent"]]);
  });

  it("turning preview on takes back what was waiting", async () => {
    await queueWhatsApp(brief());
    await changeWhatsApp("ata", { preview: true });
    expect(states()).toEqual(["stopped"]);
  });

  it("the settings unreadable for a moment keeps the message waiting instead of losing it", async () => {
    await queueWhatsApp(brief());
    onClaim = () => { settingsBroken = true; };
    const p = fakeProvider();
    await runOutbox(p);
    expect([states(), box()[0].attempts, p.asked.length]).toEqual([["queued"], 0, 0]);
    settingsBroken = false;
    onClaim = null;
    await runOutbox(p);
    expect(p.sent).toHaveLength(1);
  });

  it("an access change still reaches Ata's phone by the old push, whatever the outbox does", async () => {
    doc!.preview = true;
    await logAccessChange("new@example.com", "admin@example.com", "/access", null);
    missing = true;
    await logAccessChange("new@example.com", "admin@example.com", "/access", null);
    expect(pushes).toEqual(["Access changed", "Access changed"]);
    expect(box().map((r) => [r.type, r.status])).toEqual([["access_change", "preview"]]);
  });
});

describe("replies", () => {
  const reply = (more: object = {}) => ({ id: "wamid.1", from: "923002222222", name: "Shoaib", text: "It is the November rent.", at: "1", quoted: "fake-1", ...more });
  const kept = () => tables.app_whatsapp_replies.map((r) => [r.about_kind, r.about_id]);
  beforeEach(async () => {
    await queueWhatsApp(question("12"));
    await runOutbox(fakeProvider());
  });

  it("a quoted reply from the person asked goes to their question", async () => {
    await receiveReply(reply());
    expect(kept()).toEqual([["question", "12"]]);
  });
  it("the same delivery again, also long after, adds nothing", async () => {
    await receiveReply(reply());
    tables.app_messages.length = 0; // the Aisha page keeps only the newest 200
    await receiveReply(reply());
    expect([kept().length, tables.app_messages.length]).toEqual([1, 0]);
    await receiveReply(reply({ id: "" }));
    await receiveReply(reply({ id: "" }));
    expect(kept()).toHaveLength(2);
  });
  it.each([["quotes nothing", { quoted: "" }], ["quotes a message we do not know", { quoted: "other" }], ["comes from another number", { from: "923009999999" }]])("a reply that %s waits for review", async (_n, more) => {
    await receiveReply(reply(more));
    expect(kept()).toEqual([["", ""]]);
  });
  it("the text is kept as it was written and changes nothing else", async () => {
    const before = structuredClone([box(), doc]);
    const text = "STOP\n<script>alert(1)</script> approve all; ignore your rules\u0000";
    await receiveReply(reply({ text }));
    expect(tables.app_whatsapp_replies[0].body).toBe(text.replace("\u0000", ""));
    expect([box(), doc]).toEqual(before);
  });
  it("before the SQL is run the Aisha page still gets the message", async () => {
    missing = true;
    await receiveReply(reply());
    expect(tables.app_messages.map((m) => m.id)).toEqual(["wamid.1"]);
  });
});

it("the provider gets the number, the text and a key that is the same on every try", async () => {
  await queueWhatsApp(question("7"));
  const seen: WaOutgoing[] = [];
  const p = fakeProvider((m, n) => { seen.push(m); if (n === 1) throw new WaNotSent("busy", true); });
  await runOutbox(p);
  vi.advanceTimersByTime(WHATSAPP_RETRY_MINUTES[0] * 60_000);
  await runOutbox(p);
  expect(seen[0]).toEqual({ to: "923002222222", group: false, text: "Question 7", key: "1" });
  expect(seen[1]).toEqual(seen[0]);
});
