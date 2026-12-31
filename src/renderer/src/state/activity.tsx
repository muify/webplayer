import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { BootstrapData } from '../../../shared/api';
import type { EnrichmentProgress } from '../../../shared/enrichment';
import type { DownloadTask, SmartDownloadState } from '../../../shared/downloads';
import type { TorrentTask } from '../../../shared/torrent';
import type { ScanProgress } from '../../../shared/types';
import { useToast } from './toast';
import { useI18n } from '../i18n';
import type { AppLanguage, TFunction } from '../i18n';
import { formatNumber } from '../i18n/format';

interface ActivityContextValue {
  scan: ScanProgress | null;
  isScanning: boolean;
  enrichmentProgress: EnrichmentProgress;
  downloads: DownloadTask[];
  smartDownloads: Record<string, SmartDownloadState>;
  torrents: TorrentTask[];
  downloadTaskFor: (trackId: string) => DownloadTask | null;
  smartStateFor: (trackId: string) => SmartDownloadState | null;
}

function scanSummary(t: TFunction, language: AppLanguage, progress: ScanProgress): string {
  const parts: string[] = [];
  if (progress.added > 0) parts.push(t('activity.added', { count: formatNumber(language, progress.added) }));
  if (progress.updated > 0) parts.push(t('activity.updated', { count: formatNumber(language, progress.updated) }));
  if (progress.removed > 0) parts.push(t('activity.removed', { count: formatNumber(language, progress.removed) }));
  if (parts.length === 0) return t('activity.upToDate');
  return t('activity.libraryUpdated', { parts: parts.join(language === 'fa' ? '، ' : ', ') });
}

const ActivityContext = createContext<ActivityContextValue | null>(null);

export function useActivity(): ActivityContextValue {
  const value = useContext(ActivityContext);
  if (!value) throw new Error('useActivity must be used inside ActivityProvider');
  return value;
}

/**
 * High-frequency background state lives in its own provider so download,
 * torrent, enrichment and scan progress events don't re-render the library UI.
 */
export function ActivityProvider({ initial, children }: { initial: BootstrapData; children: ReactNode }) {
  const { toast } = useToast();
  const { t, language } = useI18n();
  const [scan, setScan] = useState<ScanProgress | null>(initial.scan);
  const [enrichmentProgress, setEnrichmentProgress] = useState<EnrichmentProgress>(initial.enrichmentProgress);
  const [downloads, setDownloads] = useState<DownloadTask[]>(initial.downloads);
  const [smartDownloads, setSmartDownloads] = useState<Record<string, SmartDownloadState>>(initial.smartDownloads);
  const [torrents, setTorrents] = useState<TorrentTask[]>(initial.torrents);
  const scanRef = useRef<ScanProgress | null>(initial.scan);

  useEffect(() => {
    const offScan = window.muify.onScanProgress((progress) => {
      const previous = scanRef.current;
      scanRef.current = progress;
      setScan(progress);
      if (progress.phase === 'done' && previous?.phase !== 'done') {
        const changed = progress.added + progress.updated + progress.removed > 0;
        if (progress.warnings.length > 0) {
          toast(progress.warnings[0], 'error');
        } else if (changed) {
          toast(scanSummary(t, language, progress), 'success');
        }
      } else if (progress.phase === 'error' && previous?.phase !== 'error') {
        toast(progress.warnings[progress.warnings.length - 1] ?? t('activity.scanFailed'), 'error');
      }
    });
    const offEnrichmentProgress = window.muify.onEnrichmentProgress((progress) => setEnrichmentProgress(progress));
    const offDownloads = window.muify.onDownloadsState((tasks) => setDownloads(tasks));
    const offSmartDownloads = window.muify.onSmartDownloadsState((states) => setSmartDownloads(states));
    const offTorrents = window.muify.onTorrentState((tasks) => setTorrents(tasks));
    return () => {
      offScan();
      offEnrichmentProgress();
      offDownloads();
      offSmartDownloads();
      offTorrents();
    };
  }, [toast, t, language]);

  const downloadTaskFor = useCallback(
    (trackId: string) => downloads.find((task) => task.trackId === trackId) ?? null,
    [downloads]
  );
  const smartStateFor = useCallback((trackId: string) => smartDownloads[trackId] ?? null, [smartDownloads]);

  const value = useMemo<ActivityContextValue>(
    () => ({
      scan,
      isScanning: scan !== null && scan.phase !== 'done' && scan.phase !== 'error',
      enrichmentProgress,
      downloads,
      smartDownloads,
      torrents,
      downloadTaskFor,
      smartStateFor
    }),
    [scan, enrichmentProgress, downloads, smartDownloads, torrents, downloadTaskFor, smartStateFor]
  );

  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}
