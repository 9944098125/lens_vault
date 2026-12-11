function stripUnsafeControlCharacters(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    // Preserve LF (\n = 10) and TAB (\t = 9); omit other ASCII C0/DEL control codes and zero-width markers.
    if (
      code === 10 ||
      code === 9 ||
      (code >= 32 &&
        code !== 127 &&
        code !== 0x200b &&
        code !== 0x200c &&
        code !== 0x200d &&
        code !== 0xfeff)
    ) {
      out += input[i];
    }
  }
  return out;
}

/**
 * Normalizes extracted text cleanly while preserving paragraph breaks, punctuation,
 * numbers, hyphens, and semantic ordering.
 */
export function normalizeExtractedText(rawText: string): string {
  if (!rawText) {
    return '';
  }

  const normalizedLineEndings = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const normalizedSpaces = normalizedLineEndings
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/\t+/g, ' ');
  const sanitized = stripUnsafeControlCharacters(normalizedSpaces);

  const lines = sanitized.split('\n').map((line) => line.replace(/ {2,}/g, ' ').trim());

  const collapsedBlankLines = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return collapsedBlankLines;
}

/**
 * Normalizes text inside an individual table cell without merging across cells or rows.
 */
export function normalizeTableCellText(rawCell: string): string {
  return normalizeExtractedText(rawCell).replace(/\n+/g, ' ').trim();
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}
