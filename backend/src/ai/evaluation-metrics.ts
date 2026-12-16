function normalizedTokens(value: string): string[] {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];
}

export type AnswerMetrics = {
  answerTokenF1: number;
  answerExactMatch: boolean;
};

/**
 * Lexical answer metrics, deliberately not presented as semantic similarity.
 * Token F1 uses multiset overlap so repeated words cannot inflate the score.
 */
export function evaluateAnswer(reference: string, candidate: string): AnswerMetrics {
  const referenceTokens = normalizedTokens(reference);
  const candidateTokens = normalizedTokens(candidate);
  const referenceNormalized = referenceTokens.join(" ");
  const candidateNormalized = candidateTokens.join(" ");

  if (!referenceTokens.length || !candidateTokens.length) {
    return { answerTokenF1: 0, answerExactMatch: false };
  }

  const counts = new Map<string, number>();
  for (const token of referenceTokens) counts.set(token, (counts.get(token) ?? 0) + 1);

  let overlap = 0;
  for (const token of candidateTokens) {
    const remaining = counts.get(token) ?? 0;
    if (remaining > 0) {
      overlap += 1;
      counts.set(token, remaining - 1);
    }
  }

  const precision = overlap / candidateTokens.length;
  const recall = overlap / referenceTokens.length;
  const answerTokenF1 = precision + recall === 0
    ? 0
    : (2 * precision * recall) / (precision + recall);

  return {
    answerTokenF1,
    answerExactMatch: referenceNormalized === candidateNormalized,
  };
}
