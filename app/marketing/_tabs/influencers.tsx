import { Info } from "@/components/info";
import { CARD, MARKETING_TABLE_WRAP, POST_FORMATS, SECTION, SELECT } from "@/lib/constants";
import type { InfluencerDoc, InfluencerRecord } from "@/lib/types";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { deleteInfluencerAction, logInfluencerPostAction, saveInfluencerAction } from "@/lib/actions/marketing";
import { influencerLists, loadInfluencers, postsFor } from "@/lib/live/marketing-influencers";
import { Field, money, Notice, pkr } from "./ui";

export async function InfluencersTab({ edit, ok, error }: { edit?: string; ok?: string; error?: string }) {
  const doc = await loadInfluencers();
  const { ai, human } = influencerLists(doc);
  const adding = edit === "new";
  const selected = edit && !adding ? doc.influencers.find((i) => String(i.id) === edit) ?? null : null;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground"><Info label="How this works">Influencer CRM. Edits are saved to the app database. The legacy dashboard keeps its own copy and does not show them.</Info></p>
        <Link href="/marketing?view=influencers&edit=new" className={buttonVariants({ size: "sm" })}>
          + Add influencer
        </Link>
      </div>
      <Notice ok={ok} error={error} />
      {adding || selected ? <InfluencerEditor inf={selected} doc={doc} /> : null}

      <h2 className={SECTION}>AI personas</h2>
      {ai.length ? (
        <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ai.map((i) => <InfluencerCard key={i.id} inf={i} doc={doc} />)}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No AI personas yet.</p>
      )}

      <h2 className={SECTION}>Human influencers</h2>
      {human.length ? (
        <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {human.map((i) => <InfluencerCard key={i.id} inf={i} doc={doc} />)}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No human influencers yet.</p>
      )}
    </>
  );
}

function InfluencerCard({ inf, doc }: { inf: InfluencerRecord; doc: InfluencerDoc }) {
  const posts = postsFor(doc, inf.id);
  return (
    <Link href={`/marketing?view=influencers&edit=${inf.id}`} className={`${CARD} block hover:ring-foreground/25`}>
      <p className="font-medium">
        {inf.name} <span className="text-xs text-muted-foreground">{inf.handle}</span>
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{inf.niche || "—"}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        {inf.city || "—"} · {posts.length} post{posts.length === 1 ? "" : "s"}
        {inf.fee_pkr ? ` · fee ${money(inf.fee_pkr)}` : ""}
        {inf.followers ? ` · ${pkr.format(inf.followers)} followers` : ""}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{posts[0] ? `last post ${posts[0].date}` : "No posts yet"}</p>
      {inf.notes ? <p className="mt-2 text-xs text-muted-foreground">{inf.notes}</p> : null}
    </Link>
  );
}

function InfluencerEditor({ inf, doc }: { inf: InfluencerRecord | null; doc: InfluencerDoc }) {
  return (
    <section className={`mt-4 ${CARD}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-medium">{inf ? `Edit ${inf.name}` : "Add influencer"}</h2>
        <Link href="/marketing?view=influencers" className="text-xs text-muted-foreground hover:text-foreground">
          Close
        </Link>
      </div>
      <form action={saveInfluencerAction} className="mt-3 grid gap-3 sm:grid-cols-2">
        {inf ? <input type="hidden" name="id" value={inf.id} /> : null}
        <Field label="Name *">
          <Input name="name" required defaultValue={inf?.name ?? ""} placeholder="e.g., Hamza Khan" />
        </Field>
        <Field label="Type *">
          <select name="type" defaultValue={inf?.type ?? "human"} className={SELECT}>
            <option value="human">Human</option>
            <option value="ai_persona">AI persona</option>
          </select>
        </Field>
        <Field label="Handle">
          <Input name="handle" defaultValue={inf?.handle ?? ""} placeholder="@username" />
        </Field>
        <Field label="City">
          <Input name="city" defaultValue={inf?.city ?? ""} placeholder="Karachi / Lahore / Islamabad" />
        </Field>
        <Field label="Followers">
          <Input name="followers" type="number" min="0" defaultValue={inf?.followers ?? ""} />
        </Field>
        <Field label="Fee per post (PKR)">
          <Input name="fee_pkr" type="number" min="0" defaultValue={inf?.fee_pkr ?? ""} />
        </Field>
        <Field label="Niche" className="sm:col-span-2">
          <Input name="niche" defaultValue={inf?.niche ?? ""} placeholder="fashion / lifestyle / fitness" />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <Textarea name="notes" rows={2} defaultValue={inf?.notes ?? ""} placeholder="Anything worth remembering" />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit">{inf ? "Save changes" : "Add influencer"}</Button>
        </div>
      </form>

      {inf ? (
        <>
          <form action={deleteInfluencerAction} className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
            <input type="hidden" name="id" value={inf.id} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirm" value="yes" />
              Delete this influencer and all their posts (permanent)
            </label>
            <Button type="submit" variant="destructive" size="sm">
              Delete
            </Button>
          </form>
          <InfluencerPosts inf={inf} doc={doc} />
        </>
      ) : null}
    </section>
  );
}

function InfluencerPosts({ inf, doc }: { inf: InfluencerRecord; doc: InfluencerDoc }) {
  const posts = postsFor(doc, inf.id);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="mt-4 border-t pt-4">
      <h3 className="text-sm font-medium">Posts log ({posts.length})</h3>
      {posts.length ? (
        <div className={MARKETING_TABLE_WRAP}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Format</TableHead>
                <TableHead>Topic</TableHead>
                <TableHead className="text-right">Engagement</TableHead>
                <TableHead className="text-right">Reach</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {posts.map((p) => {
                const e = p.engagement ?? {};
                const total = (e.likes ?? 0) + (e.comments ?? 0) + (e.saves ?? 0) + (e.shares ?? 0);
                return (
                  <TableRow key={p.id}>
                    <TableCell>{p.date}</TableCell>
                    <TableCell>{p.format}</TableCell>
                    <TableCell>{p.topic || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(total)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.estimated_reach ? pkr.format(p.estimated_reach) : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No posts logged yet.</p>
      )}

      <form action={logInfluencerPostAction} className="mt-4 grid gap-2 rounded-lg bg-muted/40 p-3 sm:grid-cols-4">
        <input type="hidden" name="influencer_id" value={inf.id} />
        <Field label="Date *">
          <Input name="date" type="date" required defaultValue={today} />
        </Field>
        <Field label="Format">
          <select name="format" defaultValue="reel" className={SELECT}>
            {POST_FORMATS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Topic / brief" className="sm:col-span-2">
          <Input name="topic" />
        </Field>
        <Field label="Content URL" className="sm:col-span-4">
          <Input name="content_url" placeholder="Instagram link, etc." />
        </Field>
        <Field label="Likes">
          <Input name="likes" type="number" min="0" />
        </Field>
        <Field label="Comments">
          <Input name="comments" type="number" min="0" />
        </Field>
        <Field label="Saves">
          <Input name="saves" type="number" min="0" />
        </Field>
        <Field label="Shares">
          <Input name="shares" type="number" min="0" />
        </Field>
        <Field label="Estimated reach">
          <Input name="estimated_reach" type="number" min="0" />
        </Field>
        <Field label="Notes" className="sm:col-span-3">
          <Input name="notes" />
        </Field>
        <div className="sm:col-span-4">
          <Button type="submit" size="sm">
            Log post
          </Button>
        </div>
      </form>
    </div>
  );
}
