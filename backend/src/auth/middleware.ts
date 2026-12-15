import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../db.js";
import { hasPermission, type Permission } from "./permissions.js";

const Claims = z.object({ sub: z.string(), role: z.enum(["ADMIN", "INVENTORY_MANAGER", "ANALYST", "AGENT_READONLY", "AGENT_INVENTORY", "AGENT_ADMIN"]), type: z.enum(["HUMAN", "AGENT"]), scopes: z.array(z.string()).optional() });
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.header("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return next();
  try {
    const secret = process.env.JWT_SECRET ?? "local-development-only-change-me";
    const claims = Claims.parse(jwt.verify(token, secret));
    if (claims.type === "HUMAN") {
      const user = await prisma.user.findUnique({ where: { id: claims.sub }, select: { id: true, role: true } });
      if (!user) return next();
      req.actor = { id: user.id, type: "HUMAN", role: user.role };
    } else {
      const client = await prisma.agentClient.findUnique({ where: { clientId: claims.sub }, select: { id: true, role: true, scopes: true, active: true } });
      if (!client?.active) return next();
      req.actor = { id: client.id, type: "AGENT", role: client.role, scopes: client.scopes };
    }
  } catch { /* protected routes return a clear 401 below */ }
  next();
}

export function requirePermission(permission: Permission) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: "Authentication required" });
    const allowed = hasPermission(actor.role, permission) && (actor.type === "HUMAN" || !actor.scopes || actor.scopes.includes(permission));
    if (!allowed) {
      await prisma.auditLog.create({ data: { actorType: actor.type, actorId: actor.id, action: permission, entity: "authorization", success: false, payload: { path: req.path, method: req.method } } });
      return res.status(403).json({ error: `Permission denied: ${permission}` });
    }
    req.auditPermission = permission;
    next();
  };
}

export async function auditWrite(req: Request, entity: string, entityId: string | null, payload: unknown) {
  if (!req.actor) return;
  await prisma.auditLog.create({ data: { actorType: req.actor.type, actorId: req.actor.id, action: req.auditPermission ?? "write", entity, entityId, payload: payload as object, success: true } });
}
