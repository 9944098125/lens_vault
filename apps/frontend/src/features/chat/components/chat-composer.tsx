'use client';

import { MAX_QA_QUESTION_LENGTH } from '@lensvault/shared';
import { Loader2, Send } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void | Promise<void>;
  disabled?: boolean;
  isSending?: boolean;
  validationError?: string | null;
  placeholder?: string;
}

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  disabled = false,
  isSending = false,
  validationError = null,
  placeholder = 'Ask a grounded question about your indexed documents... (Enter to send, Shift+Enter for new line)',
}: ChatComposerProps) {
  const trimmedLength = value.trim().length;
  const exceedsLimit = value.length > MAX_QA_QUESTION_LENGTH;
  const canSend = !disabled && !isSending && trimmedLength > 0 && !exceedsLimit;

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (canSend) {
        void onSubmit();
      }
    }
  };

  return (
    <div className="rounded-lg border bg-card p-3 shadow-xs transition-shadow focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
      <label htmlFor="chat-question-input" className="sr-only">
        Ask a question about your documents
      </label>
      <Textarea
        id="chat-question-input"
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled || isSending}
        placeholder={placeholder}
        aria-invalid={Boolean(validationError || exceedsLimit)}
        className="resize-none border-0 bg-transparent p-1 shadow-none focus-visible:ring-0"
      />

      {exceedsLimit ? (
        <p role="alert" className="mt-1 px-1 text-xs text-destructive">
          Question cannot exceed {MAX_QA_QUESTION_LENGTH} characters.
        </p>
      ) : validationError ? (
        <p role="alert" className="mt-1 px-1 text-xs text-destructive">
          {validationError}
        </p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <p className="text-xs text-muted-foreground">
          {value.length}/{MAX_QA_QUESTION_LENGTH} &middot; Answers cite verified document chunks.
        </p>
        <Button
          type="button"
          size="sm"
          disabled={!canSend}
          aria-disabled={!canSend}
          onClick={() => void onSubmit()}
        >
          {isSending ? (
            <>
              <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
              Sending...
            </>
          ) : (
            <>
              <Send className="mr-1.5 size-3.5" aria-hidden="true" />
              Send
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
