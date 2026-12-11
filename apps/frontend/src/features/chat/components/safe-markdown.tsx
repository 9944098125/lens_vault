'use client';

import type { ReactNode } from 'react';

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    keyCounter += 1;
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`inline-code-${keyCounter}`}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`bold-${keyCounter}`} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`italic-${keyCounter}`} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

interface SafeMarkdownProps {
  content: string;
}

/**
 * Renders safe structured Markdown blocks strictly as React elements without
 * dangerouslySetInnerHTML or arbitrary HTML interpretation.
 */
export function SafeMarkdown({ content }: SafeMarkdownProps) {
  const normalized = content.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return null;
  }

  const lines = normalized.split('\n');
  const elements: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code blocks
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i]?.trim().startsWith('```') ?? false)) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) {
        i += 1;
      }
      blockKey += 1;
      elements.push(
        <pre
          key={`code-${blockKey}`}
          className="overflow-x-auto rounded-md border bg-muted/60 p-3 font-mono text-xs leading-relaxed text-foreground"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch?.[1] && headingMatch[2]) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      blockKey += 1;
      const className =
        level === 1
          ? 'text-base font-semibold text-foreground'
          : level === 2
            ? 'text-sm font-semibold text-foreground'
            : 'text-sm font-medium text-foreground';
      elements.push(
        <p key={`h-${blockKey}`} className={className}>
          {renderInlineMarkdown(headingText)}
        </p>,
      );
      i += 1;
      continue;
    }

    // Unordered lists
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blockKey += 1;
      elements.push(
        <ul key={`ul-${blockKey}`} className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
          {items.map((item, idx) => (
            <li key={`uli-${blockKey}-${idx}`} className="break-words">
              {renderInlineMarkdown(item)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blockKey += 1;
      elements.push(
        <ol key={`ol-${blockKey}`} className="list-decimal space-y-1 pl-5 text-sm leading-relaxed">
          {items.map((item, idx) => (
            <li key={`oli-${blockKey}-${idx}`} className="break-words">
              {renderInlineMarkdown(item)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph lines (preserve single line breaks cleanly)
    const paragraphLines: string[] = [];
    while (
      i < lines.length &&
      (lines[i]?.trim().length ?? 0) > 0 &&
      !lines[i]?.trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i]?.trim() ?? '') &&
      !/^[-*]\s+/.test(lines[i]?.trim() ?? '') &&
      !/^\d+\.\s+/.test(lines[i]?.trim() ?? '')
    ) {
      paragraphLines.push(lines[i] ?? '');
      i += 1;
    }
    blockKey += 1;
    elements.push(
      <p key={`p-${blockKey}`} className="whitespace-pre-wrap break-words text-sm leading-relaxed">
        {renderInlineMarkdown(paragraphLines.join('\n'))}
      </p>,
    );
  }

  return <div className="space-y-2.5 text-foreground">{elements}</div>;
}
