import { requireModule } from "@/lib/access";

export default async function ConsultantLayout({ children }: { children: React.ReactNode }) {
  await requireModule("consultant");
  return children;
}
