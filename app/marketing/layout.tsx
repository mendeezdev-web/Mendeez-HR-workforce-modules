import { requireModule } from "@/lib/access";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  await requireModule("marketing");
  return children;
}
