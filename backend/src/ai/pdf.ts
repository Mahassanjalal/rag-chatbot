import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { env } from "../config/env.js";

const execFile = promisify(execFileCallback);
export type PdfPage = { pageNumber: number; text: string };
export type PdfExtractionOptions = {
  ocrEnabled?: boolean;
  ocrLanguage?: string;
  ocrDpi?: number;
  ocrMaxPages?: number;
  ocrPage?: (bytes: Buffer, pageNumber: number, language: string, dpi: number) => Promise<string>;
};

async function recognizePdfPage(bytes: Buffer, pageNumber: number, language: string, dpi: number): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "rag-pdf-ocr-"));
  const input = path.join(directory, "source.pdf");
  const outputPrefix = path.join(directory, "page");
  try {
    await writeFile(input, bytes, { mode: 0o600 });
    await execFile("pdftoppm", ["-f", String(pageNumber), "-l", String(pageNumber), "-r", String(dpi), "-png", "-singlefile", input, outputPrefix], {
      timeout: 45_000, maxBuffer: 1024 * 1024
    });
    const imagePath = `${outputPrefix}.png`;
    const { stdout } = await execFile("tesseract", [imagePath, "stdout", "-l", language, "--psm", "3"], {
      timeout: 60_000, maxBuffer: 2 * 1024 * 1024
    });
    return stdout.replace(/\s+/g, " ").trim();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function extractPdfPages(bytes: Buffer, options: PdfExtractionOptions = {}): Promise<PdfPage[]> {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  const pdf = await task.promise;
  try {
    if (pdf.numPages < 1 || pdf.numPages > 500) throw new Error("PDF must contain between 1 and 500 pages.");
    const ocrEnabled = options.ocrEnabled ?? env.OCR_ENABLED;
    const language = options.ocrLanguage ?? env.OCR_LANGUAGE;
    const dpi = options.ocrDpi ?? env.OCR_DPI;
    const maxOcrPages = options.ocrMaxPages ?? env.OCR_MAX_PAGES;
    const pages: PdfPage[] = [];
    let ocrPages = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let text = content.items.map(item => "str" in item ? item.str : "").join(" ").replace(/\s+/g, " ").trim();
      if (!text && ocrEnabled) {
        ocrPages += 1;
        if (ocrPages > maxOcrPages) {
          throw new Error(`PDF exceeds the configured OCR limit of ${maxOcrPages} scanned pages.`);
        }
        try {
          text = await (options.ocrPage ?? recognizePdfPage)(bytes, pageNumber, language, dpi);
        } catch (error) {
          console.error(`OCR failed for PDF page ${pageNumber}`, error);
          throw new Error(`OCR could not process PDF page ${pageNumber}. Verify Poppler, Tesseract and the configured OCR language are installed.`, { cause: error });
        }
      }
      pages.push({ pageNumber, text });
    }
    if (!pages.some(page => page.text.length > 0)) {
      throw new Error(ocrEnabled
        ? "No readable text was found in this PDF, including after OCR."
        : "No extractable text found. Enable OCR to process scanned PDFs.");
    }
    return pages;
  } finally {
    await pdf.destroy();
  }
}
