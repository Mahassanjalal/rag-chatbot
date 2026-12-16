import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../shared/errors.js";
import { generateAnswer } from "../../ai/generation.js";

export const chatRouter = Router();
chatRouter.use(requireAuth);
chatRouter.post("/", async (req, res) => {
  const { question } = z.object({ question: z.string().trim().min(1).max(2000) }).parse(req.body);
  const result = await generateAnswer(question, req.user!.id);
  const message = await prisma.chatMessage.create({ data: { userId: req.user!.id, question, answer: result.answer } });
  res.json({ id: message.id, question, answer: result.answer, sources: result.sources, created_at: message.createdAt });
});
chatRouter.get("/history/", async (req, res) => {
  const history = await prisma.chatMessage.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "desc" }, take: 100 });
  res.json(history.map(m => ({ id:m.id, question:m.question, answer:m.answer, created_at:m.createdAt })));
});
chatRouter.get("/:id/", async (req, res) => {
  const message = await prisma.chatMessage.findFirst({ where: { id: Number(req.params.id), userId: req.user!.id } });
  if (!message) throw new AppError("Chat message not found.", 404);
  res.json({ id:message.id, question:message.question, answer:message.answer, created_at:message.createdAt });
});
chatRouter.delete("/:id/", async (req, res) => {
  const message = await prisma.chatMessage.findFirst({ where: { id: Number(req.params.id), userId: req.user!.id } });
  if (!message) throw new AppError("Chat message not found.", 404);
  await prisma.chatMessage.delete({ where: { id: message.id } });
  res.status(204).end();
});
