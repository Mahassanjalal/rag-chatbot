import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../shared/errors.js";
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.header("authorization") ?? "";
    const match = /^(token|bearer)\s+(.+)$/i.exec(header.trim());
    const scheme = match?.[1]?.toLowerCase() ?? null;
    const token = match?.[2]?.trim() ?? "";
    if (!token) throw new AppError("Authentication credentials were not provided.", 401, "UNAUTHENTICATED");
    try {
      const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
      if (typeof payload.sub !== "string" || !/^\d+$/.test(payload.sub)) throw new AppError("Invalid authentication token.", 401);
      if (typeof payload.jti === "string") {
        const revoked = await prisma.revokedToken.findUnique({ where: { jti: payload.jti }, select: { jti: true } });
        if (revoked) throw new AppError("Authentication token has been revoked.", 401, "TOKEN_REVOKED");
      }
      const user = await prisma.user.findUnique({ where: { id: BigInt(payload.sub) }, select: { id: true, username: true, isActive: true } });
      if (!user?.isActive) throw new AppError("Invalid authentication token.", 401);
      req.user = { id: user.id, username: user.username };
      return next();
    } catch (error) {
      if (scheme !== "token" || error instanceof AppError) throw error;
      const legacy = await prisma.legacyToken.findUnique({ where: { key: token }, include: { user: { select: { id: true, username: true, isActive: true } } } });
      if (!legacy?.user.isActive) throw new AppError("Invalid authentication token.", 401);
      req.user = { id: legacy.user.id, username: legacy.user.username };
      return next();
    }
  } catch (error) {
    next(error instanceof jwt.JsonWebTokenError ? new AppError("Invalid authentication token.", 401) : error);
  }
};
