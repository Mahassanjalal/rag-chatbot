import { describe, expect, it } from "vitest";
import path from "node:path";
import { env } from "../config/env.js";
import { resolveUploadPath } from "./upload-path.js";

describe("resolveUploadPath", () => {
  it("preserves Django media subdirectories", () => {
    expect(resolveUploadPath("documents/report.pdf")).toBe(
      path.resolve(env.UPLOAD_DIR, "documents/report.pdf")
    );
  });

  it("normalizes Windows separators from stored media paths", () => {
    expect(resolveUploadPath("documents\\\\report.pdf")).toBe(
      path.resolve(env.UPLOAD_DIR, "documents/report.pdf")
    );
  });

  it("rejects path traversal", () => {
    expect(() => resolveUploadPath("../secrets.txt")).toThrow();
    expect(() => resolveUploadPath("documents/../../secrets.txt")).toThrow();
  });

  it("rejects empty stored paths", () => {
    expect(() => resolveUploadPath("")).toThrow();
  });
});
