// Counts failed sign-in attempts per key (the email address), so a password or the 6-digit code cannot be guessed
// one attempt after another. After MAX_FAILURES wrong attempts inside WINDOW_MS, the key is locked until the window
// ends. A success clears the count.
//
// The counts live in this server process. A restart clears them, and a host that runs several instances keeps a count
// per instance. That is enough to stop one-at-a-time guessing from a single client; a shared store is the next step.

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 8;

const failures = new Map<string, { count: number; since: number }>();

function current(key: string, now: number) {
  const hit = failures.get(key);
  if (!hit) return undefined;
  if (now - hit.since > WINDOW_MS) {
    failures.delete(key);
    return undefined;
  }
  return hit;
}

export function isLocked(key: string): boolean {
  return (current(key, Date.now())?.count ?? 0) >= MAX_FAILURES;
}

export function recordFailure(key: string): void {
  const now = Date.now();
  const hit = current(key, now);
  if (hit) hit.count += 1;
  else failures.set(key, { count: 1, since: now });
}

export function clearFailures(key: string): void {
  failures.delete(key);
}
