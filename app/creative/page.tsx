import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { getShots } from "@/lib/live/creative";
import { dbConfigured } from "@/lib/api/gtech";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

export default async function CreativePage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const email = await requireModule("creative");
  const q = await searchParams;
  let error = "";
  let shots = null as Awaited<ReturnType<typeof getShots>> | null;
  if (!dbConfigured()) error = "Add DB_HOST, DB_PORT, DB_USER and DB_PASSWORD to mendeez-live/.env.local, then restart. Photos also need SHOPIFY_API_KEY.";
  else {
    try {
      shots = await getShots();
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
    }
  }

  return (
    <Shell title="Creative" email={email}>
      <p className="text-sm text-muted-foreground">
        What sold in the last 14 days and is still in the shops or the central warehouse. The price is the tag price. An offer mark means a barcode discount rang on it. No ad spend and no cost.
      </p>
      {error ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{error}</p> : null}
      {shots ? (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {shots.length === 0 ? <li className="text-sm text-muted-foreground">Nothing sold in the last 14 days.</li> : slicePage(shots, readPage(q.page)).rows.map((s) => (
            <li key={s.design + s.colour} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm flex gap-3">
              {s.photo ? <img src={s.photo} alt="" className="h-20 w-16 object-cover rounded-md bg-neutral-100" /> : <div className="h-20 w-16 rounded-md bg-neutral-100" />}
              <div>
                <p className="font-medium">{s.design}</p>
                <p className="text-muted-foreground">{s.colour}{s.offer ? " · on offer" : ""}</p>
                <p className="mt-1 tabular-nums">Sold {num.format(s.sold)} · on hand {num.format(s.onHand)} · Rs {num.format(s.price)}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {shots ? <Pager {...slicePage(shots, readPage(q.page))} href={(n) => pageHref("/creative", {}, n)} /> : null}
    </Shell>
  );
}
