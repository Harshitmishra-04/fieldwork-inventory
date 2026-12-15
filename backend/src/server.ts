import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import * as XLSX from "xlsx";
import { prisma } from "./db.js";
import { Prisma } from "./generated/prisma/index.js";
import { authenticate, auditWrite, requirePermission } from "./auth/middleware.js";
import type { Permission } from "./auth/permissions.js";
import { runPrompt } from "./llm/client.js";

const app = express();
if (process.env.DATABASE_URL) {
  const databaseTarget = new URL(process.env.DATABASE_URL);
  console.log(`Database target: ${databaseTarget.hostname}:${databaseTarget.port}${databaseTarget.pathname} (sslmode=${databaseTarget.searchParams.get("sslmode") ?? "default"}, connection_limit=${databaseTarget.searchParams.get("connection_limit") ?? "default"})`);
}
if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) throw new Error("JWT_SECRET is required in production");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") ?? true }));
app.use(express.json({ limit: "1mb" }));
app.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false }));
app.use(authenticate);

function validate<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw Object.assign(new Error(result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")), { status: 400 });
  return result.data;
}
function protect(permission: Permission) { return requirePermission(permission); }
const ProductInput = z.object({ externalId: z.string().min(1).optional(), title: z.string().min(1).max(200), handle: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), brand: z.string().min(1), category: z.string().optional(), description: z.string().max(10000).optional(), imageUrl: z.string().url().optional().nullable(), price: z.coerce.number().nonnegative(), currency: z.string().length(3).default("USD"), tags: z.array(z.string()).default([]), status: z.enum(["ACTIVE", "DRAFT", "ARCHIVED"]).default("ACTIVE") });
const StockInput = z.object({ stock: z.number().int().min(0).optional(), reorderLevel: z.number().int().min(0).optional(), price: z.coerce.number().nonnegative().optional(), size: z.string().optional().nullable(), color: z.string().optional().nullable() }).refine((v) => Object.keys(v).length > 0);
const VariantInput = z.object({ sku: z.string().min(1), size: z.string().optional(), color: z.string().optional(), price: z.coerce.number().nonnegative(), stock: z.number().int().min(0).default(0), reorderLevel: z.number().int().min(0).default(10) });
const LoginInput = z.object({ email: z.string().email(), password: z.string().min(1) });
const AgentLogin = z.object({ clientId: z.string().min(1), clientSecret: z.string().min(12) });
const CsvInventory = z.object({ sku: z.string().min(1), stock: z.coerce.number().int().min(0), reorder_level: z.coerce.number().int().min(0).optional(), price: z.coerce.number().nonnegative().optional() });
const CsvSale = z.object({ sku: z.string().min(1), quantity: z.coerce.number().int().positive(), unit_price: z.coerce.number().nonnegative(), total: z.coerce.number().nonnegative().optional(), channel: z.string().min(1).default("online"), sold_at: z.string().datetime().optional() });
const UserInput = z.object({ email: z.string().email(), name: z.string().min(1).max(120), password: z.string().min(8), role: z.enum(["ADMIN", "INVENTORY_MANAGER", "ANALYST"]) });
const promptActions = new WeakMap<express.Request, Awaited<ReturnType<typeof runPrompt>>>();
async function authorizePrompt(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    const { prompt } = validate(z.object({ prompt: z.string().min(3).max(1000) }), req.body);
    const action = await runPrompt(prompt);
    const permission: Permission = action.kind === "low_stock" ? "inventory:read" : action.kind === "update_stock" ? "inventory:update" : action.kind === "create_product" ? "product:create" : action.kind === "update_product" ? "product:update" : action.kind === "dashboard" ? "dashboard:generate" : action.kind === "export_inventory" ? "inventory:download" : "product:read";
    await requirePermission(permission)(req, res, () => { promptActions.set(req, action); next(); });
  } catch (error) { next(error); }
}

app.get("/health", (_req, res) => res.json({ ok: true, service: "agentic-commerce-api" }));
app.post("/api/auth/login", async (req, res, next) => {
  try {
    const input = validate(LoginInput, req.body);
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      await prisma.auditLog.create({ data: { actorType: "HUMAN", actorId: input.email, action: "login", entity: "authentication", success: false } });
      return res.status(401).json({ error: "Invalid email or password" });
    }
    const token = jwt.sign({ sub: user.id, type: "HUMAN", role: user.role }, process.env.JWT_SECRET ?? "local-development-only-change-me", { expiresIn: "12h" });
    res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  } catch (error) { next(error); }
});
app.post("/api/agent/token", async (req, res, next) => {
  try {
    const input = validate(AgentLogin, req.body);
    const client = await prisma.agentClient.findUnique({ where: { clientId: input.clientId } });
    if (!client?.active || !(await bcrypt.compare(input.clientSecret, client.clientSecretHash))) {
      await prisma.auditLog.create({ data: { actorType: "AGENT", actorId: input.clientId, action: "token", entity: "authentication", success: false } });
      return res.status(401).json({ error: "Invalid client credentials" });
    }
    const token = jwt.sign({ sub: client.clientId, type: "AGENT", role: client.role, scopes: client.scopes }, process.env.JWT_SECRET ?? "local-development-only-change-me", { expiresIn: "1h" });
    res.json({ access_token: token, token_type: "Bearer", expires_in: 3600, role: client.role, scopes: client.scopes });
  } catch (error) { next(error); }
});

app.get("/api/products", protect("product:read"), async (req, res, next) => {
  try {
    const query = validate(z.object({ search: z.string().optional(), limit: z.coerce.number().int().min(1).max(200).default(100), cursor: z.string().optional() }), req.query);
    const rows = await prisma.product.findMany({ where: query.search ? { OR: [{ title: { contains: query.search, mode: "insensitive" } }, { handle: { contains: query.search, mode: "insensitive" } }] } : {}, include: { variants: true }, take: query.limit, ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}), orderBy: { title: "asc" } });
    res.json({ data: rows, nextCursor: rows.length === query.limit ? rows.at(-1)?.id : null });
  } catch (error) { next(error); }
});
app.post("/api/products", protect("product:create"), async (req, res, next) => {
  try {
    const data = validate(ProductInput, req.body);
    const product = await prisma.product.create({ data: { ...data, externalId: data.externalId ?? `manual-${crypto.randomUUID()}` }, include: { variants: true } });
    await auditWrite(req, "Product", product.id, data);
    res.status(201).json(product);
  } catch (error) { next(error); }
});
app.patch("/api/products/:id", protect("product:update"), async (req, res, next) => {
  try {
    const id = validate(z.string().min(1), req.params.id);
    const data = validate(ProductInput.partial(), req.body);
    const product = await prisma.product.update({ where: { id }, data, include: { variants: true } });
    await auditWrite(req, "Product", id, data);
    res.json(product);
  } catch (error) { next(error); }
});
app.delete("/api/products/:id", protect("product:delete"), async (req, res, next) => {
  try { const id = validate(z.string().min(1), req.params.id); await prisma.product.delete({ where: { id } }); await auditWrite(req, "Product", id, {}); res.status(204).end(); }
  catch (error) { next(error); }
});
app.get("/api/inventory", protect("inventory:read"), async (_req, res, next) => {
  try { res.json({ data: await prisma.variant.findMany({ include: { product: { select: { title: true, handle: true, brand: true } } }, orderBy: { stock: "asc" } }) }); }
  catch (error) { next(error); }
});
app.post("/api/products/:id/variants", protect("variant:create"), async (req, res, next) => {
  try { const productId = validate(z.string().min(1), req.params.id); const data = validate(VariantInput, req.body); const variant = await prisma.variant.create({ data: { ...data, productId } }); await auditWrite(req, "Variant", variant.id, data); res.status(201).json(variant); }
  catch (error) { next(error); }
});
app.patch("/api/inventory/:sku", protect("inventory:update"), async (req, res, next) => {
  try {
    const sku = validate(z.string().min(1), req.params.sku);
    const data = validate(StockInput, req.body);
    const variant = await prisma.variant.update({ where: { sku }, data });
    await auditWrite(req, "Variant", variant.id, { sku, ...data });
    res.json(variant);
  } catch (error) { next(error); }
});
app.delete("/api/inventory/:sku", protect("product:delete"), async (req, res, next) => {
  try { const sku = validate(z.string().min(1), req.params.sku); const variant = await prisma.variant.delete({ where: { sku } }); await auditWrite(req, "Variant", variant.id, { sku }); res.status(204).end(); }
  catch (error) { next(error); }
});
app.get("/api/sales", protect("sales:read"), async (req, res, next) => {
  try {
    const { days } = validate(z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }), req.query);
    const from = new Date(Date.now() - days * 86_400_000);
    const sales = await prisma.sale.findMany({ where: { soldAt: { gte: from } }, include: { variant: { include: { product: true } } }, orderBy: { soldAt: "asc" } });
    const total = sales.reduce((sum, row) => sum + Number(row.total), 0);
    res.json({ periodDays: days, count: sales.length, revenue: total, units: sales.reduce((sum, row) => sum + row.quantity, 0), sales });
  } catch (error) { next(error); }
});

app.get("/api/files/inventory", protect("inventory:download"), async (req, res, next) => {
  try {
    const format = validate(z.enum(["csv", "xlsx"]).default("xlsx"), req.query.format);
    const rows = await prisma.variant.findMany({ include: { product: { select: { handle: true } } } });
    const data = rows.map((r) => ({ sku: r.sku, product_handle: r.product.handle, size: r.size ?? "", color: r.color ?? "", price: Number(r.price), stock: r.stock, reorder_level: r.reorderLevel }));
    const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(data), "Inventory");
    if (format === "csv") { const csv = XLSX.utils.sheet_to_csv(workbook.Sheets.Inventory!); res.type("text/csv").attachment("inventory.csv").send(csv); }
    else { const file = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }); res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").attachment("inventory.xlsx").send(file); }
  } catch (error) { next(error); }
});
app.get("/api/files/sales", protect("sales:download"), async (req, res, next) => {
  try {
    const { days } = validate(z.object({ days: z.coerce.number().int().min(1).max(3650).default(3650) }), req.query);
    const sales = await prisma.sale.findMany({ where: { soldAt: { gte: new Date(Date.now() - days * 86_400_000) } }, include: { variant: { select: { sku: true } } }, orderBy: { soldAt: "asc" } });
    const rows = sales.map((s) => ({ sku: s.variant.sku, quantity: s.quantity, unit_price: Number(s.unitPrice), total: Number(s.total), channel: s.channel, sold_at: s.soldAt.toISOString() }));
    const format = validate(z.enum(["csv", "xlsx"]).default("xlsx"), req.query.format);
    const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "Sales");
    if (format === "csv") return res.type("text/csv").attachment("sales.csv").send(XLSX.utils.sheet_to_csv(workbook.Sheets.Sales!));
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").attachment("sales.xlsx").send(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  } catch (error) { next(error); }
});
app.post("/api/files/sales", protect("sales:upload"), upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Attach a CSV or XLSX file in the 'file' field" });
    const workbook = XLSX.read(req.file.buffer, { type: "buffer" });
    const rows = z.array(CsvSale).parse(XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]!]));
    const results = [];
    for (const row of rows) {
      const variant = await prisma.variant.findUnique({ where: { sku: row.sku }, select: { id: true } });
      if (!variant) throw Object.assign(new Error(`Unknown SKU: ${row.sku}`), { status: 400 });
      const sale = await prisma.sale.create({ data: { variantId: variant.id, quantity: row.quantity, unitPrice: row.unit_price, total: row.total ?? row.unit_price * row.quantity, channel: row.channel, soldAt: row.sold_at ? new Date(row.sold_at) : new Date() } });
      await auditWrite(req, "Sale", sale.id, row); results.push({ id: sale.id, sku: row.sku });
    }
    res.json({ imported: results.length, rows: results });
  } catch (error) { next(error); }
});
app.post("/api/files/inventory", protect("inventory:upload"), upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Attach a CSV or XLSX file in the 'file' field" });
    const workbook = XLSX.read(req.file.buffer, { type: "buffer" });
    const rows = z.array(CsvInventory).parse(XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]!]));
    const results = [];
    for (const row of rows) {
      const variant = await prisma.variant.update({ where: { sku: row.sku }, data: { stock: row.stock, ...(row.reorder_level === undefined ? {} : { reorderLevel: row.reorder_level }), ...(row.price === undefined ? {} : { price: row.price }) } });
      await auditWrite(req, "Variant", variant.id, row);
      results.push({ sku: row.sku, stock: variant.stock });
    }
    res.json({ imported: results.length, rows: results });
  } catch (error) { next(error); }
});

app.get("/api/dashboards", protect("dashboard:generate"), async (req, res, next) => {
  try { res.json({ data: await prisma.dashboard.findMany({ where: req.actor?.type === "HUMAN" ? { ownerId: req.actor.id } : {}, orderBy: { updatedAt: "desc" } }) }); }
  catch (error) { next(error); }
});
app.post("/api/dashboards", protect("dashboard:generate"), async (req, res, next) => {
  try {
    if (req.actor?.type !== "HUMAN") return res.status(403).json({ error: "Dashboards require a human owner" });
    const data = validate(z.object({ title: z.string().min(1).max(120), config: z.record(z.string(), z.unknown()) }), req.body);
    const dashboard = await prisma.dashboard.create({ data: { ...data, config: data.config as Prisma.InputJsonValue, ownerId: req.actor.id } });
    await auditWrite(req, "Dashboard", dashboard.id, data);
    res.status(201).json(dashboard);
  } catch (error) { next(error); }
});
app.get("/api/audit", protect("user:manage"), async (_req, res, next) => {
  try {
    const rows = await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 12, select: { id: true, actorType: true, actorId: true, action: true, entity: true, entityId: true, success: true, createdAt: true } });
    res.json({ data: rows });
  } catch (error) { next(error); }
});
app.get("/api/users", protect("user:manage"), async (_req, res, next) => {
  try { res.json({ data: await prisma.user.findMany({ select: { id: true, email: true, name: true, role: true, createdAt: true } }) }); } catch (error) { next(error); }
});
app.post("/api/users", protect("user:manage"), async (req, res, next) => {
  try { const data = validate(UserInput, req.body); const user = await prisma.user.create({ data: { email: data.email, name: data.name, role: data.role, passwordHash: await bcrypt.hash(data.password, 12) }, select: { id: true, email: true, name: true, role: true, createdAt: true } }); await auditWrite(req, "User", user.id, { email: user.email, role: user.role }); res.status(201).json(user); }
  catch (error) { next(error); }
});
app.patch("/api/users/:id", protect("user:manage"), async (req, res, next) => {
  try { const id = validate(z.string().min(1), req.params.id); const data = validate(UserInput.partial(), req.body); const { password, ...fields } = data; const user = await prisma.user.update({ where: { id }, data: { ...fields, ...(password ? { passwordHash: await bcrypt.hash(password, 12) } : {}) }, select: { id: true, email: true, name: true, role: true, createdAt: true } }); await auditWrite(req, "User", user.id, fields); res.json(user); }
  catch (error) { next(error); }
});
app.delete("/api/users/:id", protect("user:manage"), async (req, res, next) => {
  try { const id = validate(z.string().min(1), req.params.id); if (req.actor?.id === id) return res.status(400).json({ error: "You cannot delete your own account" }); await prisma.user.delete({ where: { id } }); await auditWrite(req, "User", id, {}); res.status(204).end(); }
  catch (error) { next(error); }
});

app.post("/api/prompt", authorizePrompt, async (req, res, next) => {
  try {
    const action = promptActions.get(req)!;
    if (action.kind === "list_products") return res.json({ message: "Current catalog", data: await prisma.product.findMany({ include: { variants: true }, take: 100 }) });
    if (action.kind === "low_stock") { const rows = await prisma.variant.findMany({ include: { product: true }, take: 500 }); return res.json({ message: "Variants at or below reorder level", data: rows.filter((v) => v.stock <= v.reorderLevel) }); }
    if (action.kind === "update_stock") {
      const updated = await prisma.variant.update({ where: { sku: action.sku }, data: { stock: action.stock } });
      req.auditPermission = "inventory:update"; await auditWrite(req, "Variant", updated.id, action);
      return res.json({ message: `Updated ${action.sku} stock to ${action.stock}`, data: updated });
    }
    if (action.kind === "create_product") {
      const parsed = validate(ProductInput, { ...action.product, brand: action.product.brand || "Allbirds", externalId: `prompt-${crypto.randomUUID()}` });
      const data = { ...parsed, externalId: parsed.externalId ?? `prompt-${crypto.randomUUID()}` };
      const product = await prisma.product.create({ data });
      req.auditPermission = "product:create"; await auditWrite(req, "Product", product.id, data);
      return res.status(201).json({ message: "Product created", data: product });
    }
    if (action.kind === "update_product") {
      const product = await prisma.product.findFirst({ where: { OR: [{ title: { equals: action.search, mode: "insensitive" } }, { handle: { equals: action.search, mode: "insensitive" } }] } });
      if (!product) return res.status(404).json({ error: `Product not found: ${action.search}` });
      const updated = await prisma.product.update({ where: { id: product.id }, data: action.updates });
      req.auditPermission = "product:update"; await auditWrite(req, "Product", updated.id, action);
      return res.json({ message: `Updated ${product.title}`, data: updated });
    }
    if (action.kind === "dashboard") {
      if (!req.actor || req.actor.type !== "HUMAN") return res.status(403).json({ error: "Dashboard generation requires a human account" });
      const dashboard = await prisma.dashboard.create({ data: { ownerId: req.actor.id, title: action.title, config: { metric: "sales_and_inventory", days: 30 } } });
      req.auditPermission = "dashboard:generate"; await auditWrite(req, "Dashboard", dashboard.id, action);
      return res.json({ message: "Dashboard created", data: dashboard });
    }
    if (action.kind === "export_inventory") return res.redirect("/api/files/inventory?format=xlsx");
    res.json({ message: "I can list products, show low stock, set SKU stock, create or update a product, generate a dashboard, or export inventory. Uploads use the file upload control." });
  } catch (error) { next(error); }
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const err = error as { status?: number; message?: string; code?: string };
  console.error("API request failed:", error);
  const status = err.status ?? (err.code === "P2025" ? 404 : err.code === "P2002" ? 409 : 500);
  res.status(status).json({ error: status === 500 ? "Internal server error" : err.message ?? "Request failed", ...(status === 500 ? {} : { detail: err.message }) });
});

const port = Number(process.env.PORT ?? 4000);
app.listen(port, "0.0.0.0", () => console.log(`Agentic Commerce API listening on ${port}`));
