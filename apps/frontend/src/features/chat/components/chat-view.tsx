'use client';

import { DocumentStatus } from '@lensvault/shared';
import { History } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog, PageHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  type ConversationSummary,
  useConversationDetail,
  useConversations,
  useCreateConversation,
  useDeleteConversation,
  useSendConversationMessage,
} from '@/features/conversations';
import { useDocuments } from '@/features/documents';
import { ChatComposer } from './chat-composer';
import { ConversationSidebar } from './conversation-sidebar';
import { DocumentContextSelector, type DocumentScopeMode } from './document-context-selector';
import { MessageList } from './message-list';

export function ChatView() {
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [conversationSearch, setConversationSearch] = useState('');
  const [scopeMode, setScopeMode] = useState<DocumentScopeMode>('all');
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [questionDraft, setQuestionDraft] = useState('');
  const [composerError, setComposerError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [conversationToDelete, setConversationToDelete] = useState<ConversationSummary | null>(
    null,
  );
  const isSubmittingRef = useRef(false);
  const requestEpochRef = useRef(0);

  const conversationsQuery = useConversations({
    search: conversationSearch.trim() || undefined,
    limit: 100,
  });
  const detailQuery = useConversationDetail(selectedConversationId);
  const documentsQuery = useDocuments({ limit: 100 });

  const createConversationMutation = useCreateConversation();
  const sendMessageMutation = useSendConversationMessage();
  const deleteConversationMutation = useDeleteConversation();

  const conversations = conversationsQuery.data?.items ?? [];
  const documents = useMemo(() => documentsQuery.data?.items ?? [], [documentsQuery.data?.items]);

  const readyDocumentIds = useMemo(
    () =>
      documents
        .filter(
          (doc) => doc.status === DocumentStatus.INDEXED || doc.status === DocumentStatus.READY,
        )
        .map((doc) => doc.id),
    [documents],
  );
  const validSelectedDocumentIds = useMemo(() => {
    if (!documentsQuery.data) {
      return selectedDocumentIds;
    }
    const readySet = new Set(readyDocumentIds);
    return selectedDocumentIds.filter((id) => readySet.has(id));
  }, [documentsQuery.data, readyDocumentIds, selectedDocumentIds]);
  const hasReadyDocuments = readyDocumentIds.length > 0;
  const activeConversation = detailQuery.data?.conversation ?? null;
  const activeMessages = detailQuery.data?.messages ?? [];
  const isSending = createConversationMutation.isPending || sendMessageMutation.isPending;

  const handleToggleDocument = (docId: string) => {
    setComposerError(null);
    if (scopeMode !== 'selected') {
      setScopeMode('selected');
      setSelectedDocumentIds([docId]);
      return;
    }
    setSelectedDocumentIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  const handleSelectConversation = (conversationId: string) => {
    requestEpochRef.current += 1;
    setSelectedConversationId(conversationId);
    setComposerError(null);
    setLastFailedQuestion(null);
    setMobileSidebarOpen(false);
    const matching = conversations.find((c) => c.id === conversationId);
    if (matching) {
      if (matching.documentIds.length > 0) {
        setScopeMode('selected');
        const readySet = new Set(readyDocumentIds);
        const filteredIds = documentsQuery.data
          ? matching.documentIds.filter((id) => readySet.has(id))
          : matching.documentIds;
        setSelectedDocumentIds(filteredIds);
      } else {
        setScopeMode('all');
        setSelectedDocumentIds([]);
      }
    }
  };

  const handleNewChat = () => {
    requestEpochRef.current += 1;
    setSelectedConversationId(null);
    setComposerError(null);
    setLastFailedQuestion(null);
    setMobileSidebarOpen(false);
  };

  const submitQuestion = async (rawQuestion: string) => {
    if (isSubmittingRef.current) {
      return;
    }

    const trimmed = rawQuestion.trim();
    if (!trimmed) {
      setComposerError('Please enter a question to ask your documents.');
      return;
    }

    if (!hasReadyDocuments) {
      setComposerError('Upload and wait for at least one document to finish indexing first.');
      return;
    }

    if (scopeMode === 'selected' && validSelectedDocumentIds.length === 0) {
      setComposerError('Select at least one indexed document or switch scope back to "All ready".');
      return;
    }

    isSubmittingRef.current = true;
    const callEpoch = requestEpochRef.current;
    setComposerError(null);
    setLastFailedQuestion(null);

    const effectiveDocumentIds = scopeMode === 'selected' ? validSelectedDocumentIds : [];
    let targetConversationId = selectedConversationId;

    try {
      if (!targetConversationId) {
        const created = await createConversationMutation.mutateAsync({
          documentIds: effectiveDocumentIds,
        });
        targetConversationId = created.id;
        if (requestEpochRef.current === callEpoch) {
          setSelectedConversationId(created.id);
        }
      }

      await sendMessageMutation.mutateAsync({
        conversationId: targetConversationId,
        question: trimmed,
        documentIds: effectiveDocumentIds,
      });

      if (requestEpochRef.current === callEpoch) {
        setQuestionDraft('');
        setLastFailedQuestion(null);
      }
    } catch (error) {
      if (requestEpochRef.current !== callEpoch) {
        return;
      }

      const safeMessage =
        error instanceof Error
          ? error.message
          : 'Unable to generate an answer right now. Please try again.';

      if (
        error &&
        typeof error === 'object' &&
        'statusCode' in error &&
        (error as { statusCode?: unknown }).statusCode === 404 &&
        selectedConversationId
      ) {
        setSelectedConversationId(null);
      }

      setLastFailedQuestion(trimmed);
      setComposerError(safeMessage);
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleDeleteConfirm = async () => {
    if (!conversationToDelete) return;

    const targetId = conversationToDelete.id;
    try {
      await deleteConversationMutation.mutateAsync(targetId);
      if (selectedConversationId === targetId) {
        setSelectedConversationId(null);
        setLastFailedQuestion(null);
        setComposerError(null);
      }
      setConversationToDelete(null);
      toast.success('Conversation deleted.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to delete conversation.');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="AI Chat"
        description="Ask questions grounded exclusively in your indexed documents with verifiable source citations."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="lg:hidden"
            onClick={() => setMobileSidebarOpen(true)}
          >
            <History className="mr-2 size-4" aria-hidden="true" />
            Conversations ({conversations.length})
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[290px_1fr]">
        <div className="hidden lg:block">
          <ConversationSidebar
            conversations={conversations}
            selectedConversationId={selectedConversationId}
            searchQuery={conversationSearch}
            onSearchChange={setConversationSearch}
            onNewChat={handleNewChat}
            onSelectConversation={handleSelectConversation}
            onRequestDelete={setConversationToDelete}
            isLoading={conversationsQuery.isLoading}
            errorMessage={conversationsQuery.error?.message ?? null}
            onRetry={() => void conversationsQuery.refetch()}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {activeConversation ? (
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="truncate text-sm font-semibold text-foreground">
                {activeConversation.title}
              </h2>
              <span className="shrink-0 text-xs text-muted-foreground">
                {activeConversation.messageCount} message
                {activeConversation.messageCount === 1 ? '' : 's'}
              </span>
            </div>
          ) : null}

          <DocumentContextSelector
            documents={documents}
            scopeMode={scopeMode}
            onScopeModeChange={(mode) => {
              setScopeMode(mode);
              setComposerError(null);
            }}
            selectedDocumentIds={validSelectedDocumentIds}
            onToggleDocument={handleToggleDocument}
            onRemoveDocument={handleToggleDocument}
            isLoading={documentsQuery.isLoading}
            errorMessage={documentsQuery.error?.message ?? null}
            onRetry={() => void documentsQuery.refetch()}
          />

          <div className="flex-1">
            <MessageList
              messages={activeMessages}
              isLoading={Boolean(selectedConversationId) && detailQuery.isLoading}
              isGenerating={isSending}
              errorMessage={
                selectedConversationId && detailQuery.error ? detailQuery.error.message : null
              }
              sendErrorMessage={
                selectedConversationId && lastFailedQuestion && composerError ? composerError : null
              }
              hasReadyDocuments={hasReadyDocuments}
              onRetry={() => void detailQuery.refetch()}
              onRetryLastQuestion={
                lastFailedQuestion ? () => void submitQuestion(lastFailedQuestion) : undefined
              }
              onSelectSuggestedQuestion={(suggested) => {
                setQuestionDraft(suggested);
                void submitQuestion(suggested);
              }}
            />
          </div>

          <ChatComposer
            value={questionDraft}
            onChange={(next) => {
              setQuestionDraft(next);
              if (composerError) setComposerError(null);
            }}
            onSubmit={() => void submitQuestion(questionDraft)}
            disabled={!hasReadyDocuments}
            isSending={isSending}
            validationError={!lastFailedQuestion || !selectedConversationId ? composerError : null}
            placeholder={
              hasReadyDocuments
                ? 'Ask a grounded question about your indexed documents... (Enter to send, Shift+Enter for new line)'
                : 'Upload and index at least one document to ask grounded questions...'
            }
          />
        </div>
      </div>

      <Dialog open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <DialogContent className="p-4 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Conversations</DialogTitle>
            <DialogDescription>
              Switch threads, start a new chat, or delete old conversations.
            </DialogDescription>
          </DialogHeader>
          <ConversationSidebar
            conversations={conversations}
            selectedConversationId={selectedConversationId}
            searchQuery={conversationSearch}
            onSearchChange={setConversationSearch}
            onNewChat={handleNewChat}
            onSelectConversation={handleSelectConversation}
            onRequestDelete={(conv) => {
              setMobileSidebarOpen(false);
              setConversationToDelete(conv);
            }}
            isLoading={conversationsQuery.isLoading}
            errorMessage={conversationsQuery.error?.message ?? null}
            onRetry={() => void conversationsQuery.refetch()}
            className="border-0 p-0 shadow-none"
          />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(conversationToDelete)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !deleteConversationMutation.isPending) {
            setConversationToDelete(null);
          }
        }}
        title="Delete Conversation"
        description={
          conversationToDelete
            ? `Are you sure you want to permanently delete "${conversationToDelete.title}" and all of its saved messages and citations?`
            : ''
        }
        confirmLabel="Delete Conversation"
        variant="destructive"
        isLoading={deleteConversationMutation.isPending}
        onConfirm={() => void handleDeleteConfirm()}
      />
    </div>
  );
}
