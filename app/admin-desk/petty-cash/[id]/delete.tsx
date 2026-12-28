"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { deletePettySheetAction } from "@/lib/actions/petty-sheets";
import { PETTY_SHEETS_PAGE } from "@/lib/constants";

export function DeleteSheet({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function remove() {
    setError("");
    start(async () => {
      try {
        const res = await deletePettySheetAction(id);
        if (res.error) setError(res.error);
        else router.push(`${PETTY_SHEETS_PAGE}?ok=deleted`);
      } catch {
        setError("No answer from the server. Check the list before trying again.");
      }
    });
  }

  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="destructive" />}>Delete sheet</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this whole sheet?</DialogTitle>
          <DialogDescription>All its entries leave the list and the totals, and Ata Sb will not see it for approval. A record of who deleted it is kept. To remove only some entries, use Edit instead.</DialogDescription>
        </DialogHeader>
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
        <Button variant="destructive" disabled={pending} onClick={remove}>{pending ? "Deleting…" : "Delete sheet"}</Button>
      </DialogContent>
    </Dialog>
  );
}
