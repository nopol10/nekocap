import path from "node:path";

/**
 * Everything the local end-to-end stack needs to know, in one place.
 * Every value can be overridden with an environment variable so the suite can
 * run next to a developer's own `npm run watch` without port clashes.
 */
const e2eRoot = path.resolve(__dirname, "..");
const frontendRoot = path.resolve(e2eRoot, "..");

function intEnv(name: string, fallback: number): number {
  const value = process.env[name];
  return value ? Number.parseInt(value, 10) : fallback;
}

export const stackConfig = {
  e2eRoot,
  frontendRoot,
  /** Where the nekocap-server checkout lives. Defaults to a sibling folder. */
  serverRoot: path.resolve(
    process.env.E2E_SERVER_DIR ||
      path.join(frontendRoot, "..", "nekocap-server"),
  ),
  /** Scratch folder for builds, logs and runtime state. Git-ignored. */
  stateDir: path.join(e2eRoot, ".stack"),

  webPort: intEnv("E2E_WEB_PORT", 12400),
  serverPort: intEnv("E2E_SERVER_PORT", 4450),
  authEmulatorPort: intEnv("E2E_AUTH_EMULATOR_PORT", 9199),
  emulatorHubPort: intEnv("E2E_EMULATOR_HUB_PORT", 4499),

  /** `prod` builds the site once (`next build`); `dev` uses `next dev`. */
  webMode: (process.env.E2E_WEB_MODE || "prod") as "prod" | "dev",

  /** Optional: use an existing MongoDB instead of an in-memory one. */
  mongoUri: process.env.E2E_MONGO_URI,
  databaseName: process.env.E2E_DB_NAME || "nekocap_e2e",

  // Identifiers that only exist inside the test stack.
  firebaseProjectId: "demo-nekocap-e2e",
  parseAppId: "nekocap-e2e",
  parseMasterKey: "nekocap-e2e-master-key",
};

export const urls = {
  web: `http://127.0.0.1:${stackConfig.webPort}`,
  server: `http://127.0.0.1:${stackConfig.serverPort}`,
  parse: `http://127.0.0.1:${stackConfig.serverPort}/parse`,
  authEmulator: `http://127.0.0.1:${stackConfig.authEmulatorPort}`,
};
