import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { generateAnswer } from "../../ai/generation.js";
export const evaluationRouter = Router();
evaluationRouter.use(requireAuth);
evaluationRouter.post("/", async (req, res) => {
  const input = z.object({ question: z.string().min(1), expected_answer: z.string().optional().default(""), expected_keywords: z.array(z.string()).optional().default([]) }).parse(req.body);
  const testCase = await prisma.evaluationCase.create({ data: { userId: req.user!.id, question: input.question, expectedAnswer: input.expected_answer, expectedKeywords: input.expected_keywords } });
  const generated = await generateAnswer(input.question, req.user!.id);
  const normalized = generated.answer.toLowerCase();
  const hits = input.expected_keywords.filter(word => normalized.includes(word.toLowerCase())).length;
  const keywordScore = input.expected_keywords.length ? hits / input.expected_keywords.length : 0;
  const result = await prisma.evaluationResult.create({ data: { evaluationCaseId: testCase.id, generatedAnswer: generated.answer, retrievedChunks: generated.sources.length, keywordScore, retrievalScore: generated.sources.length ? 1 : 0 } });
  res.status(201).json({ case_id: testCase.id, result });
});
