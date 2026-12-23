// HR > Policies: the leave policy (types, days, rules, off days, holidays) and the pay-cut policy. The numbers here
// drive leave requests, the month sheet and the pay cuts; nothing is fixed in code.
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Flash, dayText } from "@/components/hr/people-ui";
import { addHolidayAction, removeHolidayAction, saveLeavePolicyAction, savePayCutPolicyAction } from "@/lib/actions/hr-people";
import { getPolicy } from "@/lib/live/hr-docs";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Num({ id, name, label, value, step = "1", hint }: { id: string; name: string; label: string; value: number; step?: string; hint?: string }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={name} type="number" step={step} min={0} defaultValue={value} required />
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

export async function Policies({ e, ok }: { e?: string; ok?: string }) {
  const policy = await getPolicy();
  const c = policy.pay_cut;
  const types = policy.leave_types;
  return (
    <div className="mt-4 grid gap-4">
      <Flash e={e} ok={ok} />
      {policy.updated_at ? <p className="text-xs text-muted-foreground">Last changed {policy.updated_at.slice(0, 10)}{policy.updated_by ? ` by ${policy.updated_by}` : ""}. New numbers apply to requests and months from now on; leave already approved stays as it is.</p> : <p className="text-xs text-muted-foreground">These are the starting numbers. Change them to match the company policy and save.</p>}

      <form action={saveLeavePolicyAction}>
        <Card>
          <CardContent className="grid gap-4">
            <input type="hidden" name="count" value={types.length} />
            <h2 className="text-sm font-medium">Leave policy</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Days a year</TableHead>
                  <TableHead>Paid</TableHead>
                  <TableHead>Half days</TableHead>
                  <TableHead>Pro-rata</TableHead>
                  <TableHead>Notice (days)</TableHead>
                  <TableHead>At most (days)</TableHead>
                  <TableHead>Note shown to staff</TableHead>
                  <TableHead>Remove</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...types, null].map((t, i) => (
                  <TableRow key={t?.id || "new"} className="align-top">
                    <TableCell>
                      <input type="hidden" name={`lt${i}_id`} value={t?.id || ""} />
                      <Input name={`lt${i}_name`} defaultValue={t?.name || ""} placeholder={t ? "" : "New type, e.g. Maternity leave"} maxLength={40} aria-label="Type name" className="h-8 min-w-40" />
                    </TableCell>
                    <TableCell><Input name={`lt${i}_days`} type="number" step="0.5" min={0} defaultValue={t?.days ?? 0} aria-label="Days a year" className="h-8 w-20" /></TableCell>
                    {/* key: a Checkbox keeps its own state, so it is drawn again when the saved value changes */}
                    <TableCell><Checkbox key={String(t?.paid)} name={`lt${i}_paid`} defaultChecked={t ? t.paid : true} aria-label="Paid" /></TableCell>
                    <TableCell><Checkbox key={String(t?.half_ok)} name={`lt${i}_half`} defaultChecked={t ? t.half_ok : true} aria-label="Half days allowed" /></TableCell>
                    <TableCell><Checkbox key={String(t?.prorate)} name={`lt${i}_prorate`} defaultChecked={t ? t.prorate : false} aria-label="Pro-rata in the first year" /></TableCell>
                    <TableCell><Input name={`lt${i}_notice`} type="number" min={0} defaultValue={t?.notice_days ?? 0} aria-label="Notice days" className="h-8 w-16" /></TableCell>
                    <TableCell><Input name={`lt${i}_maxrun`} type="number" min={0} defaultValue={t?.max_run ?? 0} aria-label="Most days at a time" className="h-8 w-16" /></TableCell>
                    <TableCell><Input name={`lt${i}_note`} defaultValue={t?.note || ""} maxLength={200} aria-label="Note" className="h-8 min-w-56" /></TableCell>
                    <TableCell>{t ? <Checkbox name={`lt${i}_remove`} aria-label="Remove this type" /> : null}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-xs text-muted-foreground">
              Days a year only count for paid types; an unpaid type has no balance. Pro-rata gives a person who joined this year days in proportion to the months left. Notice is how many days ahead a request must be made (0 = same day). At most is the longest single request (0 = no limit). Keep one unpaid type.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <fieldset className="grid gap-2">
                <legend className="text-sm font-medium">Weekly off days</legend>
                <div className="flex flex-wrap gap-3 text-sm">
                  {DAYS.map((d, i) => (
                    <Label key={d} className="gap-1.5 leading-normal font-normal"><Checkbox key={String(policy.week_off.includes(i))} name={`off${i}`} defaultChecked={policy.week_off.includes(i)} /> {d}</Label>
                  ))}
                </div>
                <span className="text-xs text-muted-foreground">Off days and the holidays below are never counted as leave.</span>
              </fieldset>
              <Num id="p-back" name="backdate" label="Days back a person may ask for leave" value={policy.backdate_days} hint="Older than this, only HR can add it." />
            </div>
            <Button type="submit" className="w-fit">Save leave policy</Button>
          </CardContent>
        </Card>
      </form>

      <section>
        <Card>
          <CardContent className="grid gap-3">
            <h2 className="text-sm font-medium">Holidays ({policy.holidays.length})</h2>
            <form action={addHolidayAction} className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="h-date">Date</Label>
                <Input id="h-date" name="date" type="date" required className="w-44" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="h-name">Name</Label>
                <Input id="h-name" name="name" required maxLength={60} className="w-64" placeholder="Eid ul Fitr" />
              </div>
              <Button type="submit" variant="outline">Add holiday</Button>
            </form>
            {policy.holidays.length ? (
              <ul className="grid gap-1 text-sm">
                {policy.holidays.map((h) => (
                  <li key={h.date} className="flex items-center justify-between gap-3 rounded-md px-1 py-0.5 hover:bg-muted/50">
                    <span><span className="tabular-nums">{dayText(h.date)} {h.date.slice(0, 4)}</span> · {h.name}</span>
                    <form action={removeHolidayAction}>
                      <input type="hidden" name="date" value={h.date} />
                      <Button type="submit" size="sm" variant="ghost">Remove</Button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No holidays listed yet. Add the year&apos;s public holidays so they are not counted as leave or as absent days.</p>}
          </CardContent>
        </Card>
      </section>

      <form action={savePayCutPolicyAction}>
        <Card>
          <CardContent className="grid gap-4">
            <h2 className="text-sm font-medium">Pay-cut policy</h2>
            <p className="text-xs text-muted-foreground">
              A day&apos;s pay is gross divided by the days in a month. The cuts below are worked out for each person on HR &gt; Pay items from the month sheet (phone check-ins, days HR marked, approved leave), or from the payroll file&apos;s own late and absent days when nothing was recorded. HR looks at them, then posts them as pay items.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Num id="c-div" name="divisor" label="Days in a month for the daily rate" value={c.divisor} />
              <div className="grid gap-1.5">
                <Label htmlFor="c-shift">Shift starts</Label>
                <Input id="c-shift" name="shift_start" defaultValue={c.shift_start} required pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" placeholder="10:00" />
                <span className="text-xs text-muted-foreground">A person&apos;s HR file can set its own.</span>
              </div>
              <Num id="c-grace" name="late_grace_mins" label="Grace (minutes)" value={c.late_grace_mins} hint="Not late until after this." />
              <Num id="c-half" name="half_day_after_mins" label="Half day after (minutes late)" value={c.half_day_after_mins} />
              <Num id="c-lpc" name="lates_per_cut" label="Late days that make one cut" value={c.lates_per_cut} hint="0 = lates are never cut." />
              <Num id="c-lcd" name="late_cut_days" label="Days of pay per group of late days" value={c.late_cut_days} step="0.25" />
              <Num id="c-abs" name="absent_cut_days" label="Days of pay per absent day" value={c.absent_cut_days} step="0.25" hint="2 = a double cut for absence without leave." />
              <Num id="c-hd" name="half_day_cut_days" label="Days of pay per half day" value={c.half_day_cut_days} step="0.25" />
              <Num id="c-ul" name="unpaid_leave_cut_days" label="Days of pay per unpaid leave day" value={c.unpaid_leave_cut_days} step="0.25" />
              <Num id="c-cap" name="max_cut_pct" label="Most that can be cut (% of gross)" value={c.max_cut_pct} hint="Protects a person from a cut that is too large." />
            </div>
            <p className="text-xs text-muted-foreground">
              Example with these numbers: gross Rs 30,000 is Rs {Math.round(30000 / (c.divisor || 30)).toLocaleString("en-PK")} a day. {c.lates_per_cut ? `Every ${c.lates_per_cut} late days cost ${c.late_cut_days} day. ` : ""}Each absent day costs {c.absent_cut_days} day{c.absent_cut_days === 1 ? "" : "s"}.
            </p>
            <Button type="submit" className="w-fit">Save pay-cut policy</Button>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
