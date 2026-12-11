'use client';

import type { CitationReference } from '@lensvault/shared';
import { ChevronDown, ChevronUp, ExternalLink, FileText } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface CitationListProps {
  citations: readonly CitationReference[];
}

function formatPageLabel(citation: CitationReference): string | null {
  if (citation.pageRange && citation.pageRange.end > citation.pageRange.start) {
    return `Pages ${citation.pageRange.start}–${citation.pageRange.end}`;
  }
  if (citation.pageNumber != null) {
    return `Page ${citation.pageNumber}`;
  }
  return null;
}

export function CitationList({ citations }: CitationListProps) {
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  if (citations.length === 0) {
    return null;
  }

  const toggleExpanded = (key: string) => {
    setExpandedKeys((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  return (
    <div className="mt-3 space-y-2.5 border-t pt-3" aria-label="Source citations">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Verified Sources ({citations.length})
        </p>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {citations.map((citation, index) => {
          const itemKey = `${citation.chunkId}-${index}`;
          const isExpanded = Boolean(expandedKeys[itemKey]);
          const pageLabel = formatPageLabel(citation);
          const headingLabel =
            citation.heading ??
            (citation.headingPath && citation.headingPath.length > 0
              ? citation.headingPath.join(' › ')
              : null);

          return (
            <div
              key={itemKey}
              className="flex min-w-0 flex-col justify-between rounded-md border bg-muted/40 p-3 text-xs"
            >
              <div>
                <div className="flex flex-wrap items-start justify-between gap-1.5">
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                    <FileText className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="truncate">{citation.documentTitle}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {citation.citationId ? (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {citation.citationId}
                      </Badge>
                    ) : null}
                    {pageLabel ? (
                      <Badge variant="secondary" className="text-[10px]">
                        {pageLabel}
                      </Badge>
                    ) : null}
                  </div>
                </div>

                {citation.filename && citation.filename !== citation.documentTitle ? (
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {citation.filename}
                  </p>
                ) : null}

                {headingLabel ? (
                  <p className="mt-1 truncate text-[11px] font-medium text-muted-foreground">
                    Section: {headingLabel}
                  </p>
                ) : null}

                <p
                  className={
                    isExpanded
                      ? 'mt-1.5 whitespace-pre-wrap break-words text-muted-foreground'
                      : 'mt-1.5 line-clamp-2 break-words text-muted-foreground'
                  }
                >
                  {citation.quotedText}
                </p>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-1.5 text-[11px]"
                  aria-expanded={isExpanded}
                  onClick={() => toggleExpanded(itemKey)}
                >
                  {isExpanded ? (
                    <>
                      <ChevronUp className="mr-1 size-3" aria-hidden="true" />
                      Hide excerpt
                    </>
                  ) : (
                    <>
                      <ChevronDown className="mr-1 size-3" aria-hidden="true" />
                      Inspect excerpt
                    </>
                  )}
                </Button>

                <Link
                  href={`/documents?documentId=${encodeURIComponent(citation.documentId)}`}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                >
                  View source
                  <ExternalLink className="size-3" aria-hidden="true" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
