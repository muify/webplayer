/**
 * Pure HTTP byte-range helpers shared by the stream cache and audio proxy.
 * Endpoints are inclusive, matching HTTP `Content-Range` semantics.
 */

export interface ByteRange {
  start: number;
  end: number;
}

const BYTE_RANGE_PATTERN = /^bytes=(\d*)-(\d*)$/i;

/**
 * Parse a single `Range: bytes=...` header against a known total size.
 * Returns `null` when the header is absent or unusable (callers should ignore
 * it and serve the full resource), `'unsatisfiable'` when it is valid syntax
 * but cannot be satisfied, or the inclusive `{start, end}` range to serve.
 */
export function parseByteRange(
  header: string | null | undefined,
  totalSize: number
): ByteRange | 'unsatisfiable' | null {
  if (typeof header !== 'string') return null;
  if (!Number.isFinite(totalSize) || totalSize < 0) return null;
  const trimmed = header.trim();
  if (trimmed.length === 0) return null;
  const match = BYTE_RANGE_PATTERN.exec(trimmed);
  if (!match) return null;
  const rawStart = match[1];
  const rawEnd = match[2];
  if (rawStart === '' && rawEnd === '') return null;
  const total = Math.trunc(totalSize);
  if (total <= 0) return 'unsatisfiable';

  if (rawStart === '') {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable';
    const start = suffix >= total ? 0 : total - suffix;
    return { start, end: total - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= total) return 'unsatisfiable';
  let end: number;
  if (rawEnd === '') {
    end = total - 1;
  } else {
    const parsedEnd = Number(rawEnd);
    end = Number.isFinite(parsedEnd) ? Math.min(total - 1, parsedEnd) : total - 1;
  }
  if (start > end) return 'unsatisfiable';
  return { start, end };
}

/** Sort, filter and coalesce overlapping or adjacent inclusive intervals. */
export function mergeRanges(intervals: ReadonlyArray<ByteRange>): ByteRange[] {
  const valid: ByteRange[] = [];
  for (const interval of intervals) {
    if (!interval || !Number.isFinite(interval.start) || !Number.isFinite(interval.end)) continue;
    const start = Math.trunc(interval.start);
    const end = Math.trunc(interval.end);
    if (start < 0 || end < start) continue;
    valid.push({ start, end });
  }
  valid.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: ByteRange[] = [];
  for (const interval of valid) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end + 1) {
      if (interval.end > last.end) last.end = interval.end;
    } else {
      merged.push({ start: interval.start, end: interval.end });
    }
  }
  return merged;
}

/** Return the inclusive subranges of `[start, end]` not covered by `cached`. */
export function subtractRanges(start: number, end: number, cached: ReadonlyArray<ByteRange>): ByteRange[] {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
  const from = Math.trunc(start);
  const to = Math.trunc(end);
  if (from < 0 || to < from) return [];
  const merged = mergeRanges(cached);
  const missing: ByteRange[] = [];
  let cursor = from;
  for (const interval of merged) {
    if (interval.end < cursor) continue;
    if (interval.start > to) break;
    if (interval.start > cursor) missing.push({ start: cursor, end: Math.min(interval.start - 1, to) });
    cursor = Math.max(cursor, interval.end + 1);
    if (cursor > to) break;
  }
  if (cursor <= to) missing.push({ start: cursor, end: to });
  return missing;
}

/** Format `Content-Range` for an inclusive byte span. */
export function contentRangeHeader(start: number, end: number, total: number): string {
  return `bytes ${start}-${end}/${total}`;
}
