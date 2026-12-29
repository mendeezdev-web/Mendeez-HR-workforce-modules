import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { SubmitMenu } from "@/components/submit-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { flagMessage, replyMessage } from "@/lib/actions/aisha";
import { LinkTabs } from "@/components/link-tabs";
import { Shell } from "@/components/shell";
import { requireModule } from "@/lib/access";
import { AISHA_REPLY_NOTES, AISHA_TABS } from "@/lib/constants";
import { whatsappConfigured } from "@/lib/api/whatsapp";
import { listMessages } from "@/lib/records/aisha";

export const dynamic = "force-dynamic";

export default async function AishaPage({ searchParams }: { searchParams: Promise<{ e?: string; r?: string; page?: string }> }) {
  const email = await requireModule("aisha");
  const q = await searchParams;
  const messages = slicePage(await listMessages(), readPage(q.page));
  const ready = whatsappConfigured();

  return (
    <Shell title="Aisha" email={email} info={<>WhatsApp messages that came in. A reply you type goes to the WhatsApp outbox, which sends only when Ata has turned sending on. Numbers stay on the server.</>}>
      <LinkTabs label="Aisha" items={AISHA_TABS.map((t) => ({ ...t, current: t.href === "/aisha" }))} />
      {ready ? (
        <p className="mt-4 text-sm text-muted-foreground">Point the Meta webhook at <span className="font-medium">/api/whatsapp/webhook</span> on the always-on server. Nothing arrives while this app is only on a laptop.</p>
      ) : (
        <Card className="mt-4">
          <CardContent>Messages cannot come in yet: the app secret and the verify token are not set on the server.</CardContent>
        </Card>
      )}
      {q.r ? <Card className="mt-4"><CardContent>{Object.hasOwn(AISHA_REPLY_NOTES, q.r) ? AISHA_REPLY_NOTES[q.r] : "The reply was not saved. Try again in a minute."}</CardContent></Card> : null}
      {q.e ? <Card className="mt-4"><CardContent>That message was not sent. Reply to a message already on this page.</CardContent></Card> : null}
      <ul className="mt-6 grid gap-3">
        {messages.total === 0 ? <li className="text-sm text-muted-foreground">No messages yet.</li> : messages.rows.map((m) => (
          <li key={m.id}>
            <Card>
              <CardContent>
                <p className="font-medium">{m.name} ····{m.last4} · {m.direction === "out" ? "sent" : "received"}{m.flag ? ` · ${m.flag}` : ""}</p>
                <p className="mt-1">{m.text}</p>
                <p className="text-muted-foreground mt-1">{m.at}</p>
                {m.direction === "in" ? (
                  <div className="mt-3 grid gap-3">
                    <form id={`flag-${m.id}`} action={flagMessage}>
                      <input type="hidden" name="id" value={m.id} />
                      <SubmitMenu form={`flag-${m.id}`} label="Flag" name="flag" items={[{ value: "follow", label: "Follow up" }, { value: "done", label: "Done" }, { value: "", label: "Clear" }]} />
                    </form>
                    <form action={replyMessage} className="grid gap-2">
                      <input type="hidden" name="id" value={m.id} />
                      <Input name="text" required placeholder="Reply" />
                      <Button className="w-fit" type="submit">Send</Button>
                    </form>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Pager {...messages} href={(n) => pageHref("/aisha", { e: q.e }, n)} />
    </Shell>
  );
}
