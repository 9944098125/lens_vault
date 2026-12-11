export interface ExtractedPageMetadata {
  width?: number;
  height?: number;
}

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  metadata?: ExtractedPageMetadata;
}

export type ExtractedBlock =
  | {
      type: 'paragraph';
      text: string;
      headingLevel?: number;
    }
  | {
      type: 'table';
      rows: string[][];
    };

export interface ExtractionMetadata {
  pageCount?: number;
  wordCount: number;
  characterCount: number;
  extractedAt: Date;
  documentTitle?: string;
  author?: string;
  subject?: string;
}

export interface ExtractionInput {
  documentId: string;
  versionId?: string;
  mimeType: string;
  fileExtension?: string;
  buffer: Buffer;
  maxPages?: number;
  signal?: AbortSignal;
}

export interface ExtractionResult {
  documentId: string;
  versionId?: string;
  fileType: 'pdf' | 'docx';
  extractedText: string;
  pages?: ExtractedPage[];
  blocks?: ExtractedBlock[];
  metadata: ExtractionMetadata;
  warnings: string[];
}

export interface DocumentExtractor {
  supports(mimeType: string): boolean;
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}
