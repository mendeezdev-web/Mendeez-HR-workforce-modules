import { API } from "@/lib/constants";

export function shopifyConfigured() {
  return Boolean(process.env.SHOPIFY_API_KEY?.trim());
}

/** Reads from Shopify. A query that would change the store is refused here: those go through lib/live/shopify-write.ts. */
export async function shopifyGraph<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  if (/\bmutation\b/i.test(query)) throw new Error("A change to Shopify must go through the write engine (lib/live/shopify-write.ts)");
  return shopifySend<T>(query, variables);
}

/**
 * The request itself, for reads and writes. Only lib/live/shopify-write.ts may import it (lib/shopify-write-guard.test.ts).
 * It repeats a request only when Shopify says it was too busy to run it, so a write is never sent twice.
 */
export async function shopifySend<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const token = process.env.SHOPIFY_API_KEY?.trim();
  const shop = (process.env.SHOPIFY_STORE_DOMAIN || "mendeez.myshopify.com").replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!token) throw new Error("missing-shopify-key");
  let last = "Shopify did not answer";
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`https://${shop}/admin/api/${API}/graphql.json`, {
      method: "POST",
      headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    const body = (await res.json()) as { data?: T; errors?: { message?: string }[] };
    const throttled = (body.errors || []).some((e) => /throttl/i.test(e.message || ""));
    if (throttled) {
      last = "Shopify is busy";
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    if (!res.ok || body.errors?.length) {
      throw new Error(body.errors?.[0]?.message || `HTTP ${res.status}`);
    }
    if (!body.data) throw new Error("Shopify returned no data");
    return body.data;
  }
  throw new Error(last);
}

export async function shopifyQl(qlq: string): Promise<Record<string, string>[] | null> {
  const token = process.env.SHOPIFY_API_KEY?.trim();
  const shop = (process.env.SHOPIFY_STORE_DOMAIN || "mendeez.myshopify.com").replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!token) return null;
  try {
    const res = await fetch(`https://${shop}/admin/api/2025-10/graphql.json`, {
      method: "POST",
      headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `query { shopifyqlQuery(query: ${JSON.stringify(qlq)}) { parseErrors tableData { columns { name } rows } } }`,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    });
    const body = (await res.json()) as {
      errors?: unknown[];
      data?: { shopifyqlQuery?: { parseErrors?: unknown[]; tableData?: { rows?: Record<string, string>[] } } };
    };
    if (!res.ok || body.errors?.length) return null;
    const q = body.data?.shopifyqlQuery;
    if (!q || (q.parseErrors && q.parseErrors.length) || !q.tableData?.rows) return null;
    return q.tableData.rows;
  } catch {
    return null;
  }
}
