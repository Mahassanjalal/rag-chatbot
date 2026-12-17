import { describe, expect, it } from "vitest";
import { parseRagJudgeResponse } from "./rag-evaluation.js";

describe("parseRagJudgeResponse", () => {
  it("accepts finite scores within the documented range", () => {
    expect(parseRagJudgeResponse('{"faithfulness":0.9,"context_relevance":0.8,"answer_relevance":1}'))
      .toEqual({ faithfulness: 0.9, context_relevance: 0.8, answer_relevance: 1 });
  });
  it("rejects scores outside zero to one", () => {
    expect(() => parseRagJudgeResponse('{"faithfulness":1.2,"context_relevance":0.8,"answer_relevance":1}')).toThrow();
  });
  it("rejects malformed or additional fields", () => {
    expect(() => parseRagJudgeResponse("not-json")).toThrow(/invalid JSON/);
    expect(() => parseRagJudgeResponse('{"faithfulness":0.9,"context_relevance":0.8,"answer_relevance":1,"overall":1}')).toThrow();
  });
});
