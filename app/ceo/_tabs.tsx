import { CEO_TABS } from "@/lib/constants";
import { LinkTabs } from "@/components/link-tabs";

/** The tab row at the top of every CEO room page. */
export function CeoTabs({ current }: { current: (typeof CEO_TABS)[number]["href"] }) {
  return <LinkTabs label="CEO room" className="mt-0 mb-4" items={CEO_TABS.map((t) => ({ href: t.href, label: t.label, current: t.href === current }))} />;
}
