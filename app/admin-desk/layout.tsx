import { requireModule } from "@/lib/access";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireModule("admin-desk");
  return children;
}
