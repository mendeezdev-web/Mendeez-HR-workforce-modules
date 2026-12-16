/**
 * One call to the GTech web API at a time, per server.
 *
 * The API answers a single request in seconds but fails both when two overlap (measured 2026-12-17: two four-day
 * BillWiseSales reads side by side both died after 70 s; the same two one after another took 12 s and 10 s).
 * Every caller of that API goes through here. A failed call does not hold up the ones behind it.
 */
let tail: Promise<unknown> = Promise.resolve();

export function glSerial<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn);
  tail = run.catch(() => undefined);
  return run;
}
