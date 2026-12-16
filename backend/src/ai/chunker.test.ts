import { describe, expect, it } from "vitest";
import { chunkText } from "./chunker.js";

describe("chunkText", () => {
  it("returns no chunks for blank text", () => expect(chunkText("   ")).toEqual([]));
  it("normalizes whitespace and splits into overlapping chunks", () => {
    expect(chunkText("a  b\n c d e", 3, 1)).toEqual(["a b c", "c d e"]);
  });
  it("uses a conservative default chunk size", () => {
    const input = Array.from({ length: 500 }, (_, index) => `word${index}`).join(" ");
    const chunks = chunkText(input);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(chunk => chunk.split(" ").length <= 180)).toBe(true);
  });
  it("rejects invalid overlap", () => expect(() => chunkText("x", 3, 3)).toThrow());
});
