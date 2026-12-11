import { env } from '../../../config/env.js';
import { ChunkingError } from './chunking-errors.js';
import type { ChunkingConfig, TokenEstimator } from './chunking-types.js';

/**
 * Deterministic subword-aware token estimator splitting on words, punctuation, and
 * long alphanumeric tokens (~4 characters per subword piece). Designed behind
 * TokenEstimator so a model-specific BPE tokenizer (e.g. tiktoken) can replace it later
 * without changing chunking interfaces. Never equates raw character counts to tokens.
 */
export function estimateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }

  const segments = trimmed.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];
  let tokens = 0;

  for (const segment of segments) {
    if (segment.length <= 4) {
      tokens += 1;
    } else {
      tokens += Math.ceil(segment.length / 4);
    }
  }

  return tokens;
}

export const defaultTokenEstimator: TokenEstimator = {
  countTokens: estimateTokenCount,
};

export function resolveChunkingConfig(overrides?: Partial<ChunkingConfig>): ChunkingConfig {
  const config: ChunkingConfig = {
    targetTokens: overrides?.targetTokens ?? env.CHUNK_TARGET_TOKENS,
    maxTokens: overrides?.maxTokens ?? env.CHUNK_MAX_TOKENS,
    overlapTokens: overrides?.overlapTokens ?? env.CHUNK_OVERLAP_TOKENS,
  };

  if (
    !Number.isInteger(config.targetTokens) ||
    config.targetTokens < 16 ||
    !Number.isInteger(config.maxTokens) ||
    config.maxTokens < config.targetTokens ||
    !Number.isInteger(config.overlapTokens) ||
    config.overlapTokens < 0 ||
    config.overlapTokens >= config.targetTokens
  ) {
    throw new ChunkingError({
      reason: 'INVALID_CHUNKING_CONFIG',
      message:
        'Invalid chunking configuration: require 16 <= targetTokens <= maxTokens and 0 <= overlapTokens < targetTokens',
    });
  }

  return config;
}
