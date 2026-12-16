import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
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
  // bcrypt only uses the first 72 UTF-8 bytes; reject longer new passwords instead of silently truncating.
  password: z.string().min(8).max(1024).refine(value => Buffer.byteLength(value, "utf8") <= 72, "Password must not exceed 72 UTF-8 bytes."),
  email: z.string().email().max(254)
});
const publicUser = (u: {id:bigint; username:string; email:string}) => ({id:serializeId(u.id), username:u.username, email:u.email});
function issueToken(userId: bigint) { return jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"] }); }

authRouter.post("/register/", async (req, res) => {
  const input = registration.parse(req.body);
  const existing = await prisma.user.findUnique({ where: { username: input.username } });
  if (existing) throw new AppError("Username already exists.", 409, "ACCOUNT_EXISTS");
  let user: Awaited<ReturnType<typeof prisma.user.create>>;
  try {
    user = await prisma.user.create({
      data: { username: input.username, email: input.email, password: await bcrypt.hash(input.password, 12) }
    });
  } catch (error) {
    // The unique index is the final arbiter when two registrations race.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AppError("Username already exists.", 409, "ACCOUNT_EXISTS");
    }
    throw error;
  }
  res.status(201).json({ message: "Registration successful.", token: issueToken(user.id), user: publicUser(user) });
});

authRouter.post("/login/", async (req, res) => {
  const input = loginCredentials.parse(req.body);
  const user = await prisma.user.findUnique({ where: { username: input.username } });
  if (!user || !user.isActive) throw new AppError("Invalid username or password.", 401, "INVALID_CREDENTIALS");
  const valid = await verifyAndUpgradePassword(user.password, input.password, async hash => {
    // Compare-and-swap prevents a concurrent password reset from being overwritten by this login upgrade.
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
  if (/^Token\s/i.test(header)) {
    const key = header.replace(/^Token\s+/i, "").trim();
    await prisma.legacyToken.deleteMany({ where: { key, userId: req.user!.id } });
  }
  res.json({ message: "Logout successful. Discard the bearer token on the client." });
});
