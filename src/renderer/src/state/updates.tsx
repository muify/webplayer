import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { DownloadInfo, UpdateUiState } from '../../../shared/update-core';
import { cleanErrorMessage } from '../utils';
import { useI18n } from '../i18n';
import { localizeUpdateError } from '../i18n/backend';

interface UpdatesContextValue {
  updateState: UpdateUiState;
  installError: string | null;
  checkNow: () => Promise<void>;
  downloadNow: () => Promise<void>;
  installNow: () => Promise<void>;
  clearInstallError: () => void;
}

const UpdatesContext = createContext<UpdatesContextValue | null>(null);

export function useUpdates(): UpdatesContextValue {
  const value = useContext(UpdatesContext);
  if (!value) throw new Error('useUpdates must be used inside UpdatesProvider');
  return value;
}

export function UpdatesProvider({ initial, children }: { initial: UpdateUiState; children: ReactNode }) {
  const { t } = useI18n();
  const [updateState, setUpdateState] = useState<UpdateUiState>(initial);
  const [installError, setInstallError] = useState<string | null>(null);

  useEffect(() => {
    const offState = window.muify.onUpdateState((next) => {
      setUpdateState(next);
    });
    const offProgress = window.muify.onUpdateProgress((download: DownloadInfo) => {
      setUpdateState((current) => ({ ...current, download }));
    });
    return () => {
      offState();
      offProgress();
    };
  }, []);

  const checkNow = useCallback(async () => {
    setInstallError(null);
    setUpdateState((current) => ({ ...current, checking: true, error: null }));
    try {
      const next = await window.muify.checkForUpdates(true);
      setUpdateState(next);
    } catch (error) {
      setUpdateState((current) => ({
        ...current,
        checking: false,
        error: localizeUpdateError(t, cleanErrorMessage(error, t('updates.checkErrorFallback')))
      }));
    }
  }, [t]);

  const downloadNow = useCallback(async () => {
    setInstallError(null);
    try {
      const next = await window.muify.downloadUpdate();
      setUpdateState(next);
    } catch (error) {
      const message = localizeUpdateError(t, cleanErrorMessage(error, t('updates.downloadErrorFallback')));
      setUpdateState((current) => ({
        ...current,
        download: current.download
          ? { ...current.download, status: 'error', error: message }
          : {
              status: 'error',
              fileName: current.result?.asset?.name ?? 'update',
              kind: current.result?.kind ?? 'appimage',
              received: 0,
              total: current.result?.asset?.size ?? 0,
              percent: 0,
              verified: false,
              filePath: null,
              error: message
            }
      }));
    }
  }, [t]);

  const installNow = useCallback(async () => {
    setInstallError(null);
    try {
      const next = await window.muify.installUpdate();
      setUpdateState(next);
    } catch (error) {
      setInstallError(localizeUpdateError(t, cleanErrorMessage(error, t('updates.installErrorFallback'))));
    }
  }, [t]);

  const clearInstallError = useCallback(() => setInstallError(null), []);

  const value = useMemo<UpdatesContextValue>(
    () => ({ updateState, installError, checkNow, downloadNow, installNow, clearInstallError }),
    [updateState, installError, checkNow, downloadNow, installNow, clearInstallError]
  );

  return <UpdatesContext.Provider value={value}>{children}</UpdatesContext.Provider>;
}
