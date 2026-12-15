# Evaluator Guide

This repository provides two distinct entry points backed by one PostgreSQL database and one authorization layer:

- **Public landing**: `/` introduces the platform and offers separate human and agent paths.
- **Human Admin**: `/login` is an email/password-only form and opens a visual workspace with dashboard, catalog, inventory, sales, prompt studio, and (for admins) team management.
- **Agent integration guide**: `/docs/agent` documents API authentication, permissions, MCP tools, and examples without publishing credentials.
- **Agent test console**: `/agent` uses agent client credentials, displays the issued role/scopes, and sends bearer-authenticated JSON API calls. It is a human-operated test client; external AI applications should use the documented JSON API or MCP transport.

The human JWT and agent client credential/token flows are separate. API authorization is enforced by `backend/src/auth/permissions.ts` and `requirePermission()` in `backend/src/auth/middleware.ts`. MCP delegates each tool operation to the backend using the configured agent identity, so MCP and direct API calls share RBAC and auditing.

## Requirement coverage

| Requirement | Implementation | Verification/status |
|---|---|---|
| Human dashboard, catalog, inventory, sales, team RBAC | React admin UI and protected Express endpoints | Local smoke and production build passed |
| CSV/XLSX imports and exports | Inventory and sales file API + UI | CSV imports and XLSX downloads passed in smoke |
| Prompt operations and dashboard configs | Deterministic parser with optional OpenAI/Gemini tools | Stock prompt and dashboard save passed in smoke |
| Independent agent identity and scoped JSON | Credential token exchange + central permissions map | Readonly, inventory and admin access tested in smoke |
| MCP over Streamable HTTP and STDIO | MCP SDK tools proxy the backend as an agent principal | Authenticated tool discovery/call and readonly denial passed in smoke |
| Configurable Shopify-compatible scrape | `SHOPIFY_BRAND_URL` scraper and CSV fallback | Live network unavailable; fallback source is recorded |
| Human vs agent UI distinction | `/login` human UI and `/agent` Agent Console | Both compile; public deployment is not available |
| Public deployment and GitHub | Render/Vercel config is present | Blocked by missing provider credentials and GitHub CLI/remote |

## Local setup (Windows PowerShell)

Prerequisites: Node.js 20+, npm, and PostgreSQL 14+ (or the included PGlite PostgreSQL-wire development fallback).

```powershell
cd D:\Rabiitt-Ai_E-Commerce
npm install
Copy-Item .env.example backend/.env
```

Edit `backend/.env` and set a random `JWT_SECRET` of at least 32 characters. Keep the PGlite `DATABASE_URL` at port 55445. Optional LLM variables can stay empty for deterministic prompt mode. In a separate terminal:

```powershell
cd D:\Rabiitt-Ai_E-Commerce
npm run db:local:setup
```

For system PostgreSQL instead of PGlite, initialize schema and sample data with:

```powershell
cd D:\Rabiitt-Ai_E-Commerce
npm run db:generate
npm run db:migrate
npm run scrape
npm run seed
```

For local MCP development, copy `.env.example` to `mcp-server/.env`; set `API_BASE_URL=http://localhost:4000`, `MCP_ACCESS_TOKEN` to a random local value, and the client ID/secret for the agent role you want to demonstrate. Run services in separate terminals (all commands start from the repository root):

```powershell
# Terminal 1, PGlite database + migration + seed (omit if using PostgreSQL)
cd D:\Rabiitt-Ai_E-Commerce
npm run db:local:setup

# Terminal 2, backend API (database setup already ran in Terminal 1)
cd D:\Rabiitt-Ai_E-Commerce
npm --workspace backend run dev

# Terminal 3, human admin + agent console frontend
cd D:\Rabiitt-Ai_E-Commerce
npm --workspace frontend run dev

# Terminal 4, MCP Streamable HTTP server
cd D:\Rabiitt-Ai_E-Commerce
npm --workspace mcp-server run dev
```

Open `http://localhost:5173/login` for people or `http://localhost:5173/agent` for the agent console. API health is `http://localhost:4000/health`; MCP health is `http://localhost:3001/health`, and the MCP endpoint is `http://localhost:3001/mcp`.

Human demo accounts: `admin@demo.com / Admin@123`, `manager@demo.com / Manager@123`, `analyst@demo.com / Analyst@123`. Seeded agent IDs are `demo-agent-client` (`AGENT_ADMIN`), `demo-inventory-client` (`AGENT_INVENTORY`), and `demo-readonly-client` (`AGENT_READONLY`). Agent secrets must be supplied separately and privately to evaluators; they are intentionally omitted from this public guide. Production seeding fails unless all three agent secrets are set in the provider secret manager.

## Agent JSON API

Request a separate agent JWT (use private credentials):

```powershell
$api = 'http://localhost:4000'
$credentials = @{ clientId = $env:AGENT_CLIENT_ID; clientSecret = $env:AGENT_CLIENT_SECRET } | ConvertTo-Json
$tokenResponse = Invoke-RestMethod -Method Post -Uri "$api/api/agent/token" -ContentType 'application/json' -Body $credentials
$agentToken = $tokenResponse.access_token
Invoke-RestMethod -Uri "$api/api/products?limit=5" -Headers @{ Authorization = "Bearer $agentToken" }
Invoke-RestMethod -Uri "$api/api/inventory" -Headers @{ Authorization = "Bearer $agentToken" }
Invoke-RestMethod -Uri "$api/api/sales?days=30" -Headers @{ Authorization = "Bearer $agentToken" }
```

Successful token JSON includes `access_token`, `token_type`, `expires_in`, `role`, and `scopes`. Product reads return `{ "data": [...], "nextCursor": null }`; inventory reads return `{ "data": [...] }`; sales reads return `{ "count": n, "revenue": n, "units": n, "sales": [...] }`. `AGENT_READONLY` receives `403 { "error": "Permission denied: inventory:update" }` for a stock PATCH. Missing/invalid credentials return 401. Denied attempts are audited.

Human admins log in with `POST /api/auth/login` and `{ "email", "password" }`. Never use a human bearer token for an agent operation.

## MCP connection

Tools: `list_products({ search? })`, `get_inventory({})`, `update_stock({ sku, stock })`, `sales_summary({ days? })`, `create_product({ title, handle, brand, price, category? })`, and `delete_product({ id })`. The MCP service checks `Authorization: Bearer <MCP_ACCESS_TOKEN>` on Streamable HTTP, then authenticates each backend request with the configured agent's client credentials.

HTTP MCP client configuration uses endpoint `http://localhost:3001/mcp` and authorization header `Bearer <private MCP_ACCESS_TOKEN>`. For a local trusted host, STDIO is:

```json
{
  "mcpServers": {
    "commerce-inventory": {
      "command": "npm",
      "args": ["--workspace", "mcp-server", "run", "stdio"],
      "cwd": "D:\\Rabiitt-Ai_E-Commerce",
      "env": {
        "API_BASE_URL": "http://localhost:4000",
        "AGENT_CLIENT_ID": "demo-readonly-client",
        "AGENT_CLIENT_SECRET": "<provide-privately>",
        "MCP_ACCESS_TOKEN": "<private-local-token>"
      }
    }
  }
}
```

For a permission-denial demonstration, connect MCP using a read-only agent and call `update_stock`; the backend rejects it. `list_products`, `get_inventory`, and `sales_summary` are allowed for the read-only role. Use `AGENT_ADMIN` for permitted catalog and stock mutations.

## Reproduce the principal workflows

1. Log in as Admin, review the dashboard and catalog, then add/update a product and inspect inventory.
2. Upload `sample-data/inventory_sample.xlsx` on Inventory and download an XLSX export.
3. In Prompt Studio, find low stock, set a SKU's stock, choose an inventory CSV/XLSX and run the upload prompt, or ask to export inventory.
4. Generate a dashboard prompt and confirm it appears in the dashboard endpoint.
5. As an authorized manager, use `Update product Wool Runner price to 105`; verify an Analyst gets 403 for the same prompt.
6. Sign in as Analyst; reads/downloads work, while stock and product writes are denied. Inventory Manager can edit stock and upload files but cannot delete products or manage users.
7. Open `/agent`, authenticate with private client credentials, inspect scopes, request JSON catalog/inventory/sales, and try stock update as readonly to see a real 403.
8. Connect an MCP client; discover tools and invoke `list_products`, then exercise the read-only denied `update_stock` call.
9. Run `npm run build` and `npm run smoke` for production builds and integration checks.

## Deployment and data provenance

There are no verified public service URLs in this workspace. Set actual URLs in this guide only after deploying and testing. Production services use Render (API and MCP), Vercel (frontend), and an externally provisioned PostgreSQL database. Allbirds is the configured sample brand. The current `products.json` records a CSV fallback because live `/products.json` access was unavailable; it is not represented as live scraped data.

When `LLM_API_KEY` is absent, prompt operations use a deterministic parser; this is not live model inference. An MCP-compatible external LLM can use the authenticated tools as its tool-calling interface.
