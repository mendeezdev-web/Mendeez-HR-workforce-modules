import { requireModule } from "@/lib/access";

export default async function AishaLayout({ children }: { children: React.ReactNode }) {
  await requireModule("aisha");
  return children;
}
