import { requireModule } from "@/lib/access";

export default async function EcomLayout({ children }: { children: React.ReactNode }) {
  await requireModule("ecom");
  return children;
}
