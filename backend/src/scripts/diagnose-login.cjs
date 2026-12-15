require("dotenv/config");
const { spawn } = require("node:child_process");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("../generated/prisma/index.js");

const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.searchParams.set("sslmode", "disable");
databaseUrl.searchParams.set("connection_limit", "1");
databaseUrl.searchParams.set("pgbouncer", "true");
process.env.DATABASE_URL = databaseUrl.toString();
const prisma = new PrismaClient();
const testEmail = "admin@demo.com";
const testPassword = process.env.LOGIN_DIAGNOSTIC_PASSWORD || "Admin@123";

async function main() {
  let api;
  try {
    await prisma.$connect();
    console.log("databaseConnection=ok");
    const user = await prisma.user.findUnique({ where: { email: testEmail } });
    console.log(`userFound=${Boolean(user)}`);
    if (user) {
      console.log(`userRole=${user.role}`);
      console.log(`bcryptHashFormatValid=${/^\$2[aby]\$\d{2}\$/.test(user.passwordHash)}`);
      console.log(`seededAdminPasswordMatches=${await bcrypt.compare(testPassword, user.passwordHash)}`);
    }
    await prisma.auditLog.count();
    console.log("auditLogTableQuery=ok");
    await prisma.$disconnect();

    if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is missing from backend/.env");
    const tsxCli = path.resolve(process.cwd(), "..", "node_modules", "tsx", "dist", "cli.mjs");
    api = spawn(process.execPath, [tsxCli, "src/server.ts"], {
      cwd: process.cwd(),
      stdio: "inherit",
      env: { ...process.env, PORT: "4101" },
    });
    const origin = "http://127.0.0.1:4101";
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { if ((await fetch(`${origin}/health`)).ok) { ready = true; break; } }
      catch { await new Promise(resolve => setTimeout(resolve, 250)); }
    }
    if (!ready) throw new Error("Diagnostic API did not become ready on port 4101");

    const validResponse = await fetch(`${origin}/api/auth/login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: testEmail, password: testPassword }),
    });
    const validBody = await validResponse.json();
    console.log(`validLoginStatus=${validResponse.status}`);
    console.log(`validLoginRole=${validBody.user?.role ?? "none"}`);
    console.log(`validLoginTokenReturned=${Boolean(validBody.token)}`);

    const invalidResponse = await fetch(`${origin}/api/auth/login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: testEmail, password: `${testPassword}-incorrect` }),
    });
    const invalidBody = await invalidResponse.json();
    console.log(`invalidLoginStatus=${invalidResponse.status}`);
    console.log(`invalidLoginError=${invalidBody.error ?? "none"}`);

    if (validResponse.status !== 200 || !validBody.token || invalidResponse.status !== 401) process.exitCode = 1;
  } finally {
    api?.kill();
    if (api) await new Promise(resolve => api.once("exit", resolve));
    await prisma.$disconnect();
  }
}

main().catch(error => { console.error("loginDiagnosticFailed:", error); process.exitCode = 1; });
