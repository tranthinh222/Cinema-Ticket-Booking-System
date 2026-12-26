import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const playwright = join(root, "node_modules/@playwright/test/cli.js");
const args = ["test", "--config=client/playwright.e2e.config.js", ...process.argv.slice(2)];
let activeChild;

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => activeChild?.kill(signal));
}

function run(command, commandArgs, env = process.env, stdio = "inherit") {
  return new Promise((resolveResult, reject) => {
    const child = spawn(command, commandArgs, { cwd: root, env, stdio });
    activeChild = child;
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (activeChild === child) activeChild = undefined;
      resolveResult(code ?? (signal === "SIGINT" ? 130 : 1));
    });
  });
}

function availablePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolvePort(port));
    });
  });
}

async function main() {
  if (process.env.E2E_DATABASE_URL || args.includes("--list")) {
    return run(process.execPath, [playwright, ...args]);
  }

  const ports = new Set();
  while (ports.size < 6) ports.add(await availablePort());
  const [postgresPort, mailpitPort, smtpPort, apiPort, paymentPort, notificationPort] = ports;
  const project = `cinema-e2e-${randomBytes(4).toString("hex")}`;
  const tempDir = mkdtempSync(join(tmpdir(), "cinema-e2e-"));
  const envFile = join(tempDir, ".env");
  const paymentKey = randomBytes(24).toString("hex");
  const composeVars = {
    POSTGRES_USER: "postgres",
    POSTGRES_PASSWORD: randomBytes(24).toString("hex"),
    POSTGRES_PORT: String(postgresPort),
    MAILPIT_UI_PORT: String(mailpitPort),
    MAILPIT_SMTP_PORT: String(smtpPort),
    API_PORT: String(apiPort),
    PAYMENT_PORT: String(paymentPort),
    NOTIFICATION_PORT: String(notificationPort),
    CLIENT_ORIGIN: "http://127.0.0.1:4174",
    CORS_ORIGINS: "http://127.0.0.1:4174",
    RATE_LIMIT_AUTH_MAX: "1000",
    RATE_LIMIT_GLOBAL_MAX: "100000",
    PAYMENT_INTERNAL_API_KEY: paymentKey,
    INTERNAL_API_KEY_HASH: createHash("sha256").update(paymentKey).digest("hex"),
    WEBHOOK_HMAC_SECRET: randomBytes(32).toString("hex"),
    NOTIFICATION_API_KEY: randomBytes(24).toString("hex"),
    JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
    PUBLIC_PAYMENT_URL: `http://127.0.0.1:${paymentPort}`,
    ALLOWED_RETURN_ORIGINS: "http://127.0.0.1:4174",
  };
  writeFileSync(envFile, Object.entries(composeVars).map(([key, value]) => `${key}=${value}`).join("\n") + "\n", { mode: 0o600 });

  const composeArgs = ["compose", "--env-file", envFile, "-p", project,
    "-f", "docker-compose.yml", "-f", "docker/compose.e2e.yml"];
  const composeEnv = { ...process.env, ...composeVars };
  const databaseUrl = new URL(`postgres://127.0.0.1:${postgresPort}/cinema_api`);
  databaseUrl.username = composeVars.POSTGRES_USER;
  databaseUrl.password = composeVars.POSTGRES_PASSWORD;
  const testEnv = {
    ...composeEnv,
    E2E_DATABASE_URL: databaseUrl.href,
    E2E_API_BASE_URL: `http://127.0.0.1:${apiPort}/api`,
    E2E_MAILPIT_URL: `http://127.0.0.1:${mailpitPort}`,
    E2E_ISOLATED_STACK: "1",
  };

  console.log(`Starting isolated E2E stack ${project} (development data stays untouched).`);
  try {
    const imagesPresent = await run("docker", ["image", "inspect", "cinema-api:latest",
      "cinema-payment:latest", "cinema-notification:latest"], composeEnv, "ignore") === 0;
    const imageOption = imagesPresent && process.env.E2E_REBUILD !== "1" ? "--no-build" : "--build";
    const started = await run("docker", [...composeArgs, "up", "-d", imageOption, "--wait"], composeEnv);
    if (started !== 0) return started;
    return await run(process.execPath, [playwright, ...args], testEnv);
  } finally {
    try {
      await run("docker", [...composeArgs, "down", "-v", "--remove-orphans"], composeEnv);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

process.exitCode = await main();
