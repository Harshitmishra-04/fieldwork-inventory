# Architecture

```mermaid
flowchart LR
  A[Admin React app] -->|JWT| B[Express API]
  P[Prompt Studio] -->|validated intent| B
  U[CSV / Excel] -->|validated rows| B
  C[Agent client] -->|client credentials + JWT| B
  M[External MCP client] -->|MCP bearer + tools| S[MCP Streamable HTTP / stdio]
  S -->|agent token| B
  B --> D[(PostgreSQL / Prisma)]
  B --> L[OpenAI or Gemini, optional]
  B -->|products.json| F[Shopify public products endpoint]
```

The Express API is the authorization boundary. The React client and MCP server call the same endpoints. MCP tools use a seeded agent credential, and every mutation is subject to the backend role and scope checks. Prompt execution has a deterministic parser for common inventory tasks; an optional provider can interpret otherwise unsupported natural language. The app has no public storefront.

## Services

- `frontend/`: Vite, React, TypeScript, Tailwind, React Router, Axios, Recharts.
- `backend/`: Node.js, Express, TypeScript, Prisma, PostgreSQL, Zod, JWT, bcrypt, Multer, SheetJS, CSV parser.
- `mcp-server/`: TypeScript MCP server with Streamable HTTP and stdio transports.
- Database: PostgreSQL. `backend/prisma/migrations` contains the initial schema.

## Request flows

```mermaid
sequenceDiagram
  participant H as Human or Agent
  participant API as Express API
  participant Auth as JWT + permissions
  participant DB as PostgreSQL
  H->>API: Request with bearer token
  API->>Auth: Verify token, active principal, role and scope
  Auth-->>API: allow or audited 403
  API->>DB: Read / validated mutation
  API->>DB: AuditLog for successful write
  API-->>H: JSON or downloadable file
```
