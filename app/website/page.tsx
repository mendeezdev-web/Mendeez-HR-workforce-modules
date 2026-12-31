import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Shell } from "@/components/shell";
import { canOpen, canOpenWebsiteJobs, requireModule } from "@/lib/access";
import { categoryOrderSwitch } from "@/lib/live/category-order";
import { editAuto } from "@/lib/live/edit-page";
import { canUseUploader } from "@/lib/uploader-access";

export const dynamic = "force-dynamic";

type Row = { title: string; href: string; text: string; may: boolean; state?: string };

function Area({ title, text, rows }: { title: string; text: string; rows: Row[] }) {
  const mine = rows.filter((r) => r.may);
  if (!mine.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>{title}</h2></CardTitle>
        <p className="text-sm text-muted-foreground">{text}</p>
      </CardHeader>
      <CardContent className="grid gap-1">
        {mine.map((r) => (
          <Link key={r.href} href={r.href} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/60">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 text-sm font-medium">{r.title}{r.state ? <Badge variant="outline">{r.state}</Badge> : null}</span>
              <span className="block text-sm text-muted-foreground">{r.text}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

export default async function WebsitePage() {
  const email = await requireModule("website");
  const jobs = canOpenWebsiteJobs(email);
  const ecom = canOpen(email, "ecom");
  const ops = canOpen(email, "ecom-ops");
  const creative = canOpen(email, "creative");
  const uploader = canUseUploader(email);
  const where = (read: Promise<{ on: boolean }>) => read.then((a) => (a.on ? "Runs here" : "Runs on the laptop"), () => "State not read");
  const [edit, order] = jobs ? await Promise.all([where(editAuto()), where(categoryOrderSwitch())]) : ["", ""];

  return (
    <Shell title="Website" email={email} info={<>Everything about mendeez.com in one place. You see the parts your login may open.</>}>
      <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Area
          title="Website management"
          text="What customers see on the site. Ata approves changes here."
          rows={[
            { title: "Online sales", href: "/ecom", text: "Orders, sales and the health of the store.", may: jobs && ecom },
            { title: "The Edit photos", href: "/creative/edit", text: "The look photos on The Edit page.", may: jobs && creative, state: edit },
            { title: "Category order", href: "/website/order", text: "Which products come first in each category.", may: jobs, state: order },
            { title: "Sold-out links", href: "/website/sold-out", text: "Where people go from a product that is gone.", may: jobs, state: "Runs on the laptop" },
            { title: "Shopify changes", href: "/website/changes", text: "Every change this app made in the store, with undo.", may: jobs },
          ]}
        />
        <Area
          title="E-com operations"
          text="Online orders, from the first call to the return."
          rows={[
            { title: "Orders and couriers", href: "/ecom-ops", text: "Calls, tracking, returns and issues.", may: ops },
            { title: "Order intake", href: "/ecom-ops/intake", text: "Courier files and new orders.", may: ops },
            { title: "Catalog sorter", href: "/ecom-ops/catalog", text: "Products with stock that are not on the website.", may: ops },
          ]}
        />
        <Area
          title="Creative"
          text="Photos and new products. Sufyan approves a product before it goes live."
          rows={[
            { title: "Product uploader", href: "/ecom-ops/uploader", text: "Check a sheet, make drafts, add photos, send for approval.", may: uploader },
            // Ata and the tech master have this one under Website management
            { title: "The Edit photos", href: "/creative/edit", text: "Upload a better photo of a look.", may: creative && !jobs },
            { title: "Looks", href: "/creative/looks", text: "The looks and their products.", may: creative },
            { title: "Studio", href: "/creative/studio", text: "Make frames and clips.", may: creative },
            { title: "Plan", href: "/creative/plan", text: "The creative jobs and the calendar.", may: creative },
          ]}
        />
      </div>
    </Shell>
  );
}
