import { NoticeActions, NoticeForm } from "@/components/notice-forms";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { person, requireModule } from "@/lib/access";
import { NOTICES_SHOWN } from "@/lib/constants";
import { hasEnded } from "@/lib/notice";
import { pktToday } from "@/lib/services/dates";
import { userMessage } from "@/lib/services/errors";
import { listNotices } from "@/lib/services/notices";
import type { Notice } from "@/lib/types";

export const dynamic = "force-dynamic";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

// Notice board: the owner (CEO), HR, the CEO room and tech masters write the notices shown on the login page.
export default async function NoticesPage() {
  const email = await requireModule("notices");
  const today = pktToday();
  let notices: Notice[] | null = null;
  try {
    notices = await listNotices();
  } catch (e) {
    userMessage(e, "", 300, "notices");
  }
  const active = (notices ?? []).filter((n) => !hasEnded(n, today));
  const shown = new Set(active.slice(0, NOTICES_SHOWN).map((n) => n.id));

  return (
    <Shell title="Notice board" email={email} info={<>Notices shown on the login page. It shows {NOTICES_SHOWN} at a time: pinned ones first, then the newest.</>}>
      <Card className="mt-4 max-w-2xl">
        <CardHeader><CardTitle>Add a notice</CardTitle></CardHeader>
        <CardContent><NoticeForm today={today} /></CardContent>
      </Card>
      {!notices ? (
        <Alert variant="error" className="mt-4 max-w-2xl"><AlertDescription className="text-inherit">The notices could not be read, so none are listed. Reload in a minute.</AlertDescription></Alert>
      ) : !notices.length ? (
        <p className="mt-4 text-sm text-muted-foreground">No notices yet. The login page says &ldquo;No notices right now&rdquo; until you add one.</p>
      ) : (
        <div className="mt-4 grid max-w-2xl gap-3">
          {notices.map((n) => (
            <Card key={n.id} size="sm">
              <CardHeader>
                <CardTitle className="wrap-anywhere">{n.title}</CardTitle>
                <div className="flex flex-wrap gap-1.5">
                  {shown.has(n.id) ? <Badge>On the login page</Badge> : <Badge variant="outline">{hasEnded(n, today) ? "Ended" : `Not shown: ${NOTICES_SHOWN} others come first`}</Badge>}
                  {n.pinned ? <Badge variant="secondary">Pinned</Badge> : null}
                </div>
              </CardHeader>
              <CardContent className="grid gap-3">
                <p className="wrap-anywhere whitespace-pre-line">{n.body}</p>
                <p className="text-xs text-muted-foreground">
                  Posted {day(n.created_at)} by {person(n.created_by)?.name || n.created_by}. {n.ends_on ? `Last day: ${day(n.ends_on)}.` : "No end date."}
                </p>
                <NoticeActions notice={n} today={today} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </Shell>
  );
}
