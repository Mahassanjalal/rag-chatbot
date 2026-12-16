import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../shared/errors.js";

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.header("authorization") ?? "";
    const scheme = header.startsWith("Token ") ? "Token" : header.startsWith("Bearer ") ? "Bearer" : null;
    const token = scheme === "Token" ? header.slice(6).trim() : scheme === "Bearer" ? header.slice(7).trim() : "";
    if (!token) throw new AppError("Authentication credentials were not provided.", 401, "UNAUTHENTICATED");

    try {
      const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
      if (typeof payload.sub !== "string" || !/^\d+$/.test(payload.sub)) {
        throw new AppError("Invalid authentication token.", 401);
      }
      const id = BigInt(payload.sub);
      const user = await prisma.user.findUnique({
        where: { id },
        select: { id: true, username: true, isActive: true }
      });
      if (!user?.isActive) throw new AppError("Invalid authentication token.", 401);
      req.user = { id: user.id, username: user.username };
      return next();
    } catch (error) {
      if (scheme !== "Token" || error instanceof AppError) throw error;
      const legacy = await prisma.legacyToken.findUnique({
        where: { key: token },
        include: { user: { select: { id: true, username: true, isActive: true } } }
      });
      if (!legacy?.user.isActive) throw new AppError("Invalid authentication token.", 401);
      req.user = { id: legacy.user.id, username: legacy.user.username };
      return next();
    }
  } catch (error) {
    next(error instanceof jwt.JsonWebTokenError
      ? new AppError("Invalid authentication token.", 401)
      : error);
  }
};
