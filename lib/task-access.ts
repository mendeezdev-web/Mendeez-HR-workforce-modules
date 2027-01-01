// Who the signed-in person is, as the task rules (lib/tasks-rules.ts) ask it.
import type { Task } from "@/lib/types";
import { canOpen, person, shopLock } from "@/lib/access";
import { canEditTask, canSeeTask, type TaskViewer } from "@/lib/tasks-rules";

// A staff login has the Tasks screen for its own tasks only: the ones it gave or was given.
const viewer = (email: string): TaskViewer => ({ email, shop: shopLock(email), admin: canOpen(email, "access"), ownOnly: person(email)?.role === "staff" });

export const seesTask = (email: string, t: Task) => canSeeTask(t, viewer(email), shopLock);
export const editsTask = (email: string, t: Task) => seesTask(email, t) && canEditTask(t, viewer(email));
