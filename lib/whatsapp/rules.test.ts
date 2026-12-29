import { describe, expect, it } from "vitest";
import { adVerdict, moneyAlert } from "@/lib/whatsapp/sources";
import { gateOf, isQuiet, parsePeople, parseRecipients, phoneDigits, readSettings, recipientLines, recipientsOf } from "@/lib/whatsapp/rules";

const at = (pkt: string) => new Date(`2026-12-29T${pkt}:00+05:00`);

describe("the settings", () => {
  it("nothing saved: preview on, nobody set, no quiet hours invented", () => {
    const s = readSettings(undefined);
    expect([s.stopped, s.preview, s.live_since, s.quiet, s.people]).toEqual([false, true, null, null, {}]);
    expect(Object.values(s.recipients).flat()).toEqual([]);
  });
  it.each([null, "text", {}, { stopped: "false", preview: "false" }, { stopped: 0, preview: 0, live_since: "x" }])("anything but a plain false keeps it closed: %j", (doc) => {
    expect(["stopped", "preview"]).toContain(gateOf(readSettings(doc), true, at("12:00")));
  });
  it("opens only with everything in place", () => {
    const s = readSettings({ stopped: false, preview: false, live_since: "2026-12-29T00:00:00Z", quiet: { from: "22:00", to: "08:00" } });
    expect([gateOf(s, true, at("12:00")), gateOf(s, true, at("23:00")), gateOf(s, false, at("12:00")), gateOf(null, true, at("12:00"))]).toEqual(["open", "quiet", "no_provider", "unreadable"]);
  });
});

describe("quiet hours, Pakistan time", () => {
  const over = { from: "22:00", to: "08:00" };
  it.each([["21:59", false], ["22:00", true], ["00:00", true], ["07:59", true], ["08:00", false]])("past midnight, %s", (t, quiet) => expect(isQuiet(over, at(t))).toBe(quiet));
  it.each([["12:59", false], ["13:00", true], ["14:00", false]])("within a day, %s", (t, quiet) => expect(isQuiet({ from: "13:00", to: "14:00" }, at(t))).toBe(quiet));
  it("the same time twice means none", () => expect(isQuiet({ from: "08:00", to: "08:00" }, at("08:00"))).toBe(false));
});

describe("recipients", () => {
  it.each([["0300 1234567", "923001234567"], ["+92 300-1234567", "923001234567"], ["0092 300 1234567", "923001234567"], ["12345", ""], ["call me 03001234567", ""]])("%s", (typed, digits) => expect(phoneDigits(typed)).toBe(digits));
  it("reads lines, drops a repeat, and names the first line it cannot read", () => {
    const { list, bad } = parseRecipients("Ata, 0300 1234567\n\nGroup: Ads agency\nAta again, +923001234567");
    expect([recipientLines(list), bad]).toEqual(["Ata, 923001234567\nGroup: Ads agency", ""]);
    expect(parseRecipients("Ata, 0300 1234567\nAta").bad).toBe("Ata");
    expect(parsePeople("A@x.com, 0300 1234567")).toEqual({ people: { "a@x.com": "923001234567" }, bad: "" });
    expect(parsePeople("Shoaib, 0300 1234567").bad).toBe("Shoaib, 0300 1234567");
  });
  it("a question goes to the person asked, or to nobody", () => {
    const s = readSettings({ people: { "a@x.com": "03001234567" }, recipients: { question: [{ name: "x", to: "03009999999" }] } });
    expect(recipientsOf(s, "question", { email: "A@x.com", name: "Ali" })).toEqual([{ name: "Ali", to: "923001234567", group: false }]);
    expect(recipientsOf(s, "question", { email: "b@x.com", name: "B" })).toEqual([]);
  });
});

describe("the alerts job", () => {
  it("one alert for each matter with an amount; a card escalated by hand stays on the CEO page", () => {
    const item = { key: "unbanked:1:2026-12-12", kind: "unbanked" as const, title: "Ocean: cash not deposited", amount: 80000, detail: "Rs 80,000", href: "/" };
    expect(moneyAlert(item, 50000)).toEqual({ key: item.key, body: "Over Rs 50,000: Ocean: cash not deposited\nRs 80,000" });
    expect(moneyAlert({ ...item, amount: null }, 50000)).toBeNull();
  });
  it("ad verdicts: only campaigns that need something, one message a day", () => {
    const v = adVerdict({ data_date: "2026-12-28", campaigns: [{ name: "A", label: "PAUSE", reason: "0 purchases" }, { name: "B", label: "OK" }] });
    expect(v).toEqual({ key: "2026-12-28", body: "Ad verdicts for 2026-12-28\nPAUSE: A. 0 purchases" });
    expect(adVerdict({})).toBeNull();
  });
});
