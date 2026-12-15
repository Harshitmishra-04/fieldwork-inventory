# Reusable brand setup workflow

Use this prompt with a deployment operator who has access to the intended hosting accounts. It creates a separate admin system and agent JSON API; it does not create or modify a public Shopify storefront.

```text
Set up an admin-only inventory system for this D2C brand.

Brand URL: <SHOPIFY_BRAND_URL>
Backend deployment: Render service from this repository, root directory .
Database: PostgreSQL using the private DATABASE_URL provided through the host's secret manager.
Frontend deployment: Vercel project rooted at frontend/.
MCP deployment: Render service rooted at the monorepo root and started from the mcp-server workspace.
Inventory upload: <CSV_OR_XLSX_FILE>

1. Verify the brand URL exposes /products.json. If it does, run `npm run scrape` and retain the source URL in sample-data/products.json. If access fails, import sample-data/products_fallback.csv and record that it is a fallback.
2. Set backend environment variables through the hosting dashboard. Never put secrets in Git. Generate JWT_SECRET and MCP_ACCESS_TOKEN as random secrets. Set CORS_ORIGIN to the deployed admin URL.
3. Provision PostgreSQL, set DATABASE_URL, run `npm run db:deploy`, then run `npm run seed` for the demo catalog/accounts or import the supplied inventory workbook.
4. Set VITE_API_BASE_URL in Vercel to the backend URL and deploy the frontend. Verify human login, product list, inventory, file download/upload, prompt operations and dashboards.
5. Configure MCP with API_BASE_URL, AGENT_CLIENT_ID, AGENT_CLIENT_SECRET and MCP_ACCESS_TOKEN. Test list_products and get_inventory, then verify update_stock is rejected with a readonly agent and accepted with an inventory agent.
6. Record final URLs and tested behaviors in SUBMISSION.md. Do not claim an operation or deployment succeeded until it has been verified.
```

This repository automates catalog ingestion and provides deployment configuration. Creating an unrelated hosted Shopify storefront remains a separate action requiring a Shopify account and store authorization.
