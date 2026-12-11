import { ChunkType, type ExtractionMethod } from '@lensvault/shared';
import type { ChunkingConfig, ChunkMetadataInput, TokenEstimator } from './chunking-types.js';

export interface TableChunkDraft {
  content: string;
  tokenCount: number;
  metadata: ChunkMetadataInput;
}

function escapeTableCell(cell: string): string {
  return cell.replace(/\|/g, '\\|').trim();
}

function formatTableRow(cells: readonly string[]): string {
  return `| ${cells.map(escapeTableCell).join(' | ')} |`;
}

function buildTableTitleLine(sectionTitle?: string): string {
  return sectionTitle ? `Table: ${sectionTitle}` : 'Table';
}

function buildTableMetadata(params: {
  sourceType: 'pdf' | 'docx';
  extractionMethod: ExtractionMethod;
  headingPath: string[];
  sectionTitle?: string;
  pageNumber?: number;
}): ChunkMetadataInput {
  return {
    sourceType: params.sourceType,
    ...(params.pageNumber !== undefined
      ? { pageStart: params.pageNumber, pageEnd: params.pageNumber }
      : {}),
    headingPath: [...params.headingPath],
    containsTable: true,
    ...(params.sectionTitle ? { sectionTitle: params.sectionTitle } : {}),
    chunkType: ChunkType.TABLE,
    extractionMethod: params.extractionMethod,
  };
}

/**
 * Serializes and splits extracted tables safely. Small tables stay together in one chunk;
 * large tables split strictly at row boundaries while repeating the table label and
 * header row in every chunk so every piece remains understandable standalone.
 */
export function chunkTableRows(params: {
  rows: string[][];
  sourceType: 'pdf' | 'docx';
  extractionMethod: ExtractionMethod;
  headingPath: string[];
  sectionTitle?: string;
  pageNumber?: number;
  config: ChunkingConfig;
  tokenEstimator: TokenEstimator;
}): TableChunkDraft[] {
  const nonEmptyRows = params.rows.filter((row) => row.some((cell) => cell.trim().length > 0));
  if (nonEmptyRows.length === 0) {
    return [];
  }

  const titleLine = buildTableTitleLine(params.sectionTitle);
  const formattedRows = nonEmptyRows.map(formatTableRow);
  const fullContent = `${titleLine}\n\n${formattedRows.join('\n')}`;
  const fullTokens = params.tokenEstimator.countTokens(fullContent);

  const metadata = buildTableMetadata({
    sourceType: params.sourceType,
    extractionMethod: params.extractionMethod,
    headingPath: params.headingPath,
    sectionTitle: params.sectionTitle,
    pageNumber: params.pageNumber,
  });

  if (fullTokens <= params.config.maxTokens || formattedRows.length <= 1) {
    return [
      {
        content: fullContent,
        tokenCount: fullTokens,
        metadata,
      },
    ];
  }

  const headerLine = formattedRows[0] ?? '';
  const dataRows = formattedRows.slice(1);
  const prefix = `${titleLine}\n\n${headerLine}`;
  const chunks: TableChunkDraft[] = [];

  let currentRows: string[] = [];

  const flushCurrent = () => {
    if (currentRows.length === 0) return;
    const content = `${prefix}\n${currentRows.join('\n')}`;
    chunks.push({
      content,
      tokenCount: params.tokenEstimator.countTokens(content),
      metadata: {
        ...metadata,
        headingPath: [...metadata.headingPath],
      },
    });
    currentRows = [];
  };

  for (const rowLine of dataRows) {
    const candidateRows = [...currentRows, rowLine];
    const candidateContent = `${prefix}\n${candidateRows.join('\n')}`;
    const candidateTokens = params.tokenEstimator.countTokens(candidateContent);

    if (currentRows.length > 0 && candidateTokens > params.config.maxTokens) {
      flushCurrent();
    }

    currentRows.push(rowLine);

    const activeTokens = params.tokenEstimator.countTokens(`${prefix}\n${currentRows.join('\n')}`);
    if (activeTokens >= params.config.maxTokens) {
      flushCurrent();
    }
  }

  flushCurrent();
  return chunks;
}
