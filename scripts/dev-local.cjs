const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const cli = (packageName, file) => path.join(root, "node_modules", packageName, file);
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.searchParams.set("sslmode", "disable");
databaseUrl.searchParams.set("connection_limit", "1");
databaseUrl.searchParams.set("pgbouncer", "true");
const env = { ...process.env, DATABASE_URL: databaseUrl.toString() };
const backendDirectory = path.join(root, "backend");
const migration = spawnSync(process.execPath, [cli("prisma", "build/index.js"), "migrate", "deploy", "--schema", "prisma/schema.prisma"], {
  cwd: backendDirectory,
  env,
  stdio: "inherit",
});
if (migration.status !== 0) process.exit(migration.status ?? 1);

if (process.argv.includes("--seed")) {
  const seed = spawnSync(process.execPath, [cli("tsx", "dist/cli.mjs"), "src/scripts/seed.ts"], {
    cwd: backendDirectory,
    env,
    stdio: "inherit",
  });
  if (seed.status !== 0) process.exit(seed.status ?? 1);
}

const services = [
  {
    name: "API",
    cwd: path.join(root, "backend"),
    args: [cli("tsx", "dist/cli.mjs"), "watch", "src/server.ts"],
    env: { PORT: "4000" },
  },
  {
    name: "WEB",
    cwd: path.join(root, "frontend"),
    args: [cli("vite", "bin/vite.js"), "--host", "0.0.0.0"],
    env: {},
  },
  {
    name: "MCP",
    cwd: path.join(root, "mcp-server"),
    args: [cli("tsx", "dist/cli.mjs"), "watch", "src/index.ts"],
    env: { PORT: "3001" },
  },
];

const children = [];
let shuttingDown = false;
function stopAll(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill();
  setTimeout(() => process.exit(code), 100).unref();
}

for (const service of services) {
  const child = spawn(process.execPath, service.args, {
    cwd: service.cwd,
    env: { ...env, ...service.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => {
      for (const line of chunk.toString().split(/(?<=\n)/)) {
        if (line) process.stdout.write(`[${service.name}] ${line}`);
      }
    });
  }
  child.on("error", (error) => {
    process.stderr.write(`[${service.name}] ${error.message}\n`);
    stopAll(1);
  });
  child.on("exit", (code) => {
    if (!shuttingDown) {
      process.stderr.write(`[${service.name}] exited (${code ?? "signal"})\n`);
      stopAll(code ?? 1);
    }
  });
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
