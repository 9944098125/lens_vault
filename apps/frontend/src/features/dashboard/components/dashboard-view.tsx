'use client';

import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  FileText,
  FolderOpen,
  MessageSquare,
  MessageSquarePlus,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { StatCard } from '@/components/dashboard';
import { EmptyState, ErrorState, LoadingState, SectionHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DocumentStatusBadge } from '@/features/documents';
import { useAuth } from '@/hooks/use-auth';
import { formatDisplayDate, formatFileSize } from '@/lib/utils';
import { useDashboardSummary } from '../hooks/use-dashboard';

export function DashboardView() {
  const { user } = useAuth();
  const dashboardQuery = useDashboardSummary();

  const summary = dashboardQuery.data ?? null;
  const stats = summary?.stats ?? null;
  const recentDocuments = summary?.recentDocuments ?? [];
  const recentConversations = summary?.recentConversations ?? [];

  const isLoading = dashboardQuery.isLoading;
  const errorMessage = dashboardQuery.error?.message ?? null;

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <section
        aria-labelledby="welcome-heading"
        className="flex flex-col gap-4 rounded-xl border bg-card p-6 shadow-xs lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="space-y-1.5">
          <p className="text-xs font-medium tracking-wide text-primary uppercase">
            Your documents. Your answers. Always grounded.
          </p>
          <h1 id="welcome-heading" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Welcome back{user?.name ? `, ${user.name}` : ''}
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Manage your private documents, monitor processing status, and explore verifiable
            AI-grounded answers from one secure workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button asChild>
            <Link href="/documents">
              <Upload className="mr-2 size-4" aria-hidden="true" />
              Upload Document
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/chat">
              <MessageSquarePlus className="mr-2 size-4" aria-hidden="true" />
              Start AI Chat
            </Link>
          </Button>
        </div>
      </section>

      {/* Statistics Overview */}
      <section aria-labelledby="stats-heading" className="space-y-4">
        <SectionHeader
          headingId="stats-heading"
          title="Workspace Overview"
          description={
            summary
              ? 'Live summary across your private vault.'
              : 'Live counts will populate automatically once document and conversation services are enabled.'
          }
        />

        {errorMessage ? (
          <ErrorState
            title="Unable to load workspace statistics"
            message={errorMessage}
            onRetry={() => void dashboardQuery.refetch()}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              title="Total Documents"
              value={stats ? stats.totalDocuments : null}
              description={stats ? 'Uploaded across your vault' : 'Awaiting document service'}
              icon={FileText}
              isLoading={isLoading}
            />
            <StatCard
              title="Ready Documents"
              value={stats ? stats.readyDocuments : null}
              description={stats ? 'Indexed for grounded retrieval' : 'Awaiting document service'}
              icon={CheckCircle2}
              tone="success"
              isLoading={isLoading}
            />
            <StatCard
              title="Processing Documents"
              value={stats ? stats.processingDocuments : null}
              description={
                stats ? 'Currently extracting or embedding' : 'Awaiting document service'
              }
              icon={Clock3}
              tone="warning"
              isLoading={isLoading}
            />
            <StatCard
              title="Total Conversations"
              value={stats ? stats.totalConversations : null}
              description={stats ? 'Grounded Q&A sessions' : 'Awaiting conversation service'}
              icon={MessageSquare}
              tone="muted"
              isLoading={isLoading}
            />
          </div>
        )}
      </section>

      {/* Recent Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="recent-docs-heading" className="space-y-3">
          <SectionHeader
            headingId="recent-docs-heading"
            title="Recent Documents"
            description="Latest uploads and their indexing status."
            action={
              <Button asChild variant="ghost" size="sm">
                <Link href="/documents">
                  Browse all
                  <ArrowRight className="ml-1.5 size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            }
          />

          {isLoading ? (
            <LoadingState label="Loading recent documents..." />
          ) : errorMessage ? (
            <ErrorState
              title="Unable to load recent documents"
              message={errorMessage}
              onRetry={() => void dashboardQuery.refetch()}
            />
          ) : recentDocuments.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No documents yet"
              description="Upload your first document to start exploring your knowledge."
              action={
                <Button asChild variant="outline" size="sm">
                  <Link href="/documents">Go to Documents</Link>
                </Button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {recentDocuments.map((doc) => (
                <Link
                  key={doc.id}
                  href={`/documents?documentId=${encodeURIComponent(doc.id)}`}
                  className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <Card className="shadow-xs transition-colors hover:border-primary/40">
                    <CardContent className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-medium">{doc.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {doc.fileExtension.replace('.', '').toUpperCase()} &middot;{' '}
                          {formatFileSize(doc.fileSize)} &middot; {formatDisplayDate(doc.updatedAt)}
                        </p>
                      </div>
                      <DocumentStatusBadge status={doc.status} />
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="recent-chats-heading" className="space-y-3">
          <SectionHeader
            headingId="recent-chats-heading"
            title="Recent Conversations"
            description="Resume recent grounded research threads."
            action={
              <Button asChild variant="ghost" size="sm">
                <Link href="/chat">
                  Open chat
                  <ArrowRight className="ml-1.5 size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            }
          />

          {isLoading ? (
            <LoadingState label="Loading recent conversations..." />
          ) : errorMessage ? (
            <ErrorState
              title="Unable to load recent conversations"
              message={errorMessage}
              onRetry={() => void dashboardQuery.refetch()}
            />
          ) : recentConversations.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No conversations yet"
              description="Start a conversation once your documents are uploaded and ready."
              action={
                <Button asChild variant="outline" size="sm">
                  <Link href="/chat">Open AI Chat</Link>
                </Button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {recentConversations.map((conversation) => (
                <Link
                  key={conversation.id}
                  href="/chat"
                  className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <Card className="shadow-xs transition-colors hover:border-primary/40">
                    <CardContent className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-medium">{conversation.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {conversation.documentIds.length} linked document(s) &middot;{' '}
                          {formatDisplayDate(conversation.lastMessageAt)}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Quick Actions */}
      <section aria-labelledby="quick-actions-heading" className="space-y-3">
        <SectionHeader
          headingId="quick-actions-heading"
          title="Quick Actions"
          description="Jump directly to core LensVault workflows."
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium">
                <Upload className="size-4 text-primary" aria-hidden="true" />
                Upload Document
              </CardTitle>
              <CardDescription className="text-xs">
                Prepare PDF, DOCX, TXT, or Markdown uploads in your vault.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm" className="w-full justify-between">
                <Link href="/documents">
                  <span>Open Upload Area</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card className="shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium">
                <FolderOpen className="size-4 text-primary" aria-hidden="true" />
                Browse Documents
              </CardTitle>
              <CardDescription className="text-xs">
                Search, filter by status or file type, and inspect metadata.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm" className="w-full justify-between">
                <Link href="/documents">
                  <span>My Documents</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card className="shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium">
                <MessageSquarePlus className="size-4 text-primary" aria-hidden="true" />
                Start a Conversation
              </CardTitle>
              <CardDescription className="text-xs">
                Preview the grounded Q&amp;A workspace and citation layout.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" size="sm" className="w-full justify-between">
                <Link href="/chat">
                  <span>AI Chat</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
