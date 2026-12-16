import { Info } from "@/components/info";
import { FormBusy } from "@/components/form-busy";
import { ECOM_TARGETS_INPUT, FIELD_GROUPS } from "@/lib/constants";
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
      <label className="flex items-center gap-2 text-sm sm:col-span-2 xl:col-span-3">
        <input type="checkbox" name={name} defaultChecked={value === "on"} />
        {field.label}
      </label>
    );
  }
  return (
    <label className="flex flex-col text-sm">
      {field.label}
      <input
        name={name}
        defaultValue={value}
        className={ECOM_TARGETS_INPUT}
        inputMode={field.kind === "text" ? "text" : "decimal"}
        required={field.kind !== "text" && !field.optional}
      />
      {field.hint ? <span className="mt-1 text-xs text-muted-foreground">{field.hint}</span> : null}
    </label>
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
      {q.ok ? <p className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Saved.</p> : null}
      {err ? <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p> : null}
      {loadError ? <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{loadError}</p> : null}

      {row ? (
        <form action={saveEcomTargets} className="mt-4 grid gap-4">
          <input type="hidden" name="seen" value={row.updated_at} />
          {FIELD_GROUPS.map((group) => (
            <fieldset key={group.title} className="grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:grid-cols-2 xl:grid-cols-3">
              <legend className="px-1 text-sm font-medium">{group.title}</legend>
              {group.fields.map((f) => (
                <Field key={fieldName(f)} field={f} value={valueAt(row!.value, f.path)} />
              ))}
            </fieldset>
          ))}
          <div>
            <button type="submit" className="rounded-md bg-foreground px-4 py-2 text-sm text-background">Save targets<FormBusy /></button>
          </div>
        </form>
      ) : null}
    </Shell>
  );
}
