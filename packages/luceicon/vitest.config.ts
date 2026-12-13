import { defineConfig } from "vitest/config";

export default defineConfig({
  // Vite's default server conditions with the source condition first, so tests
  // read luceapp's src rather than a stale dist; resolve.conditions does not reach SSR.
  ssr: { resolve: { conditions: ["source", "module", "node", "development|production"] } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"]
  }
});
