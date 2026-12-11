import { ChunkType, ExtractionMethod } from '@lensvault/shared';
import crypto from 'node:crypto';
import type { ExtractionResult } from '../extraction/extraction-types.js';
import { defaultTokenEstimator, resolveChunkingConfig } from './chunking-config.js';
import { ChunkingError } from './chunking-errors.js';
import type {
  ChunkingConfig,
  ChunkingResult,
  DocumentChunkInput,
  TokenEstimator,
} from './chunking-types.js';
import { chunkTableRows } from './chunk-tables.js';
import { buildTextChunks, hasMeaningfulContent, type TextUnit } from './chunk-text.js';

function computeChunkContentHash(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * Conservatively identifies standalone PDF heading lines without fabricating headings
 * for ordinary sentences or long paragraphs.
 */
function looksLikePdfHeading(paragraph: string): boolean {
  if (paragraph.includes('\n') || paragraph.length < 3 || paragraph.length > 90) {
    return false;
  }
  if (/[.;!?]$/.test(paragraph)) {
    return false;
  }
  return /^(?:Section\s+\d+[:.\s]|[0-9]+(?:\.[0-9]+)*\.?\s+[A-Z]|[A-Z][A-Za-z0-9\s,&/-]{2,60}$)/.test(
    paragraph,
  );
}

function finalizeDrafts(params: {
  drafts: Array<{
    content: string;
    tokenCount: number;
    metadata: DocumentChunkInput['metadata'];
  }>;
  documentId: string;
  documentVersionId: string;
  ownerId: string;
}): ChunkingResult {
  const chunks: DocumentChunkInput[] = params.drafts.map((draft, index) => ({
    documentId: params.documentId,
    documentVersionId: params.documentVersionId,
    ownerId: params.ownerId,
    chunkIndex: index,
    content: draft.content,
    contentHash: computeChunkContentHash(draft.content),
    tokenCount: draft.tokenCount,
    metadata: draft.metadata,
  }));

  const totalTokens = chunks.reduce((sum, chunk) => sum + chunk.tokenCount, 0);

  return {
    documentId: params.documentId,
    documentVersionId: params.documentVersionId,
    ownerId: params.ownerId,
    totalChunks: chunks.length,
    totalTokens,
    chunks,
  };
}

function chunkPdfExtraction(params: {
  extraction: ExtractionResult;
  config: ChunkingConfig;
  tokenEstimator: TokenEstimator;
}) {
  const pages = params.extraction.pages ?? [];
  const units: TextUnit[] = [];
  let activeSectionTitle: string | undefined;
  let activeHeadingPath: string[] = [];

  const sortedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);

  for (const page of sortedPages) {
    if (!hasMeaningfulContent(page.text)) {
      continue;
    }

    const paragraphs = page.text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(hasMeaningfulContent);

    for (const paragraph of paragraphs) {
      const isHeading = looksLikePdfHeading(paragraph);
      if (isHeading) {
        activeSectionTitle = paragraph;
        activeHeadingPath = [paragraph];
      }

      units.push({
        text: paragraph,
        pageNumber: page.pageNumber,
        headingPath: [...activeHeadingPath],
        sectionTitle: activeSectionTitle,
        chunkType: isHeading ? ChunkType.HEADING : ChunkType.PARAGRAPH,
        isHeading,
      });
    }
  }

  return buildTextChunks({
    units,
    sourceType: 'pdf',
    extractionMethod: ExtractionMethod.PDFJS,
    config: params.config,
    tokenEstimator: params.tokenEstimator,
  });
}

function chunkDocxExtraction(params: {
  extraction: ExtractionResult;
  config: ChunkingConfig;
  tokenEstimator: TokenEstimator;
}) {
  const blocks = params.extraction.blocks ?? [];
  const allDrafts: Array<{
    content: string;
    tokenCount: number;
    metadata: DocumentChunkInput['metadata'];
  }> = [];

  const headingStack: Array<{ level: number; text: string }> = [];
  let pendingTextUnits: TextUnit[] = [];

  const flushPendingProse = () => {
    if (pendingTextUnits.length === 0) return;
    const textDrafts = buildTextChunks({
      units: pendingTextUnits,
      sourceType: 'docx',
      extractionMethod: ExtractionMethod.MAMMOTH,
      config: params.config,
      tokenEstimator: params.tokenEstimator,
    });
    allDrafts.push(...textDrafts);
    pendingTextUnits = [];
  };

  for (const block of blocks) {
    if (block.type === 'table') {
      flushPendingProse();
      const headingPath = headingStack.map((h) => h.text);
      const sectionTitle = headingStack[headingStack.length - 1]?.text;
      const tableDrafts = chunkTableRows({
        rows: block.rows,
        sourceType: 'docx',
        extractionMethod: ExtractionMethod.MAMMOTH,
        headingPath,
        sectionTitle,
        config: params.config,
        tokenEstimator: params.tokenEstimator,
      });
      allDrafts.push(...tableDrafts);
      continue;
    }

    if (!hasMeaningfulContent(block.text)) {
      continue;
    }

    if (block.headingLevel !== undefined) {
      while (
        headingStack.length > 0 &&
        (headingStack[headingStack.length - 1]?.level ?? 0) >= block.headingLevel
      ) {
        headingStack.pop();
      }
      headingStack.push({ level: block.headingLevel, text: block.text.trim().slice(0, 300) });
    }

    const headingPath = headingStack.map((h) => h.text);
    const sectionTitle = headingStack[headingStack.length - 1]?.text.slice(0, 300);

    pendingTextUnits.push({
      text: block.text.trim(),
      headingPath,
      sectionTitle,
      chunkType: block.headingLevel !== undefined ? ChunkType.HEADING : ChunkType.PARAGRAPH,
      isHeading: block.headingLevel !== undefined,
    });
  }

  flushPendingProse();
  return allDrafts;
}

/**
 * Pure, deterministic entry point converting a persisted ExtractionResult
 * into ordered, metadata-enriched DocumentChunkInput records.
 */
export function chunkExtractedDocument(params: {
  extraction: ExtractionResult;
  documentId: string;
  documentVersionId: string;
  ownerId: string;
  config?: Partial<ChunkingConfig>;
  tokenEstimator?: TokenEstimator;
}): ChunkingResult {
  const config = resolveChunkingConfig(params.config);
  const tokenEstimator = params.tokenEstimator ?? defaultTokenEstimator;

  const drafts =
    params.extraction.fileType === 'pdf'
      ? chunkPdfExtraction({ extraction: params.extraction, config, tokenEstimator })
      : chunkDocxExtraction({ extraction: params.extraction, config, tokenEstimator });

  if (drafts.length === 0) {
    throw new ChunkingError({
      reason: 'EMPTY_EXTRACTED_CONTENT',
      message: 'Extracted document contains no meaningful content to chunk',
    });
  }

  return finalizeDrafts({
    drafts,
    documentId: params.documentId,
    documentVersionId: params.documentVersionId,
    ownerId: params.ownerId,
  });
}
