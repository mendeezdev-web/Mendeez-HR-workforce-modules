import { requireModule } from "@/lib/access";

export default async function ChequesLayout({ children }: { children: React.ReactNode }) {
  await requireModule("cheques");
  return children;
}
