import type { DraftView } from "@/lib/types";
import { PhotoUpload } from "@/components/photo-upload";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { removeDraftPhotoAction } from "@/lib/actions/uploader";

/**
 * One draft as it is in Shopify now: its pictures, details and price. `canEdit` adds the photo buttons. `pickForm` is the id
 * of the approval form the tick belongs to, or "" when there is nothing to approve.
 */
export function DraftCard({ batch, position, view, note, canEdit, pickForm }: { batch: number; position: number; view: DraftView; note?: string; canEdit: boolean; pickForm: string }) {
  return (
    <Card className="h-full">
      <CardContent className="grid gap-3 text-sm">
        <div>
          <p className="font-medium">{view.title}</p>
          <p className="text-muted-foreground">{view.type} · {view.prices.join(" / ")} · {view.sizes.join(", ")}</p>
        </div>
        {view.photos.length ? (
          <div className="grid grid-cols-3 gap-2">
            {view.photos.map((p) => (
              <div key={p.id} className="grid gap-1">
                <a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={view.title} loading="lazy" className="aspect-2/3 w-full rounded-md bg-muted object-cover" /></a>
                {canEdit ? (
                  <form action={removeDraftPhotoAction}>
                    <input type="hidden" name="batch" value={batch} />
                    <input type="hidden" name="position" value={position} />
                    <input type="hidden" name="photo" value={p.id} />
                    <Button type="submit" variant="ghost" size="sm" className="w-full">Remove</Button>
                  </form>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-amber-700">No photo yet.</p>
        )}
        <p className="text-muted-foreground">{view.description || "No description."}</p>
        {note ? <p className="text-amber-700">{note}</p> : null}
        {canEdit ? <PhotoUpload action={`/api/creative/product-photo?batch=${batch}&position=${position}`} label="Add a photo" /> : null}
        {pickForm ? (
          <Label className="leading-normal font-normal">
            <input type="hidden" form={pickForm} name={`seen-${position}`} value={view.updated_at} />
            <Checkbox form={pickForm} name="pick" value={String(position)} />
            <span>This one may go on the website</span>
          </Label>
        ) : null}
      </CardContent>
    </Card>
  );
}
