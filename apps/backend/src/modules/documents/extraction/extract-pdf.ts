import { ErrorCode } from '@lensvault/shared';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { ExtractionError } from './extraction-errors.js';
import type {
  DocumentExtractor,
  ExtractedPage,
  ExtractionInput,
  ExtractionResult,
} from './extraction-types.js';
import { countWords, normalizeExtractedText } from './normalize-text.js';

const PDF_MIME_TYPE = 'application/pdf';
const LINE_Y_TOLERANCE = 2.5;

interface RawPdfTextItem {
  str: string;
  transform?: number[];
  hasEOL?: boolean;
  width?: number;
}

function isPdfTextItem(item: unknown): item is RawPdfTextItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    typeof (item as { str: unknown }).str === 'string'
  );
}

function getErrorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { name: unknown }).name;
    return typeof name === 'string' ? name : '';
  }
  return '';
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function extractStringMetadataField(
  info: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = info[key];
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 300) : undefined;
}

/**
 * Reconstructs reading order from pdfjs text items using Y-coordinate buckets (top-to-bottom)
 * and X-coordinates (left-to-right), preserving line and paragraph boundaries.
 */
function orderPdfTextItems(items: readonly unknown[]): string {
  const positioned: Array<{ str: string; x: number; y: number; hasEOL: boolean }> = [];

  for (const raw of items) {
    if (!isPdfTextItem(raw)) continue;
    const x =
      Array.isArray(raw.transform) && typeof raw.transform[4] === 'number' ? raw.transform[4] : 0;
    const y =
      Array.isArray(raw.transform) && typeof raw.transform[5] === 'number' ? raw.transform[5] : 0;
    positioned.push({
      str: raw.str,
      x,
      y,
      hasEOL: Boolean(raw.hasEOL),
    });
  }

  if (positioned.length === 0) {
    return '';
  }

  // Group into visual lines descending from top of page (PDF Y increases upwards).
  const sorted = [...positioned].sort((a, b) => {
    if (Math.abs(a.y - b.y) > LINE_Y_TOLERANCE) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  const lines: string[] = [];
  let currentY = sorted[0]?.y ?? 0;
  let currentLineTokens: string[] = [];
  let prevY = currentY;

  for (const item of sorted) {
    const yDelta = Math.abs(item.y - currentY);
    if (yDelta > LINE_Y_TOLERANCE) {
      if (currentLineTokens.length > 0) {
        lines.push(currentLineTokens.join(' '));
      }
      // Large vertical jump indicates a likely paragraph break.
      if (prevY - item.y > 24 && lines.length > 0) {
        lines.push('');
      }
      currentY = item.y;
      currentLineTokens = [];
    }

    const token = item.str.trim();
    if (token.length > 0) {
      currentLineTokens.push(token);
    }

    if (item.hasEOL && currentLineTokens.length > 0) {
      lines.push(currentLineTokens.join(' '));
      currentLineTokens = [];
    }

    prevY = item.y;
  }

  if (currentLineTokens.length > 0) {
    lines.push(currentLineTokens.join(' '));
  }

  return lines.join('\n');
}

export class PdfDocumentExtractor implements DocumentExtractor {
  public supports(mimeType: string): boolean {
    return mimeType.trim().toLowerCase() === PDF_MIME_TYPE;
  }

  public async extract(input: ExtractionInput): Promise<ExtractionResult> {
    if (input.buffer.byteLength === 0) {
      throw new ExtractionError({
        reason: 'EMPTY_DOCUMENT',
        message: 'PDF document buffer is empty',
      });
    }

    const pdfMagicIndex = input.buffer.subarray(0, 32).toString('ascii').indexOf('%PDF-');
    if (pdfMagicIndex < 0 || pdfMagicIndex > 16) {
      throw new ExtractionError({
        reason: 'CORRUPTED_PDF',
        message: 'Invalid or corrupted PDF file header',
      });
    }

    const warnings: string[] = [];
    const pages: ExtractedPage[] = [];
    const maxPages = input.maxPages ?? 500;

    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;

    try {
      loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(input.buffer),
        useSystemFonts: false,
        disableFontFace: true,
        useWorkerFetch: false,
        disableAutoFetch: true,
        verbosity: 0,
      });

      pdfDoc = await loadingTask.promise;

      if (input.signal?.aborted) {
        throw new ExtractionError({
          reason: 'EXTRACTION_TIMEOUT',
          message: 'Document extraction aborted due to timeout',
          statusCode: 504,
          code: ErrorCode.SERVICE_UNAVAILABLE,
        });
      }

      if (pdfDoc.numPages <= 0) {
        throw new ExtractionError({
          reason: 'EMPTY_DOCUMENT',
          message: 'PDF document contains zero pages',
        });
      }

      if (pdfDoc.numPages > maxPages) {
        throw new ExtractionError({
          reason: 'MAX_PAGES_EXCEEDED',
          message: `PDF exceeds the maximum supported limit of ${maxPages} pages`,
        });
      }

      let documentTitle: string | undefined;
      let author: string | undefined;
      let subject: string | undefined;

      const metaResult = await pdfDoc.getMetadata().catch(() => null);
      if (metaResult && typeof metaResult.info === 'object' && metaResult.info !== null) {
        const info = metaResult.info as Record<string, unknown>;
        documentTitle = extractStringMetadataField(info, 'Title');
        author = extractStringMetadataField(info, 'Author');
        subject = extractStringMetadataField(info, 'Subject');
      }

      let emptyPageCount = 0;

      for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
        if (input.signal?.aborted) {
          throw new ExtractionError({
            reason: 'EXTRACTION_TIMEOUT',
            message: 'Document extraction aborted due to timeout',
            statusCode: 504,
            code: ErrorCode.SERVICE_UNAVAILABLE,
          });
        }

        const page = await pdfDoc.getPage(pageNumber);
        try {
          const viewport = page.getViewport({ scale: 1 });
          const textContent = await page.getTextContent({ includeMarkedContent: false });
          const rawPageText = orderPdfTextItems(textContent.items);
          const normalizedPageText = normalizeExtractedText(rawPageText);

          if (normalizedPageText.length === 0) {
            emptyPageCount += 1;
          }

          pages.push({
            pageNumber,
            text: normalizedPageText,
            metadata: {
              width: Math.round(viewport.width),
              height: Math.round(viewport.height),
            },
          });
        } finally {
          page.cleanup();
        }
      }

      const nonEmptyPages = pages.filter((p) => p.text.length > 0);
      if (nonEmptyPages.length === 0) {
        throw new ExtractionError({
          reason: 'NO_EXTRACTABLE_TEXT_OCR_REQUIRED',
          message:
            'No extractable text layer was found in this PDF. Scanned PDFs requiring OCR are not supported.',
          warnings: [
            `Checked ${pdfDoc.numPages} page(s); no embedded text characters were detected (OCR not enabled).`,
          ],
        });
      }

      if (emptyPageCount > 0) {
        warnings.push(
          `${emptyPageCount} of ${pdfDoc.numPages} page(s) contained no extractable text.`,
        );
      }

      const extractedText = nonEmptyPages.map((p) => p.text).join('\n\n');

      return {
        documentId: input.documentId,
        ...(input.versionId ? { versionId: input.versionId } : {}),
        fileType: 'pdf',
        extractedText,
        pages,
        metadata: {
          pageCount: pdfDoc.numPages,
          wordCount: countWords(extractedText),
          characterCount: extractedText.length,
          extractedAt: new Date(),
          ...(documentTitle ? { documentTitle } : {}),
          ...(author ? { author } : {}),
          ...(subject ? { subject } : {}),
        },
        warnings,
      };
    } catch (error) {
      if (error instanceof ExtractionError) {
        throw error;
      }

      const name = getErrorName(error);
      const message = getErrorMessage(error);

      if (name === 'PasswordException' || /password/i.test(message)) {
        throw new ExtractionError({
          reason: 'ENCRYPTED_PDF',
          message: 'Encrypted or password-protected PDF documents are not supported',
        });
      }

      if (
        name === 'InvalidPDFException' ||
        name === 'FormatError' ||
        /invalid pdf|corrupt|xref/i.test(message)
      ) {
        throw new ExtractionError({
          reason: 'CORRUPTED_PDF',
          message: 'Corrupted or malformed PDF document could not be parsed',
        });
      }

      throw new ExtractionError({
        reason: 'PARSER_ERROR',
        message: 'Failed to extract text from PDF document',
        statusCode: 500,
        code: ErrorCode.INTERNAL_ERROR,
        isOperational: false,
      });
    } finally {
      await pdfDoc?.cleanup().catch(() => undefined);
      await loadingTask?.destroy().catch(() => undefined);
    }
  }
}
