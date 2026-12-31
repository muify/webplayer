import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { accountPlanLabel, validAccountUsername } from '../../../shared/account';
import type { AccountCaptcha } from '../../../shared/account';
import { formatBytes } from '../../../shared/library';
import { TELEGRAM_SUPPORT_URL } from '../../../web/account-api';
import { useI18n } from '../i18n';
import { formatNumber } from '../i18n/format';
import { localizeAccountError, localizeAccountPlan } from '../i18n/helpers';
import { useLibrary } from '../state/library';
import { useToast } from '../state/toast';
import { cx } from '../utils';
import { Modal } from './Modal';
import { CheckCircleIcon, RefreshIcon, SparklesIcon } from './Icons';

export interface PremiumModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'account' | 'premium';
}

export function PremiumModal({ open, onClose, initialTab }: PremiumModalProps) {
  const { t, language } = useI18n();
  const isFa = language === 'fa';
  const {
    account,
    getAccountCaptcha,
    registerAccount,
    loginAccount,
    signOutAccount
  } = useLibrary();
  const { toast } = useToast();

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState(account.username ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [captcha, setCaptcha] = useState<AccountCaptcha | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const isMember = account.signedIn && accountPlanLabel(account.plan) !== 'Free';
  const showPlans = initialTab === 'premium' || account.signedIn;

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (account.username) setUsername(account.username);
    if (!account.signedIn && authMode === 'register' && !captcha) {
      void loadCaptcha();
    }
  }, [open, account.signedIn, account.username, authMode]);

  const loadCaptcha = async () => {
    const res = await getAccountCaptcha();
    if (res.ok && res.captcha) {
      setCaptcha(res.captcha);
      setCaptchaAnswer('');
    } else if (res.error) {
      setFormError(localizeAccountError(t, res.error));
    }
  };

  const handleModeSwitch = async (next: 'login' | 'register') => {
    setAuthMode(next);
    setFormError(null);
    setConfirmPassword('');
    if (next === 'register' && !captcha) {
      await loadCaptcha();
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const cleanUser = username.trim();
    if (!cleanUser) {
      setFormError(isFa ? 'نام کاربریت را وارد کن.' : 'Enter your username.');
      return;
    }
    if (authMode === 'register' && !validAccountUsername(cleanUser)) {
      setFormError(
        isFa
          ? 'نام کاربری باید ۳ تا ۳۲ نویسه باشد (حروف، عدد، . _ -).'
          : 'Username must be 3-32 characters (letters, numbers, . _ -).'
      );
      return;
    }
    if (!password) {
      setFormError(isFa ? 'رمز عبور را وارد کن.' : 'Enter your password.');
      return;
    }
    if (authMode === 'register') {
      if (password.length < 10) {
        setFormError(isFa ? 'رمز عبور باید حداقل ۱۰ کاراکتر باشد.' : 'Password must be at least 10 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setFormError(isFa ? 'رمز عبور و تکرارش یکسان نیستند.' : 'Passwords do not match.');
        return;
      }
      if (!captcha?.id || !captchaAnswer.trim()) {
        setFormError(isFa ? 'پاسخ سؤال امنیتی را وارد کن.' : 'Enter the captcha answer.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const result =
        authMode === 'register'
          ? await registerAccount({
              username: cleanUser,
              password,
              captchaId: captcha?.id,
              captchaAnswer: captchaAnswer.trim()
            })
          : await loginAccount({
              identifier: cleanUser,
              password,
              captchaId: captcha?.id,
              captchaAnswer: captchaAnswer.trim() || undefined
            });
      if (!result.ok) {
        if (result.captcha) {
          setCaptcha(result.captcha);
          setCaptchaAnswer('');
        }
        setFormError(
          result.error
            ? localizeAccountError(t, result.error)
            : localizeAccountError(t, { code: 'generic', message: 'Something went wrong.' })
        );
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setCaptcha(null);
      setCaptchaAnswer('');
      toast(isFa ? 'وارد حساب μ شدی.' : 'Signed in to Muify.', 'success');
      if (initialTab !== 'premium') onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await window.muify?.accountRefresh();
      toast(isFa ? 'وضعیت حساب به‌روز شد.' : 'Account status refreshed.', 'info');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOutAccount();
      toast(isFa ? 'از حساب خارج شدی.' : 'Signed out.', 'info');
    } finally {
      setSigningOut(false);
    }
  };

  const openTelegram = () => {
    void window.muify?.openExternal(TELEGRAM_SUPPORT_URL);
  };

  const usage = account.usage;
  const planBadge = localizeAccountPlan(t, account.plan);
  const title = account.signedIn
    ? isFa ? 'حساب و اشتراک پریمیوم' : 'Account & Premium'
    : showPlans
      ? isFa ? 'اشتراک پریمیوم μ' : 'Muify Premium'
      : authMode === 'register'
        ? isFa ? 'ساخت حساب μ' : 'Create Muify account'
        : isFa ? 'ورود به حساب μ' : 'Sign in to Muify';

  if (!open) return null;

  return (
    <Modal onClose={onClose} title={title} size="md">
      <div className="premium-modal">
        {account.signedIn ? (
          <section className="premium-modal__profile" aria-label={isFa ? 'اطلاعات حساب' : 'Account summary'}>
            <div className="premium-modal__identity">
              <span className="premium-modal__avatar" aria-hidden="true">
                {((account.username || account.email || 'M')[0] ?? 'M').toUpperCase()}
              </span>
              <div>
                <strong>{account.username ? `@${account.username}` : account.email || account.displayName}</strong>
                <span className="premium-modal__sub">
                  {isMember
                    ? isFa ? 'دسترسی کامل به آرشیو ابری فعال است' : 'Full Cloud Archive access enabled'
                    : isFa ? 'طرح رایگان — پخش و دانلود روزانه محدود' : 'Free plan — daily stream & download limits'}
                </span>
              </div>
            </div>
            <span className={cx('account-plan-badge', isMember ? 'account-plan-badge--member' : 'account-plan-badge--free')}>
              {planBadge}
            </span>
          </section>
        ) : null}

        {account.signedIn && usage ? (
          <dl className="stat-grid premium-modal__usage" aria-label={isFa ? 'مصرف امروز' : 'Usage today'}>
            <div className="stat-tile">
              <dt>{isFa ? 'پخش امروز' : 'Streams today'}</dt>
              <dd>
                {formatNumber(language, usage.streams.used)}
                {usage.streams.limit !== null ? ` / ${formatNumber(language, usage.streams.limit)}` : ' / ∞'}
              </dd>
            </div>
            <div className="stat-tile">
              <dt>{isFa ? 'دانلود امروز' : 'Downloads today'}</dt>
              <dd>
                {formatNumber(language, usage.downloads.used)}
                {usage.downloads.limit !== null ? ` / ${formatNumber(language, usage.downloads.limit)}` : ' / ∞'}
              </dd>
            </div>
            <div className="stat-tile">
              <dt>{isFa ? 'حجم دانلود' : 'Downloaded'}</dt>
              <dd>
                {formatBytes(usage.downloadBytes)}
                {usage.downloadQuotaBytes ? ` / ${formatBytes(usage.downloadQuotaBytes)}` : ''}
              </dd>
            </div>
          </dl>
        ) : null}

        {!account.signedIn ? (
          <form className="premium-modal__auth" onSubmit={handleSubmit}>
            <div className="account-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'login'}
                className={cx('pill-tab', authMode === 'login' && 'is-active')}
                onClick={() => void handleModeSwitch('login')}
              >
                {isFa ? 'ورود' : 'Sign in'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'register'}
                className={cx('pill-tab', authMode === 'register' && 'is-active')}
                onClick={() => void handleModeSwitch('register')}
              >
                {isFa ? 'ساخت حساب' : 'Create account'}
              </button>
            </div>

            <label className="field">
              <span className="field__label">{isFa ? 'نام کاربری' : 'Username'}</span>
              <input
                type="text"
                className="input"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={isFa ? 'مثال: reza' : 'e.g. alex'}
              />
            </label>

            <label className="field">
              <span className="field__label">{isFa ? 'رمز عبور' : 'Password'}</span>
              <input
                type="password"
                className="input"
                autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={authMode === 'register' ? (isFa ? 'حداقل ۱۰ کاراکتر' : 'At least 10 characters') : '••••••••••'}
              />
            </label>

            {authMode === 'register' ? (
              <label className="field">
                <span className="field__label">{isFa ? 'تکرار رمز عبور' : 'Confirm password'}</span>
                <input
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••••"
                />
              </label>
            ) : null}

            {captcha ? (
              <div className="field">
                <span className="field__label">{isFa ? 'سؤال امنیتی' : 'Security check'}</span>
                <div className="premium-modal__captcha">
                  <code className="premium-modal__captcha-prompt">{captcha.prompt}</code>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => void loadCaptcha()}
                    title={isFa ? 'سؤال جدید' : 'Refresh'}
                  >
                    <RefreshIcon size={15} />
                  </button>
                </div>
                <input
                  type="text"
                  className="input"
                  inputMode="numeric"
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value)}
                  placeholder={isFa ? 'پاسخ عدد' : 'Answer'}
                />
              </div>
            ) : null}

            {formError ? <p className="premium-modal__error" role="alert">{formError}</p> : null}

            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting
                ? isFa ? 'لطفاً صبر کن…' : 'Please wait…'
                : authMode === 'register'
                  ? isFa ? 'ساخت حساب' : 'Create account'
                  : isFa ? 'ورود' : 'Sign in'}
            </button>
          </form>
        ) : null}

        {showPlans ? (
          <section className="premium-modal__plans" aria-label={isFa ? 'تعرفهٔ اشتراک پریمیوم' : 'Premium pricing'}>
            <div className="premium-modal__plans-head">
              <SparklesIcon size={18} />
              <h3>{isFa ? 'تعرفهٔ اشتراک پریمیوم' : 'Premium plans'}</h3>
            </div>
            <div className="premium-modal__tiers">
              <div className="premium-tier">
                <span className="premium-tier__name">{isFa ? '۱ ماهه' : '1 month'}</span>
                <strong className="premium-tier__price">
                  {isFa ? '۳۰۰,۰۰۰' : '300,000'} <small>{isFa ? 'تومان' : 'Tomans'}</small>
                </strong>
                <span className="premium-tier__hint">{isFa ? 'پخش نامحدود + ۵۰ گیگ دانلود' : 'Unlimited streams + 50 GiB downloads'}</span>
              </div>
              <div className="premium-tier premium-tier--featured">
                <span className="premium-tier__badge">{isFa ? 'به‌صرفه‌تر' : 'Best value'}</span>
                <span className="premium-tier__name">{isFa ? '۳ ماهه' : '3 months'}</span>
                <strong className="premium-tier__price">
                  {isFa ? '۸۱۰,۰۰۰' : '810,000'} <small>{isFa ? 'تومان' : 'Tomans'}</small>
                </strong>
                <span className="premium-tier__hint">{isFa ? 'ماهی ۲۷۰,۰۰۰ تومان' : '270,000 Tomans / month'}</span>
              </div>
            </div>
            <ul className="premium-modal__perks">
              <li><CheckCircleIcon size={16} /> {isFa ? 'پخش مستقیم و نامحدود از آرشیو ابری' : 'Unlimited direct streaming from Cloud Archive'}</li>
              <li><CheckCircleIcon size={16} /> {isFa ? 'دانلود با کیفیت اصلی (تا ۵۰ گیگابایت)' : 'Original quality downloads (up to 50 GiB)'}</li>
              <li><CheckCircleIcon size={16} /> {isFa ? 'ثبت ۳۰ درخواست آهنگ در روز' : '30 archive requests per day'}</li>
            </ul>
            <p className="premium-modal__note">
              {isFa
                ? 'برای فعال‌سازی یا تمدید اشتراک پریمیوم به پشتیبانی تلگرام @muifysupport پیام بده.'
                : 'Message @muifysupport on Telegram to activate or renew Premium.'}
            </p>
            <div className="premium-modal__actions">
              <button type="button" className="btn btn--primary" onClick={openTelegram}>
                <SparklesIcon size={16} />
                {isFa ? 'دریافت پریمیوم (@muifysupport)' : 'Get Premium (@muifysupport)'}
              </button>
              {account.signedIn ? (
                <button type="button" className="btn btn--outline" onClick={() => void handleRefresh()} disabled={refreshing}>
                  <RefreshIcon size={15} />
                  {isFa ? 'بررسی وضعیت' : 'Refresh status'}
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        {account.signedIn ? (
          <div className="premium-modal__footer">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void handleSignOut()} disabled={signingOut}>
              {isFa ? 'خروج از حساب' : 'Sign out'}
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
