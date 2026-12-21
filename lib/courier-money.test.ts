import { describe, expect, it } from "vitest";
import { courierMoney, courierName, markKey, type StatementMoneyLine } from "@/lib/courier-money";
import type { CourierCat, Shipment } from "@/lib/types";

const ship = (o: Partial<Shipment> & { dc: string }): Shipment => ({ date: "2026-10-01", order: "", cn: "", courier: "BlueEx", cancelled: false, ret_dc: "", ret_date: "", net: 1000, ...o });
const line = (o: Partial<StatementMoneyLine>): StatementMoneyLine => ({ courier: "BlueEx", cn: "", order: "", cod: 1000, charges: 100, paid: 900, date: "2026-10-10", ref: "510280", upload: 1, file: "f", ...o });
const base = { fileCat: new Map<string, CourierCat>(), marks: {}, settings: {}, today: "2026-12-10" };

describe("courier money", () => {
  it("names couriers as the old dashboard did", () => {
    expect(courierName("Blue Ex")).toBe("BlueEx");
    expect(courierName("M & P Courier")).toBe("M&P");
    expect(courierName("Dex courier")).toBe("Dex");
    expect(courierName("DEX COURIER BANK")).toBe("Dex");
    expect(courierName("")).toBe("No courier");
    expect(courierName("self pickup")).toBe("Other");
  });
  it("a delivered parcel on a statement is paid; one with no statement past 14 days is owed", () => {
    const r = courierMoney({
      ...base,
      shipments: [ship({ dc: "ONV-1", cn: "AB1" }), ship({ dc: "ONV-2", cn: "AB2" }), ship({ dc: "ONV-3", cn: "AB3", date: "2026-12-05" })],
      fileCat: new Map<string, CourierCat>([["AB1", "delivered"], ["AB2", "delivered"], ["AB3", "delivered"]]),
      lines: [line({ cn: "AB1" })],
      settings: { BlueEx: { charge_per_parcel: 100 } },
    });
    const b = r.couriers[0];
    expect(b).toMatchObject({ courier: "BlueEx", dispatched: 3, delivered: 3, stmt_parcels: 1, stmt_paid: 900, unpaid_parcels: 1, unpaid_cod: 1000, owed_est: 900 });
    expect(r.unpaid.map((u) => u.cn)).toEqual(["AB2"]);   // AB3 is under 14 days: not due yet
  });
  it("a mark other than claimed takes the parcel out of what is owed", () => {
    const g = ship({ dc: "ONV-2", cn: "AB2" });
    const r = courierMoney({ ...base, shipments: [g], fileCat: new Map<string, CourierCat>([["AB2", "delivered"]]), lines: [], marks: { [markKey("BlueEx", g)]: { state: "written_off", note: "lost", by: "a", by_name: "A", at: "t" } } });
    expect(r.couriers[0]).toMatchObject({ unpaid_parcels: 0, marked_cod: 1000, owed_est: 0 });
    expect(r.couriers[0].marked).toEqual({ written_off: 1 });
    expect(r.unpaid[0].mark).toBe("written_off");
  });
  it("finds paid twice, a different amount, paid for a returned parcel and a line GTech does not have", () => {
    const r = courierMoney({
      ...base,
      shipments: [ship({ dc: "ONV-1", cn: "AB1" }), ship({ dc: "ONV-2", cn: "AB2", ret_dc: "ONVR-2" }), ship({ dc: "ONV-4", cn: "AB4", ret_dc: "ONVR-4" })],
      fileCat: new Map<string, CourierCat>([["AB1", "delivered"], ["AB2", "returned"], ["AB4", "delivered"]]),
      lines: [line({ cn: "AB1", ref: "S1", upload: 1, cod: 1200 }), line({ cn: "AB1", ref: "S2", upload: 2, cod: 1200 }), line({ cn: "AB2", ref: "S1" }), line({ cn: "ZZ9", ref: "S1" })],
    });
    expect(r.paid_twice).toHaveLength(1);
    expect(r.amount_mismatch).toHaveLength(1);
    expect(r.paid_for_returned.map((x) => x.cn)).toEqual(["AB2"]);
    expect(r.returned_after_delivery.map((x) => x.cn)).toEqual(["AB4"]);
    expect(r.not_in_gtech.map((x) => x.cn)).toEqual(["ZZ9"]);
  });
  it("leaves out PostEx, staff sales and cancelled challans, and counts a split order's cash once", () => {
    const r = courierMoney({
      ...base,
      shipments: [ship({ dc: "1", courier: "PostEx" }), ship({ dc: "2", courier: "staff" }), ship({ dc: "3", cancelled: true }),
        ship({ dc: "4", cn: "X1", order: "MND-100001", net: 500 }), ship({ dc: "5", cn: "X2", order: "MND-100001", net: 500 })],
      fileCat: new Map<string, CourierCat>([["X1", "delivered"], ["X2", "delivered"]]),
      lines: [],
    });
    expect(r.couriers).toHaveLength(1);
    expect(r.couriers[0]).toMatchObject({ dispatched: 2, delivered: 2, cod_delivered: 500 });
  });
});

describe("courier money with Shopify", () => {
  const shop = (o: Record<string, [number, number, number, number, number, number]>) => o;
  it("a prepaid order is never owed, and a COD order's Shopify total is its value", () => {
    const r = courierMoney({
      ...base,
      shipments: [ship({ dc: "1", cn: "P1", order: "MND-100001", net: 900 }), ship({ dc: "2", cn: "C1", order: "MND-100002", net: 900 })],
      fileCat: new Map<string, CourierCat>([["P1", "delivered"], ["C1", "delivered"]]),
      lines: [],
      shopify: shop({ "MND-100001": [0, 1200, 1, 0, 1, 0], "MND-100002": [1, 1200, 0, 0, 1, 0] }),
    });
    expect(r.couriers[0]).toMatchObject({ delivered: 2, cod_delivered: 1200, unpaid_parcels: 1, unpaid_cod: 1200 });
    expect(r.shopify_known).toBe(true);
  });
  it("Shopify delivered or COD-paid counts as delivered; a failed delivery does not make it owed", () => {
    const r = courierMoney({
      ...base,
      shipments: [ship({ dc: "1", cn: "A1", order: "MND-100003" }), ship({ dc: "2", cn: "A2", order: "MND-100004" }), ship({ dc: "3", cn: "A3", order: "MND-100005", ret_dc: "R3" })],
      fileCat: new Map<string, CourierCat>(),
      lines: [],
      shopify: shop({ "MND-100003": [1, 1000, 1, 0, 0, 0], "MND-100004": [1, 1000, 0, 0, 1, 0], "MND-100005": [1, 1000, 0, 0, 0, 1] }),
    });
    expect(r.couriers[0]).toMatchObject({ delivered: 2, returned: 1, unpaid_parcels: 2 });
  });
  it("says so when Shopify could not be read", () => {
    expect(courierMoney({ ...base, shipments: [], lines: [] }).shopify_known).toBe(false);
  });
});
