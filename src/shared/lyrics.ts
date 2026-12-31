import type { LyricLine } from './catalog';

/** Parse LRC lyrics into sorted timestamped lines. Metadata tags and malformed lines are ignored. */

const STAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

function fractionMs(raw: string | undefined): number {
  if (!raw) return 0;
  if (raw.length === 1) return Number(raw) * 100;
  if (raw.length === 2) return Number(raw) * 10;
  return Number(raw.slice(0, 3));
}

export function parseLrc(lrc: string): LyricLine[] {
  if (typeof lrc !== 'string' || lrc.length === 0) return [];
  const lines: LyricLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    STAMP_RE.lastIndex = 0;
    const stamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = STAMP_RE.exec(rawLine)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) continue;
      stamps.push(minutes * 60000 + seconds * 1000 + fractionMs(match[3]));
    }
    if (stamps.length === 0) continue;
    const text = rawLine.replace(STAMP_RE, '').replace(/\s+/g, ' ').trim();
    const display = text.length > 0 ? text.slice(0, 1000) : '♪';
    for (const timeMs of stamps) lines.push({ timeMs, text: display });
  }
  return lines
    .map((line, index) => ({ line, index }))
    .sort((a, b) => a.line.timeMs - b.line.timeMs || a.index - b.index)
    .map((entry) => entry.line);
}
