import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { AppError } from "../../shared/errors.js";
import { verifyAndUpgradePassword } from "./password.js";
import { requireAuth } from "../../middleware/auth.js";
import { serializeId } from "../../shared/serialize-id.js";
export const authRouter = Router();
const loginCredentials = z.object({ username: z.string().min(1).max(150), password: z.string().min(1).max(1024) });
const registration = z.object({
  username: z.string().min(1).max(150),
  password: z.string().min(8).max(1024).refine(value => Buffer.byteLength(value, "utf8") <= 72, "Password must not exceed 72 UTF-8 bytes."),
  email: z.string().email().max(254)
});
const publicUser = (u: {id:bigint; username:string; email:string}) => ({id:serializeId(u.id), username:u.username, email:u.email});
function issueToken(userId: bigint) {
  return jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"], jwtid: randomUUID() });
}
authRouter.post("/register/", async (req, res) => {
  const input = registration.parse(req.body);
  const existing = await prisma.user.findUnique({ where: { username: input.username } });
  if (existing) throw new AppError("Username already exists.", 409, "ACCOUNT_EXISTS");
  let user: Awaited<ReturnType<typeof prisma.user.create>>;
  try {
    user = await prisma.user.create({ data: { username: input.username, email: input.email, password: await bcrypt.hash(input.password, 12) } });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new AppError("Username already exists.", 409, "ACCOUNT_EXISTS");
    throw error;
  }
  res.status(201).json({ message: "Registration successful.", token: issueToken(user.id), user: publicUser(user) });
});
authRouter.post("/login/", async (req, res) => {
  const input = loginCredentials.parse(req.body);
  const user = await prisma.user.findUnique({ where: { username: input.username } });
  if (!user || !user.isActive) throw new AppError("Invalid username or password.", 401, "INVALID_CREDENTIALS");
  const valid = await verifyAndUpgradePassword(user.password, input.password, async hash => {
    await prisma.user.updateMany({ where: { id: user.id, password: user.password }, data: { password: hash } });
  });
  if (!valid) throw new AppError("Invalid username or password.", 401, "INVALID_CREDENTIALS");
  res.json({ message: "Login successful.", token: issueToken(user.id), user: publicUser(user) });
});
authRouter.get("/me/", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user) throw new AppError("User not found.", 404);
  res.json(publicUser(user));
});
authRouter.post("/logout/", requireAuth, async (req, res) => {
  const header = req.header("authorization") ?? "";
  const match = /^(token|bearer)\s+(.+)$/i.exec(header.trim());
  const scheme = match?.[1]?.toLowerCase();
  const token = match?.[2]?.trim() ?? "";
  let revokedJwt = false;
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    if (typeof payload.jti === "string" && typeof payload.exp === "number") {
      await prisma.revokedToken.upsert({
        where: { jti: payload.jti },
        create: { jti: payload.jti, expiresAt: new Date(payload.exp * 1000) },
        update: { expiresAt: new Date(payload.exp * 1000) }
      });
      revokedJwt = true;
    }
  } catch (error) {
    if (scheme !== "token") throw error;
  }
  if (!revokedJwt && scheme === "token") {
    // A legacy DRF token is not a JWT; delete it from the original token table.
    await prisma.legacyToken.deleteMany({ where: { key: token, userId: req.user!.id } });
  }
  res.json({ message: "Logout successful. The bearer token has been revoked when it supports server-side revocation." });
});
