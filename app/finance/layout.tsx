import { requireModule } from "@/lib/access";

export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  await requireModule("finance");
  return children;
}
