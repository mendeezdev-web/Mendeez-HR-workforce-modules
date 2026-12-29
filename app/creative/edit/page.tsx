import type { EditAuto, EditLook } from "@/lib/types";
import { Info } from "@/components/info";
import { PhotoUpload } from "@/components/photo-upload";
import { Shell } from "@/components/shell";
import { ShopifyChanges } from "@/components/shopify-changes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { rebuildEditPageAction, switchEditAutoAction } from "@/lib/actions/edit-page";
import { requireModule } from "@/lib/access";
import { chosenPhoto, editAuto, loadEditLooks } from "@/lib/live/edit-page";
import { mayWriteShopify } from "@/lib/live/shopify-write";
import { isCeoApprover } from "@/lib/powers";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric" });

function Look({ look, canUpload }: { look: EditLook; canUpload: boolean }) {
  const now = chosenPhoto(look);
  const older = look.photos.filter((p) => p !== now);
  return (
    <Card className="h-full">
      <CardContent className="grid gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-medium">{look.no}. {look.name}</h2>
          <Badge variant="outline">{look.tab}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <figure>
            <img src={look.first_url} alt={`First version of look ${look.name}`} loading="lazy" className="aspect-2/3 w-full rounded-md bg-muted object-cover" />
            <figcaption className="mt-1 text-xs text-muted-foreground">First version</figcaption>
          </figure>
          <figure>
            {now ? <img src={now.url} alt={`Newest photo of look ${look.name}`} loading="lazy" className="aspect-2/3 w-full rounded-md bg-muted object-cover" /> : <div className="aspect-2/3 w-full rounded-md bg-muted" />}
            <figcaption className="mt-1 text-xs text-muted-foreground">{now ? `Newest, ${day(now.created_at)}${now.width ? ` · ${now.width} by ${now.height}` : ""}` : "No photo uploaded yet"}</figcaption>
          </figure>
        </div>
        {look.known_issue ? <p className="text-sm text-amber-700">{look.known_issue}</p> : null}
        {now?.note ? <p className="text-sm text-muted-foreground">{now.note}</p> : null}
        <p className="text-sm text-muted-foreground">
          {look.pieces.map((p, i) => <span key={p.url}>{i ? " · " : ""}<a href={p.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{p.title}</a></span>)}
        </p>
        {older.length ? (
          <p className="text-xs text-muted-foreground">
            Older: {older.map((p, i) => <span key={p.id}>{i ? ", " : ""}<a href={p.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{day(p.created_at)}</a>{p.status === "taken_off" ? " (taken off)" : ""}</span>)}
          </p>
        ) : null}
        {canUpload ? <PhotoUpload action={`/api/creative/edit-photo?look=${look.no}`} label="Upload a new photo" withNote /> : null}
      </CardContent>
    </Card>
  );
}

function Switch({ auto, ata }: { auto: EditAuto; ata: boolean }) {
  return (
    <Card className="mt-4">
      <CardContent className="grid gap-3">
        <p className="text-sm">
          <b>Rebuild from this app: {auto.on ? "on" : "off"}.</b>{" "}
          {auto.on ? "A photo uploaded from now on goes on mendeez.com/pages/the-edit by itself. Looks without a new photo stay as they are." : "A new photo is saved here, but the page is not changed: the hourly job on the old laptop still looks after it."}
          {auto.at ? <span className="text-muted-foreground"> Set {day(auto.at)} by {auto.by}.</span> : null}
        </p>
        {ata ? (
          <form action={switchEditAutoAction} className="grid gap-2">
            <input type="hidden" name="to" value={auto.on ? "off" : "on"} />
            {auto.on ? null : (
              <Label className="items-start leading-normal font-normal">
                <Checkbox name="confirm" value="yes" className="mt-0.5" />
                <span>The hourly job for The Edit on the old laptop is switched off, and the page is right as it is now.</span>
              </Label>
            )}
            <Button type="submit" variant="outline" className="w-fit">{auto.on ? "Switch off" : "Switch on"}</Button>
          </form>
        ) : null}
        {auto.on && ata ? (
          <form action={switchEditAutoAction} className="grid gap-2 border-t pt-3">
            <input type="hidden" name="to" value="on" />
            <Label className="items-start leading-normal font-normal">
              <Checkbox name="confirm" value="yes" className="mt-0.5" />
              <span>Somebody changed the page outside this app. I looked at it, the laptop job is off, and the page is right as it is now.</span>
            </Label>
            <Button type="submit" variant="outline" className="w-fit">Take the page as it is now</Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

export default async function EditPhotosPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; undone?: string }> }) {
  const email = await requireModule("creative");
  const q = await searchParams;
  let looks: EditLook[] | null = null;
  let auto: EditAuto | null = null;
  try {
    [looks, auto] = await Promise.all([loadEditLooks(), editAuto()]);
  } catch {
    looks = null;
  }
  const canUpload = mayWriteShopify(email, "photo_upload");

  return (
    <Shell title="The Edit photos" email={email} info={<>Every look on mendeez.com/pages/the-edit. Upload a better photo of a look here. It must be portrait and at least 40 KB. If anything goes wrong the old photo stays.</>}>
      {q.ok ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">{q.ok}</AlertDescription></Alert> : null}
      {q.error ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{q.error}</AlertDescription></Alert> : null}
      {!looks || !auto ? (
        <Alert variant="warning" className="mt-4"><AlertDescription className="text-inherit">The looks could not be read. If this is new, run supabase/migrations/0026_edit_photos_and_product_approval.sql once in Supabase.</AlertDescription></Alert>
      ) : (
        <>
          <Switch auto={auto} ata={isCeoApprover(email)} />
          {auto.on && canUpload ? (
            <form action={rebuildEditPageAction} className="mt-3 flex items-center gap-2 text-sm">
              <Button type="submit" variant="outline">Put the newest photos on the page now</Button>
              <Info>Only needed when a rebuild failed after an upload.</Info>
            </form>
          ) : null}
          <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {looks.map((l) => <li key={l.no}><Look look={l} canUpload={canUpload} /></li>)}
          </ul>
        </>
      )}
      <ShopifyChanges email={email} kinds={["photo_upload", "page_photos"]} back="/creative/edit" undone={q.undone} />
    </Shell>
  );
}
