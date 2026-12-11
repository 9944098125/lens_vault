import { ExtractionError } from './extraction-errors.js';
import type { DocumentExtractor } from './extraction-types.js';
import { DocxDocumentExtractor } from './extract-docx.js';
import { PdfDocumentExtractor } from './extract-pdf.js';

export class DocumentExtractorRegistry {
  private readonly extractors: readonly DocumentExtractor[];

  constructor(
    extractors: readonly DocumentExtractor[] = [
      new PdfDocumentExtractor(),
      new DocxDocumentExtractor(),
    ],
  ) {
    this.extractors = extractors;
  }

  public getExtractorForMimeType(mimeType: string): DocumentExtractor {
    const match = this.extractors.find((extractor) => extractor.supports(mimeType));
    if (!match) {
      throw new ExtractionError({
        reason: 'UNSUPPORTED_FILE_TYPE',
        message: `Unsupported document MIME type for extraction: ${mimeType || 'unknown'}`,
        statusCode: 415,
      });
    }
    return match;
  }
}

export const defaultExtractorRegistry = new DocumentExtractorRegistry();
