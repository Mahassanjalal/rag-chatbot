/** Preserve legacy numeric JSON IDs when safe without silently rounding BIGINT values. */
export function serializeId(value: bigint): number | string {
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) ? numeric : value.toString();
}
