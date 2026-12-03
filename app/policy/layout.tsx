import { requireModule } from "@/lib/access";

export default async function PolicyLayout({ children }: { children: React.ReactNode }) {
  await requireModule("policy");
  return children;
}
