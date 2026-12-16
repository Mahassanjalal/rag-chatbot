import { describe, expect, it } from "vitest";
import { evaluateAnswer } from "./evaluation-metrics.js";

describe("evaluateAnswer", () => {
  it("returns 1 for equivalent answers after punctuation and case normalization", () => {
    expect(evaluateAnswer("The QUICK fox!", "the quick fox")).toEqual({
      answerTokenF1: 1,
      answerExactMatch: true,
    });
  });

  it("calculates multiset token F1 for partial answers", () => {
    const result = evaluateAnswer("red red blue", "red green");
    expect(result.answerTokenF1).toBeCloseTo(0.4);
    expect(result.answerExactMatch).toBe(false);
  });

  it("does not count repeated candidate tokens more than once per reference token", () => {
    expect(evaluateAnswer("alpha", "alpha alpha").answerTokenF1).toBeCloseTo(2 / 3);
  });

  it("returns zero when one side has no tokens", () => {
    expect(evaluateAnswer("expected", "!!!")).toEqual({
      answerTokenF1: 0,
      answerExactMatch: false,
    });
    expect(evaluateAnswer("", "")).toEqual({
      answerTokenF1: 0,
      answerExactMatch: false,
    });
  });

  it("normalizes Unicode compatibility forms", () => {
    expect(evaluateAnswer("Ｆｏｏ", "foo").answerExactMatch).toBe(true);
  });
});
