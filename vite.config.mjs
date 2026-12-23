import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { host: "127.0.0.1", port: 5190, strictPort: true, cors: false },
  build: { outDir: "dist/preview", sourcemap: true },
  test: { include: ["tests/*.test.tsx"], environment: "jsdom", maxWorkers: 2, minWorkers: 1 },
});
