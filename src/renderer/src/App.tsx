import { useCallback, useEffect, useRef, useState } from 'react';
import type { BootstrapData } from '../../shared/api';
import { AppShell } from './AppShell';
import { I18nProvider, useI18n } from './i18n';
import { ActivityProvider } from './state/activity';
import { LibraryProvider } from './state/library';
import { NavigationProvider } from './state/navigation';
import { PlayerProvider } from './state/player';
import { ToastProvider } from './state/toast';
import { UIProvider } from './state/ui';
import { UpdatesProvider } from './state/updates';
import { cleanErrorMessage } from './utils';

function Splash({ error, onRetry }: { error?: string | null; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="splash" role={error ? 'alert' : 'status'} aria-live="polite">
      <div className="splash__card">
        <img className="splash__logo" src="./icons/muify-icon.svg" alt="" width={84} height={84} draggable={false} />
        <p className="splash__brand">Muify</p>
        {error ? (
          <>
            <p className="splash__error">{t('app.splash.openError')}</p>
            <p className="splash__detail">{error}</p>
            <button type="button" className="btn btn--primary" onClick={onRetry}>
              {t('app.splash.tryAgain')}
            </button>
          </>
        ) : (
          <p className="splash__loading">
            <span className="spinner" aria-hidden="true" />
            {t('app.splash.loading')}
          </p>
        )}
      </div>
    </div>
  );
}

function AppRoot() {
  const { t } = useI18n();
  const [boot, setBoot] = useState<BootstrapData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tRef = useRef(t);
  tRef.current = t;
  const load = useCallback(() => {
    setError(null);
    if (!window.muify) {
      setError(tRef.current('app.splash.bridgeUnavailable'));
      return;
    }
    window.muify
      .bootstrap()
      .then((data) => setBoot(data))
      .catch((reason: unknown) => setError(cleanErrorMessage(reason, tRef.current('app.splash.detailFallback'))));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <Splash error={error} onRetry={load} />;
  if (!boot) return <Splash />;

  return (
    <I18nProvider initialLanguage={boot.settings.language}>
      <ToastProvider>
        <ActivityProvider initial={boot}>
          <LibraryProvider initial={boot}>
            <PlayerProvider initial={boot.playbackState}>
              <UpdatesProvider initial={boot.updateState}>
                <NavigationProvider>
                  <UIProvider>
                    <AppShell />
                  </UIProvider>
                </NavigationProvider>
              </UpdatesProvider>
            </PlayerProvider>
          </LibraryProvider>
        </ActivityProvider>
      </ToastProvider>
    </I18nProvider>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AppRoot />
    </I18nProvider>
  );
}
