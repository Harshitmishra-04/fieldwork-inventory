const fs = require("node:fs");
const path = require("node:path");

const source = path.resolve(process.cwd(), "src/generated/prisma");
const target = path.resolve(process.cwd(), "dist/generated/prisma");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.cpSync(source, target, { recursive: true, force: true });
console.log("Copied generated Prisma Client into dist/generated/prisma");
