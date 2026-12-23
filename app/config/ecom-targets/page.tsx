import { Info } from "@/components/info";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FIELD_GROUPS } from "@/lib/constants";
import type { EcomTargets, FieldDef } from "@/lib/types";
import Link from "next/link";
import { saveEcomTargets } from "@/lib/actions/ecom-targets";
import { Shell } from "@/components/shell";
import { requireModule } from "@/lib/access";
import { readAppConfigRow } from "@/lib/live/app-config";
import { ALL_FIELDS, fieldName, valueAt } from "@/lib/ecom-targets-form";

export const dynamic = "force-dynamic";

function errorText(code: string | undefined): string {
  if (!code) return "";
  if (code === "changed") return "Someone saved these targets after you opened the form. Nothing was saved. Reload the page, check the new values, and apply your change again.";
  if (code === "save") return "The save failed. Nothing was changed. Check that Supabase is reachable and try again.";
  if (code === "channel") return "The four channel shares must add up to exactly 100. Nothing was saved.";
  if (code === "month") return "Next month must be written as YYYY-MM, for example 2027-01. Nothing was saved.";
  if (code.startsWith("invalid:")) {
    const name = code.slice("invalid:".length);
    const field = ALL_FIELDS.find((f) => fieldName(f) === name);
    return `${field?.label ?? "A field"} must be a number${field?.max !== undefined ? ` between ${field.min ?? 0} and ${field.max}` : field?.min !== undefined ? ` of ${field.min} or more` : ""}. Nothing was saved.`;
  }
  return "";
}

function Field({ field, value }: { field: FieldDef; value: string }) {
  const name = fieldName(field);
  if (field.kind === "check") {
    return (
      <Label className="leading-normal font-normal sm:col-span-2 xl:col-span-3">
        {/* key: the box keeps its own state, so it is drawn again when the saved value changes */}
        <Checkbox key={value} name={name} defaultChecked={value === "on"} />
        {field.label}
      </Label>
    );
  }
  return (
    <Label className="grid content-start gap-1 leading-normal font-normal">
      {field.label}
      <Input
        name={name}
        defaultValue={value}
        inputMode={field.kind === "text" ? "text" : "decimal"}
        required={field.kind !== "text" && !field.optional}
      />
      {field.hint ? <span className="text-xs text-muted-foreground">{field.hint}</span> : null}
    </Label>
  );
}

export default async function EcomTargetsPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; ok?: string }>;
}) {
  const email = await requireModule("access");
  const q = await searchParams;

  let row: { value: EcomTargets; updated_at: string; updated_by: string | null } | null = null;
  let loadError = "";
  try {
    row = await readAppConfigRow<EcomTargets>("ecom_targets");
  } catch {
    loadError = "The targets could not be read from the database. The form is not shown, so nothing can be overwritten.";
  }

  const err = errorText(q.e);

  return (
    <Shell title="E-com targets" email={email}>
      <p className="mt-2 text-sm">
        <Link href="/config" className="underline">Back to settings</Link>
      </p>
      <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">The targets for e-com and marketing. Fields that are not on this form (the weekly spend plans, category overrides and notes) are kept as they are.</Info></p>
      {row ? (
        <p className="mt-2 text-xs text-muted-foreground">Last saved {new Date(row.updated_at).toLocaleString("en-GB", { timeZone: "Asia/Karachi" })} by {row.updated_by ?? "unknown"}.</p>
      ) : null}
      {q.ok ? (
        <Alert variant="success" className="mt-3">
          <AlertDescription className="text-inherit">Saved.</AlertDescription>
        </Alert>
      ) : null}
      {err ? (
        <Alert variant="error" className="mt-3">
          <AlertDescription className="text-inherit">{err}</AlertDescription>
        </Alert>
      ) : null}
      {loadError ? (
        <Alert variant="error" className="mt-3">
          <AlertDescription className="text-inherit">{loadError}</AlertDescription>
        </Alert>
      ) : null}

      {row ? (
        <form action={saveEcomTargets} className="mt-4 grid gap-4">
          <input type="hidden" name="seen" value={row.updated_at} />
          {FIELD_GROUPS.map((group) => (
            <Card key={group.title}>
              <CardContent>
                <fieldset className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <legend className="mb-3 text-sm font-medium">{group.title}</legend>
                  {group.fields.map((f) => (
                    <Field key={fieldName(f)} field={f} value={valueAt(row!.value, f.path)} />
                  ))}
                </fieldset>
              </CardContent>
            </Card>
          ))}
          <div>
            <Button type="submit">Save targets</Button>
          </div>
        </form>
      ) : null}
    </Shell>
  );
}
