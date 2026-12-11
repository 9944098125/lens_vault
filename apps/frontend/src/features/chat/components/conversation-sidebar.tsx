'use client';

import { MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ConversationSummary } from '@/features/conversations';
import { cn, formatDisplayDate } from '@/lib/utils';

interface ConversationSidebarProps {
  conversations: readonly ConversationSummary[];
  selectedConversationId: string | null;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onNewChat?: () => void;
  onSelectConversation?: (id: string) => void;
  onRequestDelete?: (conversation: ConversationSummary) => void;
  isLoading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  className?: string;
}

export function ConversationSidebar({
  conversations,
  selectedConversationId,
  searchQuery = '',
  onSearchChange,
  onNewChat,
  onSelectConversation,
  onRequestDelete,
  isLoading = false,
  errorMessage = null,
  onRetry,
  className,
}: ConversationSidebarProps) {
  return (
    <aside
      aria-label="Conversation history"
      className={cn('flex flex-col rounded-lg border bg-card p-3 shadow-xs', className)}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 px-1">
          <h2 className="text-sm font-semibold tracking-tight">Conversations</h2>
          <span className="text-xs text-muted-foreground">{conversations.length}</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs"
          onClick={onNewChat}
        >
          <Plus className="mr-1 size-3.5" aria-hidden="true" />
          New chat
        </Button>
      </div>

      {onSearchChange ? (
        <div className="relative mb-3">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search conversations..."
            aria-label="Search conversations"
            className="h-8 pl-8 text-xs"
          />
        </div>
      ) : null}

      {isLoading ? (
        <LoadingState compact label="Loading history..." className="p-2" />
      ) : errorMessage ? (
        <ErrorState title="History unavailable" message={errorMessage} onRetry={onRetry} />
      ) : conversations.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={searchQuery.trim() ? 'No matching conversations' : 'No conversations yet'}
          description={
            searchQuery.trim()
              ? 'Try another search term or clear your filter.'
              : 'Start a new grounded Q&A conversation using your indexed documents.'
          }
          className="p-5"
        />
      ) : (
        <ul className="max-h-[480px] space-y-1 overflow-y-auto pr-0.5">
          {conversations.map((conversation) => {
            const selected = conversation.id === selectedConversationId;
            return (
              <li
                key={conversation.id}
                className={cn(
                  'group flex items-center gap-1 rounded-md transition-colors',
                  selected ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectConversation?.(conversation.id)}
                  aria-current={selected ? 'true' : undefined}
                  className="min-w-0 flex-1 px-2.5 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <p className={cn('truncate text-xs', selected ? 'font-semibold' : 'font-medium')}>
                    {conversation.title}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>{formatDisplayDate(conversation.lastMessageAt)}</span>
                    <span>&middot;</span>
                    <span>{conversation.messageCount} msgs</span>
                  </p>
                </button>
                {onRequestDelete ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="mr-1 size-7 shrink-0 text-muted-foreground opacity-80 hover:text-destructive group-hover:opacity-100"
                    aria-label={`Delete conversation ${conversation.title}`}
                    onClick={() => onRequestDelete(conversation)}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
