import { SHOPIFY_KINDS } from "@/lib/constants";
import type { ShopifyChange, ShopifyKind } from "@/lib/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { undoShopifyChangeAction } from "@/lib/actions/shopify";
import { canUndo, listChanges, mayUndoShopify } from "@/lib/live/shopify-write";

const TONE: Record<ShopifyChange["status"], string> = {
  planned: "text-amber-700",
  done: "text-emerald-700",
  skipped: "text-muted-foreground",
  failed: "text-red-700",
  undone: "text-muted-foreground",
};

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** What this app changed in Shopify, newest first, with an undo where there is one. Used on every page that writes. */
export async function ShopifyChanges({ email, back, batch, kinds, without, undone }: { email: string; back: string; batch?: number; kinds?: ShopifyKind[]; without?: ShopifyKind; undone?: string }) {
  const changes = await listChanges({ batch, kinds, without });
  return (
    <section className="mt-8">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Changes made in Shopify</h2>
      {undone ? (
        <Alert variant="success" className="mt-2">
          <AlertDescription className="text-inherit">Change {undone} is undone in Shopify.</AlertDescription>
        </Alert>
      ) : null}
      {!changes ? (
        <Alert variant="warning" className="mt-2">
          <AlertDescription className="text-inherit">The log of changes cannot be read, so nothing can be written to Shopify. If this is new, run supabase/migrations/0025_shopify_changes.sql once in Supabase.</AlertDescription>
        </Alert>
      ) : !changes.length ? (
        <p className="mt-2 text-sm text-muted-foreground">None yet.</p>
      ) : (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Change</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead>Undo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {changes.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="whitespace-nowrap">{when(c.created_at)}</TableCell>
                    <TableCell>
                      {c.undo_of ? `Undo of change ${c.undo_of}` : SHOPIFY_KINDS[c.kind]?.label ?? c.kind}
                      <div className="text-xs text-muted-foreground">{c.id} · {c.title}</div>
                    </TableCell>
                    <TableCell className="text-xs">{c.by}</TableCell>
                    <TableCell className="max-w-sm whitespace-normal text-xs">
                      <Badge variant="outline" className={TONE[c.status]}>{c.status}</Badge>
                      {c.error ? <div className="mt-1 text-muted-foreground">{c.error}</div> : null}
                    </TableCell>
                    <TableCell>
                      {canUndo(c) && mayUndoShopify(email, c.kind) ? (
                        <form action={undoShopifyChangeAction} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={c.id} />
                          <input type="hidden" name="back" value={back} />
                          <Label className="text-xs font-normal"><Checkbox name="confirm" value="yes" />Sure</Label>
                          <Button type="submit" variant="outline" size="sm">Undo</Button>
                        </form>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
