import { CONFIG_ERRORS, CONFIG_KEYS, ECOM_TARGETS_PAGE, SALES_PAGE, SALE_SETUP_KEY } from "@/lib/constants";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "cn";
import { Textarea } from "@/components/ui/textarea";
import { saveConfig } from "@/lib/actions/config";
import { Shell } from "@/components/shell";
import { requireModule } from "@/lib/access";
import { readAppConfigRow } from "@/lib/live/app-config";
import { configChanges } from "@/lib/live/config-history";
import { isConfigKey } from "@/lib/live/app-config-keys";

export const dynamic = "force-dynamic";

export default async function ConfigPage({
  searchParams,
}: {
  searchParams: Promise<{ key?: string; e?: string; ok?: string; kept?: string }>;
}) {
  const email = await requireModule("access");
  const q = await searchParams;
  const key = q.key && isConfigKey(q.key) ? q.key : "";
  const label = CONFIG_KEYS.find((c) => c.key === key)?.label || "";

  let row: { value: unknown; updated_at: string; updated_by: string | null } | null = null;
  let loadError = "";
  if (key) {
    try {
      row = await readAppConfigRow<unknown>(key);
    } catch (err) {
      loadError = err instanceof Error ? err.message : "The setting could not be read.";
    }
  }

  const changes = key ? await configChanges(key) : null;

  return (
    <Shell title="Settings" email={email} info={<>The hand-set documents the dashboard reads live: targets, capacity, policies, planning and buying inputs. Each one is a single JSON document saved in the database. Change it here, then save. Pages pick up the new value within a minute.</>}>
      

      {q.ok ? (
        <Card className="mt-4">
          <CardContent>
            <p>Saved.{q.kept && /^[\d,-]+$/.test(q.kept) ? ` The pay rates changed, so the old rates were kept for ${q.kept.split(",").join(", ")} (commission_v2.archive). Those months keep paying what they paid; the new rates apply from the next month.` : ""}</p>
          </CardContent>
        </Card>
      ) : null}
      {q.e && CONFIG_ERRORS[q.e] ? (
        <Card className="mt-4">
          <CardContent>
            <p>{CONFIG_ERRORS[q.e]}</p>
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-4 grid gap-4 md:grid-cols-[18rem_1fr]">
        <Card size="sm">
          <CardContent>
            <nav>
              <ul className="grid gap-1">
                {CONFIG_KEYS.map((c) => (
                  <li key={c.key}>
                    <Link
                      href={`/config?key=${c.key}`}
                      className={cn(
                        buttonVariants({ variant: c.key === key ? "secondary" : "ghost" }),
                        "h-auto w-full justify-start py-1.5 whitespace-normal",
                        c.key === key ? null : "font-normal",
                      )}
                    >
                      {c.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </CardContent>
        </Card>

        <Card className="text-base">
          <CardContent>
            <section>
          {!key ? (
            <p className="text-sm text-muted-foreground">Pick a setting on the left, or open a form: <Link href={SALES_PAGE} className="underline">sale list</Link>, <Link href={ECOM_TARGETS_PAGE} className="underline">e-com targets</Link>.</p>
          ) : loadError ? (
            <p className="text-sm">{label} could not be loaded: {loadError}</p>
          ) : (
            <div className="grid gap-3">
              {key === "ecom_targets" ? (
                <Alert className="bg-muted">
                  <AlertDescription className="text-inherit">
                    Prefer the form for these targets: <Link href="/config/ecom-targets" className="underline">open the e-com targets form</Link>.
                  </AlertDescription>
                </Alert>
              ) : null}
              {key === SALE_SETUP_KEY ? (
                <Alert className="bg-muted">
                  <AlertDescription className="text-inherit">
                    For the names and days of the sales, use the form: <Link href={SALES_PAGE} className="underline">open the sale list</Link>. Below are the zones, prices and red tables.
                  </AlertDescription>
                </Alert>
              ) : null}
            <form action={saveConfig} className="grid gap-3">
              <input type="hidden" name="key" value={key} />
              <input type="hidden" name="seen" value={row?.updated_at ?? ""} />
              <div>
                <p className="font-medium">{label}</p>
                <p className="text-xs text-muted-foreground">
                  {row
                    ? `Last saved ${new Date(row.updated_at).toLocaleString("en-GB")}${row.updated_by ? ` by ${row.updated_by}` : ""}`
                    : "Nothing saved yet. Paste the JSON for this setting and save."}
                </p>
              </div>
              <Textarea
                name="json"
                required
                spellCheck={false}
                className="font-mono text-xs min-h-96"
                defaultValue={row ? JSON.stringify(row.value, null, 2) : ""}
              />
              <Button className="w-fit" type="submit">Save</Button>
            </form>
            <div className="mt-4 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Recent saves</p>
              {changes === null ? (
                <p>The history is not available yet.</p>
              ) : changes.length === 0 ? (
                <p>No saves recorded since the history was switched on.</p>
              ) : (
                <ul>
                  {changes.map((c) => (
                    <li key={c.id}>{new Date(c.at).toLocaleString("en-GB")} by {c.by}{c.screen === "config" ? "" : ` (${c.screen} form)`}</li>
                  ))}
                </ul>
              )}
            </div>
            </div>
          )}
            </section>
          </CardContent>
        </Card>
      </div>
    </Shell>
  );
}
