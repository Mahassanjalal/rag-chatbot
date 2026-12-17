import { describe, expect, it } from "vitest";
import { chunkText, chunkTextByTokens } from "./chunker.js";
const tokenizer = {
  encode: (text: string) => text.split(" ").filter(Boolean).map((_, i) => i + 1),
  decode: (tokens: number[]) => tokens.map(token => `t${token}`).join(" ")
};
describe("chunkText", () => {
  it("returns no chunks for blank input", () => expect(chunkText("   ")).toEqual([]));
  it("normalizes whitespace", () => expect(chunkText("one  two\nthree", 2, 0)).toEqual(["one two", "three"]));
  it("preserves overlap", () => expect(chunkText("a b c d e", 3, 1)).toEqual(["a b c", "c d e"]));
  it("uses conservative defaults", () => expect(chunkText(Array.from({ length: 181 }, (_, i) => String(i)).join(" "))[0].split(" ")).toHaveLength(180));
  it("rejects invalid overlap", () => expect(() => chunkText("a b", 2, 2)).toThrow());
});
describe("chunkTextByTokens", () => {
  it("splits at exact token boundaries and preserves overlap", () => {
    expect(chunkTextByTokens("alpha beta gamma delta epsilon", tokenizer, 3, 1)).toEqual(["t1 t2 t3", "t3 t4 t5"]);
  });
  it("returns no chunks for empty input", () => expect(chunkTextByTokens("  ", tokenizer, 3, 1)).toEqual([]));
  it("rejects invalid overlap", () => expect(() => chunkTextByTokens("a b", tokenizer, 3, 3)).toThrow());
});
