import { describe, expect, it } from "vitest";
import {
  DOCUMENT_HEARTBEAT_MS,
  DOCUMENT_LEASE_MS,
  DOCUMENT_RECOVERY_INTERVAL_MS,
  staleDocumentCutoff
} from "./document-lease.js";

describe("document processing lease", () => {
  it("renews substantially more frequently than its expiry", () => {
    expect(DOCUMENT_HEARTBEAT_MS).toBeLessThan(DOCUMENT_LEASE_MS);
    expect(DOCUMENT_RECOVERY_INTERVAL_MS).toBeLessThan(DOCUMENT_LEASE_MS);
  });

  it("calculates a deterministic stale cutoff", () => {
    const now = new Date("2026-12-16T12:00:00.000Z");
    expect(staleDocumentCutoff(now).toISOString()).toBe(
      new Date(now.getTime() - DOCUMENT_LEASE_MS).toISOString()
    );
  });
});
