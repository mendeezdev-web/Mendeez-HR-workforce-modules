import { requireModule } from "@/lib/access";

export default async function CustomersLayout({ children }: { children: React.ReactNode }) {
  await requireModule("customers");
  return children;
}
