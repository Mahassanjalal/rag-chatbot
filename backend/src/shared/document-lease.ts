export const DOCUMENT_LEASE_MS = 2 * 60_000;
export const DOCUMENT_HEARTBEAT_MS = 30_000;
export const DOCUMENT_RECOVERY_INTERVAL_MS = 60_000;

export function staleDocumentCutoff(now = new Date()): Date {
  return new Date(now.getTime() - DOCUMENT_LEASE_MS);
}
