import "dotenv/config";
import dotenv from "dotenv";
dotenv.config({ path: new URL("../../backend/.env", import.meta.url) });
import { randomUUID } from "node:crypto";
import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";

const API = (process.env.API_BASE_URL ?? "http://localhost:4000").replace(/\/$/, "");
let cachedToken = "";
let expiresAt = 0;
async function token() {
  if (process.env.AGENT_ACCESS_TOKEN) return process.env.AGENT_ACCESS_TOKEN;
  if (cachedToken && Date.now() < expiresAt) return cachedToken;
  const clientId = process.env.AGENT_CLIENT_ID;
  const clientSecret = process.env.AGENT_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("AGENT_CLIENT_ID and AGENT_CLIENT_SECRET must be configured for MCP.");
  const response = await fetch(`${API}/api/agent/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId, clientSecret }) });
  if (!response.ok) throw new Error(`Agent auth failed (${response.status})`);
  const data = await response.json() as { access_token: string; expires_in: number };
  cachedToken = data.access_token; expiresAt = Date.now() + (data.expires_in - 60) * 1000;
  return cachedToken;
}
async function request(path: string, init: RequestInit = {}) {
  const bearer = await token();
  const response = await fetch(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${bearer}`, ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers } });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error((body as { error?: string } | null)?.error ?? `Backend request failed (${response.status})`);
  return body;
}

function createServer() {
  const server = new McpServer({ name: "agentic-ecommerce-inventory", version: "1.0.0" });
  server.registerTool("list_products", { description: "Search and list catalog products with variants.", inputSchema: { search: z.string().optional() } }, async ({ search }) => ({ content: [{ type: "text", text: JSON.stringify(await request(`/api/products?limit=100${search ? `&search=${encodeURIComponent(search)}` : ""}`), null, 2) }] }));
  server.registerTool("get_inventory", { description: "Read all variant stock levels and reorder thresholds.", inputSchema: {} }, async () => ({ content: [{ type: "text", text: JSON.stringify(await request("/api/inventory"), null, 2) }] }));
  server.registerTool("update_stock", { description: "Set inventory stock for a SKU. Requires an agent inventory role or admin role.", inputSchema: { sku: z.string().min(1), stock: z.number().int().min(0) } }, async ({ sku, stock }) => ({ content: [{ type: "text", text: JSON.stringify(await request(`/api/inventory/${encodeURIComponent(sku)}`, { method: "PATCH", body: JSON.stringify({ stock }) }), null, 2) }] }));
  server.registerTool("sales_summary", { description: "Read sales metrics for the requested trailing number of days.", inputSchema: { days: z.number().int().min(1).max(365).default(30) } }, async ({ days }) => ({ content: [{ type: "text", text: JSON.stringify(await request(`/api/sales?days=${days}`), null, 2) }] }));
  server.registerTool("create_product", { description: "Create a catalog product. Requires an inventory agent or admin role.", inputSchema: { title: z.string().min(1), handle: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), brand: z.string().min(1), price: z.number().nonnegative(), category: z.string().optional() } }, async (args) => ({ content: [{ type: "text", text: JSON.stringify(await request("/api/products", { method: "POST", body: JSON.stringify(args) }), null, 2) }] }));
  server.registerTool("delete_product", { description: "Delete a product. Requires an agent admin role.", inputSchema: { id: z.string().min(1) } }, async ({ id }) => ({ content: [{ type: "text", text: JSON.stringify(await request(`/api/products/${encodeURIComponent(id)}`, { method: "DELETE" }), null, 2) }] }));
  return server;
}

if (process.argv.includes("--stdio")) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
} else {
  const app = express(); app.use(express.json());
  app.get("/health", (_req, res) => res.json({ ok: true, service: "agentic-commerce-mcp" }));
  app.use("/mcp", (req, res, next) => {
    const expected = process.env.MCP_ACCESS_TOKEN;
    if (!expected) return res.status(503).json({ error: "MCP_ACCESS_TOKEN is not configured" });
    const provided = req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    const left = Buffer.from(provided), right = Buffer.from(expected);
    if (left.length !== right.length || !timingSafeEqual(left, right)) return res.status(401).json({ error: "MCP authentication required" });
    next();
  });
  app.post("/mcp", async (req, res) => {
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void transport.close(); void server.close(); });
    try { await server.connect(transport); await transport.handleRequest(req, res, req.body); }
    catch (error) { if (!res.headersSent) res.status(500).json({ error: String(error) }); }
  });
  const port = Number(process.env.PORT ?? 3001);
  app.listen(port, "0.0.0.0", () => console.log(`MCP server listening on ${port} at /mcp (${randomUUID().slice(0, 8)})`));
}
