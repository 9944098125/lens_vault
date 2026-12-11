import type { QaAnswerResponse } from '@lensvault/shared';
import { BadRequestError } from '../../common/errors/app-error.js';
import { toObjectId } from '../../common/utils/object-id.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { OpenAIChatProvider } from '../../integrations/ai/openai-chat.provider.js';
import { type RetrievalService, retrievalService } from '../retrieval/retrieval-service.js';
import { parseAndValidateModelAnswer } from './qa-citations.js';
import { buildBoundedQaContext } from './qa-context.js';
import {
  INSUFFICIENT_EVIDENCE_MESSAGE,
  QA_PROMPT_VERSION,
  buildGroundedSystemPrompt,
  buildGroundedUserPrompt,
} from './qa-prompt.js';
import type { AnswerGenerationProvider, AnswerQuestionInput } from './qa-types.js';

export interface QaServiceDependencies {
  retrievalService?: RetrievalService;
  llmProvider?: AnswerGenerationProvider;
  maxContextTokens?: number;
  maxOutputTokens?: number;
  temperature?: number;
  minRetrievalScore?: number;
}

export class QaService {
  private readonly retrievalService: RetrievalService;
  private llmProvider?: AnswerGenerationProvider;
  private readonly maxContextTokens: number;
  private readonly maxOutputTokens: number;
  private readonly temperature: number;
  private readonly minRetrievalScore: number;

  constructor(deps: QaServiceDependencies = {}) {
    this.retrievalService = deps.retrievalService ?? retrievalService;
    this.llmProvider = deps.llmProvider;
    this.maxContextTokens = deps.maxContextTokens ?? env.QA_MAX_CONTEXT_TOKENS;
    this.maxOutputTokens = deps.maxOutputTokens ?? env.QA_MAX_OUTPUT_TOKENS;
    this.temperature = deps.temperature ?? env.QA_TEMPERATURE;
    this.minRetrievalScore = deps.minRetrievalScore ?? env.QA_MIN_RETRIEVAL_SCORE;
  }

  private getLlmProvider(): AnswerGenerationProvider {
    if (!this.llmProvider) {
      this.llmProvider = new OpenAIChatProvider();
    }
    return this.llmProvider;
  }

  public async answerQuestion(input: AnswerQuestionInput): Promise<QaAnswerResponse> {
    const ownerObjectId = toObjectId(input.ownerId, 'ownerId');
    const ownerIdString = ownerObjectId.toString();

    const normalizedQuestion = input.question.trim();
    if (!normalizedQuestion) {
      throw new BadRequestError('Question cannot be empty');
    }

    // Never bypass RetrievalService; owner isolation and active-version checks happen here.
    const retrieval = await this.retrievalService.retrieveRelevantChunks({
      ownerId: ownerObjectId,
      query: normalizedQuestion,
      documentIds: input.documentIds,
      topK: input.topK,
      minScore: this.minRetrievalScore,
    });

    if (retrieval.results.length === 0) {
      logger.info(
        {
          ownerId: ownerIdString,
          insufficientEvidence: true,
          retrievedChunkCount: 0,
          contextChunkCount: 0,
        },
        'Skipped LLM answer generation due to insufficient retrieved evidence',
      );

      return {
        question: normalizedQuestion,
        answer: INSUFFICIENT_EVIDENCE_MESSAGE,
        citations: [],
        insufficientEvidence: true,
        metadata: {
          model: null,
          promptVersion: QA_PROMPT_VERSION,
          retrievedChunkCount: 0,
          contextChunkCount: 0,
          truncatedContext: false,
          rejectedCitationCount: 0,
          tokenUsage: null,
        },
      };
    }

    const context = buildBoundedQaContext({
      chunks: retrieval.results,
      maxContextTokens: this.maxContextTokens,
    });

    if (context.includedChunks.length === 0) {
      return {
        question: normalizedQuestion,
        answer: INSUFFICIENT_EVIDENCE_MESSAGE,
        citations: [],
        insufficientEvidence: true,
        metadata: {
          model: null,
          promptVersion: QA_PROMPT_VERSION,
          retrievedChunkCount: retrieval.results.length,
          contextChunkCount: 0,
          truncatedContext: context.truncatedContext,
          rejectedCitationCount: 0,
          tokenUsage: null,
        },
      };
    }

    const systemPrompt = buildGroundedSystemPrompt();
    const userPrompt = buildGroundedUserPrompt(normalizedQuestion, context);

    const provider = this.getLlmProvider();
    const generated = await provider.generateAnswer({
      systemPrompt,
      userPrompt,
      maxTokens: this.maxOutputTokens,
      temperature: this.temperature,
      jsonMode: true,
    });

    const validated = parseAndValidateModelAnswer({
      rawContent: generated.rawContent,
      contextChunks: context.includedChunks,
      insufficientEvidenceFallback: INSUFFICIENT_EVIDENCE_MESSAGE,
    });

    logger.info(
      {
        ownerId: ownerIdString,
        insufficientEvidence: validated.insufficientEvidence,
        retrievedChunkCount: retrieval.results.length,
        contextChunkCount: context.includedChunks.length,
        citationCount: validated.citations.length,
        rejectedCitationCount: validated.rejectedCitationCount,
        truncatedContext: context.truncatedContext,
        model: generated.model,
      },
      'Completed grounded RAG answer generation',
    );

    return {
      question: normalizedQuestion,
      answer: validated.answer,
      citations: validated.citations,
      insufficientEvidence: validated.insufficientEvidence,
      metadata: {
        model: generated.model,
        promptVersion: QA_PROMPT_VERSION,
        retrievedChunkCount: retrieval.results.length,
        contextChunkCount: context.includedChunks.length,
        truncatedContext: context.truncatedContext,
        rejectedCitationCount: validated.rejectedCitationCount,
        tokenUsage: generated.tokenUsage ?? null,
      },
    };
  }
}

export const qaService = new QaService();
