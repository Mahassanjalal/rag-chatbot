import { describe, expect, it, vi } from "vitest";
import { extractPdfPages } from "./pdf.js";

function createPdf(text?: string): Buffer {
  const stream = text
    ? `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
    : "q Q";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  let source = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(source));
    source += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(source);
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) source += `${String(offset).padStart(10, "0")} 00000 n \n`;
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(source);
}

describe("extractPdfPages", () => {
  it("extracts selectable text without invoking OCR", async () => {
    const ocrPage = vi.fn(async () => "should not be called");
    const pages = await extractPdfPages(createPdf("Hello selectable PDF text"), { ocrEnabled: true, ocrPage });
    expect(pages).toEqual([{ pageNumber: 1, text: "Hello selectable PDF text" }]);
    expect(ocrPage).not.toHaveBeenCalled();
  });

  it("runs OCR only for pages without selectable text", async () => {
    const ocrPage = vi.fn(async () => "recognized scanned page content");
    const pages = await extractPdfPages(createPdf(), { ocrEnabled: true, ocrPage });
    expect(pages).toEqual([{ pageNumber: 1, text: "recognized scanned page content" }]);
    expect(ocrPage).toHaveBeenCalledWith(expect.any(Buffer), 1, "eng", 180);
  });

  it("gives a clear error when OCR is disabled for a scanned PDF", async () => {
    await expect(extractPdfPages(createPdf(), { ocrEnabled: false })).rejects.toThrow(/Enable OCR/);
  });

  it("enforces the configured scanned-page limit", async () => {
    const ocrPage = vi.fn(async () => "recognized");
    await expect(extractPdfPages(createPdf(), { ocrEnabled: true, ocrMaxPages: 0, ocrPage }))
      .rejects.toThrow(/OCR limit/);
    expect(ocrPage).not.toHaveBeenCalled();
  });
});
