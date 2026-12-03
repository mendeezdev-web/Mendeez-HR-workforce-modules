// Counts sign-in attempts per key (the email address), so a password or the 6-digit code cannot be guessed one attempt
// after another. Each attempt is counted before it is checked, so parallel requests cannot all pass the check before any
// of them is counted. After MAX_ATTEMPTS inside WINDOW_MS, the key is locked until the window ends. A success clears the
// count.
//
// The counts live in this server process. A restart clears them, and a host that runs several instances keeps a count
// per instance. That is enough to stop one-at-a-time guessing from a single client; a shared store is the next step.
//
// Memory is bounded. Expired keys are swept about once a minute, and when MAX_KEYS keys are being tracked, new keys are
// refused (fail closed) until old ones expire. A flood of made-up emails can therefore block new sign-ins for a window.

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 8;
const MAX_KEYS = 10_000;
const SWEEP_EVERY_MS = 60_000;

type Entry = { count: number; since: number };

const attempts = new Map<string, Entry>();
let lastSweep = 0;

function sweep(now: number) {
  if (now - lastSweep < SWEEP_EVERY_MS) return;
  lastSweep = now;
  for (const [key, hit] of attempts) {
    if (now - hit.since > WINDOW_MS) attempts.delete(key);
  }
}

function current(key: string, now: number): Entry | undefined {
  const hit = attempts.get(key);
  if (!hit) return undefined;
  if (now - hit.since > WINDOW_MS) {
    attempts.delete(key);
    return undefined;
  }
  return hit;
}

export function isLocked(key: string): boolean {
  return (current(key, Date.now())?.count ?? 0) >= MAX_ATTEMPTS;
}

/**
 * Counts one attempt, before the attempt is checked. Returns false, and counts nothing, when the key is already locked
 * or when the map is full of other keys. Callers must not check the attempt when this returns false.
 */
export function tryAttempt(key: string): boolean {
  const now = Date.now();
  sweep(now);
  const hit = current(key, now);
  if (hit) {
    if (hit.count >= MAX_ATTEMPTS) return false;
    hit.count += 1;
    return true;
  }
  if (attempts.size >= MAX_KEYS) return false;
  attempts.set(key, { count: 1, since: now });
  return true;
}

export function clearFailures(key: string): void {
  attempts.delete(key);
}

/** Number of keys currently tracked. For tests. */
export function trackedKeyCount(): number {
  return attempts.size;
}
