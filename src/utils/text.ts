/**
 * Unicode grapheme-safe string utilities.
 * Uses Intl.Segmenter when available to avoid splitting surrogate pairs or combining marks.
 */

const segmenter: Intl.Segmenter | null =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

export function splitGraphemes(input: string): string[] {
  const trimmed = input.trim();
  if (!trimmed) return [];
  if (segmenter) {
    return Array.from(segmenter.segment(trimmed), (seg) => seg.segment);
  }
  return Array.from(trimmed);
}

export function truncateGraphemes(input: string, maxGraphemes: number, fallback = ''): string {
  const graphemes = splitGraphemes(input);
  if (graphemes.length === 0) return fallback;
  if (graphemes.length <= maxGraphemes) return graphemes.join('');
  return graphemes.slice(0, maxGraphemes).join('');
}

export function sanitizeSingleGrapheme(input: string, fallback: string): string {
  const graphemes = splitGraphemes(input);
  return graphemes[0] ?? fallback;
}

export function slugifyFilenamePart(input: string, maxLen = 24): string {
  const normalized = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const sliced = normalized.slice(0, maxLen).replace(/-+$/g, '');
  return sliced || 'item';
}
