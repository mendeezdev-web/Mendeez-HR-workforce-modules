// Who the signed-in person is, as the task rules (lib/tasks-rules.ts) ask it.
import type { Task } from "@/lib/types";
import { canOpen, shopLock } from "@/lib/access";
import { canEditTask, canSeeTask, type TaskViewer } from "@/lib/tasks-rules";

const viewer = (email: string): TaskViewer => ({ email, shop: shopLock(email), admin: canOpen(email, "access") });

export const seesTask = (email: string, t: Task) => canSeeTask(t, viewer(email), shopLock);
export const editsTask = (email: string, t: Task) => seesTask(email, t) && canEditTask(t, viewer(email));
