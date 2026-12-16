import { describe, expect, it } from "vitest";
import { chunkText } from "./chunker.js";

describe("chunkText", () => {
  it("returns no chunks for blank text", () => expect(chunkText("   ")).toEqual([]));
  it("normalizes whitespace and splits into overlapping chunks", () => {
    expect(chunkText("a  b\n c d e", 3, 1)).toEqual(["a b c", "c d e"]);
  });
  it("rejects invalid overlap", () => expect(() => chunkText("x", 3, 3)).toThrow());
});
