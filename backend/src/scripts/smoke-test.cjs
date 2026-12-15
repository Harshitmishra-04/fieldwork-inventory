const { spawn } = require("node:child_process");
const path = require("node:path");

async function main() {
  const dbUrl = new URL(process.env.DATABASE_URL);
  dbUrl.searchParams.set("sslmode", "disable");
  dbUrl.searchParams.set("connection_limit", "1");
  dbUrl.searchParams.set("pgbouncer", "true");
  const tsxCli = path.resolve(process.cwd(), "..", "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsxCli, "src/server.ts"], { stdio: "inherit", env: { ...process.env, DATABASE_URL: dbUrl.toString(), PORT: "4100", JWT_SECRET: "smoke-test-secret-that-is-long-enough-123456" } });
  let mcp;
  try {
    const origin = "http://127.0.0.1:4100";
    let healthy = false;
    for (let i = 0; i < 40; i++) {
      try { if ((await fetch(`${origin}/health`)).ok) { healthy = true; break; } } catch { await new Promise((resolve) => setTimeout(resolve, 250)); }
    }
    if (!healthy) throw new Error("API did not become healthy");
    async function login(email, password) {
      const response = await fetch(`${origin}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
      if (!response.ok) throw new Error(`Login failed for ${email}: ${response.status} ${(await response.text()).slice(0, 500)}`);
      return (await response.json()).token;
    }
    async function call(token, endpoint, init = {}) {
      const multipart = typeof FormData !== "undefined" && init.body instanceof FormData;
      return fetch(`${origin}${endpoint}`, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.body && !multipart ? { "content-type": "application/json" } : {}), ...init.headers } });
    }
    const admin = await login("admin@demo.com", "Admin@123");
    const manager = await login("manager@demo.com", "Manager@123");
    const analyst = await login("analyst@demo.com", "Analyst@123");
    const catalog = await call(analyst, "/api/products?limit=20");
    const catalogData = (await catalog.json()).data;
    if (!catalog.ok || catalogData.length < 5) throw new Error("Analyst catalog read failed");
    const sales = await call(analyst, "/api/sales?days=90");
    if (!sales.ok || (await sales.json()).count !== 1500) throw new Error("Analyst sales read failed");
    const inventory = await call(manager, "/api/inventory");
    const variants = (await inventory.json()).data;
    const chosen = variants[0];
    const denied = await call(analyst, `/api/inventory/${encodeURIComponent(chosen.sku)}`, { method: "PATCH", body: JSON.stringify({ stock: chosen.stock + 1 }) });
    if (denied.status !== 403) throw new Error(`Analyst stock write should be forbidden, got ${denied.status}`);
    const changed = await call(manager, `/api/inventory/${encodeURIComponent(chosen.sku)}`, { method: "PATCH", body: JSON.stringify({ stock: chosen.stock + 1 }) });
    if (!changed.ok) throw new Error(`Manager stock update failed: ${changed.status}`);
    const restored = await call(manager, `/api/inventory/${encodeURIComponent(chosen.sku)}`, { method: "PATCH", body: JSON.stringify({ stock: chosen.stock }) });
    if (!restored.ok) throw new Error("Stock restoration failed");
    const csvForm = new FormData();
    csvForm.append("file", new Blob([`sku,stock,reorder_level,price\n${chosen.sku},${chosen.stock},${chosen.reorderLevel},${Number(chosen.price)}\n`], { type: "text/csv" }), "inventory-smoke.csv");
    const uploadResponse = await call(manager, "/api/files/inventory", { method: "POST", body: csvForm });
    if (!uploadResponse.ok || (await uploadResponse.json()).imported !== 1) throw new Error("CSV inventory upload failed");
    const saleForm = new FormData();
    saleForm.append("file", new Blob([`sku,quantity,unit_price,total,channel,sold_at\n${chosen.sku},1,${Number(chosen.price)},${Number(chosen.price)},smoke-test,${new Date().toISOString()}\n`], { type: "text/csv" }), "sales-smoke.csv");
    const salesUpload = await call(manager, "/api/files/sales", { method: "POST", body: saleForm });
    if (!salesUpload.ok || (await salesUpload.json()).imported !== 1) throw new Error("Sales CSV upload failed");
    const salesDownload = await call(analyst, "/api/files/sales?format=xlsx&days=90");
    if (!salesDownload.ok || !(salesDownload.headers.get("content-type") ?? "").includes("spreadsheetml")) throw new Error("Sales XLSX download failed");
    const product = catalogData[0];
    const variantSku = `SMOKE-${Date.now()}`;
    const variantCreate = await call(manager, `/api/products/${product.id}/variants`, { method: "POST", body: JSON.stringify({ sku: variantSku, price: Number(product.price), stock: 1 }) });
    if (variantCreate.status !== 201) throw new Error("Manager variant creation failed");
    const variantDelete = await call(admin, `/api/inventory/${variantSku}`, { method: "DELETE" });
    if (variantDelete.status !== 204) throw new Error("Admin variant deletion failed");
    const userCreate = await call(admin, "/api/users", { method: "POST", body: JSON.stringify({ name: "Smoke Test User", email: `smoke-${Date.now()}@demo.local`, password: "SmokeTest@123", role: "ANALYST" }) });
    if (userCreate.status !== 201) throw new Error("Admin user creation failed");
    const createdUser = await userCreate.json();
    const userUpdate = await call(admin, `/api/users/${createdUser.id}`, { method: "PATCH", body: JSON.stringify({ role: "INVENTORY_MANAGER" }) });
    if (!userUpdate.ok) throw new Error("Admin user role update failed");
    if ((await call(admin, `/api/users/${createdUser.id}`, { method: "DELETE" })).status !== 204) throw new Error("Admin user deletion failed");
    const promptResponse = await call(manager, "/api/prompt", { method: "POST", body: JSON.stringify({ prompt: `Set SKU ${chosen.sku} stock to ${chosen.stock + 2}` }) });
    if (!promptResponse.ok) throw new Error("Prompt stock update failed");
    await call(manager, `/api/inventory/${encodeURIComponent(chosen.sku)}`, { method: "PATCH", body: JSON.stringify({ stock: chosen.stock }) });
    const promptPrice = await call(manager, "/api/prompt", { method: "POST", body: JSON.stringify({ prompt: `Update product ${product.title} price to ${Number(product.price) + 1}` }) });
    if (!promptPrice.ok || Number((await promptPrice.json()).data.price) !== Number(product.price) + 1) throw new Error("Prompt product update failed");
    const deniedPromptPrice = await call(analyst, "/api/prompt", { method: "POST", body: JSON.stringify({ prompt: `Update product ${product.title} price to ${Number(product.price) + 2}` }) });
    if (deniedPromptPrice.status !== 403) throw new Error("Analyst prompt product update should be forbidden");
    await call(manager, "/api/prompt", { method: "POST", body: JSON.stringify({ prompt: `Update product ${product.title} price to ${Number(product.price)}` }) });
    const dash = await call(analyst, "/api/dashboards", { method: "POST", body: JSON.stringify({ title: "Smoke test dashboard", config: { metric: "sales" } }) });
    if (dash.status !== 201) throw new Error(`Analyst dashboard creation failed: ${dash.status}`);
    const download = await call(analyst, "/api/files/inventory?format=xlsx");
    if (!download.ok || !(download.headers.get("content-type") ?? "").includes("spreadsheetml")) throw new Error("XLSX download failed");
    const agentResponse = await fetch(`${origin}/api/agent/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId: "demo-agent-client", clientSecret: "DemoAgent@123" }) });
    if (!agentResponse.ok) throw new Error("Agent credentials rejected");
    const agent = (await agentResponse.json()).access_token;
    const agentInventory = await call(agent, "/api/inventory");
    if (!agentInventory.ok) throw new Error("Agent inventory read failed");
    const agentStockBefore = (await agentInventory.json()).data.find((row) => row.sku === chosen.sku)?.stock;
    if (agentStockBefore === undefined) throw new Error("Agent inventory did not include the selected SKU");
    if (!(await call(agent, `/api/inventory/${encodeURIComponent(chosen.sku)}`, { method: "PATCH", body: JSON.stringify({ stock: agentStockBefore + 1 }) })).ok) throw new Error("Admin agent permitted stock update failed");
    if (!(await call(agent, `/api/inventory/${encodeURIComponent(chosen.sku)}`, { method: "PATCH", body: JSON.stringify({ stock: agentStockBefore }) })).ok) throw new Error("Admin agent stock restoration failed");
    const inventoryAgentResponse = await fetch(`${origin}/api/agent/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId: "demo-inventory-client", clientSecret: "DemoInventory@123" }) });
    if (!inventoryAgentResponse.ok) throw new Error("Inventory agent credentials rejected");
    const inventoryAgent = (await inventoryAgentResponse.json()).access_token;
    if (!(await call(inventoryAgent, `/api/inventory/${encodeURIComponent(chosen.sku)}`, { method: "PATCH", body: JSON.stringify({ stock: agentStockBefore + 1 }) })).ok) throw new Error("Inventory agent permitted stock update failed");
    if (!(await call(inventoryAgent, `/api/inventory/${encodeURIComponent(chosen.sku)}`, { method: "PATCH", body: JSON.stringify({ stock: agentStockBefore }) })).ok) throw new Error("Inventory agent stock restoration failed");
    const inventoryAgentDelete = await call(inventoryAgent, `/api/products/${product.id}`, { method: "DELETE" });
    if (inventoryAgentDelete.status !== 403) throw new Error(`Inventory agent product delete should be forbidden, got ${inventoryAgentDelete.status}`);
    mcp = spawn(process.execPath, [tsxCli, path.resolve(process.cwd(), "..", "mcp-server", "src", "index.ts")], { stdio: "inherit", env: { ...process.env, PORT: "4300", API_BASE_URL: origin, MCP_ACCESS_TOKEN: "mcp-smoke-access-token", AGENT_CLIENT_ID: "demo-readonly-client", AGENT_CLIENT_SECRET: "DemoReadonly@123" } });
    let mcpHealthy = false;
    for (let i = 0; i < 40; i++) {
      try { if ((await fetch("http://127.0.0.1:4300/health")).ok) { mcpHealthy = true; break; } } catch { await new Promise((resolve) => setTimeout(resolve, 250)); }
    }
    if (!mcpHealthy) throw new Error("MCP service did not become healthy");
    if ((await fetch("http://127.0.0.1:4300/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status !== 401) throw new Error("MCP should reject unauthenticated calls");
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
    const mcpClient = new Client({ name: "phase-smoke", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL("http://127.0.0.1:4300/mcp"), { requestInit: { headers: { authorization: "Bearer mcp-smoke-access-token" } } });
    await mcpClient.connect(transport);
    const tools = await mcpClient.listTools();
    if (!tools.tools.some((tool) => tool.name === "list_products")) throw new Error("MCP catalog tool missing");
    const toolResult = await mcpClient.callTool({ name: "list_products", arguments: { search: "Wool Runner" } });
    if (toolResult.isError || !JSON.stringify(toolResult).includes("Wool Runner")) throw new Error("MCP catalog call failed");
    const blockedTool = await mcpClient.callTool({ name: "update_stock", arguments: { sku: chosen.sku, stock: chosen.stock + 1 } });
    if (!blockedTool.isError) throw new Error("Read-only MCP agent should not update inventory");
    await mcpClient.close();
    console.log("Smoke checks passed: human login/RBAC, user CRUD, variant CRUD, inventory/sales CSV upload and XLSX download, prompt update, dashboard save, agent readonly/inventory/admin permissions, MCP auth/catalog and readonly-write denial.");
  } finally {
    mcp?.kill();
    if (mcp) await new Promise((resolve) => mcp.once("exit", resolve));
    child.kill();
    await new Promise((resolve) => child.once("exit", resolve));
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
