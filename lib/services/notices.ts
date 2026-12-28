// The notice board: written on /notices, shown on the login page. Server-only.
import { randomUUID } from "node:crypto";
import { NOTICES_KEY, NOTICES_SHOWN, NOTICES_TABLE, NOTICES_TTL_S, NOTICES_WAIT_MS } from "@/lib/constants";
import { dbDelete, dbInsertIgnore, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { cached, invalidate } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import type { Notice, NoticeFields, PublicNotice } from "@/lib/types";

const ORDER = "order=pinned.desc,created_at.desc,id.asc";

export const isNoticeId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

/** Every notice, ended ones included, in the order the login page uses. Throws when it cannot be read. */
export async function listNotices(): Promise<Notice[]> {
  return dbSelect<Notice>(NOTICES_TABLE, `select=*&${ORDER}`);
}

/** The notices for the login page. Never throws and never waits long: null means they could not be read, and the page then has no board. */
export async function loginNotices(): Promise<PublicNotice[] | null> {
  // The failure is caught inside, so it is kept for the same minute and a broken table is not asked on every visit.
  return cached(NOTICES_KEY, NOTICES_TTL_S, async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        dbSelect<PublicNotice>(
          NOTICES_TABLE,
          `select=id,title,body,pinned,created_at&or=(ends_on.is.null,ends_on.gte.${pktToday()})&${ORDER}&limit=${NOTICES_SHOWN}`,
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("no answer in time")), NOTICES_WAIT_MS);
        }),
      ]);
    } catch (e) {
      console.warn("[notices] not shown on the login page:", e instanceof Error ? e.message : "unknown error");
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
}

export async function addNotice(fields: NoticeFields, by: string): Promise<void> {
  // The id is made here, so a request that is retried after a lost reply cannot post the notice twice.
  await dbInsertIgnore(NOTICES_TABLE, [{ id: randomUUID(), ...fields, created_by: by, updated_by: by }], "id");
  invalidate(NOTICES_KEY);
}

export async function editNotice(id: string, fields: NoticeFields, by: string): Promise<void> {
  const rows = await dbUpdate<Notice>(NOTICES_TABLE, `id=${eq(id)}`, { ...fields, updated_by: by, updated_at: new Date().toISOString() });
  if (!rows.length) throw new Error("That notice was not found. Reload the page.");
  invalidate(NOTICES_KEY);
}

export async function deleteNotice(id: string): Promise<void> {
  await dbDelete(NOTICES_TABLE, `id=${eq(id)}`);
  invalidate(NOTICES_KEY);
}
