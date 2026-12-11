'use client';

import { type ChatMessageSummary, MessageRole } from '@lensvault/shared';
import {
  AlertCircle,
  Check,
  Copy,
  MessageSquareQuote,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react';
import { useState } from 'react';
import { BrandLogo, ErrorState, LoadingState } from '@/components/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CitationList } from './citation-list';
import { SafeMarkdown } from './safe-markdown';

const SUGGESTED_QUESTIONS = [
  'Summarize the main points in this document.',
  'What risks or concerns are mentioned?',
  'Compare the key findings across my documents.',
  'What does the report say about its recommendations?',
] as const;

interface MessageListProps {
  messages: readonly ChatMessageSummary[];
  isLoading?: boolean;
  isGenerating?: boolean;
  errorMessage?: string | null;
  sendErrorMessage?: string | null;
  hasReadyDocuments?: boolean;
  onRetry?: () => void;
  onRetryLastQuestion?: () => void;
  onSelectSuggestedQuestion?: (question: string) => void;
}

export function MessageList({
  messages,
  isLoading = false,
  isGenerating = false,
  errorMessage = null,
  sendErrorMessage = null,
  hasReadyDocuments = false,
  onRetry,
  onRetryLastQuestion,
  onSelectSuggestedQuestion,
}: MessageListProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (isLoading) {
    return <LoadingState label="Loading conversation messages..." />;
  }

  if (errorMessage) {
    return (
      <ErrorState title="Unable to load conversation" message={errorMessage} onRetry={onRetry} />
    );
  }

  const visibleMessages = messages.filter((msg) => msg.role !== MessageRole.SYSTEM);

  const handleCopy = async (messageId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(messageId);
      setTimeout(() => {
        setCopiedId((current) => (current === messageId ? null : current));
      }, 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; ignore gracefully.
    }
  };

  if (visibleMessages.length === 0 && !isGenerating) {
    return (
      <div className="flex min-h-[300px] flex-col items-center justify-center rounded-lg border border-dashed bg-card/50 p-6 text-center">
        <div className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MessageSquareQuote className="size-5" aria-hidden="true" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-foreground">
          Ask grounded questions about your documents
        </h3>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
          LensVault searches your indexed vault and generates cited answers strictly from retrieved
          excerpts—never fabricating missing facts or page numbers.
        </p>

        {onSelectSuggestedQuestion ? (
          <div className="mt-5 w-full max-w-lg space-y-2">
            <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-muted-foreground uppercase">
              <Sparkles className="size-3 text-primary" aria-hidden="true" />
              Suggested Questions
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {SUGGESTED_QUESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  disabled={!hasReadyDocuments || isGenerating}
                  onClick={() => onSelectSuggestedQuestion(suggestion)}
                  className={cn(
                    'rounded-md border bg-background px-3 py-2 text-left text-xs text-foreground transition-colors',
                    hasReadyDocuments && !isGenerating
                      ? 'hover:border-primary/40 hover:bg-muted/60'
                      : 'cursor-not-allowed opacity-50',
                  )}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {visibleMessages.map((message) => {
        const isUser = message.role === MessageRole.USER;
        const isCopied = copiedId === message.id;

        return (
          <article
            key={message.id}
            className={cn(
              'flex gap-3 rounded-lg border p-4',
              isUser ? 'bg-background' : 'bg-card shadow-xs',
            )}
          >
            <div
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-md',
                isUser ? 'bg-muted text-foreground' : 'bg-primary/10 text-primary',
              )}
            >
              {isUser ? (
                <User className="size-4" aria-hidden="true" />
              ) : (
                <BrandLogo size={32} className="rounded-md shadow-none" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {isUser ? 'You' : 'LensVault Assistant'}
                </p>
                {!isUser ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-[11px] text-muted-foreground"
                    aria-label="Copy answer"
                    onClick={() => void handleCopy(message.id, message.content)}
                  >
                    {isCopied ? (
                      <>
                        <Check className="mr-1 size-3 text-success" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 size-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                ) : null}
              </div>

              {!isUser && message.insufficientEvidence ? (
                <Alert className="mt-2 border-amber-500/30 bg-amber-500/5 py-2 text-xs">
                  <AlertCircle
                    className="size-3.5 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <AlertDescription className="text-xs text-muted-foreground">
                    Insufficient evidence in the selected document scope to confirm a complete
                    answer.
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="mt-2">
                {isUser ? (
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
                    {message.content}
                  </p>
                ) : (
                  <SafeMarkdown content={message.content} />
                )}
              </div>

              {!isUser ? <CitationList citations={message.citations} /> : null}
            </div>
          </article>
        );
      })}

      {isGenerating ? (
        <LoadingState
          compact
          label="Searching indexed chunks and generating cited answer..."
          className="px-2"
        />
      ) : null}

      {sendErrorMessage ? (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>{sendErrorMessage}</span>
            {onRetryLastQuestion ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isGenerating}
                className="h-7 bg-background text-xs text-foreground"
                onClick={onRetryLastQuestion}
              >
                <RefreshCw className="mr-1.5 size-3" aria-hidden="true" />
                Retry answer
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
