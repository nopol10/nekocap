/**
 * Boots the whole NekoCap stack locally for end-to-end tests:
 *
 *   MongoDB (in-memory, or E2E_MONGO_URI)
 *   Firebase Auth emulator          <- the only mocked piece: sign-in
 *   nekocap-server (Parse + NestJS) <- real server code, real database
 *   NekoCap website (Next.js)       <- real frontend
 *
 * Playwright starts this through `webServer` in playwright.config.ts, or you
 * can run it yourself with `npm run stack` and keep it up between test runs.
 * It stays in the foreground until it gets Ctrl+C / SIGTERM, then stops
 * everything it started.
 */
import { ChildProcess, spawn, SpawnOptions } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MongoClient } from "mongodb";
import { stackConfig, urls } from "./config";

const children: ChildProcess[] = [];
let mongoMemoryServer: { stop(): Promise<unknown> } | undefined;
const logDir = path.join(stackConfig.stateDir, "logs");

function log(message: string) {
  console.log(`[e2e-stack] ${message}`);
}

function run(
  name: string,
  command: string,
  args: string[],
  options: SpawnOptions & { background?: boolean } = {},
): Promise<number> & { child: ChildProcess } {
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = fs.createWriteStream(path.join(logDir, `${name}.log`), {
    flags: "a",
  });
  logFile.write(
    `\n===== ${new Date().toISOString()} ${command} ${args.join(" ")}\n`,
  );
  const child = spawn(command, args, {
    ...options,
    env: { ...process.env, ...options.env },
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  child.stdout?.pipe(logFile);
  child.stderr?.pipe(logFile);
  if (options.background) {
    children.push(child);
  }
  const done = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => {
      if (options.background && !shuttingDown) {
        log(
          `${name} exited early with code ${code}. See ${path.join(
            logDir,
            name + ".log",
          )}`,
        );
        void shutdown(1);
      }
      resolve(code ?? 0);
    });
  }) as Promise<number> & { child: ChildProcess };
  done.child = child;
  return done;
}

async function runToCompletion(
  name: string,
  command: string,
  args: string[],
  options: SpawnOptions = {},
) {
  log(`${name}…`);
  const code = await run(name, command, args, options);
  if (code !== 0) {
    throw new Error(
      `${name} failed with code ${code}. See ${path.join(
        logDir,
        name + ".log",
      )}`,
    );
  }
}

async function waitForUrl(url: string, label: string, timeoutMs = 300_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.status < 500) {
        log(`${label} is up at ${url}`);
        return;
      }
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(
    `${label} did not come up at ${url} within ${timeoutMs / 1000}s`,
  );
}

function bin(packageRoot: string, name: string) {
  return path.join(
    packageRoot,
    "node_modules",
    ".bin",
    process.platform === "win32" ? `${name}.cmd` : name,
  );
}

// ---------------------------------------------------------------------------
// MongoDB
// ---------------------------------------------------------------------------
async function startMongo(): Promise<string> {
  if (stackConfig.mongoUri) {
    log(`Using MongoDB from E2E_MONGO_URI`);
    const url = new URL(stackConfig.mongoUri);
    url.pathname = `/${stackConfig.databaseName}`;
    return url.toString();
  }
  log("Starting in-memory MongoDB…");
  const { MongoMemoryReplSet } = await import("mongodb-memory-server");
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  mongoMemoryServer = replSet;
  return replSet.getUri(stackConfig.databaseName);
}

/** Start every run from an empty database with the server's schema loaded. */
async function resetDatabase(databaseUri: string) {
  const client = new MongoClient(databaseUri);
  await client.connect();
  try {
    const db = client.db();
    await db.dropDatabase();
    const schema = JSON.parse(
      fs.readFileSync(
        path.join(stackConfig.serverRoot, "database", "nekocap-schema.json"),
        "utf8",
      ),
    );
    await db.collection("_SCHEMA").insertMany(schema);
    log(`Database ${db.databaseName} reset and schema imported`);
  } finally {
    await client.close();
  }
}

// ---------------------------------------------------------------------------
// Firebase Auth emulator (the only mocked part of the stack)
// ---------------------------------------------------------------------------
async function startAuthEmulator() {
  const firebaseJson = path.join(stackConfig.stateDir, "firebase.json");
  fs.writeFileSync(
    firebaseJson,
    JSON.stringify(
      {
        emulators: {
          auth: { host: "127.0.0.1", port: stackConfig.authEmulatorPort },
          hub: { host: "127.0.0.1", port: stackConfig.emulatorHubPort },
          ui: { enabled: false },
          logging: { host: "127.0.0.1", port: stackConfig.emulatorHubPort + 1 },
        },
      },
      null,
      2,
    ),
  );
  log("Starting Firebase Auth emulator…");
  run(
    "auth-emulator",
    bin(stackConfig.e2eRoot, "firebase"),
    [
      "emulators:start",
      "--only",
      "auth",
      "--project",
      stackConfig.firebaseProjectId,
      "--config",
      firebaseJson,
    ],
    { cwd: stackConfig.stateDir, background: true },
  );
  await waitForUrl(urls.authEmulator, "Auth emulator", 120_000);
}

/**
 * firebase-admin insists on a well-formed service account even when it only
 * talks to the emulator, so mint a throwaway one. It can't reach any real
 * Firebase project.
 */
function throwawayServiceAccount(): string {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  return JSON.stringify({
    type: "service_account",
    project_id: stackConfig.firebaseProjectId,
    private_key_id: "e2e",
    private_key: privateKey,
    client_email: `e2e@${stackConfig.firebaseProjectId}.iam.gserviceaccount.com`,
    client_id: "0",
    token_uri: "https://oauth2.googleapis.com/token",
  });
}

// ---------------------------------------------------------------------------
// nekocap-server
// ---------------------------------------------------------------------------
async function startServer(databaseUri: string) {
  const serverRoot = stackConfig.serverRoot;
  if (!fs.existsSync(path.join(serverRoot, "package.json"))) {
    throw new Error(
      `nekocap-server not found at ${serverRoot}. Clone it next to this repo or set E2E_SERVER_DIR.`,
    );
  }
  if (!fs.existsSync(path.join(serverRoot, "node_modules"))) {
    throw new Error(`Run "npm ci" in ${serverRoot} first.`);
  }
  // Built outside this repo on purpose: Node looks for packages in every
  // parent folder's node_modules before NODE_PATH, and the e2e folder's own
  // packages would shadow the server's (different @sentry/node, etc.).
  const outDir = path.join(os.tmpdir(), "nekocap-e2e", "server-dist");
  if (
    process.env.E2E_SKIP_SERVER_BUILD &&
    fs.existsSync(path.join(outDir, "index.js"))
  ) {
    log("Reusing previous server build (E2E_SKIP_SERVER_BUILD)");
  } else {
    await runToCompletion(
      "server-build",
      process.execPath,
      [
        path.join(serverRoot, "node_modules", "webpack", "bin", "webpack.js"),
        "--config",
        path.join(stackConfig.e2eRoot, "stack", "server-webpack.config.js"),
      ],
      {
        cwd: serverRoot,
        env: { E2E_SERVER_DIR: serverRoot, E2E_SERVER_OUT_DIR: outDir },
      },
    );
    fs.copyFileSync(
      path.join(serverRoot, "index.js"),
      path.join(outDir, "index.js"),
    );
  }

  log("Starting nekocap-server…");
  run("server", process.execPath, [path.join(outDir, "index.js")], {
    // index.js calls dotenv.config(); running from the output folder keeps it
    // away from the developer's real nekocap-server/.env.
    cwd: outDir,
    background: true,
    env: {
      // Resolve runtime dependencies from the server checkout.
      NODE_PATH: path.join(serverRoot, "node_modules"),
      DATABASE_URI: databaseUri,
      APP_ID: stackConfig.parseAppId,
      MASTER_KEY: stackConfig.parseMasterKey,
      SERVER_URL: urls.parse,
      PUBLIC_SERVER_URL: urls.parse,
      PORT: String(stackConfig.serverPort),
      INTERNAL_PORT: "",
      CLOUD_CODE_MAIN: path.join(outDir, "cloud.js"),
      FIREBASE_SERVICE_ACCOUNT: throwawayServiceAccount(),
      // firebase-admin accepts emulator-issued tokens when this is set.
      FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${stackConfig.authEmulatorPort}`,
      PROD: "",
      BACKEND_SENTRY_DSN: "",
    },
  });
  await waitForUrl(`${urls.parse}/health`, "nekocap-server", 120_000);
}

// ---------------------------------------------------------------------------
// NekoCap website
// ---------------------------------------------------------------------------
function webEnv(): NodeJS.ProcessEnv {
  // Every value the site reads is set explicitly, so a developer's own .env
  // (which Next.js also loads) can't point the tests at real services.
  return {
    NEXT_DIST_DIR:
      stackConfig.webMode === "dev" ? ".next-e2e-dev" : ".next-e2e",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_FIREBASE_API_KEY: "e2e-fake-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `127.0.0.1:${stackConfig.webPort}`,
    NEXT_PUBLIC_FIREBASE_DATABASE_URL: "",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: stackConfig.firebaseProjectId,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "",
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "",
    NEXT_PUBLIC_FIREBASE_APP_ID: "e2e",
    NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID: "",
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${stackConfig.authEmulatorPort}`,
    NEXT_PUBLIC_SKIP_FIREBASE_AUTH_INIT: "",
    NEXT_PUBLIC_PARSE_APP_ID: stackConfig.parseAppId,
    NEXT_PUBLIC_PARSE_SERVER_URL: urls.parse,
    PARSE_INTERNAL_SERVER_URL: urls.parse,
    NEXT_PUBLIC_NEKOCAP_API_URL: urls.server,
    NEXT_PUBLIC_WEBSITE_URL: `${urls.web}/`,
    NEXT_PUBLIC_FONTS_URL: `${urls.web}/`,
    NEXT_PUBLIC_EXTENSION_ID: "e2e-extension-id",
    NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID: "",
    NEXT_PUBLIC_SENTRY_DSN: "",
    SENTRY_DSN: "",
    NEXT_HOSTNAME: "127.0.0.1",
  };
}

// Next.js rewrites next-env.d.ts to point at the dist folder it builds into.
// Put the committed file back so running the suite leaves no change behind.
function keepNextEnvFile(): () => void {
  const file = path.join(stackConfig.frontendRoot, "next-env.d.ts");
  const original = fs.existsSync(file)
    ? fs.readFileSync(file, "utf8")
    : undefined;
  return () => {
    if (original !== undefined && fs.readFileSync(file, "utf8") !== original) {
      fs.writeFileSync(file, original);
    }
  };
}

async function startWeb() {
  const restoreNextEnv = keepNextEnvFile();
  const nextBin = bin(stackConfig.frontendRoot, "next");
  const env = webEnv();
  const port = String(stackConfig.webPort);
  if (stackConfig.webMode === "dev") {
    log("Starting website with next dev…");
    run("web", nextBin, ["dev", "-p", port, "-H", "127.0.0.1"], {
      cwd: stackConfig.frontendRoot,
      background: true,
      env: { ...env, NODE_ENV: "development" },
    });
  } else {
    const buildIdFile = path.join(
      stackConfig.frontendRoot,
      env.NEXT_DIST_DIR!,
      "BUILD_ID",
    );
    if (process.env.E2E_SKIP_WEB_BUILD && fs.existsSync(buildIdFile)) {
      log("Reusing previous website build (E2E_SKIP_WEB_BUILD)");
    } else {
      await runToCompletion("web-build", nextBin, ["build"], {
        cwd: stackConfig.frontendRoot,
        env: { ...env, NODE_ENV: "production" },
      });
      restoreNextEnv();
    }
    log("Starting website with next start…");
    run("web", nextBin, ["start", "-p", port, "-H", "127.0.0.1"], {
      cwd: stackConfig.frontendRoot,
      background: true,
      env: { ...env, NODE_ENV: "production" },
    });
  }
  await waitForUrl(`${urls.web}/privacy`, "NekoCap website", 600_000);
  restoreNextEnv();
}

// ---------------------------------------------------------------------------
let shuttingDown = false;
async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  log("Stopping the stack…");
  for (const child of children.reverse()) {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
    }
  }
  await new Promise((r) => setTimeout(r, 1500));
  for (const child of children) {
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  await mongoMemoryServer?.stop().catch(() => undefined);
  process.exit(code);
}

process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));

async function main() {
  fs.mkdirSync(stackConfig.stateDir, { recursive: true });
  const databaseUri = await startMongo();
  await resetDatabase(databaseUri);
  // The two builds are the slow part; the emulator and server can come up
  // while the website builds.
  await Promise.all([
    (async () => {
      await startAuthEmulator();
      await startServer(databaseUri);
    })(),
    startWeb(),
  ]);
  fs.writeFileSync(
    path.join(stackConfig.stateDir, "stack.json"),
    JSON.stringify(
      { databaseUri, urls, startedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
  log(
    `Ready. Website ${urls.web}  Server ${urls.server}  Auth emulator ${urls.authEmulator}`,
  );
  log(`Logs are in ${logDir}`);
}

main().catch(async (error) => {
  console.error(
    `[e2e-stack] ${error instanceof Error ? error.message : error}`,
  );
  await shutdown(1);
});
