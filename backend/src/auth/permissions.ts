import type { AgentRole, UserRole } from "../generated/prisma/index.js";

export type Permission = "product:read" | "product:create" | "product:update" | "product:delete" | "variant:create" | "inventory:read" | "inventory:update" | "inventory:upload" | "inventory:download" | "sales:read" | "sales:upload" | "sales:download" | "dashboard:generate" | "user:manage";
const human: Record<UserRole, Permission[]> = {
  ADMIN: ["product:read", "product:create", "product:update", "product:delete", "variant:create", "inventory:read", "inventory:update", "inventory:upload", "inventory:download", "sales:read", "sales:upload", "sales:download", "dashboard:generate", "user:manage"],
  INVENTORY_MANAGER: ["product:read", "product:create", "product:update", "variant:create", "inventory:read", "inventory:update", "inventory:upload", "inventory:download", "sales:upload", "sales:download"],
  ANALYST: ["product:read", "inventory:read", "inventory:download", "sales:read", "sales:download", "dashboard:generate"],
};
const agents: Record<AgentRole, Permission[]> = {
  AGENT_READONLY: ["product:read", "inventory:read", "sales:read"],
  AGENT_INVENTORY: ["product:read", "product:create", "product:update", "inventory:read", "inventory:update", "sales:read"],
  AGENT_ADMIN: ["product:read", "product:create", "product:update", "product:delete", "variant:create", "inventory:read", "inventory:update", "sales:read", "sales:download"],
};
export function hasPermission(role: UserRole | AgentRole, permission: Permission): boolean {
  return (role in human ? human[role as UserRole] : agents[role as AgentRole]).includes(permission);
}
