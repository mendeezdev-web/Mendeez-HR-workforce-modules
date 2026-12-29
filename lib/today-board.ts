// Today, the home page, worked out from the feeds Retail today and Retail month already read. Nothing is read here, and
// no sales figure is worked out a second way: a figure is the feed's own, or shops of it added up. Pure.
//
// It runs on the calendar and the month's approved targets. The sale setting's dates are not used, so it carries on when
// a sale ends. The day's target and the pace follow the sale board's rules (lib/live/retail-sale.ts), so the two pages
// agree.
import { MONTH_NAMES, SHOPS, TODAY_FIRST_HOUR, TODAY_PATTERN_WEEKS } from "@/lib/constants";
import type { TodayBoard, TodayHour, TodayInput, TodayShopLine } from "@/lib/types";
import { addDays } from "@/lib/services/dates";

/** A share in whole per cent; null when there is nothing to measure against. */
export function pctOf(part: number, whole: number | null) {
  return whole != null && whole > 0 ? Math.round((100 * part) / whole) : null;
}

export function daysOfMonth(month: string) {
  const out: string[] = [];
  for (let day = `${month}-01`; day.slice(0, 7) === month; day = addDays(day, 1)) out.push(day);
  return out;
}

/** The day's part of a month target: a strong weekday carries more of it. */
export function dayTarget(monthTarget: number, day: string, weights: number[]) {
  const weight = (d: string) => weights[new Date(d + "T00:00:00Z").getUTCDay()] || 1;
  const total = daysOfMonth(day.slice(0, 7)).reduce((sum, d) => sum + weight(d), 0);
  return (monthTarget * weight(day)) / total;
}

/**
 * The usual share of a day's sales in each of the 24 hours: the average of the last eight same weekdays, as the hourly
 * report does it. A day without sales is left out. Null when there is no such day at all.
 */
export function hourPattern(hoursOf: (day: string) => number[], date: string): number[] | null {
  const shares = Array<number>(24).fill(0);
  let days = 0;
  for (let week = 1; week <= TODAY_PATTERN_WEEKS; week++) {
    const hours = hoursOf(addDays(date, -7 * week));
    const total = hours.reduce((sum, v) => sum + v, 0);
    if (total <= 0) continue;
    days++;
    hours.forEach((v, h) => (shares[h] += v / total));
  }
  return days ? shares.map((v) => v / days) : null;
}

/** What 24 hourly figures add up to at a moment of the day, the running hour counted by its minutes. */
export function upTo(hours: number[], now: number) {
  return hours.reduce((sum, v, h) => sum + v * Math.min(1, Math.max(0, now - h)), 0);
}

const clock = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const add = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((sum, row) => sum + pick(row), 0);
/** Two figures together, or null when either is missing: half a total would read as the whole. */
const both = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : a + b);

export function buildToday(input: TodayInput): TodayBoard {
  const { today, now, codes, weights } = input;
  const month = today.slice(0, 7);
  const monthDays = daysOfMonth(month);
  const left = monthDays.filter((day) => day > today).length;
  const before = monthDays.filter((day) => day < today);
  const scoped = codes != null;
  const inView = (loc: string) => !codes || codes.includes(loc);
  const shopTargets = input.targets.state === "ok" ? input.targets.shops : {};
  const onlineMonthTarget = input.targets.state === "ok" && !scoped && input.targets.online > 0 ? input.targets.online : null;

  // Every shop is listed, with 0 when it has not sold. A location in the feeds that is not in the shop list counts too,
  // or the totals would not match Retail today.
  const names = new Map<string, string>(SHOPS.map((shop) => [shop.code, shop.name]));
  for (const row of [...(input.retail?.shops || []), ...(input.month?.shops || [])]) if (!names.has(row.loc)) names.set(row.loc, row.name);
  const all = [...names].map(([code, name]) => {
    const day = input.retail?.shops.find((row) => row.loc === code);
    const mtd = input.month?.shops.find((row) => row.loc === code);
    const target = shopTargets[code] > 0 ? shopTargets[code] : null;
    const targetOn = (d: string) => (target && weights ? dayTarget(target, d, weights) : null);
    const net = day?.net || 0;
    const monthNet = mtd?.net || 0;
    const toYesterdayTarget = target && weights ? add(before, (d) => targetOn(d)!) : 0;
    return { code, name, day, target, targetOn, net, monthNet, toYesterday: monthNet - net, toYesterdayTarget, pace: input.retail && input.month ? pctOf(monthNet - net, toYesterdayTarget) : null };
  });
  // the place among all shops by pace, also for a login that sees only its own shop's figures
  const ranked = all.filter((shop) => shop.pace != null).sort((a, b) => b.pace! - a.pace!).map((shop) => shop.code);
  const mine = all.filter((shop) => inView(shop.code));
  const withTarget = mine.filter((shop) => shop.target);
  const shopsMonthTarget = withTarget.length ? add(withTarget, (shop) => shop.target!) : null;
  // rounded shop by shop, as the shops are shown, so the list adds up to the total
  const todayTargetOf = (shop: (typeof mine)[number]) => (shop.target && weights ? Math.round(shop.targetOn(today)!) : null);
  const shopsDayTarget = withTarget.length && weights ? add(withTarget, (shop) => todayTargetOf(shop)!) : null;
  const need = (target: number | null, net: number) => (target && left ? Math.round(Math.max(0, target - net) / left) : null);
  const figure = (net: number, target: number | null) => ({ net, target, pct: pctOf(net, target) });

  const dayNet = add(mine, (shop) => shop.net);
  const monthNet = add(mine, (shop) => shop.monthNet);
  const shopsToday = input.retail
    ? { ...figure(dayNet, shopsDayTarget), bills: add(mine, (s) => s.day?.bills || 0), units: add(mine, (s) => s.day?.units || 0), returns: add(mine, (s) => s.day?.returns || 0) }
    : null;
  const shopsMonth = input.month
    ? {
        ...figure(monthNet, shopsMonthTarget),
        pace: input.retail ? pctOf(monthNet - dayNet, add(mine, (shop) => shop.toYesterdayTarget)) : null,
        need: need(shopsMonthTarget, monthNet),
        togo: shopsMonthTarget ? Math.max(0, shopsMonthTarget - monthNet) : null,
      }
    : null;

  // online has no weekday pattern of its own: its month target is spread evenly, as on Retail month
  const onlineDayTarget = onlineMonthTarget ? Math.round(onlineMonthTarget / monthDays.length) : null;
  const onlineHoursOf = (day: string) => input.onlineHours?.days[day]?.hours || Array<number>(24).fill(0);
  const placed = scoped ? null : input.onlineHours?.days[today];
  const onlineToday = placed ? { ...figure(Math.round(add(placed.hours, (v) => v)), onlineDayTarget), orders: placed.orders } : null;
  const booked = !scoped && input.online ? input.online.filter((row) => row.day.slice(0, 7) === month && row.day <= today) : null;
  const onlineMonth = booked
    ? { ...figure(Math.round(add(booked, (row) => row.net)), onlineMonthTarget), orders: add(booked, (row) => row.orders), pace: onlineMonthTarget ? pctOf(add(booked, (row) => row.net), (onlineMonthTarget / monthDays.length) * (before.length + 1)) : null }
    : null;
  const total = (shops: { net: number; target: number | null } | null, online: { net: number; target: number | null } | null) => (shops && online ? figure(shops.net + online.net, both(shops.target, online.target)) : null);

  const days = input.days?.filter((row) => inView(row.loc) && row.day.slice(0, 7) === month && row.day <= today) ?? null;
  const targetOnDay = (day: string) => (withTarget.length && weights ? Math.round(add(withTarget, (shop) => shop.targetOn(day)!)) : null);
  const yesterday = addDays(today, -1);
  const yesterdayOf = (code?: string) => {
    const rows = input.days?.filter((row) => row.day === yesterday && (code ? row.loc === code : inView(row.loc)));
    if (!rows) return null;
    // on the 1st, yesterday belongs to a month whose targets are not in hand here
    const target = yesterday.slice(0, 7) !== month ? null : code ? mine.find((shop) => shop.code === code)?.targetOn(yesterday) ?? null : targetOnDay(yesterday);
    return figure(add(rows, (row) => row.net), target == null ? null : Math.round(target));
  };

  const lines: TodayShopLine[] = mine
    .map((shop) => ({
      code: shop.code,
      name: shop.name,
      today: { ...figure(shop.net, todayTargetOf(shop)), bills: shop.day?.bills || 0 },
      month: { ...figure(shop.monthNet, shop.target), pace: shop.pace, need: input.month ? need(shop.target, shop.monthNet) : null },
      yesterday: yesterdayOf(shop.code),
      rank: ranked.indexOf(shop.code) + 1 || null,
    }))
    .sort((a, b) => b.today.net - a.today.net || b.month.net - a.month.net || a.name.localeCompare(b.name));

  return {
    day: today,
    now,
    monthLabel: `${MONTH_NAMES[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`,
    left,
    scoped,
    targetState: input.targets.state === "ok" && !withTarget.length ? "none" : input.targets.state,
    today: { shops: shopsToday, online: onlineToday, total: total(shopsToday, onlineToday) },
    month: { shops: shopsMonth, online: onlineMonth, total: total(shopsMonth, onlineMonth) },
    yesterday: yesterdayOf(),
    hours: input.bills ? hourRows(input, inView, onlineHoursOf, shopsDayTarget, onlineToday ? onlineDayTarget : null) : null,
    days: days
      ? monthDays
          .filter((day) => day <= today)
          .map((day) => {
            const rows = days.filter((row) => row.day === day);
            // today's bar is the figure at the top of the page, not an older copy of it
            const fresh = day === today && shopsToday;
            return { day, net: fresh ? shopsToday.net : add(rows, (row) => row.net), target: targetOnDay(day), bills: fresh ? shopsToday.bills : add(rows, (row) => row.bills) };
          })
      : null,
    shops: input.retail || input.month ? lines : null,
    unread: [
      !input.retail && "today's shop sales",
      !input.month && "the month's shop sales",
      !scoped && !input.onlineHours && "today's online orders",
      !scoped && !input.online && "the month's online sales",
      input.targets.state === "unread" && "the targets",
      input.targets.state === "ok" && !weights && "how the target spreads over the week",
      !input.bills && "the sales by the hour",
      !input.days && "the day-by-day sales",
    ].filter((item): item is string => Boolean(item)),
  };
}

function hourRows(input: TodayInput, inView: (loc: string) => boolean, onlineHoursOf: (day: string) => number[], shopsTarget: number | null, onlineTarget: number | null): TodayBoard["hours"] {
  const { today, now } = input;
  const byDay = new Map<string, number[]>();
  for (const row of input.bills || []) {
    if (!inView(row.loc) || row.hour < 0 || row.hour > 23) continue;
    if (!byDay.has(row.day)) byDay.set(row.day, Array<number>(24).fill(0));
    byDay.get(row.day)![row.hour] += row.sales;
  }
  const shopHours = (day: string) => byDay.get(day) || Array<number>(24).fill(0);
  const withOnline = input.codes == null && input.onlineHours != null;
  const lastWeek = addDays(today, -7);
  const last = shopHours(lastWeek).map((v, h) => v + (withOnline ? onlineHoursOf(lastWeek)[h] : 0));

  // The pace line is only drawn whole: with one part's target or pattern missing it would sit too low.
  const shopPattern = hourPattern(shopHours, today);
  const onlinePattern = withOnline ? hourPattern(onlineHoursOf, today) : null;
  const pace =
    shopsTarget != null && shopPattern && (!withOnline || (onlineTarget != null && onlinePattern))
      ? shopPattern.map((share, h) => share * shopsTarget + (withOnline ? onlinePattern![h] * onlineTarget! : 0))
      : null;

  const rows: TodayHour[] = [];
  for (let from = 0; from < 24; from = from ? from + 1 : TODAY_FIRST_HOUR) {
    const to = from ? from + 1 : TODAY_FIRST_HOUR;
    const sum = (hours: number[]) => Math.round(add(hours.slice(from, to), (v) => v));
    rows.push({
      hour: from,
      label: from ? clock(from) : `Before ${clock(to)}`,
      shops: sum(shopHours(today)),
      online: withOnline ? sum(onlineHoursOf(today)) : 0,
      lastWeek: sum(last),
      target: pace ? sum(pace) : null,
    });
  }
  return { rows, withOnline, targetNow: pace ? Math.round(upTo(pace, now)) : null, lastWeekNow: Math.round(upTo(last, now)), lastWeekDay: lastWeek };
}
