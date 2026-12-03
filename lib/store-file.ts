import { readFileSync } from "node:fs";

/**
 * Reads one of the app's own JSON store files (data/*.json).
 *
 * A missing file is a new store and returns null. A file that exists but cannot be read or parsed THROWS.
 * Before this, every store swallowed that error and returned an empty store, and the next save wrote the
 * empty store over the real file. A half-written file, or a read that raced a write, lost the whole store.
 */
export function readStoreFile<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, "")) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
