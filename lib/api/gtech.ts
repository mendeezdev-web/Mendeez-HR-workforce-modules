import sql, { type ConnectionPool } from "mssql";
import { getConfig } from "@/lib/config";
import { sqlLabel, timed } from "@/lib/services/timing";

let poolPromise: Promise<ConnectionPool> | null = null;

/**
 * Makes every `pool.request().query(...)` write a timing line (lib/services/timing.ts). Done on the pool, so the
 * feeds that call `getPool()` directly are timed too. The time includes waiting for a free connection: a query queued
 * behind others (the pool has poolMax() connections) shows that wait.
 */
function withTiming(pool: ConnectionPool): ConnectionPool {
  const makeRequest = pool.request.bind(pool);
  pool.request = () => {
    const request = makeRequest();
    const query = request.query.bind(request) as (...args: unknown[]) => unknown;
    (request as unknown as { query: (...args: unknown[]) => unknown }).query = (...args: unknown[]) => {
      // a callback-style call returns nothing to time; leave it as it was
      if (typeof args[args.length - 1] === "function") return query(...args);
      const text = Array.isArray(args[0]) ? (args[0] as string[]).join("?") : args[0];
      return timed("sql", () => sqlLabel(text), () => query(...args) as Promise<unknown>);
    };
    return request;
  };
  return pool;
}

/**
 * Connections per server. 4 by default (was 2: pages queued behind each other and behind the scheduled rebuilds).
 * Set GTECH_POOL_MAX (1-8) to change it without a code change. Each running server keeps its own pool, so the ERP sees
 * this number times the servers running at once.
 */
export function poolMax() {
  const n = Number(process.env.GTECH_POOL_MAX);
  return Number.isInteger(n) && n >= 1 && n <= 8 ? n : 4;
}

export function dbConfigured() {
  return getConfig().db !== null;
}

export function getPool() {
  const db = getConfig().db;
  if (!db) throw new Error("missing-db-env");
  if (!poolPromise) {
    poolPromise = sql
      .connect({
        server: db.host,
        port: db.port,
        user: db.user,
        password: db.password,
        database: "Mandees2021",
        connectionTimeout: 20000,
        requestTimeout: 45000,
        // Encryption is off unless DB_ENCRYPT=true (see lib/config.ts): the SQL Server may not offer TLS.
        options: {
          encrypt: db.encrypt,
          trustServerCertificate: db.trustServerCertificate,
          // The server's TLS only works at security level 0 and Node refuses to put an IP address in the TLS server name
          // (tested 2026-12-17): DB_TLS_LEGACY=true gives the handshake what it needs. Off by default.
          ...(db.encrypt && db.tlsLegacy ? { serverName: "gtech-erp", cryptoCredentialsDetails: { minVersion: "TLSv1.2", ciphers: "DEFAULT@SECLEVEL=0" } } : {}),
        } as never,
        // A few connections at most (poolMax), so the ERP is never crowded. Idle connections are kept 2 minutes (was
        // 10 s): a page opened a little after the last one reuses the open connection instead of logging in again.
        pool: { max: poolMax(), min: 0, idleTimeoutMillis: 120000 },
      })
      .then(withTiming)
      .catch((e: unknown) => {
        poolPromise = null;
        throw e;
      });
  }
  return poolPromise;
}

/**
 * Runs one round trip of several SELECTs. Recordsets come back in statement order.
 * Used by the screens that used to read a nightly JSON feed: the numbers are now
 * asked of GTech when the page opens.
 */
export async function gtechBatch(sqlText: string, timeoutMs = 90_000): Promise<Record<string, unknown>[][]> {
  const pool = await getPool();
  const request = pool.request();
  request.timeout = timeoutMs;
  const result = await request.query(sqlText);
  return (result.recordsets || []) as Record<string, unknown>[][];
}

export async function gtechRows(sqlText: string, timeoutMs = 90_000): Promise<Record<string, unknown>[]> {
  const sets = await gtechBatch(sqlText, timeoutMs);
  return sets[0] || [];
}
