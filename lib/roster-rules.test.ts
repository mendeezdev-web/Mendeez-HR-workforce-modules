import { describe, expect, it } from "vitest";
import { rosterLock, rosterPowers } from "./roster-rules";

describe("who edits the roster", () => {
  it.each(["systems@mendeez.com", "ata@mendeez.com", "xsatta@gmail.com", " Ata@Mendeez.com "])("%s edits any month", (email) => {
    const powers = rosterPowers("techmaster", true, email);
    expect(powers.canEdit).toBe(true);
    for (const month of ["2026-11", "2026-12", "2027-01"]) expect(rosterLock(month, "2026-12-31", powers).locked).toBe(false);
  });
  it.each([
    ["techmaster@mendeez.com", "techmaster"],
    ["mendeezdev@gmail.com", "techmaster"],
    ["asm@mendeez.com", "area_manager"],
    ["south.rm@mendeez.com", "regional_manager"],
    ["finance1@mendeez.com", "finance"],
    ["", null],
  ])("%s only reads it", (email, role) => {
    expect(rosterPowers(role, role === "techmaster", email).canEdit).toBe(false);
  });
});
