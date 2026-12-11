import { ErrorCode } from '@lensvault/shared';
import mammoth from 'mammoth';
import { AppError } from '../../../common/errors/app-error.js';
import { validateDocxBufferArchiveLimits } from '../document-validation.js';
import { ExtractionError } from './extraction-errors.js';
import type {
  DocumentExtractor,
  ExtractedBlock,
  ExtractionInput,
  ExtractionResult,
} from './extraction-types.js';
import { countWords, normalizeExtractedText, normalizeTableCellText } from './normalize-text.js';

const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ZIP_MAGIC_BYTES = 0x04034b50;
const IMAGE_MARKER_TOKEN = '__LENSVAULT_OMITTED_IMAGE__';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeHtmlEntities(input: string): string {
  // Single-pass decoder so literal &amp;#9999999; cannot double-decode into invalid code points.
  return input.replace(
    /&(#[xX][0-9a-fA-F]+|#\d+|nbsp|amp|lt|gt|quot|apos);/gi,
    (match, token: string) => {
      const lower = token.toLowerCase();
      if (lower in NAMED_HTML_ENTITIES) {
        return NAMED_HTML_ENTITIES[lower] ?? match;
      }
      if (lower.startsWith('#x')) {
        const cp = Number.parseInt(lower.slice(2), 16);
        return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      }
      if (lower.startsWith('#')) {
        const cp = Number.parseInt(lower.slice(1), 10);
        return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      }
      return match;
    },
  );
}

function htmlFragmentToText(fragment: string): string {
  const withoutTags = fragment
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '');
  return normalizeExtractedText(decodeHtmlEntities(withoutTags));
}

function parseHtmlTable(tableHtml: string): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;

  for (const rowMatch of tableHtml.matchAll(rowRegex)) {
    const rowContent = rowMatch[1] ?? '';
    const cells: string[] = [];
    const cellRegex = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi;

    for (const cellMatch of rowContent.matchAll(cellRegex)) {
      const cellContent = cellMatch[1] ?? '';
      cells.push(normalizeTableCellText(htmlFragmentToText(cellContent)));
    }

    if (cells.length > 0 && cells.some((cell) => cell.length > 0)) {
      rows.push(cells);
    }
  }

  return rows;
}

/**
 * Parses Mammoth HTML into ordered headings, paragraphs, list items, and structured tables
 * without dropping table boundaries or concatenating adjacent table cells.
 */
function parseMammothHtmlToBlocks(html: string): {
  blocks: ExtractedBlock[];
  hasOmittedImages: boolean;
} {
  const blocks: ExtractedBlock[] = [];
  const hasOmittedImages = html.includes(IMAGE_MARKER_TOKEN);

  // Tokenize top-level blocks in document order: tables and text containers (h1-h6, p, li, blockquote).
  const blockRegex =
    /<table\b[^>]*>[\s\S]*?<\/table>|<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>|<(p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\3>/gi;

  for (const match of html.matchAll(blockRegex)) {
    const fullMatch = match[0];
    if (fullMatch.toLowerCase().startsWith('<table')) {
      const rows = parseHtmlTable(fullMatch);
      if (rows.length > 0) {
        blocks.push({ type: 'table', rows });
      }
      continue;
    }

    const headingLevelRaw = match[1];
    if (headingLevelRaw) {
      const headingLevel = Number.parseInt(headingLevelRaw, 10);
      const text = htmlFragmentToText(match[2] ?? '');
      if (text.length > 0) {
        blocks.push({ type: 'paragraph', text, headingLevel });
      }
      continue;
    }

    const text = htmlFragmentToText(match[4] ?? '');
    if (text.length > 0) {
      blocks.push({ type: 'paragraph', text });
    }
  }

  return { blocks, hasOmittedImages };
}

function blocksToNormalizedText(blocks: readonly ExtractedBlock[]): string {
  const sections: string[] = [];

  for (const block of blocks) {
    if (block.type === 'paragraph') {
      sections.push(block.text);
    } else {
      const tableText = block.rows.map((row) => row.join(' | ')).join('\n');
      if (tableText.length > 0) {
        sections.push(tableText);
      }
    }
  }

  return normalizeExtractedText(sections.join('\n\n'));
}

export class DocxDocumentExtractor implements DocumentExtractor {
  public supports(mimeType: string): boolean {
    return mimeType.trim().toLowerCase() === DOCX_MIME_TYPE;
  }

  public async extract(input: ExtractionInput): Promise<ExtractionResult> {
    if (input.buffer.byteLength === 0) {
      throw new ExtractionError({
        reason: 'EMPTY_DOCUMENT',
        message: 'DOCX document buffer is empty',
      });
    }

    if (input.buffer.byteLength < 4 || input.buffer.readUInt32LE(0) !== ZIP_MAGIC_BYTES) {
      throw new ExtractionError({
        reason: 'INVALID_DOCX_CONTAINER',
        message: 'Invalid DOCX archive signature',
      });
    }

    try {
      validateDocxBufferArchiveLimits(input.buffer);
    } catch (error) {
      const message = error instanceof AppError ? error.message : 'Invalid DOCX archive';
      const isZipBombOrOversized =
        message.includes('uncompressed payload') || message.includes('compression ratio');
      if (isZipBombOrOversized) {
        throw new ExtractionError({
          reason: 'INVALID_DOCX_CONTAINER',
          message,
        });
      }
      throw new ExtractionError({
        reason: 'CORRUPTED_DOCX',
        message,
      });
    }

    const warnings: string[] = [];

    try {
      const result = await mammoth.convertToHtml(
        { buffer: input.buffer },
        {
          externalFileAccess: false,
          convertImage: mammoth.images.imgElement(() =>
            Promise.resolve({ src: IMAGE_MARKER_TOKEN }),
          ),
        },
      );

      if (input.signal?.aborted) {
        throw new ExtractionError({
          reason: 'EXTRACTION_TIMEOUT',
          message: 'Document extraction aborted due to timeout',
          statusCode: 504,
          code: ErrorCode.SERVICE_UNAVAILABLE,
        });
      }

      for (const message of result.messages) {
        if (message.message) {
          warnings.push(message.message.slice(0, 300));
        }
      }

      const { blocks, hasOmittedImages } = parseMammothHtmlToBlocks(result.value);
      if (hasOmittedImages) {
        warnings.push('Embedded images or non-text media were omitted during text extraction.');
      }

      const extractedText = blocksToNormalizedText(blocks);

      if (blocks.length === 0 || extractedText.length === 0) {
        throw new ExtractionError({
          reason: 'EMPTY_DOCUMENT',
          message: 'The uploaded DOCX document contains no extractable text',
          warnings,
        });
      }

      return {
        documentId: input.documentId,
        ...(input.versionId ? { versionId: input.versionId } : {}),
        fileType: 'docx',
        extractedText,
        blocks,
        metadata: {
          wordCount: countWords(extractedText),
          characterCount: extractedText.length,
          extractedAt: new Date(),
        },
        warnings,
      };
    } catch (error) {
      if (error instanceof ExtractionError) {
        throw error;
      }

      const message = error instanceof Error ? error.message : String(error);
      if (/central directory|zip|corrupt|end of data|not find/i.test(message)) {
        throw new ExtractionError({
          reason: 'CORRUPTED_DOCX',
          message: 'Corrupted or invalid DOCX container could not be read',
          warnings,
        });
      }

      throw new ExtractionError({
        reason: 'PARSER_ERROR',
        message: 'Failed to extract text from DOCX document',
        statusCode: 500,
        code: ErrorCode.INTERNAL_ERROR,
        warnings,
        isOperational: false,
      });
    }
  }
}
