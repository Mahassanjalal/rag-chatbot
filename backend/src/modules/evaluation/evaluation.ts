import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { generateAnswer } from "../../ai/generation.js";
import { serializeId } from "../../shared/serialize-id.js";
export const evaluationRouter = Router();
evaluationRouter.use(requireAuth);
evaluationRouter.post("/", async (req, res) => {
  const input = z.object({
    question: z.string().trim().min(1).max(2000),
    expected_answer: z.string().max(10000).optional().default(""),
    expected_keywords: z.array(z.string().min(1).max(100)).max(100).optional().default([])
  }).parse(req.body);
  const generated = await generateAnswer(input.question, req.user!.id.toString());
  const normalized = generated.answer.toLowerCase();
  const hits = input.expected_keywords.filter(word => normalized.includes(word.toLowerCase())).length;
  const keywordScore = input.expected_keywords.length ? hits / input.expected_keywords.length : 0;
  const retrievedText = generated.retrievedContext.toLowerCase();
  const retrievedHits = input.expected_keywords.filter(word => retrievedText.includes(word.toLowerCase())).length;
  const retrievalScore = input.expected_keywords.length ? retrievedHits / input.expected_keywords.length : 0;
  const testCase = await prisma.evaluationCase.create({
    data: { userId: req.user!.id, question: input.question, expectedAnswer: input.expected_answer, expectedKeywords: input.expected_keywords }
  });
  const result = await prisma.evaluationResult.create({
    data: { evaluationCaseId: testCase.id, generatedAnswer: generated.answer, retrievedChunks: generated.sources.length, keywordScore, retrievalScore }
  });
  res.status(201).json({
    case_id: serializeId(testCase.id),
    result: { ...result, id: serializeId(result.id), evaluationCaseId: serializeId(result.evaluationCaseId) }
  });
});
