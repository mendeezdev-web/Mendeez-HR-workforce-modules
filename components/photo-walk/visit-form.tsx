"use client";

import { Info } from "@/components/info";
import type { ComplaintCount, ShelfTarget, Visit, WalkResult, YesNo } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

function YesNoSelect({ label, value, onChange }: { label: string; value: YesNo; onChange: (v: YesNo) => void }) {
  return (
    <NativeSelect aria-label={label} value={value} onChange={(e) => onChange(e.target.value as YesNo)}>
      <NativeSelectOption value="">—</NativeSelectOption>
      <NativeSelectOption value="yes">Yes</NativeSelectOption>
      <NativeSelectOption value="no">No</NativeSelectOption>
    </NativeSelect>
  );
}

// The ASM visit form. The drawer and petty counts are typed by the ASM; the books are the shop's figures, shown beside them.
// The complaints count is read from the register by the server when the form is saved, not taken from this form.
export function VisitForm({
  initial,
  shelf,
  complaints,
  picturesLeft = 0,
  run,
}: {
  initial: Visit | null;
  shelf: ShelfTarget[];
  complaints: ComplaintCount;
  /** visit pictures not yet taken or skipped: the visit cannot finish until this is 0 */
  picturesLeft?: number;
  run: (raw: unknown) => Promise<WalkResult>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");

  const [drawer, setDrawer] = useState(initial?.cash ? String(initial.cash.drawer_counted) : "");
  const [drawerBook, setDrawerBook] = useState(initial?.cash?.drawer_book != null ? String(initial.cash.drawer_book) : "");
  const [petty, setPetty] = useState(initial?.cash?.petty_counted != null ? String(initial.cash.petty_counted) : "");
  const [pettyBook, setPettyBook] = useState(initial?.cash?.petty_book != null ? String(initial.cash.petty_book) : "");
  const [cashNote, setCashNote] = useState(initial?.cash?.note || "");

  const [staff, setStaff] = useState((initial?.obs?.staff_present || []).join(", "));
  const [staffExpected, setStaffExpected] = useState(initial?.obs?.staff_expected != null ? String(initial.obs.staff_expected) : "");
  const [footfall, setFootfall] = useState(initial?.obs?.footfall || "");
  const [blocker, setBlocker] = useState(initial?.obs?.blocker || "");
  const [customer, setCustomer] = useState(initial?.obs?.customer || "");
  const [targetsKnown, setTargetsKnown] = useState<YesNo>(initial?.obs?.targets_known == null ? "" : initial.obs.targets_known ? "yes" : "no");

  const [found, setFound] = useState<Record<number, YesNo>>(
    Object.fromEntries((initial?.shelf || shelf).map((t, i) => [i, t.found == null ? "" : t.found ? "yes" : "no"])),
  );
  const [rewards, setRewards] = useState(initial ? String(initial.rewards_reviewed) : "0");

  const [attendanceWorking, setAttendanceWorking] = useState<YesNo>(initial?.checks ? (initial.checks.attendance_working ? "yes" : "no") : "");
  const [attendanceRecords, setAttendanceRecords] = useState<YesNo>(initial?.checks ? (initial.checks.attendance_records ? "yes" : "no") : "");
  const [attendanceNote, setAttendanceNote] = useState(initial?.checks?.attendance_note || "");
  const [repairsNote, setRepairsNote] = useState(initial?.checks?.repairs_note || "");
  const [groomingNote, setGroomingNote] = useState(initial?.checks?.grooming_note || "");

  const [reviewed, setReviewed] = useState(!!initial?.complaints?.reviewed);
  const [complaintsNote, setComplaintsNote] = useState(initial?.complaints?.note || "");

  const shelfLines = initial?.shelf || shelf;

  function save() {
    const raw = {
      cash: { drawer_counted: drawer, drawer_book: drawerBook, petty_counted: petty, petty_book: pettyBook, note: cashNote },
      obs: {
        staff_present: staff.split(",").map((s) => s.trim()).filter(Boolean),
        staff_expected: staffExpected,
        footfall,
        blocker,
        customer,
        targets_known: targetsKnown === "" ? null : targetsKnown === "yes",
      },
      shelf_found: shelfLines.map((_, i) => ({ i, found: found[i] === "yes" ? true : found[i] === "no" ? false : null })),
      rewards_reviewed: rewards,
      checks: {
        attendance_working: attendanceWorking === "" ? null : attendanceWorking === "yes",
        attendance_records: attendanceRecords === "" ? null : attendanceRecords === "yes",
        attendance_note: attendanceNote,
        repairs_note: repairsNote,
        grooming_note: groomingNote,
      },
      complaints_reviewed: reviewed,
      complaints_note: complaintsNote,
    };
    start(async () => {
      const result = await run(raw);
      if (result.ok) {
        setMessage(
          picturesLeft
            ? `Form saved. The visit is still pending: take or skip the ${picturesLeft} picture${picturesLeft === 1 ? "" : "s"} left above, then press Finish visit.`
            : "Form saved. The visit is still pending until you press Finish visit below.",
        );
        router.refresh();
      } else {
        setMessage(result.error);
      }
    });
  }

  return (
    <Card>
      <CardContent className="space-y-5">
        <section className="space-y-2">
          <h3 className="font-medium">Cash{" "}<Info>Count the drawer and the petty cash, and type the book figure beside each count.</Info></h3>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Drawer counted" inputMode="numeric" placeholder="Drawer counted (Rs)" value={drawer} onChange={(e) => setDrawer(e.target.value)} className="w-44" />
            <Input aria-label="Drawer book" inputMode="numeric" placeholder="Drawer book (Rs)" value={drawerBook} onChange={(e) => setDrawerBook(e.target.value)} className="w-40" />
            <Input aria-label="Petty counted" inputMode="numeric" placeholder="Petty counted (Rs)" value={petty} onChange={(e) => setPetty(e.target.value)} className="w-40" />
            <Input aria-label="Petty book" inputMode="numeric" placeholder="Petty book (Rs)" value={pettyBook} onChange={(e) => setPettyBook(e.target.value)} className="w-40" />
            <Input aria-label="Cash note" placeholder="Note" value={cashNote} onChange={(e) => setCashNote(e.target.value)} className="w-56" />
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">What you saw</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Staff present" placeholder="Staff present (names, comma separated)" value={staff} onChange={(e) => setStaff(e.target.value)} className="w-72" />
            <Input aria-label="Staff expected" inputMode="numeric" placeholder="Expected" value={staffExpected} onChange={(e) => setStaffExpected(e.target.value)} className="w-28" />
            <NativeSelect aria-label="Footfall" value={footfall} onChange={(e) => setFootfall(e.target.value as "" | "quiet" | "normal" | "busy")}>
              <NativeSelectOption value="">Footfall</NativeSelectOption>
              <NativeSelectOption value="quiet">Quiet</NativeSelectOption>
              <NativeSelectOption value="normal">Normal</NativeSelectOption>
              <NativeSelectOption value="busy">Busy</NativeSelectOption>
            </NativeSelect>
            <span className="flex items-center gap-2">Targets known to staff <YesNoSelect label="Targets known" value={targetsKnown} onChange={setTargetsKnown} /></span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Blocker" placeholder="What is stopping the shop" value={blocker} onChange={(e) => setBlocker(e.target.value)} className="w-72" />
            <Input aria-label="Customer" placeholder="What customers said" value={customer} onChange={(e) => setCustomer(e.target.value)} className="w-72" />
          </div>
        </section>

        {shelfLines.length ? (
          <section className="space-y-2">
            <h3 className="font-medium">Shelf check{" "}<Info>These show no stock on the system but sold in the last 30 days. Is each one really empty?</Info></h3>
            <ul className="space-y-1">
              {shelfLines.map((t, i) => (
                <li key={`${t.barcode}-${i}`} className="flex flex-wrap items-center gap-2">
                  <span className="w-80">{t.design} {t.name} <span className="text-muted-foreground">· sold {t.sold_30d} in 30 days</span></span>
                  <span className="flex items-center gap-2">Found on the shelf <YesNoSelect label={`Found on shelf ${t.name || t.design}`} value={found[i] ?? ""} onChange={(v) => setFound({ ...found, [i]: v })} /></span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="space-y-2">
          <h3 className="font-medium">Rewards and attendance</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Rewards reviewed" inputMode="numeric" placeholder="Rewards reviewed" value={rewards} onChange={(e) => setRewards(e.target.value)} className="w-40" />
            <span className="flex items-center gap-2">Attendance machine working <YesNoSelect label="Attendance machine working" value={attendanceWorking} onChange={setAttendanceWorking} /></span>
            <span className="flex items-center gap-2">Attendance record kept <YesNoSelect label="Attendance record kept" value={attendanceRecords} onChange={setAttendanceRecords} /></span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Attendance note" placeholder="Attendance note" value={attendanceNote} onChange={(e) => setAttendanceNote(e.target.value)} className="w-64" />
            <Input aria-label="Repairs" placeholder="Repairs needed" value={repairsNote} onChange={(e) => setRepairsNote(e.target.value)} className="w-64" />
            <Input aria-label="Grooming" placeholder="Staff grooming" value={groomingNote} onChange={(e) => setGroomingNote(e.target.value)} className="w-56" />
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Complaints register</h3>
          <p className="text-muted-foreground">
            {complaints.open} open at this shop{complaints.awaiting_verdict ? `, ${complaints.awaiting_verdict} waiting for a verdict` : ""}. Read them in the register, then tick below.
          </p>
          <Label className="leading-normal font-normal">
            <Checkbox checked={reviewed} onCheckedChange={(v) => setReviewed(v)} />
            I have read the open complaints
          </Label>
          <Input aria-label="Complaints note" placeholder="What you did about them" value={complaintsNote} onChange={(e) => setComplaintsNote(e.target.value)} className="w-96 max-w-full" />
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
            {pending ? "Saving…" : "Save visit form"}
          </Button>
          {message ? <span className="text-muted-foreground">{message}</span> : null}
        </div>
      </CardContent>
    </Card>
  );
}
