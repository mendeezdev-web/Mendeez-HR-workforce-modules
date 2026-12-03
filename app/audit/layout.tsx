import { requireModule } from "@/lib/access";

export default async function AuditLayout({ children }: { children: React.ReactNode }) {
  await requireModule("audit");
  return children;
}
