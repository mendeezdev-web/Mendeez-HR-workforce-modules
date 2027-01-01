import Link from "next/link";
import { ALERT_KINDS, ALERT_KIND_LABEL } from "@/lib/constants";
import { Disclosure } from "@/components/disclosure";
import { LinkTabs } from "@/components/link-tabs";
import { pageHref, readPage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DeviceAlerts } from "@/components/workforce/device-alerts";
import { PeoplePicker } from "@/components/workforce/people-picker";
import { Empty, Notice, Pill, whenText } from "@/components/workforce/ui";
import { announceAction, readAllAlertsAction } from "@/lib/actions/workforce";
import { getRoster } from "@/lib/live/workforce";
import { alertsPage } from "@/lib/services/alerts";
import { requireUser } from "@/lib/session";
import { writesWorkforce } from "@/lib/workforce/access";
import { cn } from "cn";

export const dynamic = "force-dynamic";

type Search = { e?: string; ok?: string; kind?: string; show?: string; page?: string };
const SIZE = 30;
const KIND_TONE: Record<(typeof ALERT_KINDS)[number], "info" | "good" | "warn" | "muted" | "plain"> = { task: "info", meeting: "info", payroll: "good", shift: "warn", announcement: "plain", activity: "muted", system: "muted" };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireUser();
  const q = await searchParams;
  const kind = (ALERT_KINDS as readonly string[]).includes(q.kind || "") ? (q.kind as (typeof ALERT_KINDS)[number]) : undefined;
  const unreadOnly = q.show === "unread";
  const pageNo = readPage(q.page);
  const mayAnnounce = writesWorkforce(email);
  const [view, roster] = await Promise.all([alertsPage(email, { kind, unread: unreadOnly, offset: (pageNo - 1) * SIZE, size: SIZE }), mayAnnounce ? getRoster() : Promise.resolve(null)]);
  const rows = view.rows.slice(0, SIZE);
  const more = view.rows.length > SIZE;
  const keep = { kind: q.kind, show: q.show };
  const departments = roster ? [...new Set(roster.people.filter((p) => p.email).map((p) => p.department).filter(Boolean))].sort() : [];
  const withLogin = roster ? roster.people.filter((p) => p.email) : [];

  return (
    <Shell title="Alerts & Notifications" email={email} info={<>Everything the app has told you: tasks given to you, deadlines, meetings, shift reminders, your pay status and announcements. The bell at the top right shows the newest; this page keeps them all.</>}>
      <Notice e={q.e} ok={q.ok} />
      <DeviceAlerts email={email} />

      {mayAnnounce && roster ? (
        <Card className="mt-4 py-0">
          <CardContent className="px-0">
            <Disclosure summary="Send an announcement" triggerClassName="p-4" contentClassName="pb-0">
              <form action={announceAction} className="grid gap-3 p-4 pt-0 sm:grid-cols-2">
                <Label className="grid gap-1 leading-normal font-normal sm:col-span-2">
                  <span className="text-muted-foreground">Title</span>
                  <Input name="title" required maxLength={160} placeholder="Office closed on Friday" />
                </Label>
                <Label className="grid gap-1 leading-normal font-normal sm:col-span-2">
                  <span className="text-muted-foreground">Message (optional)</span>
                  <Textarea name="body" rows={3} maxLength={3000} className="field-sizing-fixed" />
                </Label>
                <Label className="grid content-start gap-1 leading-normal font-normal">
                  <span className="text-muted-foreground">Send to</span>
                  <NativeSelect name="scope" defaultValue="all" className="w-full">
                    <NativeSelectOption value="all">Everyone with a login ({withLogin.length})</NativeSelectOption>
                    {departments.map((d) => <NativeSelectOption key={d} value={`dept:${d}`}>{d} ({withLogin.filter((p) => p.department === d).length})</NativeSelectOption>)}
                    <NativeSelectOption value="people">Only the people picked here</NativeSelectOption>
                  </NativeSelect>
                </Label>
                <div className="grid content-start gap-1">
                  <span className="text-sm text-muted-foreground">People (when &quot;only the people picked&quot; is chosen)</span>
                  <PeoplePicker name="people" ariaLabel="People to send the announcement to" options={withLogin.map((p) => ({ value: p.email, label: p.name, hint: p.department }))} />
                </div>
                <Label className="flex items-center gap-2 font-normal sm:col-span-2">
                  <Checkbox name="urgent" />
                  Urgent: show it on the phone even when the phone is on silent alerts
                </Label>
                <Button type="submit" className="w-fit">Send announcement</Button>
                <p className="text-xs text-muted-foreground sm:col-span-2">It goes to the bell of every employee whose login is linked to their employee record, and to their phone if they turned notifications on. Employees without a login do not get it.</p>
              </form>
            </Disclosure>
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <LinkTabs
          label="Kind of alert"
          items={[{ href: pageHref("/notifications", { show: q.show }, 1), label: "All", current: !kind }, ...ALERT_KINDS.map((k) => ({ href: pageHref("/notifications", { show: q.show, kind: k }, 1), label: ALERT_KIND_LABEL[k], current: kind === k }))]}
        />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted-foreground">{view.unread ? `${view.unread >= 500 ? "500+" : view.unread} unread` : "Nothing unread"}</span>
          <Link href={pageHref("/notifications", { kind: q.kind, show: unreadOnly ? undefined : "unread" }, 1)} className="underline underline-offset-4">{unreadOnly ? "Show read ones too" : "Show unread only"}</Link>
          {view.unread && rows.length ? (
            <form action={readAllAlertsAction}>
              <input type="hidden" name="last" value={Math.max(...rows.map((a) => a.id))} />
              <Button type="submit" variant="outline" size="sm">Mark these as read</Button>
            </form>
          ) : null}
        </div>
      </div>
      {view.ready && !view.kinds && kind ? <p className="mt-2 text-xs text-muted-foreground">Alerts cannot be told apart by kind until the database file 0034_workforce.sql is run, so every alert is listed.</p> : null}

      {!view.ready ? (
        <Empty title="Alerts are not set up yet" className="mt-4">The alerts table is not in the database.</Empty>
      ) : rows.length ? (
        <Card className="mt-3 py-0">
          <CardContent className="px-0">
            <ul className="divide-y">
              {rows.map((a) => (
                <li key={a.id}>
                  <Link href={a.url} className="flex gap-3 px-4 py-3 outline-none hover:bg-muted/60 focus-visible:bg-muted/60">
                    <span className={cn("mt-2 size-2 shrink-0 rounded-full", a.read_at ? "bg-transparent" : "bg-red-600")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={cn("font-medium", a.read_at && "font-normal")}>{a.title}</span>
                        <Pill tone={KIND_TONE[a.kind || "system"] || "muted"}>{ALERT_KIND_LABEL[a.kind || "system"] || "System"}</Pill>
                        {a.read_at ? null : <span className="sr-only">Unread</span>}
                      </span>
                      {a.body ? <span className="mt-0.5 line-clamp-3 text-sm break-words whitespace-pre-line text-muted-foreground">{a.body}</span> : null}
                      <span className="mt-1 block text-xs text-muted-foreground">{whenText(a.at)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : (
        <Empty title={unreadOnly ? "Nothing unread" : kind ? `No ${ALERT_KIND_LABEL[kind].toLowerCase()} alerts` : "No alerts yet"} className="mt-4">When a task is given to you, a meeting is scheduled, your shift is about to start or your salary is marked paid, it shows here.</Empty>
      )}
      {pageNo > 1 || more ? (
        <div className="mt-3 flex gap-2">
          {pageNo > 1 ? <Link href={pageHref("/notifications", keep, pageNo - 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>Newer</Link> : null}
          {more ? <Link href={pageHref("/notifications", keep, pageNo + 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>Older</Link> : null}
        </div>
      ) : null}
    </Shell>
  );
}
