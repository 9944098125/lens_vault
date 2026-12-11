import type { RetrievedChunkSource } from '@lensvault/shared';

export interface LlmGenerateAnswerInput {
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  jsonMode?: boolean;
}

export interface GeneratedLlmAnswer {
  rawContent: string;
  model: string;
  tokenUsage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null;
}

export interface AnswerGenerationProvider {
  readonly model: string;
  generateAnswer(input: LlmGenerateAnswerInput): Promise<GeneratedLlmAnswer>;
}

export interface AnswerQuestionInput {
  ownerId: string;
  question: string;
  documentIds?: string[];
  topK?: number;
}

export interface BuiltQaContext {
  includedChunks: RetrievedChunkSource[];
  contextBlockText: string;
  estimatedContextTokens: number;
  truncatedContext: boolean;
  omittedChunkCount: number;
}
