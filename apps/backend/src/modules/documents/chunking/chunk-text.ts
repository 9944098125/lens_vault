import { ChunkType, type ExtractionMethod } from '@lensvault/shared';
import type { ChunkingConfig, ChunkMetadataInput, TokenEstimator } from './chunking-types.js';

export interface TextUnit {
  text: string;
  pageNumber?: number;
  headingPath: string[];
  sectionTitle?: string;
  chunkType: ChunkType;
  isHeading?: boolean;
}

export interface TextChunkDraft {
  content: string;
  tokenCount: number;
  metadata: ChunkMetadataInput;
}

export function hasMeaningfulContent(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/**
 * Splits a paragraph into sentences while preserving decimals ($12.50, 99.9%),
 * hyphens, and trailing punctuation marks cleanly.
 */
export function splitIntoSentences(paragraph: string): string[] {
  const normalized = paragraph.trim();
  if (!normalized) {
    return [];
  }

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') {
      continue;
    }

    const prev = i > 0 ? normalized[i - 1] : '';
    const next = i + 1 < normalized.length ? normalized[i + 1] : '';

    // Avoid splitting decimals or version numbers like 12.50 or v1.2
    if (ch === '.' && /\d/.test(prev ?? '') && /\d/.test(next ?? '')) {
      continue;
    }

    let end = i + 1;
    while (
      end < normalized.length &&
      (normalized[end] === '"' ||
        normalized[end] === "'" ||
        normalized[end] === ')' ||
        normalized[end] === ']')
    ) {
      end += 1;
    }

    const afterPunct = end < normalized.length ? normalized[end] : '';
    if (end === normalized.length || /\s/.test(afterPunct ?? '')) {
      const piece = normalized.slice(start, end).trim();
      if (piece.length > 0) {
        sentences.push(piece);
      }
      start = end;
      while (start < normalized.length && /\s/.test(normalized[start] ?? '')) {
        start += 1;
      }
      i = start - 1;
    }
  }

  const remainder = normalized.slice(start).trim();
  if (remainder.length > 0) {
    sentences.push(remainder);
  }

  return sentences;
}

function splitLongWordOrSentenceByTokens(
  text: string,
  maxTokens: number,
  tokenEstimator: TokenEstimator,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [];
  }

  const pieces: string[] = [];
  let currentWords: string[] = [];

  for (const word of words) {
    const wordTokens = tokenEstimator.countTokens(word);
    if (wordTokens > maxTokens) {
      if (currentWords.length > 0) {
        pieces.push(currentWords.join(' '));
        currentWords = [];
      }
      const maxCharsPerSlice = Math.max(8, maxTokens * 3);
      for (let offset = 0; offset < word.length; offset += maxCharsPerSlice) {
        pieces.push(word.slice(offset, offset + maxCharsPerSlice));
      }
      continue;
    }

    const candidate = [...currentWords, word].join(' ');
    if (currentWords.length > 0 && tokenEstimator.countTokens(candidate) > maxTokens) {
      pieces.push(currentWords.join(' '));
      currentWords = [word];
    } else {
      currentWords.push(word);
    }
  }

  if (currentWords.length > 0) {
    pieces.push(currentWords.join(' '));
  }

  return pieces;
}

/**
 * Expands oversized paragraph units into sentence/token units bounded cleanly by maxTokens.
 */
function expandOversizedUnits(
  units: readonly TextUnit[],
  maxTokens: number,
  tokenEstimator: TokenEstimator,
): TextUnit[] {
  const expanded: TextUnit[] = [];

  for (const unit of units) {
    const trimmed = unit.text.trim();
    if (!hasMeaningfulContent(trimmed)) {
      continue;
    }

    if (tokenEstimator.countTokens(trimmed) <= maxTokens) {
      expanded.push({ ...unit, text: trimmed });
      continue;
    }

    const sentences = splitIntoSentences(trimmed);
    let buffer: string[] = [];

    const flushSentenceBuffer = () => {
      if (buffer.length === 0) return;
      expanded.push({
        ...unit,
        text: buffer.join(' '),
      });
      buffer = [];
    };

    for (const sentence of sentences) {
      const sentenceTokens = tokenEstimator.countTokens(sentence);
      if (sentenceTokens > maxTokens) {
        flushSentenceBuffer();
        const subPieces = splitLongWordOrSentenceByTokens(sentence, maxTokens, tokenEstimator);
        for (const subPiece of subPieces) {
          expanded.push({
            ...unit,
            text: subPiece,
          });
        }
        continue;
      }

      const candidate = [...buffer, sentence].join(' ');
      if (buffer.length > 0 && tokenEstimator.countTokens(candidate) > maxTokens) {
        flushSentenceBuffer();
      }
      buffer.push(sentence);
    }

    flushSentenceBuffer();
  }

  return expanded;
}

function selectOverlapTailUnits(
  units: readonly TextUnit[],
  overlapTokens: number,
  tokenEstimator: TokenEstimator,
): TextUnit[] {
  if (overlapTokens <= 0 || units.length === 0) {
    return [];
  }

  const totalChunkTokens = tokenEstimator.countTokens(units.map((u) => u.text).join('\n\n'));
  const selected: TextUnit[] = [];
  let runningTokens = 0;

  // Walk backwards across sentences/units inside emitted chunk without repeating the entire chunk.
  const sentenceCandidates: TextUnit[] = [];
  for (const unit of units) {
    const sentences = splitIntoSentences(unit.text);
    for (const sentence of sentences) {
      sentenceCandidates.push({
        ...unit,
        text: sentence,
        isHeading: false,
      });
    }
  }

  if (sentenceCandidates.length <= 1) {
    return [];
  }

  for (let i = sentenceCandidates.length - 1; i >= 1; i -= 1) {
    const candidate = sentenceCandidates[i];
    if (!candidate) continue;

    const candidateTokens = tokenEstimator.countTokens(candidate.text);
    if (runningTokens + candidateTokens > overlapTokens) {
      break;
    }
    if (runningTokens + candidateTokens >= totalChunkTokens) {
      break;
    }

    selected.unshift(candidate);
    runningTokens += candidateTokens;
  }

  return selected;
}

/**
 * Groups ordered structural text units into deterministic, size-bounded chunks
 * preserving paragraph/heading boundaries, PDF page spans, DOCX heading paths, and overlap.
 */
export function buildTextChunks(params: {
  units: readonly TextUnit[];
  sourceType: 'pdf' | 'docx';
  extractionMethod: ExtractionMethod;
  config: ChunkingConfig;
  tokenEstimator: TokenEstimator;
}): TextChunkDraft[] {
  const expanded = expandOversizedUnits(
    params.units,
    params.config.maxTokens,
    params.tokenEstimator,
  );
  if (expanded.length === 0) {
    return [];
  }

  const chunks: TextChunkDraft[] = [];
  let activeUnits: TextUnit[] = [];
  let hasNonOverlapUnit = false;

  const emitActiveChunk = () => {
    if (activeUnits.length === 0 || !hasNonOverlapUnit) {
      return [];
    }

    const content = activeUnits
      .map((u) => u.text.trim())
      .filter((t) => t.length > 0)
      .join('\n\n');

    if (!hasMeaningfulContent(content)) {
      return [];
    }

    const pageNumbers = activeUnits
      .map((u) => u.pageNumber)
      .filter((p): p is number => typeof p === 'number' && p >= 1);

    const pageStart = pageNumbers.length > 0 ? Math.min(...pageNumbers) : undefined;
    const pageEnd = pageNumbers.length > 0 ? Math.max(...pageNumbers) : undefined;

    // Pick section context from the primary (non-overlap) content where available.
    const primaryUnit = activeUnits[activeUnits.length - 1] ?? activeUnits[0];
    const headingPath = primaryUnit ? [...primaryUnit.headingPath] : [];
    const sectionTitle = primaryUnit?.sectionTitle;
    const allHeadings = activeUnits.every((u) => u.isHeading);

    chunks.push({
      content,
      tokenCount: params.tokenEstimator.countTokens(content),
      metadata: {
        sourceType: params.sourceType,
        ...(pageStart !== undefined ? { pageStart } : {}),
        ...(pageEnd !== undefined ? { pageEnd } : {}),
        headingPath,
        containsTable: false,
        ...(sectionTitle ? { sectionTitle } : {}),
        chunkType: allHeadings ? ChunkType.HEADING : ChunkType.PARAGRAPH,
        extractionMethod: params.extractionMethod,
      },
    });

    const overlapUnits = selectOverlapTailUnits(
      activeUnits,
      params.config.overlapTokens,
      params.tokenEstimator,
    );
    return overlapUnits;
  };

  for (const unit of expanded) {
    const candidateContent = [...activeUnits, unit].map((u) => u.text).join('\n\n');
    const candidateTokens = params.tokenEstimator.countTokens(candidateContent);
    const currentTokens =
      activeUnits.length > 0
        ? params.tokenEstimator.countTokens(activeUnits.map((u) => u.text).join('\n\n'))
        : 0;

    // Avoid splitting headings away from their body unless current chunk already meets target.
    const lastActive = activeUnits[activeUnits.length - 1];
    const shouldFlushForTarget =
      hasNonOverlapUnit && currentTokens >= params.config.targetTokens && !lastActive?.isHeading;

    if (
      activeUnits.length > 0 &&
      hasNonOverlapUnit &&
      (candidateTokens > params.config.maxTokens || shouldFlushForTarget)
    ) {
      const overlapPrefix = emitActiveChunk();
      const overlapTokens =
        overlapPrefix.length > 0
          ? params.tokenEstimator.countTokens(overlapPrefix.map((u) => u.text).join('\n\n'))
          : 0;
      const unitTokens = params.tokenEstimator.countTokens(unit.text);

      // Only carry overlap if overlap + new unit cleanly fits within maxTokens.
      activeUnits =
        overlapTokens > 0 && overlapTokens + unitTokens <= params.config.maxTokens
          ? [...overlapPrefix, unit]
          : [unit];
      hasNonOverlapUnit = true;
      continue;
    }

    activeUnits.push(unit);
    hasNonOverlapUnit = true;
  }

  emitActiveChunk();
  return chunks;
}
