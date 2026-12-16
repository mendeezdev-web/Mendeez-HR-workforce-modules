import path from "node:path";
import { defineConfig } from "vitest/config";

// Unit tests for the server-side logic. Tests run in Node, so they can use the same modules the server uses.
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname) },
  },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts"],
  },
});
