import Link from "next/link";
import { LinkTabs } from "@/components/link-tabs";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { WhatsAppSettings } from "@/components/whatsapp-settings";
import { person, requireModule } from "@/lib/access";
import { placeReply, switchWhatsApp } from "@/lib/actions/whatsapp";
import { AISHA_TABS, WHATSAPP_GATE, WHATSAPP_NOTES, WHATSAPP_STATUS, WHATSAPP_TYPES } from "@/lib/constants";
import { isCeoApprover } from "@/lib/powers";
import { userMessage } from "@/lib/services/errors";
import type { WaReply, WaRow, WaStatus } from "@/lib/types";
import { listOutbox, outboxMissing, whatsappSettings } from "@/lib/whatsapp/outbox";
import { whatsappProvider } from "@/lib/whatsapp/provider";
import { repliesToReview } from "@/lib/whatsapp/replies";
import { gateOf, peopleLines, recipientLines } from "@/lib/whatsapp/rules";

export const dynamic = "force-dynamic";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const BAD: ReadonlySet<WaStatus> = new Set(["failed", "unsure", "no_recipient"]);

// The WhatsApp outbox: what would be sent, what was, and the switches. Messages can hold pay, money and names, so their
// text, the numbers and the replies are shown to Ata only. A tech master sees type, time, status and error.
export default async function OutboxPage({ searchParams }: { searchParams: Promise<{ m?: string; status?: string }> }) {
  const email = await requireModule("aisha");
  const ata = isCeoApprover(email);
  const q = await searchParams;
  const status = q.status && Object.hasOwn(WHATSAPP_STATUS, q.status) ? (q.status as WaStatus) : undefined;
  const settings = await whatsappSettings();
  const gate = gateOf(settings, !!whatsappProvider(), new Date());

  let rows: WaRow[] = [];
  let review: WaReply[] = [];
  let problem = "";
  try {
    [rows, review] = await Promise.all([listOutbox(status), ata ? repliesToReview() : []]);
  } catch (e) {
    problem = outboxMissing(e) ? "The outbox is not set up yet: run 0029_whatsapp_outbox.sql in Supabase. Until then nothing is listed or sent." : "The messages could not be read. Reload in a minute.";
    if (!outboxMissing(e)) userMessage(e, "", 300, "whatsapp");
  }
  const note = q.m && Object.hasOwn(WHATSAPP_NOTES, q.m) ? WHATSAPP_NOTES[q.m] : null;

  return (
    <Shell title="WhatsApp outbox" email={email} info={<>Every WhatsApp message the dashboard writes, sent or not. The text and the numbers are shown to Ata only.</>}>
      <LinkTabs label="Aisha" items={AISHA_TABS.map((t) => ({ ...t, current: t.href === "/aisha/outbox" }))} />
      {note ? <Alert variant={note.ok ? "success" : "error"} className="mt-4"><AlertDescription className="text-inherit">{note.text}</AlertDescription></Alert> : null}

      <Card className="mt-4">
        <CardContent className="grid gap-3">
          <p className="font-medium">{WHATSAPP_GATE[gate]}</p>
          {ata ? (
            <div className="flex flex-wrap gap-2">
              <form action={switchWhatsApp}>
                <input type="hidden" name="op" value={settings?.stopped ? "start" : "stop"} />
                <Button type="submit" variant={settings?.stopped ? "outline" : "destructive"}>{settings?.stopped ? "Turn the kill switch off" : "Stop all messages"}</Button>
              </form>
              <form action={switchWhatsApp}>
                <input type="hidden" name="op" value={settings?.preview === false ? "preview_on" : "preview_off"} />
                <Button type="submit" variant="outline">{settings?.preview === false ? "Go back to preview" : "Turn preview off and send"}</Button>
              </form>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Only Ata can use the kill switch, turn preview off or change who gets messages.</p>
          )}
          <p className="text-xs text-muted-foreground">Stopping takes every waiting message out of the queue for good. Turning sending on sends only what is written after that moment.</p>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader><CardTitle>Message types</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Written by</TableHead><TableHead>Goes to</TableHead></TableRow></TableHeader>
            <TableBody>
              {WHATSAPP_TYPES.map((t) => {
                const list = settings?.recipients[t.id] ?? [];
                return (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.label}</TableCell>
                    <TableCell className="whitespace-normal">{t.source || <span className="text-muted-foreground">Nothing yet</span>}</TableCell>
                    <TableCell className="whitespace-normal">
                      {t.to === "person" ? "The person it is about, if their number is filled in" : t.to === "sender" ? "The person who wrote in" : list.length ? (ata ? list.map((r) => (r.group ? `${r.name} (group)` : r.name)).join(", ") : `${list.length} set`) : <span className="text-amber-700">No recipient set</span>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {ata && !problem ? (
        <Card className="mt-4">
          <CardHeader><CardTitle>Replies to review</CardTitle></CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-sm text-muted-foreground">{review.length ? "These did not quote a question or task of ours, so nobody knows yet what they answer." : "None. A reply that quotes a question or task goes straight to it."}</p>
            {review.map((r) => (
              <div key={r.id} className="grid gap-2 border-t pt-3">
                <p className="text-xs text-muted-foreground">{r.from_name || "No name"} · {r.from_number} · {when(r.received_at)}</p>
                <p className="wrap-anywhere whitespace-pre-line">{r.body}</p>
                <form action={placeReply} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={r.id} />
                  <NativeSelect name="kind" defaultValue="" aria-label="What it belongs to">
                    <NativeSelectOption value="">Only mark as seen</NativeSelectOption>
                    <NativeSelectOption value="question">Put with question</NativeSelectOption>
                    <NativeSelectOption value="task">Put with task</NativeSelectOption>
                  </NativeSelect>
                  <Input name="number" placeholder="Question or task number" aria-label="Question or task number" className="w-52" />
                  <Button type="submit" size="sm" variant="outline">Save</Button>
                </form>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card className="mt-4">
        <CardHeader><CardTitle>Messages</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          {problem ? <Alert variant="error"><AlertDescription className="text-inherit">{problem}</AlertDescription></Alert> : (
            <>
              <div className="flex flex-wrap gap-1.5">
                <Link href="/aisha/outbox"><Badge variant={status ? "outline" : "default"}>All</Badge></Link>
                {(Object.keys(WHATSAPP_STATUS) as WaStatus[]).map((s) => (
                  <Link key={s} href={`/aisha/outbox?status=${s}`}><Badge variant={status === s ? "default" : "outline"}>{WHATSAPP_STATUS[s]}</Badge></Link>
                ))}
              </div>
              {rows.length ? null : <p className="text-sm text-muted-foreground">No messages{status ? " with this status" : " yet"}.</p>}
              {rows.map((r) => (
                <div key={r.id} className="grid gap-1 border-t pt-3">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{WHATSAPP_TYPES.find((t) => t.id === r.type)?.label ?? r.type}</span>
                    <Badge variant={BAD.has(r.status) ? "destructive" : "secondary"}>{WHATSAPP_STATUS[r.status]}</Badge>
                    <span className="text-xs text-muted-foreground">{when(r.created_at)}{r.sent_at ? `, sent ${when(r.sent_at)}` : ""}{r.attempts > 1 ? `, ${r.attempts} tries` : ""}</span>
                  </p>
                  {ata ? (
                    <>
                      <p className="text-xs text-muted-foreground">To {r.recipient ? `${r.recipient_name}${r.is_group ? " (group)" : `, ${r.recipient}`}` : `nobody yet${r.recipient_name ? ` (meant for ${r.recipient_name})` : ""}`} · written by {person(r.created_by)?.name || r.created_by}</p>
                      <p className="wrap-anywhere whitespace-pre-line text-sm">{r.body}</p>
                    </>
                  ) : null}
                  {r.error ? <p className="wrap-anywhere text-xs text-red-700">{r.error}</p> : null}
                </div>
              ))}
              {rows.length === 200 ? <p className="text-xs text-muted-foreground">The newest 200 are shown.</p> : null}
            </>
          )}
        </CardContent>
      </Card>

      {ata ? (
        <Card className="mt-4">
          <CardHeader><CardTitle>Settings</CardTitle></CardHeader>
          <CardContent>
            {settings ? (
              <WhatsAppSettings
                quiet={settings.quiet}
                lists={WHATSAPP_TYPES.filter((t) => t.to === "list").map((t) => ({ name: `to_${t.id}`, label: t.label, value: recipientLines(settings.recipients[t.id]) }))}
                people={peopleLines(settings.people)}
              />
            ) : <p className="text-sm text-muted-foreground">The settings could not be read. Reload in a minute.</p>}
          </CardContent>
        </Card>
      ) : null}
    </Shell>
  );
}
