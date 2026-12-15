import { Shell } from "@/components/shell";
import { Competitors } from "@/components/studio/competitors";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";
// A scan reads several Instagram accounts and then asks the AI for ideas, inside the form's request.
export const maxDuration = 300;

export default async function CompetitorsPage({ searchParams }: { searchParams: Promise<{ cx?: string }> }) {
  const email = await requireModule("creative");
  const q = await searchParams;
  return (
    <Shell
      title="Competitors"
      email={email}
      info={<>What competitors post on Instagram compared with us, the ads they run, and AI ideas for models, posts and videos written from it. Only public business accounts can be read, through Meta&apos;s own service. Ads come from Meta&apos;s Ad Library, which gives only the ads also shown in the United Kingdom or the European Union. Posts on Facebook Pages are not read: Meta gives those only to apps it has approved.</>}
    >
      <Competitors from="/creative/competitors" message={q.cx} />
    </Shell>
  );
}
