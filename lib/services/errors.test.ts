import { describe, expect, it, vi } from "vitest";
import { isInternalError, userMessage } from "@/lib/services/errors";

class DbError extends Error {}
class SheetError extends Error {}

describe("userMessage", () => {
  it("keeps the messages the app writes itself", () => {
    expect(userMessage(new Error("bad-email"), "save")).toBe("bad-email");
    expect(userMessage(new SheetError("The file has no Amount column."), "Upload failed.")).toBe("The file has no Amount column.");
    expect(userMessage(new Error("Shopify: title: can't be blank"), "Publish failed.")).toBe("Shopify: title: can't be blank");
  });

  it("cuts a long message", () => {
    expect(userMessage(new Error("x".repeat(500)), "failed", 120)).toHaveLength(120);
  });

  it("hides database, driver and network errors behind the caller's fallback, and logs them", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const hidden = [
      new DbError('app_shop_cash_entries insert failed (409): {"code":"23505","message":"duplicate key value violates unique constraint"}'),
      new Error("app_users write failed (500)"),
      new Error('relation "app_bank_book" does not exist'),
      new Error("Failed to connect to 10.20.30.40:1433 - Could not connect (sequence)"),
      new Error("fetch failed"),
      new Error("getaddrinfo ENOTFOUND abcd.supabase.co"),
      Object.assign(new Error("Login failed for user 'bi'."), { code: "ELOGIN" }),
      new TypeError("Cannot read properties of undefined (reading 'rows')"),
      "a thrown string",
    ];
    for (const e of hidden) {
      expect(isInternalError(e), String(e)).toBe(true);
      expect(userMessage(e, "Could not save. Try again in a minute.")).toBe("Could not save. Try again in a minute.");
    }
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
