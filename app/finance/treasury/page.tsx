import { Info } from "@/components/info";
import { BLANK_ROWS, LISTS } from "@/lib/constants";
import type { TreasuryDoc, TreasuryItem } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { requireModule } from "@/lib/access";
import { saveTreasuryRegister } from "@/lib/actions/treasury";
import { readTreasury } from "@/lib/records/treasury";
import { treasuryErrorText } from "@/lib/treasury-form";

export const dynamic = "force-dynamic";

// Treasury register: payables, receivables, the cash collection assumption and notes. Finance module only.
export default async function TreasuryPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;

  let row: Awaited<ReturnType<typeof readTreasury>> = null;
  let loadError = "";
  try {
    row = await readTreasury();
  } catch {
    loadError = "The treasury register could not be read from the database. The form is not shown, so nothing can be overwritten.";
  }
  const doc: TreasuryDoc = row?.doc ?? {};
  const err = treasuryErrorText(q.e);

  return (
    <Shell title="Treasury" email={email}>
      <p className="mt-2 text-sm">
        <Link href="/finance" className="underline">Back to finance</Link>
        {" · "}
        <Link href="/cheques" className="underline">Cheques</Link>
      </p>
      <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">What we owe and what is owed to us. Finance only.</Info></p>
      {row ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Last saved {new Date(row.updated_at).toLocaleString("en-GB", { timeZone: "Asia/Karachi" })} by {row.updated_by ?? "unknown"}.
        </p>
      ) : null}
      {q.ok ? <Alert variant="success" className="mt-3"><AlertDescription className="text-inherit">Saved.</AlertDescription></Alert> : null}
      {err ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{err}</AlertDescription></Alert> : null}
      {loadError ? <Alert variant="error" className="mt-3"><AlertDescription className="text-inherit">{loadError}</AlertDescription></Alert> : null}

      {row ? (
        <form action={saveTreasuryRegister} className="mt-4 grid gap-4">
          <input type="hidden" name="seen" value={String(row.version)} />

          <Card>
            <CardContent>
              <fieldset className="grid gap-3 sm:grid-cols-2">
                <legend className="mb-3 text-sm font-medium">Assumptions and links</legend>
                <div className="grid gap-2">
                  <Label htmlFor="cash_collection_pct">Cash collection (%)</Label>
                  <Input id="cash_collection_pct" name="cash_collection_pct" inputMode="numeric" required defaultValue={String(doc.assumptions?.cash_collection_pct ?? "")} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="drive_folder_url">Drive folder link</Label>
                  <Input id="drive_folder_url" name="drive_folder_url" type="url" defaultValue={String(doc.drive_folder_url ?? "")} placeholder="https://" />
                </div>
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="notes">Notes</Label>
                  <Textarea id="notes" name="notes" rows={3} defaultValue={String(doc.notes ?? "")} className="field-sizing-fixed" />
                </div>
              </fieldset>
            </CardContent>
          </Card>

          {(Object.keys(LISTS) as (keyof typeof LISTS)[]).map((listKey) => {
            const list = LISTS[listKey];
            const items: TreasuryItem[] = (doc[listKey] as TreasuryItem[] | undefined) ?? [];
            const rows = [...items, ...Array.from({ length: BLANK_ROWS }, () => ({} as TreasuryItem))];
            return (
              <section key={listKey}>
                <Card>
                  <CardContent className="grid gap-2">
                    <h2 className="text-sm font-medium">{list.title}</h2>
                    <p className="text-xs text-muted-foreground">{items.length} saved. Leave a row blank to skip it. Clearing every box in a row removes it.</p>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {list.fields.map((f) => (
                            <TableHead key={f.name}>{f.label}{f.required ? " *" : ""}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {rows.map((item, i) => (
                          <TableRow key={i}>
                            {list.fields.map((f) => {
                              const name = `${listKey}.${f.name}`;
                              const value = item[f.name] === undefined ? "" : String(item[f.name]);
                              const label = `${list.title} row ${i + 1}: ${f.label}`;
                              return (
                                <TableCell key={f.name}>
                                  {f.kind === "enum" ? (
                                    <NativeSelect name={name} aria-label={label} defaultValue={value}>
                                      <NativeSelectOption value="">Choose</NativeSelectOption>
                                      {f.options?.map((o) => (
                                        <NativeSelectOption key={o} value={o}>{o}</NativeSelectOption>
                                      ))}
                                    </NativeSelect>
                                  ) : (
                                    <Input
                                      name={name}
                                      aria-label={label}
                                      type={f.kind === "date" ? "date" : "text"}
                                      inputMode={f.kind === "int" ? "numeric" : undefined}
                                      defaultValue={value}
                                      className={f.kind === "int" ? "min-w-28" : undefined}
                                    />
                                  )}
                                </TableCell>
                              );
                            })}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </section>
            );
          })}

          <div>
            <Button type="submit">Save register</Button>
          </div>
        </form>
      ) : null}
    </Shell>
  );
}
