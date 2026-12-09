import { ROLES } from "@/lib/constants";
import type { LoginRow } from "@/lib/types";
import { Shell } from "@/components/shell";
import { directory, requireModule } from "@/lib/access";
import { loginsSince } from "@/lib/services/login-log";

export const dynamic = "force-dynamic";

/** A session with no sign-out is still open. Seen within this long counts as signed in right now. */
const ONLINE_MS = 15 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TZ = "Asia/Karachi";

const stamp = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

function when(iso: string | null | undefined) {
  return iso ? stamp.format(new Date(iso)) : "";
}

function span(ms: number) {
  const mins = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

/** When a sign-in ended: the sign-out, or the last page load if the person never signed out. */
function endOf(row: LoginRow, now: number) {
  if (row.signed_out_at) return new Date(row.signed_out_at).getTime();
  return Math.min(new Date(row.last_seen_at).getTime(), now);
}

type Status = { label: string; tone: "on" | "idle" | "off" | "none" };

function statusOf(latest: LoginRow | undefined, now: number): Status {
  if (!latest) return { label: "No sign-in in the last 7 days", tone: "none" };
  const seen = now - new Date(latest.last_seen_at).getTime();
  if (!latest.signed_out_at && seen < ONLINE_MS) return { label: "Signed in now", tone: "on" };
  if (!latest.signed_out_at) return { label: "Not signed out (idle)", tone: "idle" };
  return { label: "Signed out", tone: "off" };
}

const TONE: Record<Status["tone"], string> = {
  on: "text-emerald-700 dark:text-emerald-400",
  idle: "text-amber-700 dark:text-amber-400",
  off: "text-muted-foreground",
  none: "text-muted-foreground",
};

/** The time this request is served. Read once per request: the page is rendered per request on the server. */
function requestTime() {
  return Date.now();
}

export default async function UsersPage() {
  const email = await requireModule("users");
  const now = requestTime();
  const logins = await loginsSince(new Date(now - WEEK_MS));

  // Newest first, so the first row per person is their latest sign-in.
  const latestBy = new Map<string, LoginRow>();
  const weekMs = new Map<string, number>();
  for (const row of logins) {
    const key = row.email.toLowerCase();
    if (!latestBy.has(key)) latestBy.set(key, row);
    const start = new Date(row.signed_in_at).getTime();
    weekMs.set(key, (weekMs.get(key) || 0) + Math.max(0, endOf(row, now) - start));
  }

  const people = directory();

  return (
    <Shell title="Users" email={email}>
      <p className="text-sm text-muted-foreground">
        Who is signed in, when they last signed in, how long each session lasted, and the address they signed in from.
        Times are Pakistan time. A session counts as signed in while its page loads keep coming (within 15 minutes).
        Sign-ins before this log existed do not appear.
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        Addresses are personal data. Share this screen only with people who need it.
      </p>

      {logins.length === 0 ? (
        <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">
          No sign-ins are recorded in the last 7 days. Either nobody has signed in since the log was turned on, or the
          login log table has not been created in the database yet.
        </p>
      ) : null}

      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-foreground/10">
              <th className="px-3 py-2 font-medium">Person</th>
              <th className="px-3 py-2 font-medium">Role</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Signed in</th>
              <th className="px-3 py-2 font-medium">Last seen</th>
              <th className="px-3 py-2 font-medium">Last session</th>
              <th className="px-3 py-2 font-medium">Last 7 days</th>
              <th className="px-3 py-2 font-medium">From (IP)</th>
              <th className="px-3 py-2 font-medium">Method</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const latest = latestBy.get(p.email);
              const status = statusOf(latest, now);
              const lastSession = latest ? span(endOf(latest, now) - new Date(latest.signed_in_at).getTime()) : "";
              const total = weekMs.get(p.email);
              return (
                <tr key={p.email} className="border-b border-foreground/5 last:border-0 align-top">
                  <td className="px-3 py-2">
                    <p className="font-medium">{p.email}</p>
                    {p.name ? <p className="text-xs text-muted-foreground">{p.name}</p> : null}
                    {p.active ? null : <p className="text-xs text-muted-foreground">Access off</p>}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {p.role === "owner" ? "Owner" : ROLES[p.role as keyof typeof ROLES]?.label || p.role}
                  </td>
                  <td className={`px-3 py-2 font-medium ${TONE[status.tone]}`}>{status.label}</td>
                  <td className="px-3 py-2">{when(latest?.signed_in_at)}</td>
                  <td className="px-3 py-2">{when(latest?.last_seen_at)}</td>
                  <td className="px-3 py-2">{lastSession}</td>
                  <td className="px-3 py-2">{total ? span(total) : ""}</td>
                  <td className="px-3 py-2 font-mono text-xs">{latest?.ip || ""}</td>
                  <td className="px-3 py-2 text-muted-foreground">{latest?.method === "password" ? "Password" : latest ? "Email code" : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
