import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { requireAuth } from "../../middleware/auth.js";
import { generateAnswer } from "../../ai/generation.js";
import { evaluateAnswer } from "../../ai/evaluation-metrics.js";
import { evaluateRagQuality } from "../../ai/rag-evaluation.js";
import { serializeId } from "../../shared/serialize-id.js";

export const evaluationRouter = Router();
evaluationRouter.use(requireAuth);

evaluationRouter.post("/", async (req, res) => {
  const input = z.object({
    question: z.string().trim().min(1).max(2000),
    expected_answer: z.string().max(10000).optional().default(""),
    expected_keywords: z.array(z.string().trim().min(1).max(100)).max(100).optional().default([])
  }).parse(req.body);

  const generated = await generateAnswer(input.question, req.user!.id.toString());
  const normalizedAnswer = generated.answer.normalize("NFKC").toLocaleLowerCase();
  const keywords = [...new Set(input.expected_keywords.map(value => value.normalize("NFKC").toLocaleLowerCase()))];
  const keywordHits = keywords.filter(word => normalizedAnswer.includes(word)).length;
  const keywordScore = keywords.length ? keywordHits / keywords.length : 0;

  const normalizedContext = generated.retrievedContext.normalize("NFKC").toLocaleLowerCase();
  const retrievalHits = keywords.filter(word => normalizedContext.includes(word)).length;
  const retrievalScore = keywords.length ? retrievalHits / keywords.length : 0;
  const answerMetrics = evaluateAnswer(input.expected_answer, generated.answer);
  const ragMetrics = await evaluateRagQuality(input.question, generated.answer, generated.retrievedContext);

  // Persist the case and result atomically; a failed result insert must not leave an orphan case.
  const persisted = await prisma.$transaction(async tx => {
    const testCase = await tx.evaluationCase.create({
      data: {
        userId: req.user!.id,
        question: input.question,
        expectedAnswer: input.expected_answer,
        expectedKeywords: keywords
      }
    });
    const result = await tx.evaluationResult.create({
      data: {
        evaluationCaseId: testCase.id,
        generatedAnswer: generated.answer,
        retrievedChunks: generated.sources.length,
        keywordScore,
        retrievalScore,
        answerTokenF1: answerMetrics.answerTokenF1,
        answerExactMatch: answerMetrics.answerExactMatch,
        faithfulness: ragMetrics.faithfulness,
        contextRelevance: ragMetrics.contextRelevance,
        answerRelevance: ragMetrics.answerRelevance,
        evaluationMethod: ragMetrics.method
      }
    });
    return { testCase, result };
  });

  res.status(201).json({
    case_id: serializeId(persisted.testCase.id),
    result: {
      ...persisted.result,
      id: serializeId(persisted.result.id),
      evaluationCaseId: serializeId(persisted.result.evaluationCaseId),
      answer_exact_match: persisted.result.answerExactMatch,
      faithfulness: persisted.result.faithfulness,
      context_relevance: persisted.result.contextRelevance,
      answer_relevance: persisted.result.answerRelevance,
      evaluation_method: ragMetrics.method
    }
  });
});
