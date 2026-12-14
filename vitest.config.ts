import react from "@vitejs/plugin-react-swc";
import tsconfigPaths from "vite-tsconfig-paths";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  test: {
    environment: "jsdom",
    globals: true,
    // Playwright end-to-end specs live in e2e/ and run with `npm run e2e`.
    exclude: [...configDefaults.exclude, "e2e/**", ".next-e2e*/**"],
  },
});
