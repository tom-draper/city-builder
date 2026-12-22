import { defineConfig } from "vitest/config";

// Relative paths let the build run from any folder, including GitHub Pages.
export default defineConfig({ base: "./", test: { testTimeout: 40000, setupFiles: "./src/test-setup.ts" } });
