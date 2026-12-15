# Assessment submission details

This file lists only verified outcomes. Update URLs after deployment and test them from a public network before submitting the assessment form.

## Copy-paste assessment fields

- **D2C brand:** Allbirds; current product snapshot is an attributed CSV fallback because live Shopify endpoint access failed.
- **Admin system type:** Private admin-only D2C product, sales, and inventory operations dashboard.
- **Admin web app URL:** Not deployed.
- **Agentic JSON API base URL:** Not deployed.
- **MCP server URL:** Not deployed.
- **Public GitHub repository:** Not published; the workspace has no initialized Git repository or configured remote.
- **Human test accounts:** `admin@demo.com / Admin@123` (ADMIN) and `manager@demo.com / Manager@123` (INVENTORY_MANAGER); Analyst: `analyst@demo.com / Analyst@123`.
- **Agent test credentials and permissions:** IDs and roles: `demo-readonly-client` (catalog/inventory/sales read), `demo-inventory-client` (read plus product create/update and inventory update), and `demo-agent-client` (agent admin including product deletion). Agent secrets are to be shared privately, not included in public repository files.
- **Five-minute video:** Not yet recorded or uploaded; attach the recording URL after creating it.
- **Features:** Human login and RBAC; product/inventory/sales CRUD and reports; CSV/XLSX; prompt operations and dashboards; separate Agent Console; scoped JSON API; authenticated MCP tools; audit logs; seed data and deployment configuration.
- **Stack:** React/Vite/TypeScript/Tailwind/Recharts/React Router/Axios; Node 20/Express/TypeScript/Prisma/PostgreSQL/Zod/JWT/bcrypt/Multer/SheetJS/csv-parse; MCP TypeScript SDK; configurable OpenAI/Gemini with deterministic prompt parsing fallback; Render, Vercel and managed PostgreSQL configuration.

1. **D2C brand:** Allbirds. A curated fallback product sample is in the repo; live scraping did not succeed in this environment.
2. **Admin system:** Private admin-only inventory management application. No public storefront.
3. **Admin frontend URL:** Not deployed.
4. **Agent JSON API base URL:** Not deployed; local default `http://localhost:4000`.
5. **MCP server URL:** Not deployed; local default `http://localhost:3001/mcp`.
6. **Public GitHub repository:** Not published. The workspace did not contain a Git repository or configured GitHub remote.
7. **Human demo credentials:** `admin@demo.com / Admin@123` (ADMIN); `manager@demo.com / Manager@123` (INVENTORY_MANAGER); analyst: `analyst@demo.com / Analyst@123` (ANALYST).
8. **Agent demo credentials:** `demo-agent-client` (`AGENT_ADMIN`: product read/create/update/delete, inventory read/update, sales read), `demo-inventory-client` (`AGENT_INVENTORY`: product read/create/update, inventory read/update, sales read), and `demo-readonly-client` (`AGENT_READONLY`: product/inventory/sales read). Share agent secrets privately with evaluators; do not publish them in this repository. Production seed requires secrets supplied through the host's secret manager.
9. **Implemented features:** Prisma schema/migration and demo seed; configurable Shopify scraper with CSV fallback; human/agent authentication; central backend RBAC and audit logs; catalog/inventory/user CRUD endpoints; inventory and sales CSV/XLSX import/export; sales summaries; deterministic prompt read/create/update/dashboard/file actions with optional tool-calling LLM providers; React admin login, overview charts, catalog, stock, sales, prompt studio and team management; authenticated MCP tools on stdio/Streamable HTTP; API, security, setup, architecture and deployment documentation.
10. **Technology:** Node 20, Express, TypeScript, Prisma, PostgreSQL, Zod, JWT, bcryptjs, Multer, SheetJS, csv-parse, Helmet, CORS, express-rate-limit; React, Vite, TypeScript, Tailwind, Recharts, React Router, Axios; MCP TypeScript SDK.
11. **Local run:** Copy `.env.example` to `backend/.env`, set `JWT_SECRET`, and run `npm install`. For PGlite, run `npm run db:local:setup` to start the database and apply migrations/seed. For system PostgreSQL, run the DB generate/migrate, scrape, and seed commands. Start services with `npm run dev` or the separate workspace commands. Admin: `http://localhost:5173/login`; Agent Console: `http://localhost:5173/agent`; MCP: `http://localhost:3001/mcp` with configured `MCP_ACCESS_TOKEN`.
12. **Five-minute demo script:**
    - 0:00–0:30: Introduce the admin-only Allbirds inventory workspace and log in as Admin.
    - 0:30–1:10: Show overview metrics, sales trend, low-stock watch and catalog.
    - 1:10–1:50: Open Inventory, upload the sample CSV/XLSX, update a SKU count, and download Excel.
    - 1:50–2:35: Use Prompt Studio to list low-stock variants and set a SKU stock value; show a dashboard prompt.
    - 2:35–3:10: Sign in as Analyst and demonstrate read-only access / denied stock update.
    - 3:10–3:50: Open the separate `/agent` console, authenticate as an agent, inspect scopes, call `/api/products` and `/api/inventory`, and show the readonly role's denied stock write.
    - 3:50–4:35: Connect an MCP client using the MCP URL and bearer token; call `list_products`, `get_inventory`, and `update_stock`.
    - 4:35–5:00: Summarize role checks, audit events, deployment architecture and setup documentation.

## Deployment checklist

Provision PostgreSQL, deploy the backend and MCP services from `render.yaml`, deploy `frontend/` on Vercel, set `VITE_API_BASE_URL`, `CORS_ORIGIN`, and the MCP agent credentials in provider secret settings, then seed demo data. Replace the demo agent secret before making the MCP service public. Verify all listed flows, record the three actual public URLs, and publish the repository before submitting the Google Form linked in the assessment PDF.
