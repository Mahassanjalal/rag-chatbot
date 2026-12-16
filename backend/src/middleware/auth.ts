import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../shared/errors.js";

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.header("authorization") ?? "";
    const token = header.startsWith("Token ") ? header.slice(6) : header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) throw new AppError("Authentication credentials were not provided.", 401, "UNAUTHENTICATED");
    const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    const id = Number(payload.sub);
    if (!Number.isSafeInteger(id)) throw new AppError("Invalid authentication token.", 401);
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, username: true, isActive: true } });
    if (!user?.isActive) throw new AppError("Invalid authentication token.", 401);
    req.user = { id: user.id, username: user.username };
    next();
  } catch (error) { next(error instanceof jwt.JsonWebTokenError ? new AppError("Invalid authentication token.", 401) : error); }
};
