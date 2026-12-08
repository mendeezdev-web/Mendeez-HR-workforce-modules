import sql, { type ConnectionPool } from "mssql";
import { getConfig } from "@/lib/config";
import { sqlLabel, timed } from "@/lib/services/timing";

let poolPromise: Promise<ConnectionPool> | null = null;

/**
 * Makes every `pool.request().query(...)` write a timing line (lib/services/timing.ts). Done on the pool, so the
 * feeds that call `getPool()` directly are timed too. The time includes waiting for a free connection: with two
 * connections at most, a query queued behind another one shows that wait.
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
        },
        // Two connections at most, so the ERP is never crowded. Idle connections are kept 2 minutes (was 10 s): a page
        // opened a little after the last one reuses the open connection instead of logging in to the SQL Server again.
        pool: { max: 2, min: 0, idleTimeoutMillis: 120000 },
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
