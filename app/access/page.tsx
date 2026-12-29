import { Info } from "@/components/info";
import { ACCESS_ERRORS, MODULES, ROLES, SHOPS } from "@/lib/constants";
import Link from "next/link";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { saveUserAction, setActiveAction } from "@/lib/actions/access";
import { Shell } from "@/components/shell";
import { directory, person, requireModule } from "@/lib/access";
import { mayGrant } from "@/lib/access-grants";
import { ASSIGNABLE_ROLES } from "@/lib/access-store";

export const dynamic = "force-dynamic";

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
  const me = { email, role: person(email)?.role || "" };
  // a role that opens this screen is offered only to the people who may give it
  const roles = ASSIGNABLE_ROLES.filter((r) => mayGrant(me, null, r));
  const error = q.e ? ACCESS_ERRORS[q.e] || "That change was not saved." : "";

  return (
    <Shell title="Access" email={email} info={<>Who can sign in, and which screens they open. Each person has one role, and the role decides the screens. An outlet login is locked to its shop and never sees head-office screens. A change applies right away, is written to the change log, and is sent to Ata. Only Ata or the owner gives or changes a role that opens this screen.</>}>
      
      <p className="mt-2 text-sm">
        <Link href="/config" className="underline">Edit the saved settings (targets, capacity, policies, planning inputs)</Link>
      </p>
      {error ? <Card className="mt-4"><CardContent>{error}</CardContent></Card> : null}
      {q.ok ? <Card className="mt-4"><CardContent>Saved.</CardContent></Card> : null}

      <form action={saveUserAction} className="mt-4">
        <Card>
          <CardContent className="grid gap-3">
            <p className="text-sm font-medium">Add a person, or change their role and outlet</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input name="email" type="email" required placeholder="Email" />
              <Input name="name" placeholder="Name (optional)" />
              <FieldSelect name="role" defaultValue={roles[0]} options={roles.map((r) => ({ value: r, label: ROLES[r].label }))} />
            </div>
            <FieldSelect name="shop" defaultValue="head" options={[{ value: "head", label: "Head office" }, ...SHOPS.map((s) => ({ value: s.code, label: `${s.name} only` }))]} />
            <Button className="w-fit" type="submit">Save</Button>
          </CardContent>
        </Card>
      </form>

      <ul className="mt-4 grid gap-2">
        {people.rows.map((p) => (
          <li key={p.email}>
            <Card className="py-0">
              <CardContent className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{p.email}{p.name ? ` · ${p.name}` : ""}</p>
                    <p className="text-muted-foreground mt-1">
                      {p.role === "owner" ? "Owner (set by LOGIN_EMAIL)" : ROLES[p.role as keyof typeof ROLES]?.label || p.role} · {shopName(p.shop)} · {p.active ? "Active" : "Off"}
                    </p>
                    <p className="text-muted-foreground mt-1 text-xs">{p.modules.map(titleOf).join(", ") || "No screens"}</p>
                  </div>
                  {p.role === "owner" || !mayGrant(me, p.role, null) ? null : (
                    <form action={setActiveAction}>
                      <input type="hidden" name="email" value={p.email} />
                      <input type="hidden" name="active" value={p.active ? "off" : "on"} />
                      <Button type="submit" variant="outline" size="sm">{p.active ? "Turn off" : "Turn on"}</Button>
                    </form>
                  )}
                </div>
                {p.role === "owner" || p.role === "aisha" || !mayGrant(me, p.role, null) ? null : (
                  <form action={saveUserAction} className="mt-3 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="email" value={p.email} />
                    <input type="hidden" name="name" value={p.name} />
                    <input type="hidden" name="active" value={p.active ? "on" : "off"} />
                    <FieldSelect name="role" defaultValue={p.role} options={roles.map((r) => ({ value: r, label: ROLES[r].label }))} />
                    <FieldSelect name="shop" defaultValue={p.shop || "head"} options={[{ value: "head", label: "Head office" }, ...SHOPS.map((s) => ({ value: s.code, label: `${s.name} only` }))]} />
                    <Button type="submit" variant="outline" size="sm">Change</Button>
                  </form>
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Pager {...people} href={(n) => pageHref("/access", { e: q.e }, n)} />

      <section className="mt-8">
        <h2 className="text-base font-medium">Roles and the screens they open{" "}<Info>Set in lib/access-roles.ts. Changing a role changes everyone who has it.</Info></h2>
        <ul className="mt-3 grid gap-2">
          {ASSIGNABLE_ROLES.map((r) => (
            <li key={r}>
              <Card className="py-0">
                <CardContent className="px-4 py-3">
                  <p className="font-medium">{ROLES[r].label}</p>
                  <p className="text-muted-foreground mt-1">{ROLES[r].modules.map(titleOf).join(", ")}</p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}
