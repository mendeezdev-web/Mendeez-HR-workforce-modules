"use client";

import { useState, useTransition } from "react";
import type { HrBankMasked, HrBankReveal } from "@/lib/live/hr-bank";

// One payroll row's bank cell: the bank name and the last four digits. "Show" asks the server for the whole number,
// which logs who asked before it answers.
export function BankReveal({ id, bank, run }: { id: string; bank: HrBankMasked; run: (id: string) => Promise<HrBankReveal> }) {
  const [shown, setShown] = useState<{ account: string; title: string } | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function reveal() {
    start(async () => {
      const result = await run(id);
      if (result.ok) {
        setShown({ account: result.account, title: result.title });
        setError("");
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="text-sm">
      <div className="whitespace-nowrap">
        {bank.bank_name || "Bank"} {shown ? null : bank.last4 ? `····${bank.last4}` : ""}
        {bank.has_account && !shown ? (
          <button type="button" onClick={reveal} disabled={pending} className="ml-2 text-xs underline disabled:opacity-50">
            {pending ? "…" : "Show"}
          </button>
        ) : null}
        {shown ? (
          <button type="button" onClick={() => setShown(null)} className="ml-2 text-xs underline">
            Hide
          </button>
        ) : null}
      </div>
      {shown ? (
        <div className="mt-1 text-xs">
          <div className="tabular-nums">{shown.account}</div>
          {shown.title ? <div className="text-muted-foreground">{shown.title}</div> : null}
        </div>
      ) : null}
      {error ? <div className="mt-1 text-xs text-red-700">{error}</div> : null}
    </div>
  );
}
