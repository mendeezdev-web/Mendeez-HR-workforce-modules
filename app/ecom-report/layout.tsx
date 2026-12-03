import { requireModule } from "@/lib/access";

export default async function EcomReportLayout({ children }: { children: React.ReactNode }) {
  await requireModule("ecom");
  return children;
}
