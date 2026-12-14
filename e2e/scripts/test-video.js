// `npm run test:video -- [playwright args]`: runs the suite with E2E_VIDEO=1,
// on any OS, without extra dependencies.
const { spawnSync } = require("node:child_process");

const result = spawnSync(
  "npx",
  ["playwright", "test", ...process.argv.slice(2)],
  {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, E2E_VIDEO: "1" },
  },
);
process.exit(result.status ?? 1);
