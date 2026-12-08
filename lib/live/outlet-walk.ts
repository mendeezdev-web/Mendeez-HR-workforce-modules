import { defectDocsOfShop, pinsByStore, walksOfShop } from "@/lib/records/photo-walks";
import type { Visit } from "@/lib/records/photo-visit";
import { shopByCode } from "@/lib/shops";
import { addDays, pktToday } from "@/lib/services/dates";

const RED_AFTER = 3;

const STATION: Record<string, string> = {
  facade: "Facade and signboard",
  window: "Window display",
  floor: "Sales floor",
  counter: "Cash counter",
  fitting: "Trial room",
  washroom: "Washroom",
  stockroom: "Stock room",
  rack: "One rack, up close",
  till_time: "Till screen",
  cctv: "CCTV monitor",
  exit: "Fire exit or extinguisher",
  bags: "Bags and gift boxes",
  pricetag: "Price tag",
  vm_mannequins: "Mannequins and focal display",
  vm_tables: "Tables and front display",
  ac: "AC",
  counter_back: "Behind the counter",
  fbr: "FBR display",
  attendance: "Attendance machine",
  floor_lights: "Sales floor lights",
  staff_grooming: "Staff grooming",
  branding_inside: "Branding inside",
  signage_front: "Front signage",
  damage_box: "Damage box",
  claim_box: "Claim box",
  maintenance1: "Maintenance 1",
  maintenance2: "Maintenance 2",
  maintenance3: "Maintenance 3",
  maintenance4: "Maintenance 4",
  maintenance5: "Maintenance 5",
};

type Walk = {
  visit?: Visit | null;
  role?: string;
  store?: string;
  date?: string;
  status?: string;
  started_at?: string;
  finished_at?: string;
  plan?: string[];
  form?: { category?: string; note?: string };
  remarks?: Record<string, Record<string, unknown>>;
  scores?: { condition?: number | null; compliance?: number | null; flags?: string[]; issues?: { station?: string; severity?: string; text?: string }[]; critical?: number };
  stations?: Record<string, { status?: string; retakes?: number; attempts?: { photo_id?: string }[]; final?: { photo_id?: string } | null; forced?: boolean; skip_reason?: string; review?: { by?: string; ok?: boolean; note?: string } | null }>;
};

// The ASM visit for the day (head office only sees it). `stations` are the visit's pictures, with the ASM's review.
export type VisitView = {
  status: "none" | "open" | "done";
  stations: (WalkStation & { review: { ok: boolean; note: string } | null })[];
  form: Visit | null;
};

type Defect = {
  id?: string;
  store?: string;
  station?: string;
  severity?: string;
  category?: string;
  text?: string;
  status?: string;
  date?: string;
  opened_at?: string;
  seen_count?: number;
  closed_at?: string;
};

export type WalkDay = { date: string; status: "done" | "open" | "none"; condition: number | null; compliance: number | null; done: number; of: number; finished: string };
export type WalkStation = { key: string; label: string; status: string; retakes: number; forced: boolean; skip: string; photo: string };
export type WalkIssue = { station: string; severity: string; text: string };
export type WalkDefect = { id: string; station: string; severity: string; category: string; text: string; status: string; opened: string; age: number; seen: number; red: boolean };

type Pack = { walks: Walk[]; defects: Defect[]; pins: Record<string, { provisional?: boolean; set_at?: string; confirmed_at?: string }> };

function label(key: string) {
  return STATION[key] || key.replace(/_/g, " ");
}

// Only this shop's walks for the seven days on screen, read fresh on every load. Reading every shop's walks for 40 days
// (about 15 MB, each walk carries every picture's AI verdict) kept the page on "Loading…" on a phone, and the copy held
// for a minute hid a walk or a picture that was just saved when the page refreshed.
async function load(code: string, date: string): Promise<Pack> {
  const [walks, defects, pins] = await Promise.all([
    walksOfShop(code, addDays(date, -6), date),
    defectDocsOfShop(code),
    pinsByStore(),
  ]);
  return { walks: walks.filter((walk) => walk.store) as Walk[], defects: defects as Defect[], pins };
}

function dayOf(walks: Walk[], code: string, date: string): WalkDay {
  const walk = walks.find((row) => row.store === code && row.date === date && row.role !== "asm");
  const stations = Object.values(walk?.stations || {});
  const status = walk?.status === "done" ? "done" : walk ? "open" : "none";
  return {
    date,
    status,
    condition: walk?.scores?.condition ?? null,
    compliance: walk?.scores?.compliance ?? null,
    done: stations.filter((station) => station.status === "done" || station.status === "skipped").length,
    of: walk?.plan?.length || 0,
    finished: String(walk?.finished_at || ""),
  };
}

export async function getOutletWalk(code: string, rawDate?: string) {
  const shop = shopByCode(code);
  const today = pktToday();
  const picked = /^\d{4}-\d{2}-\d{2}$/.test(String(rawDate || "")) ? String(rawDate) : today;
  const date = picked > today ? today : picked;
  const base = {
    code,
    name: shop?.name || code,
    today,
    date,
    due: "",
    error: "",
    pin: "none" as "none" | "provisional" | "confirmed",
    day: null as null | {
      status: WalkDay["status"];
      condition: number | null;
      compliance: number | null;
      critical: number;
      flags: string[];
      finished: string;
      started: string;
      reported: string;
      note: string;
      remarks: { label: string; ok: boolean | null; detail: string }[];
      stations: WalkStation[];
      issues: WalkIssue[];
    },
    week: [] as WalkDay[],
    defects: [] as WalkDefect[],
    openDefects: 0,
    visit: { status: "none", stations: [], form: null } as VisitView,
  };
  const pack = await load(code, date);
  const pin = pack.pins[code];
  const walk = pack.walks.find((row) => row.store === code && row.date === date && row.role !== "asm") || null;
  const dueDate = new Date(date + "T00:00:00Z");
  const remarks = walk?.remarks || {};
  const answer = (key: string, ok: boolean | null, detail: string) => ({ label: key, ok, detail: detail.slice(0, 120) });
  const opening = remarks.opening || {};
  const pos = remarks.pos || {};
  const deposit = remarks.deposit || {};
  const staff = remarks.staff || {};
  const replenishment = remarks.replenishment || {};
  const nontrading = remarks.nontrading || {};
  const stations = (walk?.plan || []).map((key) => {
    const station = walk?.stations?.[key];
    const retakes = station?.retakes ?? Math.max(0, (station?.attempts?.length || 0) - 1);
    // The accepted picture, or the latest one while a retake is still open. Only database photos (PF-…) have a picture.
    const photo = String(station?.final?.photo_id || station?.attempts?.at(-1)?.photo_id || "");
    return { key, label: label(key), status: station?.status || "pending", retakes, forced: !!station?.forced, skip: String(station?.skip_reason || "").slice(0, 80), photo: photo.startsWith("PF-") ? photo : "" };
  });
  const issues = (walk?.scores?.issues || [])
    .map((issue) => ({ station: label(String(issue.station || "")), severity: String(issue.severity || ""), text: String(issue.text || "").slice(0, 160) }))
    .filter((issue) => issue.text);
  const cutoff = addDays(today, -30);
  const defects: WalkDefect[] = [];
  for (const row of pack.defects) {
    if (row.store !== code) continue;
    const status = String(row.status || "open");
    const closed = String(row.closed_at || "").slice(0, 10);
    if (status === "closed" && closed < cutoff) continue;
    const opened = String(row.date || row.opened_at || "").slice(0, 10);
    const seen = Number(row.seen_count) || 0;
    defects.push({
      id: String(row.id || ""),
      station: label(String(row.station || "")),
      severity: String(row.severity || ""),
      category: String(row.category || ""),
      text: String(row.text || "").slice(0, 180),
      status,
      opened,
      age: /^\d{4}-\d{2}-\d{2}$/.test(opened) ? Math.max(0, Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(opened + "T00:00:00Z")) / 86400000)) : 0,
      seen,
      red: seen >= RED_AFTER,
    });
  }
  defects.sort((a, b) => (a.status === "closed" ? 1 : 0) - (b.status === "closed" ? 1 : 0) || b.opened.localeCompare(a.opened));
  const week = Array.from({ length: 7 }, (_, index) => dayOf(pack.walks, code, addDays(date, index - 6)));
  const visitRow = pack.walks.find((row) => row.store === code && row.date === date && row.role === "asm") || null;
  const visit: VisitView = {
    status: !visitRow ? "none" : visitRow.status === "done" ? "done" : "open",
    stations: (visitRow?.plan || []).map((key) => {
      const st = visitRow?.stations?.[key];
      const photo = String(st?.final?.photo_id || st?.attempts?.at(-1)?.photo_id || "");
      const review = st?.review && typeof st.review.ok === "boolean" ? { ok: st.review.ok, note: String(st.review.note || "").slice(0, 200) } : null;
      return {
        key,
        label: label(key),
        status: st?.status || "pending",
        retakes: st?.retakes ?? Math.max(0, (st?.attempts?.length || 0) - 1),
        forced: !!st?.forced,
        skip: String(st?.skip_reason || "").slice(0, 80),
        photo: photo.startsWith("PF-") ? photo : "",
        review,
      };
    }),
    form: visitRow?.visit ?? null,
  };
  return {
    ...base,
    visit,
    due: dueDate.getUTCDay() === 5 ? "17:00" : "13:00",
    pin: !pin ? "none" : pin.provisional ? "provisional" : "confirmed",
    day: {
      status: walk?.status === "done" ? "done" : walk ? "open" : "none",
      condition: walk?.scores?.condition ?? null,
      compliance: walk?.scores?.compliance ?? null,
      critical: Number(walk?.scores?.critical) || 0,
      flags: (walk?.scores?.flags || []).map((flag) => String(flag).replace(/_/g, " ")),
      finished: String(walk?.finished_at || "").slice(11, 16),
      started: String(walk?.started_at || "").slice(11, 16),
      reported: walk?.form?.category && walk.form.category !== "nothing" ? String(walk.form.category).replace(/_/g, " ") : "",
      note: String(walk?.form?.note || "").slice(0, 160),
      remarks: walk?.remarks
        ? [
            answer("Opened on time", opening.on_time == null ? null : !!opening.on_time, String(opening.time || "")),
            answer("POS and internet", pos.ok == null ? null : !!pos.ok, String(pos.note || "")),
            answer("Deposit", deposit.status === "sealed" ? true : deposit.status === "not_sealed" ? false : null, deposit.status === "no_deposit" ? "No deposit today" : String(deposit.note || "")),
            answer("Staff present", null, `${staff.present ?? "—"}${staff.rostered != null ? " of " + staff.rostered : ""}`),
            answer("Floor replenished", replenishment.ok == null ? null : !!replenishment.ok, String(replenishment.note || "")),
            answer("Bags, boxes, tags", nontrading.ok == null ? null : !!nontrading.ok, String(nontrading.note || "")),
          ]
        : [],
      stations,
      issues,
    },
    week,
    defects,
    openDefects: defects.filter((row) => row.status !== "closed").length,
  };
}
