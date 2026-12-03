import { requireModule } from "@/lib/access";

export default async function PlanningLayout({ children }: { children: React.ReactNode }) {
  await requireModule("planning");
  return children;
}
