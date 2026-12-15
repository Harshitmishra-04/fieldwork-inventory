import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient, ProductStatus, UserRole, AgentRole } from "../generated/prisma/index.js";
import bcrypt from "bcryptjs";
import { z } from "zod";

const prisma = new PrismaClient();
const root = path.resolve(process.cwd(), "..");
const Snapshot = z.object({ products: z.array(z.object({
  id: z.union([z.string(), z.number()]), title: z.string(), handle: z.string(), product_type: z.string().optional(),
  body_html: z.string().nullable().optional(), tags: z.union([z.array(z.string()), z.string()]).optional(),
  images: z.array(z.object({ src: z.string().optional() }).passthrough()).optional(),
  variants: z.array(z.object({ price: z.string().regex(/^\d+(\.\d{1,2})?$/).optional() }).passthrough()).optional(),
}).passthrough()) });

const stock = () => Math.random() < 0.22 ? Math.floor(Math.random() * 7) : Math.floor(Math.random() * 201);
async function main() {
  const snapshot = Snapshot.parse(JSON.parse(await readFile(path.join(root, "sample-data", "products.json"), "utf8")));
  for (const [index, item] of snapshot.products.entries()) {
    const price = Number(item.variants?.[0]?.price ?? 50);
    const tags = Array.isArray(item.tags) ? item.tags : (item.tags ?? "").split(",").map((tag) => tag.trim()).filter(Boolean);
    const product = await prisma.product.upsert({
      where: { externalId: String(item.id) },
      create: { externalId: String(item.id), title: item.title, handle: item.handle, brand: "Allbirds", category: item.product_type || "General", description: item.body_html ?? "", imageUrl: item.images?.[0]?.src, price, currency: "USD", tags, status: ProductStatus.ACTIVE },
      update: { title: item.title, category: item.product_type || "General", description: item.body_html ?? "", imageUrl: item.images?.[0]?.src, price, tags },
    });
    const sizes = ["7", "8", "9", "10", "11"];
    for (const size of sizes) await prisma.variant.upsert({
      where: { sku: `${item.handle.toUpperCase()}-${size}` },
      create: { productId: product.id, sku: `${item.handle.toUpperCase()}-${size}`, size, color: "Natural", price, stock: stock(), reorderLevel: 10 },
      update: { productId: product.id, price },
    });
    console.log(`Seeded ${index + 1}/${snapshot.products.length}: ${item.title}`);
  }
  const users = [
    { email: "admin@demo.com", password: "Admin@123", name: "Demo Admin", role: UserRole.ADMIN },
    { email: "manager@demo.com", password: "Manager@123", name: "Demo Inventory Manager", role: UserRole.INVENTORY_MANAGER },
    { email: "analyst@demo.com", password: "Analyst@123", name: "Demo Analyst", role: UserRole.ANALYST },
  ];
  for (const user of users) await prisma.user.upsert({ where: { email: user.email }, create: { email: user.email, name: user.name, role: user.role, passwordHash: await bcrypt.hash(user.password, 12) }, update: { name: user.name, role: user.role, passwordHash: await bcrypt.hash(user.password, 12) } });
  if (process.env.NODE_ENV === "production" && (!process.env.DEMO_AGENT_CLIENT_SECRET || !process.env.DEMO_INVENTORY_AGENT_CLIENT_SECRET || !process.env.DEMO_READONLY_AGENT_CLIENT_SECRET)) throw new Error("Set all three demo agent secrets in the production environment before seeding.");
  const demoClientId = z.string().min(1).parse(process.env.DEMO_AGENT_CLIENT_ID || "demo-agent-client");
  const demoSecret = z.string().min(12).parse(process.env.DEMO_AGENT_CLIENT_SECRET || "DemoAgent@123");
  await prisma.agentClient.upsert({ where: { clientId: demoClientId }, create: { name: "Demo inventory agent", clientId: demoClientId, clientSecretHash: await bcrypt.hash(demoSecret, 12), role: AgentRole.AGENT_ADMIN, scopes: ["product:read", "product:create", "product:update", "product:delete", "inventory:read", "inventory:update", "sales:read"] }, update: { name: "Demo inventory agent", clientSecretHash: await bcrypt.hash(demoSecret, 12), role: AgentRole.AGENT_ADMIN, scopes: ["product:read", "product:create", "product:update", "product:delete", "inventory:read", "inventory:update", "sales:read"] } });
  const inventoryClientId = z.string().min(1).parse(process.env.DEMO_INVENTORY_AGENT_CLIENT_ID || "demo-inventory-client");
  const inventorySecret = z.string().min(12).parse(process.env.DEMO_INVENTORY_AGENT_CLIENT_SECRET || "DemoInventory@123");
  const inventoryScopes = ["product:read", "product:create", "product:update", "inventory:read", "inventory:update", "sales:read"];
  await prisma.agentClient.upsert({ where: { clientId: inventoryClientId }, create: { name: "Demo inventory operator agent", clientId: inventoryClientId, clientSecretHash: await bcrypt.hash(inventorySecret, 12), role: AgentRole.AGENT_INVENTORY, scopes: inventoryScopes }, update: { name: "Demo inventory operator agent", clientSecretHash: await bcrypt.hash(inventorySecret, 12), role: AgentRole.AGENT_INVENTORY, scopes: inventoryScopes } });
  const readonlyClientId = z.string().min(1).parse(process.env.DEMO_READONLY_AGENT_CLIENT_ID || "demo-readonly-client");
  const readonlySecret = z.string().min(12).parse(process.env.DEMO_READONLY_AGENT_CLIENT_SECRET || "DemoReadonly@123");
  const readonlyScopes = ["product:read", "inventory:read", "sales:read"];
  await prisma.agentClient.upsert({ where: { clientId: readonlyClientId }, create: { name: "Demo read-only agent", clientId: readonlyClientId, clientSecretHash: await bcrypt.hash(readonlySecret, 12), role: AgentRole.AGENT_READONLY, scopes: readonlyScopes }, update: { name: "Demo read-only agent", clientSecretHash: await bcrypt.hash(readonlySecret, 12), role: AgentRole.AGENT_READONLY, scopes: readonlyScopes } });

  let variants = await prisma.variant.findMany({ select: { id: true, price: true, product: { select: { category: true } } } });
  const channels = ["demo-online", "demo-retail", "demo-marketplace"];
  const existingDemoSales = await prisma.sale.count({ where: { channel: { in: channels } } });
  let generatedSales = 0;
  if (existingDemoSales === 0) {
    const now = new Date();
    const rows = Array.from({ length: 1500 }, () => {
      const day = Math.floor(Math.random() ** 1.3 * 90);
      const variant = variants[Math.floor(Math.random() * variants.length)];
      const categoryWeight = variant?.product.category === "Shoes" ? 1.8 : 1;
      const quantity = Math.max(1, Math.min(5, Math.ceil(Math.random() * categoryWeight)));
      const unitPrice = variant?.price ?? 50;
      const soldAt = new Date(now.getTime() - day * 86_400_000 - Math.random() * 86_400_000);
      return { variantId: variant.id, quantity, unitPrice, total: Number(unitPrice) * quantity, channel: channels[Math.floor(Math.random() * channels.length)], soldAt };
    });
    for (let i = 0; i < rows.length; i += 250) await prisma.sale.createMany({ data: rows.slice(i, i + 250) });
    generatedSales = rows.length;
  } else {
    console.log(`Preserved ${existingDemoSales} existing demo-channel sales.`);
  }
  console.log(`Seed complete: ${snapshot.products.length} products, ${variants.length} variants, ${generatedSales} new sales, 3 human users, 3 agent clients.`);
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
