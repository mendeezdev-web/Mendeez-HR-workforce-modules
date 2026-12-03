import { requireModule } from "@/lib/access";

export default async function ApprovalsLayout({ children }: { children: React.ReactNode }) {
  await requireModule("approvals");
  return children;
}
