import { describe, expect, it } from "vitest";
import { serializeId } from "./serialize-id.js";

describe("serializeId", () => {
  it("keeps safe database IDs as numbers for API compatibility", () => {
    expect(serializeId(42n)).toBe(42);
  });

  it("serializes BIGINT values outside the JavaScript safe integer range as decimal strings", () => {
    expect(serializeId(9007199254740993n)).toBe("9007199254740993");
  });
});
