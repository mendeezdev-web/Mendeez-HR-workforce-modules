import { requireModule } from "@/lib/access";

export default async function ProductionLayout({ children }: { children: React.ReactNode }) {
  await requireModule("production");
  return children;
}
