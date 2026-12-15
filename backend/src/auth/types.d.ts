import type { AgentRole, UserRole } from "../generated/prisma/index.js";
import type { Permission } from "./permissions.js";

declare global {
  namespace Express {
    interface Request {
      actor?: { id: string; type: "HUMAN" | "AGENT" | "MCP"; role: UserRole | AgentRole; scopes?: string[] };
      auditPermission?: Permission;
    }
  }
}
export {};
