# Authentication and authorization

## Human users

`POST /api/auth/login` accepts an email and password. Seeded passwords are bcrypt hashes. The API returns a 12-hour signed JWT. Protected routes reload the user and role from PostgreSQL on every request, so a stale JWT does not preserve a removed account.

| Role | Effective permissions |
|---|---|
| `ADMIN` | All listed permissions, including product deletion and user listing |
| `INVENTORY_MANAGER` | Read/create/update products and variants; read/update inventory; inventory and sales upload/download |
| `ANALYST` | Read products, inventory and sales; download inventory and sales; generate dashboards |

## Agents

`POST /api/agent/token` accepts `clientId` and `clientSecret`. The API compares the supplied secret against its bcrypt hash and returns a one-hour JWT containing the role and scopes. The role and scope must both allow the requested permission.

| Role | Permissions |
|---|---|
| `AGENT_READONLY` | Read catalog, inventory and sales |
| `AGENT_INVENTORY` | Read catalog/inventory/sales; create/update products; update stock |
| `AGENT_ADMIN` | Agent actions above plus product deletion |

The demo account ID is `demo-agent-client`, role `AGENT_ADMIN`, scopes `product:read`, `product:create`, `product:update`, `product:delete`, `inventory:read`, `inventory:update`, `sales:read`. Its client secret is configured separately from public documentation. Production seeding requires agent secrets from the host secret manager.

## MCP

The HTTP MCP transport requires `Authorization: Bearer $MCP_ACCESS_TOKEN`. It then authenticates to the backend as the configured agent client. The backend enforces its role and scopes for each tool call and logs successful mutations and denied permission attempts. Stdio transport is intended for a trusted local MCP host and reads its credentials from the process environment.

## Audit

Each successful write inserts an `AuditLog` row with actor type, actor ID, action, entity, payload and timestamp. Failed authorization and failed login attempts are recorded with `success=false`. Human roles and agent roles pass through the same `requirePermission()` middleware and central permission map.
