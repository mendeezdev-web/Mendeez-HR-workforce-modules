import Link from "next/link";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveUserAction, setActiveAction } from "@/lib/actions/access";
import { Shell } from "@/components/shell";
import { MODULES, directory, requireModule } from "@/lib/access";
import { ROLES } from "@/lib/access-roles";
import { ASSIGNABLE_ROLES } from "@/lib/access-store";
import { SHOPS } from "@/lib/shops";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  "bad-email": "Enter a valid email address.",
  "bad-role": "Choose a role from the list.",
  "outlet-needs-shop": "An outlet role must be locked to one shop.",
  owner: "The owner account is set by LOGIN_EMAIL and cannot be changed here.",
  save: "That change was not saved. Try again.",
};

const shopName = (code: string) => (code ? SHOPS.find((s) => s.code === code)?.name || code : "Head office");
const titleOf = (id: string) => MODULES.find((m) => m.id === id)?.title || id;

export default async function AccessPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; ok?: string; page?: string }>;
}) {
  const email = await requireModule("access");
  const q = await searchParams;
  const people = slicePage(directory(), readPage(q.page));
  const error = q.e ? ERRORS[q.e] || "That change was not saved." : "";

  return (
    <Shell title="Access" email={email}>
      <p className="text-sm text-muted-foreground">
        Who can sign in, and which screens they open. Each person has one role, and the role decides the screens. An outlet
        login is locked to its shop and never sees head-office screens. A change applies right away.
      </p>
      <p className="mt-2 text-sm">
        <Link href="/config" className="underline">Edit the saved settings (targets, capacity, policies, planning inputs)</Link>
      </p>
      {error ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{error}</p> : null}
      {q.ok ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">Saved.</p> : null}

      <form action={saveUserAction} className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 grid gap-3">
        <p className="text-sm font-medium">Add a person, or change their role and outlet</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input name="email" type="email" required placeholder="Email" />
          <Input name="name" placeholder="Name (optional)" />
          <FieldSelect name="role" defaultValue={ASSIGNABLE_ROLES[0]} options={ASSIGNABLE_ROLES.map((r) => ({ value: r, label: ROLES[r].label }))} />
        </div>
        <FieldSelect name="shop" defaultValue="head" options={[{ value: "head", label: "Head office" }, ...SHOPS.map((s) => ({ value: s.code, label: `${s.name} only` }))]} />
        <Button className="w-fit" type="submit">Save</Button>
      </form>

      <ul className="mt-4 grid gap-2">
        {people.rows.map((p) => (
          <li key={p.email} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium">{p.email}{p.name ? ` · ${p.name}` : ""}</p>
                <p className="text-muted-foreground mt-1">
                  {p.role === "owner" ? "Owner (set by LOGIN_EMAIL)" : ROLES[p.role as keyof typeof ROLES]?.label || p.role} · {shopName(p.shop)} · {p.active ? "Active" : "Off"}
                </p>
                <p className="text-muted-foreground mt-1 text-xs">{p.modules.map(titleOf).join(", ") || "No screens"}</p>
              </div>
              {p.role === "owner" ? null : (
                <form action={setActiveAction}>
                  <input type="hidden" name="email" value={p.email} />
                  <input type="hidden" name="active" value={p.active ? "off" : "on"} />
                  <Button type="submit" variant="outline" size="sm">{p.active ? "Turn off" : "Turn on"}</Button>
                </form>
              )}
            </div>
            {p.role === "owner" || p.role === "aisha" ? null : (
              <form action={saveUserAction} className="mt-3 flex flex-wrap items-center gap-2">
                <input type="hidden" name="email" value={p.email} />
                <input type="hidden" name="name" value={p.name} />
                <input type="hidden" name="active" value={p.active ? "on" : "off"} />
                <FieldSelect name="role" defaultValue={p.role} options={ASSIGNABLE_ROLES.map((r) => ({ value: r, label: ROLES[r].label }))} />
                <FieldSelect name="shop" defaultValue={p.shop || "head"} options={[{ value: "head", label: "Head office" }, ...SHOPS.map((s) => ({ value: s.code, label: `${s.name} only` }))]} />
                <Button type="submit" variant="outline" size="sm">Change</Button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <Pager {...people} href={(n) => pageHref("/access", { e: q.e }, n)} />

      <section className="mt-8">
        <h2 className="text-base font-medium">Roles and the screens they open</h2>
        <p className="text-sm text-muted-foreground mt-1">Set in lib/access-roles.ts. Changing a role changes everyone who has it.</p>
        <ul className="mt-3 grid gap-2">
          {ASSIGNABLE_ROLES.map((r) => (
            <li key={r} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 px-4 py-3 text-sm">
              <p className="font-medium">{ROLES[r].label}</p>
              <p className="text-muted-foreground mt-1">{ROLES[r].modules.map(titleOf).join(", ")}</p>
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}
