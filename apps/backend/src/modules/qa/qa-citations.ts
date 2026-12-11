import {
  ErrorCode,
  type RetrievedChunkSource,
  type VerifiedAnswerCitation,
} from '@lensvault/shared';
import { QaError } from './qa-errors.js';

export interface ParsedAndValidatedAnswer {
  answer: string;
  citations: VerifiedAnswerCitation[];
  insufficientEvidence: boolean;
  rejectedCitationCount: number;
}

const SOURCE_MARKER_REGEX = /\[source:([^\]]+)\]/gi;
const MAX_EXCERPT_CHARS = 400;

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced?.[1] ? fenced[1].trim() : trimmed;
}

function buildVerifiedCitation(
  chunk: RetrievedChunkSource,
  citationIndex: number,
): VerifiedAnswerCitation {
  const normalizedContent = chunk.content.replace(/\s+/g, ' ').trim();
  const excerpt =
    normalizedContent.length > MAX_EXCERPT_CHARS
      ? `${normalizedContent.slice(0, MAX_EXCERPT_CHARS - 3).trimEnd()}...`
      : normalizedContent;

  const rawHeading =
    chunk.metadata.sectionTitle ??
    (chunk.metadata.headingPath.length > 0
      ? (chunk.metadata.headingPath[chunk.metadata.headingPath.length - 1] ?? null)
      : null);
  const heading = rawHeading !== null ? rawHeading.slice(0, 300) : null;

  return {
    citationId: `source-${citationIndex + 1}`,
    documentId: chunk.documentId,
    documentVersionId: chunk.documentVersionId,
    versionNumber: chunk.versionNumber,
    chunkId: chunk.chunkId,
    chunkIndex: chunk.chunkIndex,
    filename: chunk.originalFileName,
    documentTitle: chunk.documentTitle,
    pageNumber: chunk.metadata.sourceType === 'pdf' ? (chunk.metadata.pageNumber ?? null) : null,
    pageRange:
      chunk.metadata.sourceType === 'pdf' && chunk.metadata.pageRange
        ? {
            start: chunk.metadata.pageRange.start,
            end: chunk.metadata.pageRange.end,
          }
        : null,
    heading,
    headingPath: [...chunk.metadata.headingPath],
    excerpt,
    similarityScore: chunk.similarityScore,
  };
}

/**
 * Parses structured LLM output and strictly validates every cited chunk ID against
 * the retrieved chunks actually supplied to the prompt. Unknown or hallucinated IDs
 * are rejected and never emitted to clients, and source metadata (filenames, pages,
 * headings) comes exclusively from verified server retrieval records.
 */
export function parseAndValidateModelAnswer(params: {
  rawContent: string;
  contextChunks: readonly RetrievedChunkSource[];
  insufficientEvidenceFallback: string;
}): ParsedAndValidatedAnswer {
  const cleanedJson = stripJsonCodeFences(params.rawContent);

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(cleanedJson);
  } catch {
    throw new QaError({
      reason: 'MALFORMED_MODEL_OUTPUT',
      message: 'The answer service received a non-JSON response format from the AI model',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  if (typeof parsedRaw !== 'object' || parsedRaw === null || Array.isArray(parsedRaw)) {
    throw new QaError({
      reason: 'MALFORMED_MODEL_OUTPUT',
      message: 'The answer service received an invalid structured response object',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  const record = parsedRaw as Record<string, unknown>;
  if (typeof record.answer !== 'string' || record.answer.trim().length === 0) {
    throw new QaError({
      reason: 'MALFORMED_MODEL_OUTPUT',
      message: 'The answer service response is missing a valid answer field',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  const modelInsufficientFlag = record.insufficientEvidence === true;

  if (record.citedChunkIds !== undefined && !Array.isArray(record.citedChunkIds)) {
    throw new QaError({
      reason: 'MALFORMED_MODEL_OUTPUT',
      message: 'The answer service response contained malformed citedChunkIds',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  const candidateIds: string[] = [];
  if (Array.isArray(record.citedChunkIds)) {
    for (const entry of record.citedChunkIds) {
      if (typeof entry === 'string' && entry.trim().length > 0) {
        candidateIds.push(entry.trim());
      }
    }
  }

  let match: RegExpExecArray | null;
  const regex = new RegExp(SOURCE_MARKER_REGEX.source, 'gi');
  while ((match = regex.exec(record.answer)) !== null) {
    const markerId = match[1]?.trim();
    if (markerId) {
      candidateIds.push(markerId);
    }
  }

  const contextChunkById = new Map<string, RetrievedChunkSource>(
    params.contextChunks.map((chunk) => [chunk.chunkId, chunk]),
  );

  const uniqueCandidateIds = Array.from(new Set(candidateIds));
  const verifiedChunks: RetrievedChunkSource[] = [];
  let rejectedCitationCount = 0;

  for (const id of uniqueCandidateIds) {
    const matchedChunk = contextChunkById.get(id);
    if (!matchedChunk) {
      rejectedCitationCount += 1;
      continue;
    }
    verifiedChunks.push(matchedChunk);
  }

  // Strip internal [source:...] tags from final user-facing prose so citations stay
  // strictly separated in the structured citations array.
  const cleanedProse = record.answer
    .replace(SOURCE_MARKER_REGEX, '')
    .replace(/\s+([.,;!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  if (modelInsufficientFlag) {
    return {
      answer: cleanedProse || params.insufficientEvidenceFallback,
      citations: [],
      insufficientEvidence: true,
      rejectedCitationCount,
    };
  }

  // Never allow an ungrounded answer with zero verified citations to present as supported.
  if (verifiedChunks.length === 0) {
    return {
      answer: params.insufficientEvidenceFallback,
      citations: [],
      insufficientEvidence: true,
      rejectedCitationCount,
    };
  }

  return {
    answer: cleanedProse || params.insufficientEvidenceFallback,
    citations: verifiedChunks.map((chunk, index) => buildVerifiedCitation(chunk, index)),
    insufficientEvidence: false,
    rejectedCitationCount,
  };
}
