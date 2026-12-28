import type { PettySheetStatus } from "@/lib/types";

export const STATUS: Record<PettySheetStatus, { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  waiting: { label: "Waiting for approval", variant: "outline" },
  approved: { label: "Approved", variant: "secondary" },
  rejected: { label: "Rejected", variant: "destructive" },
  returned: { label: "Sent back for correction", variant: "destructive" },
  deleted: { label: "Deleted", variant: "outline" },
  replaced: { label: "Replaced by a correction", variant: "outline" },
};

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 });
export const rs = (n: number) => `Rs ${pkr.format(n)}`;

export const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi" });
