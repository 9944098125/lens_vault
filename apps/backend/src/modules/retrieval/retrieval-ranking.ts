import { ChunkType, ErrorCode, type RetrievedChunkSource } from '@lensvault/shared';
import { RetrievalError } from './retrieval-errors.js';
import type { IndexedDocumentVersionContext, RawVectorSearchCandidate } from './retrieval-types.js';

interface CandidateWithHash {
  source: RetrievedChunkSource;
  contentHash?: string;
}

function normalizeForDedup(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function tokenizeNormalizedWords(normalizedText: string): Set<string> {
  const words = normalizedText.match(/[\p{L}\p{N}_]+/gu) ?? [];
  return new Set(words);
}

function areNearDuplicateTexts(a: string, b: string): boolean {
  const normA = normalizeForDedup(a);
  const normB = normalizeForDedup(b);
  if (!normA || !normB) {
    return false;
  }
  if (normA === normB) {
    return true;
  }

  const minLen = Math.min(normA.length, normB.length);
  const maxLen = Math.max(normA.length, normB.length);
  if (maxLen === 0 || minLen / maxLen < 0.85) {
    return false;
  }

  const setA = tokenizeNormalizedWords(normA);
  const setB = tokenizeNormalizedWords(normB);
  if (setA.size === 0 || setB.size === 0) {
    return false;
  }

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) {
      intersection += 1;
    }
  }

  const union = setA.size + setB.size - intersection;
  return union > 0 && intersection / union >= 0.9;
}

function compareByScoreAndPosition(a: RetrievedChunkSource, b: RetrievedChunkSource): number {
  if (b.similarityScore !== a.similarityScore) {
    return b.similarityScore - a.similarityScore;
  }
  const docCmp = a.documentId.localeCompare(b.documentId);
  if (docCmp !== 0) {
    return docCmp;
  }
  return a.chunkIndex - b.chunkIndex;
}

/**
 * Validates candidate ownership, active version match, model/dimension compatibility,
 * and score bounds, formatting safe citation-ready metadata without leaking private fields.
 */
export function validateAndFormatRetrievalCandidates(params: {
  candidates: readonly RawVectorSearchCandidate[];
  ownerId: string;
  versionMap: ReadonlyMap<string, IndexedDocumentVersionContext>;
  expectedModel: string;
  expectedDimensions: number;
  minScore: number;
}): CandidateWithHash[] {
  const formatted: CandidateWithHash[] = [];

  for (const candidate of params.candidates) {
    if (candidate.ownerId.toString() !== params.ownerId) {
      continue;
    }

    const versionId = candidate.documentVersionId.toString();
    const documentId = candidate.documentId.toString();
    const versionContext = params.versionMap.get(versionId);
    if (!versionContext || versionContext.documentId.toString() !== documentId) {
      continue;
    }

    if (candidate.embeddingMetadata) {
      if (
        candidate.embeddingMetadata.model !== params.expectedModel ||
        candidate.embeddingMetadata.dimensions !== params.expectedDimensions
      ) {
        throw new RetrievalError({
          reason: 'EMBEDDING_MODEL_MISMATCH',
          message:
            'Stored chunk embedding model or dimensions differ from current retrieval configuration',
          statusCode: 500,
          code: ErrorCode.INTERNAL_ERROR,
        });
      }
    }

    if (typeof candidate.score !== 'number' || !Number.isFinite(candidate.score)) {
      throw new RetrievalError({
        reason: 'RETRIEVAL_VALIDATION_FAILED',
        message: 'Vector search returned a non-finite similarity score',
        statusCode: 500,
        code: ErrorCode.INTERNAL_ERROR,
      });
    }

    const content = candidate.content.trim();
    if (!content || candidate.score < params.minScore) {
      continue;
    }

    const sourceType = candidate.metadata?.sourceType;
    const isPdf =
      sourceType === 'pdf' || (sourceType === undefined && candidate.pageNumber !== null);
    const pageNumber = isPdf ? (candidate.pageNumber ?? null) : null;
    const pageRange =
      isPdf && candidate.pageRange
        ? { start: candidate.pageRange.start, end: candidate.pageRange.end }
        : null;

    formatted.push({
      contentHash: candidate.contentHash,
      source: {
        chunkId: candidate._id.toString(),
        documentId,
        documentVersionId: versionId,
        versionNumber: versionContext.versionNumber,
        documentTitle: versionContext.documentTitle,
        originalFileName: versionContext.originalFileName,
        chunkIndex: candidate.chunkIndex,
        content,
        similarityScore: candidate.score,
        metadata: {
          ...(sourceType ? { sourceType } : {}),
          pageNumber,
          pageRange,
          sectionTitle: candidate.metadata?.sectionTitle ?? null,
          headingPath: Array.isArray(candidate.metadata?.headingPath)
            ? [...candidate.metadata.headingPath]
            : [],
          containsTable: Boolean(candidate.metadata?.containsTable),
          chunkType: candidate.metadata?.chunkType ?? ChunkType.PARAGRAPH,
          extractionMethod: candidate.metadata.extractionMethod,
        },
      },
    });
  }

  return formatted;
}

/**
 * Removes duplicate chunk IDs, duplicate content hashes within the same document,
 * and near-identical normalized excerpts while preserving the highest-scoring occurrence.
 */
export function deduplicateRetrievalCandidates(
  candidates: readonly CandidateWithHash[],
): RetrievedChunkSource[] {
  const sorted = [...candidates].sort((a, b) => compareByScoreAndPosition(a.source, b.source));

  const seenChunkIds = new Set<string>();
  const seenDocHashes = new Set<string>();
  const kept: RetrievedChunkSource[] = [];

  for (const item of sorted) {
    const chunkId = item.source.chunkId;
    if (seenChunkIds.has(chunkId)) {
      continue;
    }

    const docHashKey = item.contentHash ? `${item.source.documentId}:${item.contentHash}` : null;
    if (docHashKey && seenDocHashes.has(docHashKey)) {
      continue;
    }

    const isDuplicateText = kept.some(
      (existing) =>
        existing.documentId === item.source.documentId &&
        areNearDuplicateTexts(existing.content, item.source.content),
    );
    if (isDuplicateText) {
      continue;
    }

    seenChunkIds.add(chunkId);
    if (docHashKey) {
      seenDocHashes.add(docHashKey);
    }
    kept.push(item.source);
  }

  return kept;
}

/**
 * Selects up to topK diverse, high-scoring results within the character context budget
 * without altering or fabricating similarity scores.
 */
export function selectAndRankRetrievalResults(params: {
  candidates: readonly RetrievedChunkSource[];
  topK: number;
  maxContextChars: number;
}): { results: RetrievedChunkSource[]; totalContextCharacters: number } {
  const sorted = [...params.candidates].sort(compareByScoreAndPosition);
  if (sorted.length === 0 || params.topK <= 0) {
    return { results: [], totalContextCharacters: 0 };
  }

  const distinctDocs = new Set(sorted.map((item) => item.documentId));
  const selectedIds = new Set<string>();
  const picked: RetrievedChunkSource[] = [];

  if (distinctDocs.size > 1 && params.topK > 1) {
    const topScore = sorted[0]?.similarityScore ?? 0;
    const diversityFloor = topScore > 0 ? topScore * 0.6 : Number.NEGATIVE_INFINITY;
    const perDocInitialCap = Math.max(1, Math.floor(params.topK / distinctDocs.size));
    const docCounts = new Map<string, number>();

    for (const item of sorted) {
      if (picked.length >= params.topK) {
        break;
      }
      if (item.similarityScore < diversityFloor) {
        continue;
      }
      const currentCount = docCounts.get(item.documentId) ?? 0;
      if (currentCount < perDocInitialCap) {
        picked.push(item);
        selectedIds.add(item.chunkId);
        docCounts.set(item.documentId, currentCount + 1);
      }
    }
  }

  for (const item of sorted) {
    if (picked.length >= params.topK) {
      break;
    }
    if (!selectedIds.has(item.chunkId)) {
      picked.push(item);
      selectedIds.add(item.chunkId);
    }
  }

  picked.sort(compareByScoreAndPosition);

  const bounded: RetrievedChunkSource[] = [];
  let totalChars = 0;

  for (const item of picked) {
    if (totalChars + item.content.length > params.maxContextChars && bounded.length > 0) {
      continue;
    }
    if (bounded.length === 0 && item.content.length > params.maxContextChars) {
      continue;
    }
    bounded.push(item);
    totalChars += item.content.length;
  }

  return { results: bounded, totalContextCharacters: totalChars };
}
