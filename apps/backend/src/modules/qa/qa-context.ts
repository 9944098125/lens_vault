import type { RetrievedChunkSource } from '@lensvault/shared';
import { estimateTokenCount } from '../documents/chunking/chunking-config.js';
import { sanitizeDelimiterTags } from './qa-prompt.js';
import type { BuiltQaContext } from './qa-types.js';

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatExcerptBlock(chunk: RetrievedChunkSource, bodyText: string): string {
  const pageAttr =
    chunk.metadata.pageNumber !== null
      ? String(chunk.metadata.pageNumber)
      : chunk.metadata.pageRange
        ? `${chunk.metadata.pageRange.start}-${chunk.metadata.pageRange.end}`
        : 'none';
  const headingValue =
    chunk.metadata.headingPath.length > 0
      ? chunk.metadata.headingPath.join(' > ')
      : (chunk.metadata.sectionTitle ?? 'none');

  return [
    `<document_excerpt chunk_id="${escapeXmlAttr(chunk.chunkId)}" document_id="${escapeXmlAttr(chunk.documentId)}" version_id="${escapeXmlAttr(chunk.documentVersionId)}" title="${escapeXmlAttr(chunk.documentTitle)}" filename="${escapeXmlAttr(chunk.originalFileName)}" page="${escapeXmlAttr(pageAttr)}" heading="${escapeXmlAttr(headingValue)}">`,
    sanitizeDelimiterTags(bodyText),
    '</document_excerpt>',
  ].join('\n');
}

/**
 * Deterministically converts authorized retrieval results into a bounded LLM context block.
 * Preserves rank order, deduplicates chunk IDs defensively, avoids leaking internal paths/vectors,
 * and tracks whether any chunk was omitted or sliced due to token/character limits.
 */
export function buildBoundedQaContext(params: {
  chunks: readonly RetrievedChunkSource[];
  maxContextTokens: number;
  maxContextChars?: number;
}): BuiltQaContext {
  const seenChunkIds = new Set<string>();
  const uniqueChunks: RetrievedChunkSource[] = [];

  for (const chunk of params.chunks) {
    if (seenChunkIds.has(chunk.chunkId)) {
      continue;
    }
    const trimmed = chunk.content.trim();
    if (!trimmed) {
      continue;
    }
    seenChunkIds.add(chunk.chunkId);
    uniqueChunks.push(chunk);
  }

  const maxTokens = Math.max(100, params.maxContextTokens);
  const maxChars = Math.max(400, params.maxContextChars ?? maxTokens * 5);
  const wrapperOverheadTokens = 16;

  const includedChunks: RetrievedChunkSource[] = [];
  const blockStrings: string[] = [];
  let usedTokens = wrapperOverheadTokens;
  let usedChars = '<untrusted_document_excerpts>\n\n</untrusted_document_excerpts>'.length;
  let truncatedContext = false;

  for (const chunk of uniqueChunks) {
    const candidateBlock = formatExcerptBlock(chunk, chunk.content.trim());
    const blockTokens = estimateTokenCount(candidateBlock);

    const fitsBudget =
      usedTokens + blockTokens <= maxTokens && usedChars + candidateBlock.length + 1 <= maxChars;

    if (fitsBudget) {
      includedChunks.push(chunk);
      blockStrings.push(candidateBlock);
      usedTokens += blockTokens;
      usedChars += candidateBlock.length + 1;
      continue;
    }

    // If even the highest-ranked chunk exceeds the budget on its own, safely trim its body
    // within character and token bounds while explicitly flagging truncatedContext = true.
    if (includedChunks.length === 0) {
      const emptyShell = formatExcerptBlock(chunk, '');
      const remainingChars = Math.max(80, maxChars - usedChars - emptyShell.length - 16);
      const remainingTokens = Math.max(20, maxTokens - usedTokens - estimateTokenCount(emptyShell));
      let sliceLimit = Math.min(remainingChars, remainingTokens * 3);
      let slicedBody = `${chunk.content.trim().slice(0, sliceLimit).trimEnd()}...`;
      let trimmedBlock = formatExcerptBlock(chunk, slicedBody);

      while (sliceLimit > 80 && usedChars + trimmedBlock.length + 1 > maxChars) {
        sliceLimit = Math.max(80, Math.floor(sliceLimit * 0.8));
        slicedBody = `${chunk.content.trim().slice(0, sliceLimit).trimEnd()}...`;
        trimmedBlock = formatExcerptBlock(chunk, slicedBody);
      }

      includedChunks.push({
        ...chunk,
        content: slicedBody,
      });
      blockStrings.push(trimmedBlock);
      usedTokens += estimateTokenCount(trimmedBlock);
      usedChars += trimmedBlock.length + 1;
      truncatedContext = true;
      break;
    }

    truncatedContext = true;
    break;
  }

  if (includedChunks.length < uniqueChunks.length) {
    truncatedContext = true;
  }

  const contextBlockText = [
    '<untrusted_document_excerpts>',
    ...blockStrings,
    '</untrusted_document_excerpts>',
  ].join('\n');

  return {
    includedChunks,
    contextBlockText,
    estimatedContextTokens: estimateTokenCount(contextBlockText),
    truncatedContext,
    omittedChunkCount: Math.max(0, uniqueChunks.length - includedChunks.length),
  };
}
