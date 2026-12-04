"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WalkResult } from "@/lib/actions/photo-walk";

const CATEGORIES = [
  ["nothing", "Nothing to report"],
  ["maintenance", "Maintenance"],
  ["it_pos", "POS / internet"],
  ["stock", "Stock"],
  ["staff", "Staff"],
  ["other", "Other"],
];

type Yes = "" | "yes" | "no";

const selectClass = "rounded-md border bg-background px-2 py-1.5 text-sm";

function YesNo({ value, onChange, label }: { value: Yes; onChange: (v: Yes) => void; label: string }) {
  return (
    <select aria-label={label} className={selectClass} value={value} onChange={(e) => onChange(e.target.value as Yes)}>
      <option value="">—</option>
      <option value="yes">Yes</option>
      <option value="no">No</option>
    </select>
  );
}

// Finishes the day's walk. The server checks every station is done or skipped, and turns the answers into defects.
export function FinishForm({
  label,
  run,
}: {
  label: string;
  run: (category: string, note: string, remarks: unknown) => Promise<WalkResult>;
}) {
  const router = useRouter();
  const [category, setCategory] = useState("nothing");
  const [note, setNote] = useState("");
  const [onTime, setOnTime] = useState<Yes>("");
  const [time, setTime] = useState("");
  const [openingNote, setOpeningNote] = useState("");
  const [pos, setPos] = useState<Yes>("");
  const [posNote, setPosNote] = useState("");
  const [deposit, setDeposit] = useState("");
  const [depositNote, setDepositNote] = useState("");
  const [present, setPresent] = useState("");
  const [rostered, setRostered] = useState("");
  const [staffNote, setStaffNote] = useState("");
  const [replenish, setReplenish] = useState<Yes>("");
  const [replenishNote, setReplenishNote] = useState("");
  const [nontrading, setNontrading] = useState<Yes>("");
  const [nontradingNote, setNontradingNote] = useState("");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  function go() {
    const remarks = {
      opening: { on_time: onTime, time, note: openingNote },
      pos: { ok: pos, note: posNote },
      deposit: { status: deposit, note: depositNote },
      staff: { present, rostered, note: staffNote },
      replenishment: { ok: replenish, note: replenishNote },
      nontrading: { ok: nontrading, note: nontradingNote },
    };
    start(async () => {
      const result = await run(category, note, remarks);
      if (result.ok) {
        setMessage("Walk finished.");
        router.refresh();
      } else {
        setMessage(result.error);
      }
    });
  }

  return (
    <section className="mt-6 space-y-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <h3 className="text-sm font-medium">Finish the walk</h3>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <label className="flex items-center gap-2">
          Reporting
          <select aria-label={`Reporting for ${label}`} className={selectClass} value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        <Input aria-label="Note for head office" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>

      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-40">Opened on time</span>
          <YesNo label="Opened on time" value={onTime} onChange={setOnTime} />
          <Input aria-label="Opening time" placeholder="hh:mm" value={time} onChange={(e) => setTime(e.target.value)} className="w-24" />
          <Input aria-label="Opening note" placeholder="Note" value={openingNote} onChange={(e) => setOpeningNote(e.target.value)} className="w-48" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-40">POS and internet working</span>
          <YesNo label="POS working" value={pos} onChange={setPos} />
          <Input aria-label="POS note" placeholder="What is wrong" value={posNote} onChange={(e) => setPosNote(e.target.value)} className="w-48" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-40">Bank deposit</span>
          <select aria-label="Deposit" className={selectClass} value={deposit} onChange={(e) => setDeposit(e.target.value)}>
            <option value="">—</option>
            <option value="sealed">Sealed</option>
            <option value="not_sealed">Not sealed</option>
            <option value="no_deposit">No deposit today</option>
          </select>
          <Input aria-label="Deposit note" placeholder="Note" value={depositNote} onChange={(e) => setDepositNote(e.target.value)} className="w-48" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-40">Staff present / rostered</span>
          <Input aria-label="Staff present" inputMode="numeric" value={present} onChange={(e) => setPresent(e.target.value)} className="w-16" />
          <span>of</span>
          <Input aria-label="Staff rostered" inputMode="numeric" value={rostered} onChange={(e) => setRostered(e.target.value)} className="w-16" />
          <Input aria-label="Staff note" placeholder="Note" value={staffNote} onChange={(e) => setStaffNote(e.target.value)} className="w-40" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-40">Shelves replenished</span>
          <YesNo label="Shelves replenished" value={replenish} onChange={setReplenish} />
          <Input aria-label="Replenishment note" placeholder="Note" value={replenishNote} onChange={(e) => setReplenishNote(e.target.value)} className="w-48" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-40">Non-trading tasks done</span>
          <YesNo label="Non-trading tasks done" value={nontrading} onChange={setNontrading} />
          <Input aria-label="Non-trading note" placeholder="Note" value={nontradingNote} onChange={(e) => setNontradingNote(e.target.value)} className="w-48" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={go} disabled={pending}>{pending ? "Finishing…" : "Finish walk"}</Button>
        {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
      </div>
    </section>
  );
}
