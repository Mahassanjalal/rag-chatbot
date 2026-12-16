import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export async function extractPdfPages(bytes: Buffer): Promise<Array<{ pageNumber: number; text: string }>> {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  const pdf = await task.promise;
  try {
    if (pdf.numPages < 1 || pdf.numPages > 500) throw new Error("PDF must contain between 1 and 500 pages.");
    const pages: Array<{ pageNumber: number; text: string }> = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items.map(item => "str" in item ? item.str : "").join(" ").replace(/\s+/g, " ").trim();
      pages.push({ pageNumber, text });
    }
    if (!pages.some(page => page.text.length > 0)) {
      throw new Error("No extractable text found. Scanned PDFs require OCR; OCR is not enabled.");
    }
    return pages;
  } finally {
    await pdf.destroy();
  }
}
