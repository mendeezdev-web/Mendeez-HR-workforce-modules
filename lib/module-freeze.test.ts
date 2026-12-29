import { describe, expect, it } from "vitest";
import { readConfig } from "@/lib/config";
import { MODULES } from "@/lib/constants";
import { FREEZE_AREAS, frozenLabel, frozenOnPath, isFrozen, parseFrozen, unknownFrozen } from "@/lib/module-freeze";

describe("parseFrozen", () => {
  it("reads a comma or space list, trimmed, lower case, without repeats", () => {
    expect(parseFrozen(" Outlets , finance  outlets:cash,,")).toEqual(["outlets", "finance", "outlets:cash"]);
  });
  it("is empty when not set, so nothing is closed", () => {
    expect(parseFrozen(undefined)).toEqual([]);
    expect(parseFrozen("")).toEqual([]);
    expect(readConfig({}).readonlyModules).toEqual([]);
  });
  it("is read from NEW_APP_READONLY_MODULES", () => {
    expect(readConfig({ NEW_APP_READONLY_MODULES: "warehouse,outlets:cash" }).readonlyModules).toEqual(["warehouse", "outlets:cash"]);
  });
});

describe("isFrozen", () => {
  it("closes a whole module, or only one area of it", () => {
    expect(isFrozen(["outlets"], "outlets")).toBe(true);
    expect(isFrozen(["outlets"], "outlets", "outlets:cash")).toBe(true);
    expect(isFrozen(["outlets:cash"], "outlets", "outlets:cash")).toBe(true);
    expect(isFrozen(["outlets:cash"], "outlets")).toBe(false);
  });
  it("closes cash and petty together, whichever of the two names is set", () => {
    for (const name of ["outlets:cash", "outlets:petty"]) {
      const tokens = parseFrozen(name);
      for (const area of ["outlets:cash", "outlets:petty"]) expect(isFrozen(tokens, "outlets", area)).toBe(true);
      for (const page of ["/outlets/cash", "/outlets/petty"]) expect(frozenLabel(frozenOnPath(tokens, page)!)).toBe("Shop cash book and petty cash");
    }
  });
  it("leaves every other module open", () => {
    expect(isFrozen(["warehouse"], "outlets")).toBe(false);
    expect(isFrozen([], "outlets", "outlets:cash")).toBe(false);
  });
});

describe("unknownFrozen", () => {
  it("names a token that is neither a module nor an area, so a typo is not mistaken for a closed module", () => {
    expect(unknownFrozen(["outlets", "outlets:cash", "warehose", "outlets:cashbook"])).toEqual(["warehose", "outlets:cashbook"]);
  });
  it("accepts every module id and every area", () => {
    expect(unknownFrozen([...MODULES.map((m) => m.id), ...Object.keys(FREEZE_AREAS)])).toEqual([]);
  });
  it("only names areas that sit under a real module", () => {
    for (const t of Object.keys(FREEZE_AREAS)) expect(MODULES.some((m) => m.id === t.split(":")[0])).toBe(true);
  });
});

describe("frozenOnPath", () => {
  it("finds the closed module or area a screen belongs to", () => {
    expect(frozenOnPath(["outlets"], "/outlets/cash")).toBe("outlets");
    expect(frozenOnPath(["outlets:cash"], "/outlets/cash")).toBe("outlets:cash");
    expect(frozenOnPath(["outlets:cash"], "/outlets/commission")).toBeNull();
    expect(frozenOnPath(["warehouse"], "/warehouse/transport")).toBe("warehouse");
  });
  it("does not match a path that only starts with the same letters", () => {
    expect(frozenOnPath(["outlets"], "/outlets-extra")).toBeNull();
    expect(frozenOnPath(["finance"], "/financial")).toBeNull();
  });
  it("shows nothing when nothing is closed", () => {
    expect(frozenOnPath([], "/outlets/cash")).toBeNull();
  });
  it("does not let the home screen's path cover every screen", () => {
    expect(frozenOnPath(["today"], "/outlets")).toBeNull();
    expect(frozenOnPath(["today"], "/")).toBe("today");
  });
});

describe("frozenLabel", () => {
  it("uses the screen's own name", () => {
    expect(frozenLabel("outlets:cash")).toBe("Shop cash book and petty cash");
    expect(frozenLabel("warehouse")).toBe("Warehouse");
  });
});
