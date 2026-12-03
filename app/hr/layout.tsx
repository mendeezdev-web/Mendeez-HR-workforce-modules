import { requireModule } from "@/lib/access";

export default async function HrLayout({ children }: { children: React.ReactNode }) {
  await requireModule("hr");
  return children;
}
