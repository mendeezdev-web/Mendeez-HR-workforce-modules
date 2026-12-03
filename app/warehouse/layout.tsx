import { requireModule } from "@/lib/access";

export default async function WarehouseLayout({ children }: { children: React.ReactNode }) {
  await requireModule("warehouse");
  return children;
}
