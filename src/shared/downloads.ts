/** Persistent HTTP download task model and small pure selectors. */

export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'completed' | 'failed' | 'cancelled';

export interface DownloadTask {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  album: string;
  sourceLabel: string;
  url: string;
  status: DownloadStatus;
  bytesDownloaded: number;
  /** Total bytes, or -1 while unknown. */
  totalBytes: number;
  error: string | null;
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  filePath: string | null;
}

export interface DownloadState {
  version: 1;
  tasks: DownloadTask[];
}

export interface SmartDownloadState {
  trackId: string;
  phase: 'queued' | 'searching' | 'downloading' | 'paused' | 'failed';
  message: string;
  sourceLabel: string;
  progress: number | null;
}

export interface SmartDownloadResult {
  status: 'downloaded' | 'queued' | 'failed';
  message: string;
}

const STATUSES: readonly DownloadStatus[] = ['queued', 'downloading', 'paused', 'completed', 'failed', 'cancelled'];
const TRACK_ID_RE = /^t_[a-f0-9]{16}$/;

export function defaultDownloadState(): DownloadState {
  return { version: 1, tasks: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonNegInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

export function sanitizeDownloadTask(raw: unknown): DownloadTask | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !TRACK_ID_RE.test(raw.id)) return null;
  if (typeof raw.trackId !== 'string' || !TRACK_ID_RE.test(raw.trackId)) return null;
  if (typeof raw.status !== 'string' || !(STATUSES as readonly string[]).includes(raw.status)) return null;
  if (typeof raw.url !== 'string' || raw.url.length === 0 || raw.url.length > 4096) return null;
  const text = (key: string, max: number): string => (typeof raw[key] === 'string' ? (raw[key] as string).slice(0, max) : '');
  return {
    id: raw.id,
    trackId: raw.trackId,
    title: text('title', 300),
    artist: text('artist', 200),
    album: text('album', 300),
    sourceLabel: text('sourceLabel', 80) || 'Download',
    url: raw.url,
    status: raw.status as DownloadStatus,
    bytesDownloaded: nonNegInt(raw.bytesDownloaded),
    totalBytes: typeof raw.totalBytes === 'number' && Number.isFinite(raw.totalBytes) ? Math.trunc(raw.totalBytes) : -1,
    error: typeof raw.error === 'string' ? raw.error.slice(0, 500) : null,
    createdAt: nullableNumber(raw.createdAt) ?? 0,
    updatedAt: nullableNumber(raw.updatedAt) ?? 0,
    startedAt: nullableNumber(raw.startedAt),
    finishedAt: nullableNumber(raw.finishedAt),
    filePath: typeof raw.filePath === 'string' ? raw.filePath.slice(0, 4096) : null
  };
}

export function sanitizeDownloadState(raw: unknown): DownloadState | null {
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.tasks)) return null;
  const tasks: DownloadTask[] = [];
  for (const entry of raw.tasks.slice(0, 500)) {
    const clean = sanitizeDownloadTask(entry);
    if (clean) tasks.push(clean);
  }
  return { version: 1, tasks };
}

export function isTaskActive(task: Pick<DownloadTask, 'status'>): boolean {
  return task.status === 'queued' || task.status === 'downloading';
}

export function taskProgress(task: Pick<DownloadTask, 'bytesDownloaded' | 'totalBytes'>): number | null {
  if (!Number.isFinite(task.totalBytes) || task.totalBytes <= 0) return null;
  return Math.max(0, Math.min(1, task.bytesDownloaded / task.totalBytes));
}

export function sourceLabelFor(source: string | undefined): string {
  switch (source) {
    case 'archive':
      return 'Internet Archive';
    case 'direct':
      return 'Direct link';
    case 'cloud':
      return 'Cloud archive';
    case 'torrent':
      return 'Torrent';
    case 'catalog':
      return 'Catalog';
    default:
      return 'Download';
  }
}

export interface StorageSummary {
  totalTracks: number;
  downloadedTracks: number;
  localAudioFiles: number;
  audioBytes: number;
  coverBytes: number;
  databaseBytes: number;
  totalBytes: number;
  freeBytes: number;
  totalDiskBytes: number;
}
