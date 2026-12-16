import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../shared/errors.js";
import { generateAnswer } from "../../ai/generation.js";
import { serializeId } from "../../shared/serialize-id.js";

export const chatRouter = Router();
const parseId = (raw: string): bigint => {
  if (!/^\d+$/.test(raw)) throw new AppError("Invalid chat id.", 400);
  return BigInt(raw);
};
const serializeMessage = (m: any) => ({ id: serializeId(m.id), question: m.question, answer: m.answer, created_at: m.createdAt });

chatRouter.use(requireAuth);
chatRouter.post("/", async (req, res) => {
  const { question } = z.object({ question: z.string().trim().min(1).max(2000) }).parse(req.body);
  const result = await generateAnswer(question, req.user!.id.toString());
  const message = await prisma.chatMessage.create({ data: { userId: req.user!.id, question, answer: result.answer } });
  res.json({ ...serializeMessage(message), sources: result.sources });
});
chatRouter.get("/history/", async (req, res) => {
  const history = await prisma.chatMessage.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "desc" }, take: 100 });
  res.json(history.map(serializeMessage));
});
chatRouter.get("/:id/", async (req, res) => {
  const message = await prisma.chatMessage.findFirst({ where: { id: parseId(req.params.id), userId: req.user!.id } });
  if (!message) throw new AppError("Chat message not found.", 404);
  res.json(serializeMessage(message));
});
chatRouter.delete("/:id/", async (req, res) => {
  const message = await prisma.chatMessage.findFirst({ where: { id: parseId(req.params.id), userId: req.user!.id } });
  if (!message) throw new AppError("Chat message not found.", 404);
  await prisma.chatMessage.delete({ where: { id: message.id } });
  res.status(204).end();
});
