import { requireModule } from "@/lib/access";

export default async function TasksLayout({ children }: { children: React.ReactNode }) {
  await requireModule("tasks");
  return children;
}
