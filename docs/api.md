# HTTP API

Base URL is the backend origin. Protected requests use `Authorization: Bearer <JWT>`.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Health check |
| POST | `/api/auth/login` | Public | Human login; body `{email,password}` |
| POST | `/api/agent/token` | Public | Agent client credentials; body `{clientId,clientSecret}` |
| GET/POST | `/api/products` | `product:read` / `product:create` | List/search or create products |
| PATCH/DELETE | `/api/products/:id` | `product:update` / `product:delete` | Update or delete product |
| GET | `/api/inventory` | `inventory:read` | Variant stock and reorder levels |
| POST | `/api/products/:id/variants` | `variant:create` | Add a product variant |
| PATCH | `/api/inventory/:sku` | `inventory:update` | Set stock/reorder level |
| DELETE | `/api/inventory/:sku` | `product:delete` | Delete variant |
| GET | `/api/sales?days=30` | `sales:read` | Sales totals and rows |
| POST | `/api/files/inventory` | `inventory:upload` | Multipart `file` CSV/XLSX |
| GET | `/api/files/inventory?format=csv\|xlsx` | `inventory:download` | Download current inventory |
| POST | `/api/files/sales` | `sales:upload` | Multipart `file` CSV/XLSX |
| GET | `/api/files/sales?format=csv\|xlsx&days=90` | `sales:download` | Export sales rows |
| GET/POST | `/api/dashboards` | `dashboard:generate` | List/create a user's dashboard configs |
| GET | `/api/audit` | `user:manage` | Admin-only recent audit activity |
| GET/POST | `/api/users` | `user:manage` | Admin user list/create |
| PATCH/DELETE | `/api/users/:id` | `user:manage` | Admin role/user management |
| POST | `/api/prompt` | `product:read` plus action permission | Deterministic prompt operations |

Example agent login and catalog read:

```bash
curl -X POST "$API_BASE_URL/api/agent/token" -H 'content-type: application/json' -d "{\"clientId\":\"$AGENT_CLIENT_ID\",\"clientSecret\":\"$AGENT_CLIENT_SECRET\"}"
curl "$API_BASE_URL/api/products?limit=20" -H "authorization: Bearer $AGENT_TOKEN"
```

Inventory CSV columns: `sku,stock,reorder_level,price`. A failed row returns an error; each successful update is audited.
