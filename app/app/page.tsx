import Link from "next/link";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/actions/login";
import { NAV_GROUPS } from "@/lib/constants";
import { navFor, shopLock } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

export default async function PhoneHome() {
  const email = await requireUser();
  const shop = shopByCode(shopLock(email));
  const items = navFor(email);
  // the same order as the sidebar
  const links = NAV_GROUPS.flatMap((group) => group.ids.flatMap((id) => items.filter((item) => item.id === id)));

  return (
    <main className="min-h-screen bg-neutral-950 text-white">
      <div className="mx-auto max-w-md px-5 py-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <img src="/brand/logo.png" alt="Mendeez" className="h-4 w-auto invert" />
            <h1 className="mt-3 text-2xl font-semibold">Phone</h1>
            <p className="mt-1 text-sm text-neutral-400">{shop ? shop.name : email}</p>
          </div>
          <form action={logout}>
            <Button variant="outline" type="submit">Sign out</Button>
          </form>
        </div>
        <p className="mt-4 text-sm text-neutral-400">The same live screens. A shop login sees only that shop.</p>
        <div className="mt-6 grid gap-3">
          {links.map((item) => (
            <Link key={item.id} href={item.href} className="rounded-2xl bg-white text-neutral-950 px-4 py-4 text-lg font-medium">
              {item.title}
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
