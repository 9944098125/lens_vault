import { ErrorCode } from '@lensvault/shared';
import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  PermissionDeniedError,
  RateLimitError,
} from 'openai';
import { env } from '../../config/env.js';
import { QaError } from '../../modules/qa/qa-errors.js';
import type {
  AnswerGenerationProvider,
  GeneratedLlmAnswer,
  LlmGenerateAnswerInput,
} from '../../modules/qa/qa-types.js';

export interface OpenAIChatCompletionsClient {
  chat: {
    completions: {
      create(params: {
        model: string;
        messages: Array<{ role: 'system' | 'user'; content: string }>;
        max_tokens: number;
        temperature: number;
        response_format?: { type: 'json_object' };
      }): Promise<unknown>;
    };
  };
}

export interface OpenAIChatProviderOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  client?: OpenAIChatCompletionsClient;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapChatProviderError(error: unknown): QaError {
  if (error instanceof QaError) {
    return error;
  }

  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    return new QaError({
      reason: 'QA_PROVIDER_AUTH_ERROR',
      message: 'Answer generation provider authentication failed; verify server AI configuration',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  if (error instanceof RateLimitError) {
    return new QaError({
      reason: 'QA_PROVIDER_RATE_LIMIT',
      message: 'Answer generation provider rate limit exceeded; please retry shortly',
      statusCode: 429,
      code: ErrorCode.RATE_LIMIT_EXCEEDED,
    });
  }

  if (error instanceof APIConnectionTimeoutError) {
    return new QaError({
      reason: 'QA_PROVIDER_TIMEOUT',
      message: 'Answer generation request timed out before completion',
      statusCode: 504,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  if (error instanceof APIConnectionError) {
    return new QaError({
      reason: 'QA_PROVIDER_ERROR',
      message: 'Unable to reach answer generation provider',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  if (error instanceof APIError) {
    if (error.status === 401 || error.status === 403) {
      return new QaError({
        reason: 'QA_PROVIDER_AUTH_ERROR',
        message: 'Answer generation provider authentication failed; verify server AI configuration',
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
      });
    }
    if (error.status === 402) {
      return new QaError({
        reason: 'QA_PROVIDER_ERROR',
        message:
          'Answer generation provider rejected the request due to insufficient AI credits or token budget',
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
      });
    }
    if (error.status === 429) {
      return new QaError({
        reason: 'QA_PROVIDER_RATE_LIMIT',
        message: 'Answer generation provider rate limit exceeded; please retry shortly',
        statusCode: 429,
        code: ErrorCode.RATE_LIMIT_EXCEEDED,
      });
    }
    return new QaError({
      reason: 'QA_PROVIDER_ERROR',
      message: 'Answer generation provider returned an error',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort')) {
      return new QaError({
        reason: 'QA_PROVIDER_TIMEOUT',
        message: 'Answer generation request timed out before completion',
        statusCode: 504,
        code: ErrorCode.SERVICE_UNAVAILABLE,
      });
    }
  }

  return new QaError({
    reason: 'QA_PROVIDER_ERROR',
    message: 'Unexpected answer generation provider error',
    statusCode: 502,
    code: ErrorCode.SERVICE_UNAVAILABLE,
    isOperational: false,
  });
}

function parseChatCompletionResponse(
  rawResponse: unknown,
  fallbackModel: string,
): GeneratedLlmAnswer {
  if (!isPlainRecord(rawResponse) || !Array.isArray(rawResponse.choices)) {
    throw new QaError({
      reason: 'MALFORMED_MODEL_OUTPUT',
      message: 'Answer generation provider returned a malformed response payload',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  const firstChoice = rawResponse.choices[0];
  if (!isPlainRecord(firstChoice) || !isPlainRecord(firstChoice.message)) {
    throw new QaError({
      reason: 'MALFORMED_MODEL_OUTPUT',
      message: 'Answer generation response did not contain a valid assistant message',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  const content = firstChoice.message.content;
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new QaError({
      reason: 'MALFORMED_MODEL_OUTPUT',
      message: 'Answer generation response returned empty content',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  }

  const resolvedModel =
    typeof rawResponse.model === 'string' && rawResponse.model.trim().length > 0
      ? rawResponse.model.trim()
      : fallbackModel;

  let tokenUsage: GeneratedLlmAnswer['tokenUsage'] = null;
  if (isPlainRecord(rawResponse.usage)) {
    const promptTokens = rawResponse.usage.prompt_tokens;
    const completionTokens = rawResponse.usage.completion_tokens;
    const totalTokens = rawResponse.usage.total_tokens;
    if (
      typeof promptTokens === 'number' &&
      typeof completionTokens === 'number' &&
      typeof totalTokens === 'number'
    ) {
      tokenUsage = { promptTokens, completionTokens, totalTokens };
    }
  }

  return {
    rawContent: content,
    model: resolvedModel,
    tokenUsage,
  };
}

/**
 * OpenAI-SDK-backed AnswerGenerationProvider supporting OpenAI and OpenRouter endpoints
 * via configured env.AI_API_KEY, env.AI_BASE_URL, env.AI_CHAT_MODEL, and timeouts.
 */
export class OpenAIChatProvider implements AnswerGenerationProvider {
  public readonly model: string;
  private readonly client: OpenAIChatCompletionsClient;

  constructor(options: OpenAIChatProviderOptions = {}) {
    this.model = options.model ?? env.AI_CHAT_MODEL;

    if (options.client) {
      this.client = options.client;
      return;
    }

    const apiKey = options.apiKey ?? env.AI_API_KEY;
    if (!apiKey || apiKey.trim().length === 0) {
      throw new QaError({
        reason: 'QA_PROVIDER_AUTH_ERROR',
        message: 'Answer generation API key is not configured on the server',
        statusCode: 500,
        code: ErrorCode.INTERNAL_ERROR,
      });
    }

    this.client = new OpenAI({
      apiKey,
      baseURL: options.baseUrl ?? env.AI_BASE_URL,
      timeout: options.timeoutMs ?? env.QA_REQUEST_TIMEOUT_MS,
      maxRetries: 1,
    });
  }

  public async generateAnswer(input: LlmGenerateAnswerInput): Promise<GeneratedLlmAnswer> {
    const tokenBudgets: number[] = [input.maxTokens];
    if (input.maxTokens > 350) {
      tokenBudgets.push(350);
    }
    if (input.maxTokens > 200) {
      tokenBudgets.push(200);
    }

    let lastError: unknown;
    for (let i = 0; i < tokenBudgets.length; i += 1) {
      const budget = tokenBudgets[i] ?? input.maxTokens;
      try {
        const response = await this.client.chat.completions.create({
          model: this.model,
          messages: [
            { role: 'system', content: input.systemPrompt },
            { role: 'user', content: input.userPrompt },
          ],
          max_tokens: budget,
          temperature: input.temperature,
          ...(input.jsonMode !== false ? { response_format: { type: 'json_object' } } : {}),
        });

        return parseChatCompletionResponse(response, this.model);
      } catch (error) {
        lastError = error;
        const isBudget402 =
          (error instanceof APIError && error.status === 402) ||
          (isPlainRecord(error) && error.status === 402);
        if (isBudget402 && i < tokenBudgets.length - 1) {
          continue;
        }
        throw mapChatProviderError(error);
      }
    }

    throw mapChatProviderError(lastError);
  }
}
