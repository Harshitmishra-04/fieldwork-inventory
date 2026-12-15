const { spawnSync } = require("node:child_process");
const path = require("node:path");

// PGlite's PostgreSQL wire server is local-only and does not support SSL.
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.searchParams.set("sslmode", "disable");
databaseUrl.searchParams.set("connection_limit", "1");
databaseUrl.searchParams.set("pgbouncer", "true");
process.env.DATABASE_URL = databaseUrl.toString();

const prismaCli = path.resolve(process.cwd(), "..", "node_modules", "prisma", "build", "index.js");
const tsxCli = path.resolve(process.cwd(), "..", "node_modules", "tsx", "dist", "cli.mjs");
const migration = spawnSync(process.execPath, [prismaCli, "migrate", "deploy", "--schema", "prisma/schema.prisma"], { stdio: "inherit", env: process.env });
if (migration.status !== 0) process.exit(migration.status ?? 1);
const seed = spawnSync(process.execPath, [tsxCli, "src/scripts/seed.ts"], { stdio: "inherit", env: process.env });
if (seed.status !== 0) process.exit(seed.status ?? 1);
if (process.argv.includes("--smoke")) {
  const smoke = spawnSync(process.execPath, ["src/scripts/smoke-test.cjs"], { stdio: "inherit", env: process.env });
  process.exit(smoke.status ?? 1);
}
process.exit(0);
