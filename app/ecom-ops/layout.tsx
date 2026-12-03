import { requireModule } from "@/lib/access";

export default async function EcomOpsLayout({ children }: { children: React.ReactNode }) {
  await requireModule("ecom-ops");
  return children;
}
