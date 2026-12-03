import { requireModule } from "@/lib/access";

export default async function CeoLayout({ children }: { children: React.ReactNode }) {
  await requireModule("ceo");
  return children;
}
