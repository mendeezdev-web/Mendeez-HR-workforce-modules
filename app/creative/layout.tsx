import { requireModule } from "@/lib/access";

export default async function CreativeLayout({ children }: { children: React.ReactNode }) {
  await requireModule("creative");
  return children;
}
