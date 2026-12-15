// Supabase Storage for the Creative Studio pictures. Server-only: uses the service key.
// The bucket is private. Pictures reach a browser only through /api/creative/file, which checks who is asking.
// Every call THROWS on failure, like lib/api/db.ts.
import { STUDIO_BUCKET } from "@/lib/constants";
import { supabaseConfigured } from "@/lib/api/supabase";
import { supabaseBase, supabaseRequest, supabaseServiceAuth } from "@/lib/live/app-config";

export class StorageError extends Error {}

let bucketReady = false;

function objectUrl(path: string) {
  return `${supabaseBase()}/storage/v1/object/${STUDIO_BUCKET}/${path}`;
}

/** Creates the private bucket the first time this server needs it. An existing bucket is fine. */
async function ensureBucket() {
  if (bucketReady) return;
  if (!supabaseConfigured()) throw new StorageError("Supabase is not configured");
  const res = await supabaseRequest(`${supabaseBase()}/storage/v1/bucket`, () => ({
    method: "POST",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json" },
    body: JSON.stringify({ id: STUDIO_BUCKET, name: STUDIO_BUCKET, public: false }),
  }));
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (res.status !== 409 && !/exist/i.test(detail)) throw new StorageError(`bucket create failed (${res.status})`);
  }
  bucketReady = true;
}

/** Saves a file. `timeoutMs` is for a large file (a video): it is sent once with that much time, instead of the usual short tries. */
export async function putFile(path: string, bytes: Buffer, contentType: string, timeoutMs?: number): Promise<void> {
  await ensureBucket();
  const init = (): RequestInit => ({
    method: "POST",
    headers: { ...supabaseServiceAuth(), "Content-Type": contentType, "x-upsert": "true" },
    body: new Uint8Array(bytes),
  });
  const res = timeoutMs ? await fetch(objectUrl(path), { ...init(), cache: "no-store", signal: AbortSignal.timeout(timeoutMs) }) : await supabaseRequest(objectUrl(path), init);
  if (!res.ok) throw new StorageError(`file save failed (${res.status})`);
}

/**
 * An address the browser can read the file from directly for `seconds`, for videos: Supabase serves them in parts, so
 * the player can seek. Give it only to someone already allowed to see the file. `downloadAs` makes it a download.
 */
export async function signedFileUrl(path: string, seconds: number, downloadAs?: string): Promise<string> {
  if (!supabaseConfigured()) throw new StorageError("Supabase is not configured");
  const res = await supabaseRequest(`${supabaseBase()}/storage/v1/object/sign/${STUDIO_BUCKET}/${path}`, () => ({
    method: "POST",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: seconds }),
  }));
  if (!res.ok) throw new StorageError(`file sign failed (${res.status})`);
  const signed = ((await res.json()) as { signedURL?: string }).signedURL;
  if (!signed) throw new StorageError("file sign failed");
  return `${supabaseBase()}/storage/v1${signed}${downloadAs ? `&download=${encodeURIComponent(downloadAs)}` : ""}`;
}

/** The file, or null when there is none at that path. */
export async function getFile(path: string): Promise<{ data: Buffer; contentType: string } | null> {
  if (!supabaseConfigured()) throw new StorageError("Supabase is not configured");
  const res = await supabaseRequest(objectUrl(path), () => ({ headers: supabaseServiceAuth() }));
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new StorageError(`file read failed (${res.status})`);
  return { data: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get("content-type") || "image/jpeg" };
}

/** Deletes the files at these paths. A path that is already gone is not an error. */
export async function removeFiles(paths: string[]): Promise<void> {
  if (!paths.length) return;
  if (!supabaseConfigured()) throw new StorageError("Supabase is not configured");
  const res = await supabaseRequest(`${supabaseBase()}/storage/v1/object/${STUDIO_BUCKET}`, () => ({
    method: "DELETE",
    headers: { ...supabaseServiceAuth(), "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: paths }),
  }));
  if (!res.ok) throw new StorageError(`file delete failed (${res.status})`);
}
