// A network gate for the highest logins. ADMIN_SIGNIN_IPS is a comma list of addresses and IPv4 ranges (CIDR), for example
// "203.0.113.7, 198.51.100.0/24". When it is set, the owner and tech-master logins can sign in only from those addresses.
// When it is empty there is no gate, so setting it is the owner's decision (an office or VPN address that does not change).

export type Gate = { exact: Set<string>; ranges: { base: number; mask: number }[] };

const v4 = (ip: string): number | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
};

export function parseGate(list: string | undefined): Gate | null {
  const items = String(list ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!items.length) return null;
  const gate: Gate = { exact: new Set(), ranges: [] };
  for (const item of items) {
    const [addr, bits] = item.split("/");
    const base = v4(addr);
    if (bits !== undefined && base !== null) {
      const n = Number(bits);
      if (!Number.isInteger(n) || n < 0 || n > 32) continue;
      const mask = n === 0 ? 0 : (~0 << (32 - n)) >>> 0;
      gate.ranges.push({ base: (base & mask) >>> 0, mask });
    } else gate.exact.add(addr);
  }
  return gate;
}

/** True when there is no gate, or the address is on it. An address that cannot be read is refused when there is a gate. */
export function ipAllowed(ip: string, gate: Gate | null): boolean {
  if (!gate) return true;
  const addr = ip.trim().toLowerCase().replace(/^::ffff:/, "");
  if (gate.exact.has(addr)) return true;
  const n = v4(addr);
  return n !== null && gate.ranges.some((r) => ((n & r.mask) >>> 0) === r.base);
}
