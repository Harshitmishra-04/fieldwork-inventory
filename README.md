# Agentic E-Commerce Admin & Inventory System

Admin-only inventory and catalog application for a D2C brand. It has a React admin UI, a role-protected JSON API, prompt-driven operations, CSV/XLSX workflows, and an authenticated MCP service. No customer-facing storefront is included.

## Current delivery status

- Admin UI, backend API, agent authentication, RBAC, prompt mode, file import/export, dashboards and MCP tools are implemented in this repository.
- Local validation: backend, frontend and MCP production builds pass. The end-to-end smoke provisions a local PostgreSQL-compatible database and verifies login, RBAC denials, stock updates, CSV upload, XLSX download, prompts, dashboards, agent login and MCP tool access.
- Deployment URLs and GitHub repository have not been created. See [SUBMISSION.md](SUBMISSION.md) for accurate status and the five-minute demo script.
- Human and AI agent experiences are separate: open `/login` for the admin workspace and `/agent` for the credential-based Agent Console. See the [Evaluator Guide](docs/EVALUATOR_GUIDE.md) for API/MCP workflows. Agent secrets are omitted from public docs and frontend code.
- Public entry routes: `/` is the product landing page, `/login` is human-only sign-in, `/docs/agent` is the public API/MCP overview, and `/agent` is a human-operated agent test console.
- Allbirds is the configured brand. Live `/products.json` access failed in this environment; `sample-data/products_fallback.csv` is the clearly documented fallback source.

## Stack

Node.js 20, Express, TypeScript, Prisma, PostgreSQL, Zod, JSON Web Tokens, bcryptjs, Multer, SheetJS, csv-parse, Helmet, CORS and express-rate-limit. Frontend: React, Vite, TypeScript, Tailwind, Recharts, React Router and Axios. MCP: TypeScript SDK using Streamable HTTP or stdio. LLM providers: OpenAI and Gemini, with deterministic prompt parsing available for local demos.

## Local setup

Requirements: Node.js 20+ and PostgreSQL 14+. If system PostgreSQL is unavailable, use the included persistent PGlite PostgreSQL-wire setup (`npm run db:local:setup`). It applies migrations and seeds development data; use managed PostgreSQL for deployment.

1. Copy `.env.example` to `backend/.env`. Set a random `JWT_SECRET` (32+ characters). Optional LLM variables can remain empty. For PGlite use `postgresql://postgres:postgres@127.0.0.1:55445/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`.
2. From the repository root run `npm install`.
3. For PGlite, run `npm run db:local:setup` and leave it running; it starts the database, applies the migration, and seeds sample data. For system PostgreSQL, run `npm run db:generate`, `npm run db:migrate`, `npm run scrape`, and `npm run seed` instead.
4. Copy `.env.example` to `mcp-server/.env`; set its API URL, MCP bearer token, and agent client credentials. Start all services with `npm run dev`.
5. Open the human admin frontend at `http://localhost:5173/login`, the separate Agent Console at `http://localhost:5173/agent`, API at `http://localhost:4000`, and MCP at `http://localhost:3001/mcp`.

The MCP workspace loads its own environment, so copy `.env.example` to `mcp-server/.env` and set `API_BASE_URL=http://localhost:4000`, `AGENT_CLIENT_ID`, `AGENT_CLIENT_SECRET`, and a private random `MCP_ACCESS_TOKEN` there. For stdio run `npm --workspace mcp-server run stdio`; the HTTP MCP endpoint additionally checks `Authorization: Bearer $MCP_ACCESS_TOKEN`. Vite uses the default local API URL; to override it, set `VITE_API_BASE_URL` in `frontend/.env.local`.

## Seeded demo access

- Admin: `admin@demo.com` / `Admin@123`
- Inventory Manager: `manager@demo.com` / `Manager@123`
- Analyst: `analyst@demo.com` / `Analyst@123`
- Agent clients: `demo-agent-client` (`AGENT_ADMIN`), `demo-inventory-client` (`AGENT_INVENTORY`), and `demo-readonly-client` (`AGENT_READONLY`). Their local secrets come from the development seed defaults; production secrets must be supplied through the host's secret manager and are never published here.

Admin agent scopes: product read/create/update/delete, inventory read/update, sales read. Inventory agent scopes: product read/create/update, inventory read/update, sales read. Read-only agent scopes: product read, inventory read, sales read. The local development seed provisions demo agent credentials; use only privately supplied credentials for public evaluations. Production seeding refuses to run unless all three agent secrets are set in the host environment.

The seed creates five variants per product, low-stock examples, and 1,500 synthetic sales over the previous 90 days. It only replaces rows in its `demo-*` sales channels.

## Useful prompts

- `Show me products with low stock`
- `Set SKU WOOL-RUNNER-8 stock to 28`
- `Create product Everyday Sock handle everyday-sock price 18`
- `Update product Wool Runner price to 105`
- `Generate a sales dashboard for this month`
- `Export inventory to Excel`

Prompt actions use a deterministic parser when no key is configured. Every write is validated, permission-checked and audited.

## API and docs

See [docs/EVALUATOR_GUIDE.md](docs/EVALUATOR_GUIDE.md), [docs/api.md](docs/api.md), [docs/auth-rbac.md](docs/auth-rbac.md), [docs/architecture.md](docs/architecture.md), and [docs/setup-prompt.md](docs/setup-prompt.md). Inventory import expects `sku,stock,reorder_level,price`; sample CSV and XLSX files are in `sample-data/`.

## Deployment

- Render blueprint: root `render.yaml` deploys the API and MCP web service. Supply PostgreSQL `DATABASE_URL`, `CORS_ORIGIN`, and MCP agent credentials through Render secret settings.
- Vercel: create a project rooted at `frontend/`, set `VITE_API_BASE_URL` to the API origin, and deploy with [frontend/vercel.json](frontend/vercel.json).
- PostgreSQL: provide a managed PostgreSQL `DATABASE_URL` from Neon, Supabase or another PostgreSQL host.

Do not commit `.env` files or real tokens. Public URLs and repository status are recorded only after verified publication in [SUBMISSION.md](SUBMISSION.md).
