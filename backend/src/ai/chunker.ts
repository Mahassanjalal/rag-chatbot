// Keep chunks conservative for the embedding model's finite context window.
export function chunkText(input: string, size = 180, overlap = 25): string[] {
  if (size <= 0 || overlap < 0 || overlap >= size) throw new Error("Invalid chunk size or overlap.");
  const words = input.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const chunks: string[] = [];
  for (let start = 0; start < words.length;) {
    const end = Math.min(start + size, words.length);
    chunks.push(words.slice(start, end).join(" "));
    if (end === words.length) break;
    start = end - overlap;
  }
  return chunks;
}
