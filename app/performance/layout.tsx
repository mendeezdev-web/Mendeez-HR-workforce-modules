import { requireModule } from "@/lib/access";

export default async function PerformanceLayout({ children }: { children: React.ReactNode }) {
  await requireModule("performance");
  return children;
}
