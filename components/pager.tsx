import { PAGE_SIZE } from "@/lib/constants";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function readPage(value?: string) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export function slicePage<T>(rows: T[], page: number, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages);
  const start = (current - 1) * size;
  return {
    rows: rows.slice(start, start + size),
    page: current,
    pages,
    total: rows.length,
    from: rows.length ? start + 1 : 0,
    to: Math.min(start + size, rows.length),
  };
}

export function pageHref(path: string, query: Record<string, string | undefined>, page: number, key = "page") {
  const q = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value && name !== key) q.set(name, value);
  }
  if (page > 1) q.set(key, String(page));
  const text = q.toString();
  return text ? `${path}?${text}` : path;
}

export function Pager({
  page,
  pages,
  total,
  from,
  to,
  href,
}: {
  page: number;
  pages: number;
  total: number;
  from: number;
  to: number;
  href: (page: number) => string;
}) {
  if (total <= PAGE_SIZE) return null;
  const link = buttonVariants({ variant: "outline", size: "sm" });
  const quiet = cn(link, "pointer-events-none opacity-50");
  return (
    <nav className="mt-3 flex items-center justify-between gap-3" aria-label="Pages">
      <p className="text-sm text-muted-foreground tabular-nums">{from}–{to} of {total}</p>
      <div className="flex gap-2">
        {page > 1 ? <Link className={link} href={href(page - 1)}>Previous</Link> : <span className={quiet}>Previous</span>}
        <span className="flex h-7 items-center px-1 text-sm tabular-nums text-muted-foreground">{page} / {pages}</span>
        {page < pages ? <Link className={link} href={href(page + 1)}>Next</Link> : <span className={quiet}>Next</span>}
      </div>
    </nav>
  );
}
