import { beforeEach, describe, expect, it, vi } from "vitest";
import { POWERS } from "@/lib/constants";

// Who may press the buttons of the outbox page: Ata, on either login, and nobody else who can open the page.
let me = "";
const saved: object[] = [];
let settings: { quiet: object | null } | null = { quiet: { from: "22:00", to: "08:00" } };
let provider: object | null = {};
const placed: unknown[] = [];

vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock("@/lib/access", () => ({ requireWrite: async () => me }));
vi.mock("@/lib/whatsapp/outbox", () => ({ changeWhatsApp: async (_by: string, change: object) => void saved.push(change), whatsappSettings: async () => settings }));
vi.mock("@/lib/whatsapp/provider", () => ({ whatsappProvider: () => provider }));
vi.mock("@/lib/whatsapp/replies", () => ({ reviewReply: async (...a: unknown[]) => placed.push(a) > 0 }));
vi.mock("@/lib/records/questions", () => ({ listQuestions: async () => [{ id: "12" }] }));
vi.mock("@/lib/records/tasks", () => ({ getTask: async () => null }));

const { placeReply, saveWhatsAppSettings, switchWhatsApp } = await import("@/lib/actions/whatsapp");
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const said = (p: Promise<unknown>) => p.then((r) => r, (e: Error) => e.message.replace("REDIRECT /aisha/outbox?m=", ""));

beforeEach(() => {
  me = POWERS.ceo_approver.emails[0];
  saved.length = placed.length = 0;
  settings = { quiet: { from: "22:00", to: "08:00" } };
  provider = {};
});

describe("the switches", () => {
  it.each(["techmaster@mendeez.com", "mendeezdev@gmail.com", "finance1@mendeez.com", "ceoroom@example.com"])("%s can press none of them", async (email) => {
    me = email;
    for (const op of ["stop", "start", "preview_on", "preview_off"]) expect(await said(switchWhatsApp(form({ op })))).toBe("ata");
    expect(await said(saveWhatsAppSettings(form({ to_morning_brief: "Me, 03001234567" })))).toBe("ata");
    expect(await said(placeReply(form({ id: "1" })))).toBe("ata");
    expect([saved, placed]).toEqual([[], []]);
  });
  it.each(POWERS.ceo_approver.emails)("%s can", async (email) => {
    me = email;
    for (const op of ["stop", "start", "preview_on", "preview_off"]) expect(await said(switchWhatsApp(form({ op })))).toBe(op);
    expect(saved).toEqual([{ stopped: true }, { stopped: false }, { preview: true }, { preview: false }]);
  });
  it("preview stays on without a provider or quiet hours; stopping needs neither", async () => {
    settings = null;
    expect(await said(switchWhatsApp(form({ op: "preview_off" })))).toBe("quiet");
    provider = null;
    expect(await said(switchWhatsApp(form({ op: "preview_off" })))).toBe("provider");
    expect(await said(switchWhatsApp(form({ op: "stop" })))).toBe("stop");
    expect(await said(switchWhatsApp(form({ op: "toString" })))).toBe("bad");
    expect(saved).toEqual([{ stopped: true }]);
  });
});

describe("settings and replies", () => {
  it("one line that cannot be read saves nothing", async () => {
    expect(await saveWhatsAppSettings(form({ to_morning_brief: "Ata" }))).toHaveProperty("error");
    expect(await saveWhatsAppSettings(form({ quiet_from: "22:00" }))).toHaveProperty("error");
    expect(saved).toEqual([]);
    expect(await saveWhatsAppSettings(form({ quiet_from: "22:00", quiet_to: "08:00", to_ad_verdict: "Group: Agency" }))).toEqual({});
    expect(saved[0]).toMatchObject({ quiet: { from: "22:00", to: "08:00" }, recipients: { ad_verdict: [{ to: "Agency", group: true }], morning_brief: [] } });
  });
  it("a reply is placed only with a question or task that exists", async () => {
    expect(await said(placeReply(form({ id: "w", kind: "question", number: "Q12" })))).toBe("placed");
    expect(await said(placeReply(form({ id: "w", kind: "question", number: "13" })))).toBe("number");
    expect(await said(placeReply(form({ id: "w", kind: "task", number: "x" })))).toBe("number");
    expect(await said(placeReply(form({ id: "w", kind: "" })))).toBe("placed");
    expect(placed.map((p) => (p as unknown[])[2])).toEqual([{ kind: "question", id: "12" }, null]);
  });
});
