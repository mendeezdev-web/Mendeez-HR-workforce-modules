import { requireModule } from "@/lib/access";

export default async function RetailLayout({ children }: { children: React.ReactNode }) {
  await requireModule("retail");
  return children;
}
