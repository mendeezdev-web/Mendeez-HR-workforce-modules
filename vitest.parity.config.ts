import path from "node:path";
import { defineConfig } from "vitest/config";

// The parity run (npm run parity): reads live GTech, Shopify and Supabase, so it is kept out of `npm test`.
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname) },
  },
  test: {
    environment: "node",
    include: ["scripts/parity/**/*.parity.ts"],
    testTimeout: 900_000,
  },
});
