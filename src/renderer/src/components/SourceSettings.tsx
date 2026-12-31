import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { formatBytes } from '../../../shared/library';
import { useI18n } from '../i18n';
import { formatLocalRelative, formatNumber, songCountLabel } from '../i18n/format';
import { localizeAccountError, localizeAccountPlan } from '../i18n/helpers';
import {
  localizeBackendMessage,
  localizeCloudPhase,
  localizeCloudProgressMessage,
  localizeTelegramPhase,
  localizeTelegramProgressMessage
} from '../i18n/backend';
import { normalizeTelegramProxyUrl } from '../../../shared/telegram';
import type { CloudStats } from '../../../shared/cloud';
import { accountPlanLabel, validAccountUsername } from '../../../shared/account';
import type { AccountCaptcha } from '../../../shared/account';
import { useLibrary } from '../state/library';
import { useToast } from '../state/toast';
import { cx } from '../utils';
import { AlertIcon, CheckCircleIcon, DownloadIcon, InboxIcon, MusicNoteIcon, RefreshIcon } from './Icons';

function hostLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function SourceStatus({ state, label }: { state: 'connected' | 'idle' | 'error'; label: string }) {
  return (
    <span className={cx('source-status', `source-status--${state}`)}>
      <span className="source-status__dot" aria-hidden="true" />
      {label}
    </span>
  );
}

function ProgressPanel({
  title,
  detail,
  counts
}: {
  title: string;
  detail: string;
  counts?: Array<{ label: string; value: string | number }>;
}) {
  return (
    <div className="scan-panel" role="status" aria-live="polite">
      <div className="scan-panel__row">
        <strong>{title}</strong>
      </div>
      <div className="progress-bar progress-bar--green" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100}>
        <span className="progress-bar__fill progress-bar__fill--indeterminate" style={{ width: '35%' }} />
      </div>
      <p className="scan-panel__detail">{detail}</p>
      {counts && counts.length > 0 ? (
        <p className="scan-panel__counts">
          {counts.map((entry) => `${entry.label}: ${entry.value}`).join(' • ')}
        </p>
      ) : null}
    </div>
  );
}

function StatGrid({ stats }: { stats: CloudStats }) {
  const { t, language } = useI18n();
  const n = (value: number) => formatNumber(language, value);
  const tiles: Array<{ label: string; value: string }> = [
    {
      label: t('sources.cloud.stats.artists'),
      value: t('sources.cloud.stats.done', {
        done: `${n(stats.artists.metadataDone)}/${n(stats.artists.total)}`
      })
    },
    { label: t('sources.cloud.stats.albums'), value: n(stats.albums.total) },
    { label: t('sources.cloud.stats.tracks'), value: n(stats.tracks.total) },
    { label: t('sources.cloud.stats.withAudio'), value: n(stats.tracks.withAudio) },
    { label: t('sources.cloud.stats.audioQueued'), value: n(stats.tracks.queued) },
    { label: t('sources.cloud.stats.needsSource'), value: n(stats.tracks.needsSource) },
    {
      label: t('sources.cloud.stats.archiveCompletion'),
      value: `${n(Math.round(stats.archive.completionPercent))}%`
    },
    { label: t('sources.cloud.stats.metadata'), value: `${n(Math.round(stats.archive.metadataPercent))}%` },
    { label: t('sources.cloud.stats.cloudStorage'), value: formatBytes(stats.audio.bytes) },
    { label: t('sources.cloud.stats.jobsDone'), value: n(stats.jobs.done) },
    { label: t('sources.cloud.stats.failedJobs'), value: n(stats.jobs.failed) },
    {
      label: t('sources.cloud.stats.verified'),
      value: `${n(stats.artists.verified)} / ${n(stats.artists.autoVerified)}`
    }
  ];
  return (
    <dl className="stat-grid" aria-label={t('sources.cloud.stats.aria')}>
      {tiles.map((tile) => (
        <div key={tile.label} className="stat-tile">
          <dt>{tile.label}</dt>
          <dd>{tile.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CloudArchiveCard() {
  const { t, language } = useI18n();
  const {
    cloud,
    account,
    configureCloud,
    setCloudIncludeUnavailableTracks,
    syncCloud,
    cancelCloudSync,
    disconnectCloud,
    getAccountCaptcha,
    registerAccount,
    loginAccount,
    startAccountDeviceFlow,
    cancelAccountDeviceFlow,
    openAccountDevicePage,
    signOutAccount
  } = useLibrary();
  const { toast } = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState(account.username ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [captcha, setCaptcha] = useState<AccountCaptcha | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deviceStarting, setDeviceStarting] = useState(false);
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [connectingCloud, setConnectingCloud] = useState(false);
  const googleEnabled = account.googleEnabled;

  useEffect(() => {
    if (account.username) setUsername(account.username);
  }, [account.username]);

  useEffect(() => {
    if (account.expired) setMode('login');
  }, [account.expired]);

  const signedIn = account.signedIn;
  const expired = account.expired;
  const connected = cloud.enabled && cloud.hasToken;
  const busy =
    submitting || deviceStarting || captchaLoading || signingOut || disconnecting || connectingCloud || cloud.syncing;
  const planLabel = localizeAccountPlan(t, account.plan);
  const usage = account.usage;
  const isMember = accountPlanLabel(account.plan) !== 'Free';
  const device = account.device;

  const refreshCaptcha = async (): Promise<void> => {
    if (captchaLoading) return;
    setCaptchaLoading(true);
    const result = await getAccountCaptcha();
    setCaptchaLoading(false);
    if (result.ok && result.captcha) {
      setCaptcha(result.captcha);
      setCaptchaAnswer('');
    } else {
      setCaptcha(null);
      setAuthError(localizeAccountError(t, result.error, 'sources.cloud.auth.captchaError'));
    }
  };

  const handleMode = async (next: 'login' | 'register') => {
    if (busy || mode === next) return;
    setMode(next);
    setAuthError(null);
    setCaptcha(null);
    setCaptchaAnswer('');
    setPassword('');
    setConfirmPassword('');
    if (next === 'register') await refreshCaptcha();
  };

  const handleGoogle = async () => {
    if (busy || !googleEnabled) return;
    setAuthError(null);
    setDeviceStarting(true);
    const result = await startAccountDeviceFlow();
    setDeviceStarting(false);
    if (!result.ok) {
      setAuthError(localizeAccountError(t, result.error, 'sources.cloud.auth.startSignInError'));
    }
  };

  const handleAuthSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setAuthError(null);
    const cleanUsername = username.trim();
    if (cleanUsername.length === 0) {
      setAuthError(t('sources.cloud.auth.enterUsername'));
      return;
    }
    if (mode === 'register' && !validAccountUsername(cleanUsername)) {
      setAuthError(t('sources.cloud.auth.usernameInvalid'));
      return;
    }
    if (password.length === 0) {
      setAuthError(t('sources.cloud.auth.enterPassword'));
      return;
    }
    if (mode === 'register' && confirmPassword.length === 0) {
      setAuthError(t('sources.cloud.auth.enterConfirmPassword'));
      return;
    }
    if (mode === 'register' && confirmPassword !== password) {
      setAuthError(t('sources.cloud.auth.passwordMismatch'));
      return;
    }
    if (mode === 'register' && !captcha) {
      setAuthError(t('sources.cloud.auth.loadingQuestion'));
      return;
    }
    if (captcha && captchaAnswer.trim().length === 0) {
      setAuthError(t('sources.cloud.auth.enterCaptcha'));
      return;
    }
    setSubmitting(true);
    const captchaFields = captcha ? { captchaId: captcha.id, captchaAnswer: captchaAnswer.trim() } : {};
    const result = mode === 'register'
      ? await registerAccount({ username: cleanUsername, password, ...captchaFields })
      : await loginAccount({ identifier: cleanUsername, password, ...captchaFields });
    setSubmitting(false);
    if (result.ok) {
      setPassword('');
      setConfirmPassword('');
      setCaptcha(null);
      setCaptchaAnswer('');
      setAuthError(null);
      toast(mode === 'register' ? t('sources.cloud.auth.createdToast') : t('sources.cloud.auth.signedInToast'), 'success');
      if (mode === 'register') setMode('login');
      return;
    }
    setAuthError(localizeAccountError(t, result.error, mode === 'register' ? 'sources.cloud.auth.createError' : 'sources.cloud.auth.signInError'));
    if (result.captcha) {
      setCaptcha(result.captcha);
      setCaptchaAnswer('');
    } else if (result.error?.code === 'captcha_required' || result.error?.code === 'captcha_invalid') {
      await refreshCaptcha();
    }
  };

  const handleSync = () => {
    if (cloud.syncing) return;
    void syncCloud();
  };

  const handleDisconnect = async () => {
    if (disconnecting) return;
    setDisconnecting(true);
    await disconnectCloud();
    setDisconnecting(false);
  };

  const handleConnectCloud = async () => {
    if (connectingCloud) return;
    setConnectingCloud(true);
    const result = await configureCloud({ baseUrl: account.baseUrl || cloud.baseUrl });
    setConnectingCloud(false);
    if (!result.ok) {
      toast(result.error ?? t('sources.cloud.auth.connectError'), 'error');
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await signOutAccount();
    setSigningOut(false);
    setPassword('');
    setConfirmPassword('');
    setCaptcha(null);
    setCaptchaAnswer('');
    setAuthError(null);
  };

  const renderProfile = () => {
    const handle = account.username ? `@${account.username}` : account.email;
    const display = account.displayName || handle || t('sources.cloud.accountFallback');
    const secondary = handle && handle !== display
      ? handle
      : t('sources.cloud.signedInTo', { host: hostLabel(account.baseUrl || cloud.baseUrl) });
    return (
      <div className="account-profile">
        <div className="account-profile__identity">
          <strong>{display}</strong>
          <span className="selectable">{secondary}</span>
        </div>
        <span
          className={cx('account-plan-badge', accountPlanLabel(account.plan) === 'Free' ? 'account-plan-badge--free' : 'account-plan-badge--member')}
        >
          {planLabel}
        </span>
      </div>
    );
  };

  const renderUsage = () => {
    if (!usage) {
      return (
        <p className="settings-footnote">{t('sources.cloud.usagePending')}</p>
      );
    }
    return (
      <dl className="stat-grid account-usage" aria-label={t('sources.cloud.usageAria')}>
        <div className="stat-tile">
          <dt>{t('sources.cloud.streamsToday')}</dt>
          <dd>{formatNumber(language, usage.streams.used)}</dd>
        </div>
        <div className="stat-tile">
          <dt>{t('sources.cloud.downloadsToday')}</dt>
          <dd>{formatNumber(language, usage.downloads.used)}</dd>
        </div>
        {isMember ? (
          <div className="stat-tile">
            <dt>{t('sources.cloud.downloadTotal')}</dt>
            <dd>{formatBytes(usage.downloadBytes)}</dd>
          </div>
        ) : null}
      </dl>
    );
  };

  const renderDevicePanel = () => {
    if (!device) return null;
    if (device.status === 'pending') {
      return (
        <div className="account-device" role="status" aria-live="polite">
          <div className="account-device__head">
            <strong>{t('sources.cloud.device.pendingTitle')}</strong>
            <span className="settings-summary">{t('sources.cloud.device.waiting')}</span>
          </div>
          <p className="account-device__hint">{t('sources.cloud.device.hint')}</p>
          <code className="account-code selectable">{device.userCode}</code>
          <span className="settings-footnote selectable">{device.verificationUrl}</span>
          <div className="source-actions">
            <button
              type="button"
              className="btn btn--outline btn--sm"
              onClick={() => void openAccountDevicePage()}
            >
              {t('sources.cloud.device.openAgain')}
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => void cancelAccountDeviceFlow()}
              disabled={busy}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="account-device account-device--ended" role="status" aria-live="polite">
        <strong>{device.status === 'expired' ? t('sources.cloud.device.expired') : t('sources.cloud.device.declined')}</strong>
        <p className="account-device__hint">
          {device.message ?? (device.status === 'expired' ? t('sources.cloud.device.expiredHint') : t('sources.cloud.device.declinedHint'))}
        </p>
        <div className="source-actions">
          <button
            type="button"
            className="btn btn--outline btn--sm"
            onClick={() => void cancelAccountDeviceFlow()}
            disabled={busy}
          >
            {t('sources.cloud.device.dismiss')}
          </button>
        </div>
      </div>
    );
  };

  const renderAuthPanel = () => (
    <div className="source-form">
      <div className="account-tabs" role="tablist" aria-label={t('sources.cloud.auth.tabsAria')}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className={cx('pill-tab', mode === 'login' && 'is-active')}
          onClick={() => void handleMode('login')}
          disabled={busy}
        >
          {t('sources.cloud.auth.signIn')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={cx('pill-tab', mode === 'register' && 'is-active')}
          onClick={() => void handleMode('register')}
          disabled={busy}
        >
          {t('sources.cloud.auth.create')}
        </button>
      </div>

      <div className="account-oauth">
        <button
          type="button"
          className="btn btn--outline account-google"
          onClick={() => void handleGoogle()}
          disabled={busy || !googleEnabled || device?.status === 'pending'}
        >
          {deviceStarting ? t('sources.cloud.auth.openingBrowser') : t('sources.cloud.auth.google')}
        </button>
        <span className="settings-summary">
          {t(googleEnabled ? 'sources.cloud.auth.googleHint' : 'sources.cloud.auth.googleDisabledHint')}
        </span>
      </div>

      {renderDevicePanel()}

      <div className="account-divider">
        <span>{t('sources.cloud.auth.divider')}</span>
      </div>

      <form className="source-form" onSubmit={(event) => void handleAuthSubmit(event)} noValidate>
        <div className="source-form__grid">
          <label className="field">
            <span className="field__label">{t('sources.cloud.auth.username')}</span>
            <input
              className="input"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (authError) setAuthError(null);
              }}
              placeholder={t('sources.cloud.auth.usernamePlaceholder')}
              disabled={busy}
              aria-invalid={Boolean(authError)}
            />
          </label>
          <label className="field">
            <span className="field__label">
              {t('sources.cloud.auth.password')}
              {mode === 'register' ? <span className="field__optional">{t('sources.cloud.auth.passwordHint')}</span> : null}
            </span>
            <input
              className="input"
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (authError) setAuthError(null);
              }}
              placeholder={mode === 'register' ? t('sources.cloud.auth.passwordPlaceholderReg') : t('sources.cloud.auth.passwordPlaceholder')}
              disabled={busy}
              aria-invalid={Boolean(authError)}
            />
          </label>
        </div>

        {mode === 'register' ? (
          <label className="field">
            <span className="field__label">{t('sources.cloud.auth.confirmPassword')}</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                if (authError) setAuthError(null);
              }}
              placeholder={t('sources.cloud.auth.confirmPasswordPlaceholder')}
              disabled={busy}
              aria-invalid={Boolean(authError)}
            />
          </label>
        ) : null}

        {mode === 'register' || captcha ? (
          <div className="account-captcha">
            <div className="account-captcha__prompt">
              <span className="field__label">{t('sources.cloud.auth.securityQuestion')}</span>
              {captcha ? (
                <strong className="account-captcha__text" aria-live="polite">
                  {captcha.prompt}
                </strong>
              ) : (
                <span className="settings-summary">{captchaLoading ? t('common.loading') : t('sources.cloud.auth.notLoaded')}</span>
              )}
            </div>
            <label className="field">
              <span className="field__label">{t('sources.cloud.auth.answer')}</span>
              <input
                className="input"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={captchaAnswer}
                onChange={(event) => {
                  setCaptchaAnswer(event.target.value);
                  if (authError) setAuthError(null);
                }}
                placeholder={t('sources.cloud.auth.answerPlaceholder')}
                disabled={busy || !captcha}
                aria-invalid={Boolean(authError)}
              />
            </label>
            <button
              type="button"
              className="btn btn--ghost btn--sm account-captcha__refresh"
              onClick={() => {
                setAuthError(null);
                void refreshCaptcha();
              }}
              disabled={busy}
            >
              <RefreshIcon size={16} className={captchaLoading ? 'spin' : undefined} />
              {captchaLoading ? t('common.loading') : t('sources.cloud.auth.newQuestion')}
            </button>
          </div>
        ) : null}

        {authError ? (
          <p className="form-error" role="alert">
            {authError}
          </p>
        ) : null}

        <div className="source-actions">
          <button
            type="submit"
            className="btn btn--primary"
            disabled={
              busy ||
              username.trim().length === 0 ||
              password.length === 0 ||
              (mode === 'register' && confirmPassword.length === 0) ||
              (mode === 'register' && confirmPassword !== password) ||
              (mode === 'register' && !captcha) ||
              Boolean(captcha && captchaAnswer.trim().length === 0)
            }
          >
            <CheckCircleIcon size={18} />
            {submitting ? (mode === 'register' ? t('sources.cloud.auth.creating') : t('sources.cloud.auth.signingIn')) : mode === 'register' ? t('sources.cloud.auth.create') : t('sources.cloud.auth.signIn')}
          </button>
        </div>
      </form>
    </div>
  );

  const progress = cloud.progress;
  return (
    <section className="settings-card" id="settings-cloud" aria-labelledby="settings-cloud-title">
      <header className="settings-card__head">
        <span className="settings-card__icon" aria-hidden="true">
          <DownloadIcon size={22} />
        </span>
        <div>
          <h2 id="settings-cloud-title">{t('sources.cloud.title')}</h2>
          <p>{t('sources.cloud.description')}</p>
        </div>
      </header>
      <div className="settings-card__body">
        <div className="source-headline">
          <SourceStatus
            state={connected ? 'connected' : expired || cloud.lastError ? 'error' : 'idle'}
            label={
              connected
                ? t('sources.cloud.connected', {
                    host: hostLabel(cloud.baseUrl || account.baseUrl),
                    count: formatNumber(language, cloud.linkedTrackCount)
                  })
                : expired
                  ? t('sources.cloud.expiredStatus')
                  : signedIn
                    ? t('sources.cloud.signedInNotConnected')
                    : t('sources.cloud.notSignedIn')
            }
          />
          {connected ? <span className="settings-summary">{t('sources.cloud.streaming')}</span> : null}
        </div>

        {signedIn ? (
          <>
            {renderProfile()}
            {renderUsage()}
            <div className="source-actions">
              {!connected ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void handleConnectCloud()}
                  disabled={busy}
                >
                  <CheckCircleIcon size={18} />
                  {connectingCloud ? t('common.connecting') : t('sources.cloud.connectCloud')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={handleSync}
                  disabled={busy}
                  title={t('sources.cloud.syncTitle')}
                >
                  <RefreshIcon size={18} className={cloud.syncing ? 'spin' : undefined} />
                  {cloud.syncing ? t('common.syncing') : t('sources.cloud.syncNow')}
                </button>
              )}
              {cloud.syncing ? (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => void cancelCloudSync()}
                  title={t('sources.cloud.stopSyncTitle')}
                >
                  {t('sources.cloud.stopSync')}
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => void handleDisconnect()}
                disabled={busy || !cloud.enabled}
              >
                {t('sources.cloud.disconnect')}
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => void handleSignOut()} disabled={busy}>
                {t('sources.cloud.signOut')}
              </button>
            </div>
          </>
        ) : expired ? (
          <>
            {renderProfile()}
            {renderUsage()}
            <div className="source-error" role="alert">
              <AlertIcon size={18} />
              <span>{t('sources.cloud.sessionExpired')}</span>
            </div>
            {renderAuthPanel()}
            <div className="source-actions">
              <button type="button" className="btn btn--ghost" onClick={() => void handleSignOut()} disabled={busy}>
                {signingOut ? t('sources.cloud.signingOut') : t('sources.cloud.signOut')}
              </button>
            </div>
          </>
        ) : (
          renderAuthPanel()
        )}

        <div className="settings-callout settings-callout--inline">{t('sources.cloud.streamingNote')}</div>

        <label className="switch-row">
          <span className="switch-row__text">
            <strong>{t('sources.cloud.includeTitle')}</strong>
            <span>{t('sources.cloud.includeDescription')}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={cloud.includeUnavailableTracks}
            onChange={(event) => void setCloudIncludeUnavailableTracks(event.target.checked)}
            disabled={!connected || busy}
            aria-label={t('sources.cloud.includeTitle')}
          />
        </label>

        {cloud.syncing || progress.running ? (
          <ProgressPanel
            title={progress.phase ? localizeCloudPhase(t, progress.phase) : t('sources.cloud.syncProgressTitle')}
            detail={
              progress.message
                ? localizeCloudProgressMessage(t, language, progress.message)
                : t('sources.cloud.syncProgressDetail')
            }
            counts={[
              { label: t('sources.cloud.progress.artists'), value: progress.artistsFetched },
              { label: t('sources.cloud.progress.albums'), value: progress.albumsFetched },
              { label: t('sources.cloud.progress.tracks'), value: progress.tracksFetched },
              { label: t('sources.cloud.progress.downloads'), value: progress.downloaded }
            ]}
          />
        ) : null}

        {cloud.lastError ? (
          <div className="source-error" role="alert">
            <AlertIcon size={18} />
            <span>{localizeBackendMessage(t, language, cloud.lastError)}</span>
          </div>
        ) : null}

        {cloud.stats ? <StatGrid stats={cloud.stats} /> : null}

        <p className="settings-footnote settings-footnote--row">
          <span>
            {t('sources.cloud.lastSync', {
              value: cloud.lastSyncAt ? formatLocalRelative(t, language, cloud.lastSyncAt) : t('common.never')
            })}
            {cloud.lastSummary ? ` — ${localizeBackendMessage(t, language, cloud.lastSummary)}` : ''}
          </span>
          <span>{t('sources.cloud.linkedTracks', { count: formatNumber(language, cloud.linkedTrackCount) })}</span>
        </p>
      </div>
    </section>
  );
}

export function TelegramCard() {
  const { t, language } = useI18n();
  const { telegram, connectTelegram, setTelegramServerUrl, setTelegramProxyUrl, syncTelegram, disconnectTelegram } = useLibrary();
  const { toast } = useToast();
  const [token, setToken] = useState('');
  const [serverUrl, setServerUrl] = useState(telegram.apiBaseUrl);
  const [proxyUrl, setProxyUrl] = useState(telegram.proxyUrl ?? '');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [proxyError, setProxyError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [savingServer, setSavingServer] = useState(false);
  const [savingProxy, setSavingProxy] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    setServerUrl(telegram.apiBaseUrl);
  }, [telegram.apiBaseUrl]);

  useEffect(() => {
    setProxyUrl(telegram.proxyUrl ?? '');
  }, [telegram.proxyUrl]);

  const connected = telegram.connected;
  const busy = connecting || savingServer || savingProxy || disconnecting || telegram.syncing;
  const progress = telegram.progress;
  const serverDirty = serverUrl.trim().replace(/\/+$/, '') !== telegram.apiBaseUrl;
  const proxyDirty = proxyUrl.trim() !== (telegram.proxyUrl ?? '');

  const handleConnect = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setTokenError(null);
    setConnecting(true);
    const result = await connectTelegram(token);
    setConnecting(false);
    if (result.ok) {
      setToken('');
      toast(t('sources.telegram.connectedToast'), 'success');
    } else {
      setTokenError(result.error ?? t('sources.telegram.connectError'));
    }
  };

  const handleSaveServer = async () => {
    if (busy) return;
    setServerError(null);
    setSavingServer(true);
    const result = await setTelegramServerUrl(serverUrl);
    setSavingServer(false);
    if (result.ok) {
      toast(
        serverUrl.trim().length === 0
          ? t('sources.telegram.serverOfficialToast')
          : t('sources.telegram.serverLocalToast', { url: serverUrl.trim().replace(/\/+$/, '') }),
        'info'
      );
    } else {
      setServerError(result.error ?? t('sources.telegram.serverInvalid'));
    }
  };

  const handleSaveProxy = async () => {
    if (busy) return;
    setProxyError(null);
    if (normalizeTelegramProxyUrl(proxyUrl) === null) {
      setProxyError(t('sources.telegram.proxyInvalid'));
      return;
    }
    setSavingProxy(true);
    const result = await setTelegramProxyUrl(proxyUrl);
    setSavingProxy(false);
    if (result.ok) {
      toast(
        proxyUrl.trim().length === 0
          ? t('sources.telegram.proxyClearedToast')
          : t('sources.telegram.proxySetToast', { url: normalizeTelegramProxyUrl(proxyUrl) ?? '' }),
        'info'
      );
    } else {
      setProxyError(result.error ?? t('sources.telegram.proxySaveError'));
    }
  };

  return (
    <section className="settings-card" id="settings-telegram" aria-labelledby="settings-telegram-title">
      <header className="settings-card__head">
        <span className="settings-card__icon" aria-hidden="true">
          <InboxIcon size={22} />
        </span>
        <div>
          <h2 id="settings-telegram-title">{t('sources.telegram.title')}</h2>
          <p>{t('sources.telegram.description')}</p>
        </div>
      </header>
      <div className="settings-card__body">
        <div className="source-headline">
          <SourceStatus
            state={connected ? 'connected' : telegram.lastError ? 'error' : 'idle'}
            label={
              connected
                ? t('sources.telegram.connected', {
                    bot: telegram.botUsername ? `@${telegram.botUsername}` : t('sources.telegram.yourBot'),
                    songs: songCountLabel(t, language, telegram.processedCount)
                  })
                : t('sources.telegram.notConnected')
            }
          />
          {connected && telegram.chatsActive > 0 ? (
            <span className="settings-summary">
              {t(telegram.chatsActive === 1 ? 'sources.telegram.activeChat.one' : 'sources.telegram.activeChat.other', {
                count: formatNumber(language, telegram.chatsActive)
              })}
            </span>
          ) : null}
        </div>

        <form className="source-form" onSubmit={(event) => void handleConnect(event)} noValidate>
          <div className="source-form__grid">
            <label className="field">
              <span className="field__label">{t('sources.telegram.botToken')}</span>
              <input
                className="input"
                type="password"
                value={token}
                onChange={(event) => {
                  setToken(event.target.value);
                  if (tokenError) setTokenError(null);
                }}
                placeholder={connected ? t('sources.telegram.tokenPlaceholderSaved') : '123456789:AA…'}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                aria-invalid={Boolean(tokenError)}
              />
              <span className="field__hint field__hint--left">{t('sources.telegram.tokenHint')}</span>
            </label>
            <label className="field">
              <span className="field__label">
                {t('sources.telegram.serverUrl')} <span className="field__optional">{t('sources.telegram.optional')}</span>
              </span>
              <input
                className="input"
                type="url"
                value={serverUrl}
                onChange={(event) => {
                  setServerUrl(event.target.value);
                  if (serverError) setServerError(null);
                }}
                placeholder={t('sources.telegram.serverPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                aria-invalid={Boolean(serverError)}
              />
              <span className="field__hint field__hint--left">{t('sources.telegram.serverHint')}</span>
            </label>
            <label className="field">
              <span className="field__label">
                {t('sources.telegram.proxyUrl')} <span className="field__optional">{t('sources.telegram.proxyOptional')}</span>
              </span>
              <input
                className="input"
                type="text"
                value={proxyUrl}
                onChange={(event) => {
                  setProxyUrl(event.target.value);
                  if (proxyError) setProxyError(null);
                }}
                placeholder="http://127.0.0.1:10808"
                autoComplete="off"
                spellCheck={false}
                disabled={connecting || savingServer || disconnecting || savingProxy}
                aria-invalid={Boolean(proxyError)}
              />
              <span className="field__hint field__hint--left">{t('sources.telegram.proxyHint')}</span>
            </label>
          </div>
          {tokenError ? (
            <p className="form-error" role="alert">
              {tokenError}
            </p>
          ) : null}
          {serverError ? (
            <p className="form-error" role="alert">
              {serverError}
            </p>
          ) : null}
          {proxyError ? (
            <p className="form-error" role="alert">
              {proxyError}
            </p>
          ) : null}
          <div className="source-actions">
            <button
              type="submit"
              className="btn btn--primary"
              disabled={busy || token.trim().length === 0}
            >
              <CheckCircleIcon size={18} />
              {connecting ? t('common.connecting') : connected ? t('sources.telegram.saveNewToken') : t('sources.telegram.connect')}
            </button>
            {serverDirty || telegram.apiBaseUrl ? (
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => void handleSaveServer()}
                disabled={busy || !serverDirty}
              >
                {savingServer ? t('common.saving') : t('sources.telegram.saveServer')}
              </button>
            ) : null}
            {proxyDirty || telegram.proxyUrl ? (
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => void handleSaveProxy()}
                disabled={busy || !proxyDirty}
              >
                {savingProxy ? t('common.saving') : telegram.proxyUrl && proxyUrl.trim().length === 0 ? t('sources.telegram.clearProxy') : t('sources.telegram.saveProxy')}
              </button>
            ) : null}
            {connected ? (
              <>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => void syncTelegram()}
                  disabled={busy}
                  title={t('sources.telegram.syncTitle')}
                >
                  <RefreshIcon size={18} className={telegram.syncing ? 'spin' : undefined} />
                  {telegram.syncing ? t('common.syncing') : t('sources.cloud.syncNow')}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={async () => {
                    setDisconnecting(true);
                    await disconnectTelegram();
                    setDisconnecting(false);
                  }}
                  disabled={busy}
                >
                  {t('sources.telegram.disconnect')}
                </button>
              </>
            ) : null}
          </div>
        </form>

        {telegram.syncing || progress.running ? (
          <ProgressPanel
            title={progress.phase ? localizeTelegramPhase(t, progress.phase) : t('sources.telegram.progressTitle')}
            detail={
              progress.message
                ? localizeTelegramProgressMessage(t, progress.message)
                : t('sources.telegram.progressDetail')
            }
            counts={[
              { label: t('sources.telegram.progress.chats'), value: progress.chats },
              { label: t('sources.telegram.progress.found'), value: progress.found },
              { label: t('sources.telegram.progress.imported'), value: progress.imported },
              { label: t('sources.telegram.progress.pendingLarge'), value: progress.pendingLarge },
              { label: t('sources.telegram.progress.failed'), value: progress.failed }
            ]}
          />
        ) : null}

        {telegram.lastError ? (
          <div className="source-error" role="alert">
            <AlertIcon size={18} />
            <span>{localizeBackendMessage(t, language, telegram.lastError)}</span>
          </div>
        ) : null}

        {telegram.pendingLarge > 0 && !telegram.syncing ? (
          <p className="settings-callout settings-callout--inline">
            {t(telegram.pendingLarge === 1 ? 'sources.telegram.pendingLarge.one' : 'sources.telegram.pendingLarge.other', {
              count: formatNumber(language, telegram.pendingLarge)
            })}
          </p>
        ) : null}

        <p className="settings-footnote settings-footnote--row">
          <span>
            {t('sources.telegram.lastSync', {
              value: telegram.lastSyncAt ? formatLocalRelative(t, language, telegram.lastSyncAt) : t('common.never')
            })}
            {telegram.lastSummary ? ` — ${localizeBackendMessage(t, language, telegram.lastSummary)}` : ''}
          </span>
          <span>{t('sources.telegram.autoSync')}</span>
        </p>
      </div>
    </section>
  );
}

export function SpotifyImportCard() {
  const { t, language } = useI18n();
  const { imports, importSpotifyBackups } = useLibrary();
  const [busy, setBusy] = useState<'files' | 'folder' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runImport = async (mode: 'files' | 'folder') => {
    if (busy) return;
    setError(null);
    setBusy(mode);
    const result = await importSpotifyBackups(mode);
    setBusy(null);
    if (!result.ok) setError(result.error ?? t('sources.spotify.importError'));
  };

  return (
    <section className="settings-card" id="settings-spotify-import" aria-labelledby="settings-spotify-import-title">
      <header className="settings-card__head">
        <span className="settings-card__icon" aria-hidden="true">
          <MusicNoteIcon size={22} />
        </span>
        <div>
          <h2 id="settings-spotify-import-title">{t('sources.spotify.title')}</h2>
          <p>
            {t('sources.spotify.descriptionIntro')}{' '}
            <strong>{t('sources.spotify.accountData')}</strong> {t('sources.spotify.accountFiles')}{' '}
            <strong>{t('sources.spotify.extended')}</strong> {t('sources.spotify.extendedFiles')}
          </p>
        </div>
      </header>
      <div className="settings-card__body">
        <div className="source-actions">
          <button type="button" className="btn btn--primary" onClick={() => void runImport('files')} disabled={busy !== null}>
            <MusicNoteIcon size={18} />
            {busy === 'files' ? t('sources.spotify.importing') : t('sources.spotify.importFiles')}
          </button>
          <button type="button" className="btn btn--outline" onClick={() => void runImport('folder')} disabled={busy !== null}>
            {busy === 'folder' ? t('sources.spotify.importing') : t('sources.spotify.importFolder')}
          </button>
          <span className="settings-summary">{t('sources.spotify.hint')}</span>
        </div>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        {imports.backups.length > 0 ? (
          <ul className="source-list" aria-label={t('sources.spotify.importedAria')}>
            {imports.backups.map((backup) => (
              <li key={`${backup.kind}-${backup.backupName}-${backup.sourceLabel}`} className="source-list__item">
                <div className="source-list__main">
                  <strong>
                    {backup.backupName}
                    <span className="source-list__kind">{backup.kind}</span>
                  </strong>
                  <span className="source-list__source selectable">{backup.sourceLabel}</span>
                </div>
                <div className="source-list__meta">
                  <span>
                    {t('sources.spotify.metaTracks', { count: formatNumber(language, backup.tracksAdded) })}
                    {backup.tracksUpdated
                      ? t('sources.spotify.metaUpdated', { count: formatNumber(language, backup.tracksUpdated) })
                      : ''}{' '}
                    • {t('sources.spotify.metaPlaylists', { count: formatNumber(language, backup.playlistsCreated) })}
                    {backup.likedAdded
                      ? t('sources.spotify.metaLiked', { count: formatNumber(language, backup.likedAdded) })
                      : ''}
                  </span>
                  <span>{backup.importedAt ? formatLocalRelative(t, language, backup.importedAt) : ''}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="settings-callout">
            <span className="settings-callout__icon" aria-hidden="true">
              <MusicNoteIcon size={22} />
            </span>
            <div>
              <strong>{t('sources.spotify.emptyTitle')}</strong>
              <p>{t('sources.spotify.emptyDescription')}</p>
            </div>
          </div>
        )}

        <p className="settings-footnote settings-footnote--row">
          <span>
            {t('sources.spotify.lastImport', {
              value: imports.lastImportAt ? formatLocalRelative(t, language, imports.lastImportAt) : t('common.never')
            })}
          </span>
          <span>{t('sources.spotify.metadataOnly')}</span>
        </p>
      </div>
    </section>
  );
}
