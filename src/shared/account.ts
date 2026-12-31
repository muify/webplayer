import { normalizeCloudBaseUrl } from './cloud';

/** Shared account/session types and helpers for the Muify Cloud account flow. */

export const ACCOUNT_STORE_VERSION = 1 as const;
export const ACCOUNT_CLIENT = 'desktop';
export const ACCOUNT_DEVICE_LABEL = 'Muify Linux desktop';

export interface AccountCaptcha {
  id: string;
  prompt: string;
}

export interface AccountUser {
  id: string;
  email: string | null;
  username: string;
  displayName: string;
  plan: string;
  status: string;
}

export const ACCOUNT_USERNAME_RE = /^[\p{L}\p{N}._-]{3,32}$/u;

export function validAccountUsername(raw: string | null | undefined): boolean {
  return ACCOUNT_USERNAME_RE.test((raw ?? '').trim());
}

export interface AccountUsageCounter {
  used: number;
  limit: number | null;
}

export interface AccountUsage {
  day: string;
  resetsInMs: number;
  plan: string;
  streams: AccountUsageCounter;
  downloads: AccountUsageCounter;
  downloadBytes: number;
  downloadQuotaBytes: number | null;
}

export interface AccountDeviceState {
  userCode: string;
  verificationUrl: string;
  expiresAt: number;
  status: 'pending' | 'expired' | 'denied';
  message?: string;
}

export interface AccountStatus {
  signedIn: boolean;
  expired: boolean;
  email: string | null;
  username: string | null;
  displayName: string;
  plan: string;
  user: AccountUser | null;
  usage: AccountUsage | null;
  baseUrl: string;
  /** Server capability flag: Google device-link sign-in is available only when true. */
  googleEnabled: boolean;
  device: AccountDeviceState | null;
  /** Where the stored session token lives: OS-encrypted, 0600 account file, or none. */
  tokenStorage: 'encrypted' | 'file' | 'none';
}

export interface AccountError {
  code: string;
  message: string;
}

export interface AccountStatusResult {
  ok: boolean;
  status: AccountStatus;
  error?: AccountError;
}

export interface AccountCaptchaResult {
  ok: boolean;
  status: AccountStatus;
  captcha?: AccountCaptcha;
  error?: AccountError;
}

export interface AccountAuthResult {
  ok: boolean;
  status: AccountStatus;
  error?: AccountError;
  /** A fresh captcha challenge to display when the server asks for one. */
  captcha?: AccountCaptcha;
}

export interface AccountDeviceStartResult {
  ok: boolean;
  status: AccountStatus;
  error?: AccountError;
}

export interface AccountLoginInput {
  /** Username (or legacy email for older accounts). */
  identifier: string;
  password: string;
  captchaId?: string;
  captchaAnswer?: string;
}

export interface AccountRegisterInput {
  username: string;
  password: string;
  captchaId?: string;
  captchaAnswer?: string;
}

export interface AccountStoredSession {
  /** SafeStorage-encrypted base64 payload when `tokenEncrypted`, otherwise the raw token. */
  token: string;
  tokenEncrypted: boolean;
  email: string | null;
  displayName: string;
  plan: string;
  user: AccountUser | null;
  usage: AccountUsage | null;
  expired: boolean;
  updatedAt: number;
}

export interface AccountStoreData {
  version: typeof ACCOUNT_STORE_VERSION;
  session: AccountStoredSession | null;
}

export function defaultAccountStore(): AccountStoreData {
  return { version: ACCOUNT_STORE_VERSION, session: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function nonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

function optionalQuota(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
}

function sanitizeCounter(value: unknown): AccountUsageCounter {
  if (!isRecord(value)) return { used: 0, limit: null };
  const used = nonNegativeInt(value.used);
  if (value.limit === null || value.limit === undefined) return { used, limit: null };
  const limit =
    typeof value.limit === 'number' && Number.isFinite(value.limit) && value.limit >= 0
      ? Math.trunc(value.limit)
      : null;
  return { used, limit };
}

export function sanitizeAccountUser(raw: unknown): AccountUser | null {
  if (!isRecord(raw)) return null;
  const id = safeText(raw.id, 200);
  if (!id) return null;
  const email = safeText(raw.email, 320);
  return {
    id,
    email: email.length > 0 ? email : null,
    username: safeText(raw.username, 32),
    displayName: safeText(raw.displayName, 120),
    plan: safeText(raw.plan, 40) || 'free',
    status: safeText(raw.status, 40) || 'active'
  };
}

export function sanitizeAccountUsage(raw: unknown): AccountUsage | null {
  if (!isRecord(raw)) return null;
  const plan = safeText(raw.plan, 40) || 'free';
  return {
    day: safeText(raw.day, 20),
    resetsInMs: nonNegativeInt(raw.resetsInMs),
    plan,
    streams: sanitizeCounter(raw.streams),
    downloads: sanitizeCounter(raw.downloads),
    downloadBytes: nonNegativeInt(raw.downloadBytes),
    downloadQuotaBytes: optionalQuota(raw.downloadQuotaBytes)
  };
}

export function sanitizeAccountCaptcha(raw: unknown): AccountCaptcha | null {
  if (!isRecord(raw)) return null;
  const id = safeText(raw.id, 256);
  const prompt = safeText(raw.prompt, 200);
  if (!id || !prompt) return null;
  return { id, prompt };
}

export function cleanAccountToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 4096) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
    return host.split('.').every((part, index) => index === 0 || (Number(part) >= 0 && Number(part) <= 255));
  }
  return false;
}

/** Account server URLs must be https://, except http:// on loopback. */
export function normalizeAccountBaseUrl(raw: unknown): string | null {
  const normalized = normalizeCloudBaseUrl(raw);
  if (!normalized) return null;
  try {
    const url = new URL(normalized);
    if (url.protocol === 'http:' && !isLoopbackHostname(url.hostname)) return null;
  } catch {
    return null;
  }
  return normalized;
}

/** Validates a URL before opening it in the system browser (https or loopback http only). */
export function safeAccountBrowserUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (url.protocol === 'http:' && !isLoopbackHostname(url.hostname)) return null;
  return url.toString();
}

export function sanitizeAccountStore(raw: unknown): AccountStoreData | null {
  if (!isRecord(raw)) return null;
  if (raw.version !== ACCOUNT_STORE_VERSION) return null;
  if (raw.session === null || raw.session === undefined) {
    return { version: ACCOUNT_STORE_VERSION, session: null };
  }
  const session = raw.session;
  if (!isRecord(session)) return null;
  const token = typeof session.token === 'string' ? session.token.trim() : '';
  if (token.length === 0 || token.length > 8192) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(token)) return null;
  const tokenEncrypted = session.tokenEncrypted === true;
  if (!tokenEncrypted && cleanAccountToken(token) === null) return null;
  const emailRaw = safeText(session.email, 320);
  const displayName = safeText(session.displayName, 120);
  const plan = safeText(session.plan, 40);
  const updatedAt = typeof session.updatedAt === 'number' && Number.isFinite(session.updatedAt) && session.updatedAt > 0
    ? Math.trunc(session.updatedAt)
    : 0;
  return {
    version: ACCOUNT_STORE_VERSION,
    session: {
      token,
      tokenEncrypted,
      email: emailRaw.length > 0 ? emailRaw : null,
      displayName,
      plan,
      user: sanitizeAccountUser(session.user),
      usage: sanitizeAccountUsage(session.usage),
      expired: session.expired === true,
      updatedAt
    }
  };
}

const ACCOUNT_ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: 'That username or password doesn’t match. Check them and try again.',
  username_taken: 'That username is already taken. Choose another one.',
  invalid_username: 'Username must be 3-32 characters using letters, numbers, or . _ -.',
  email_taken: 'An account already exists for that email. Switch to Sign in instead.',
  weak_password: 'Choose a stronger password of at least 10 characters.',
  invalid_email: 'Enter a valid email address.',
  captcha_required: 'Enter the captcha answer to continue.',
  captcha_invalid: 'That captcha answer is wrong or expired. Use the new one and try again.',
  rate_limited: 'Too many attempts. Wait a minute and try again.',
  account_suspended: 'This account is suspended.',
  google_unavailable: 'Google sign-in isn’t available right now. Use your username and password.',
  unauthorized: 'Your session has expired. Sign in again.',
  invalid_code: 'That device code is wrong or has expired.',
  network: 'Couldn’t reach Muify Cloud. Check your connection.',
  timeout: 'The Cloud server took too long to respond. Try again.',
  invalid_url: 'The cloud server address is not valid.',
  invalid_response: 'The Cloud server returned an unexpected response.',
  server_error: 'The Cloud server had a problem. Try again shortly.',
  bad_request: 'The Cloud server could not accept that request.',
  forbidden: 'The Cloud server refused that request.',
  plan_required: 'This feature needs a Premium subscription.',
  daily_stream_limit: 'You’ve reached today’s streaming limit. It resets at midnight.',
  daily_download_limit: 'You’ve reached today’s download limit. It resets at midnight.',
  daily_request_limit: 'You’ve reached today’s request limit. It resets at midnight.',
  server_busy: 'The Cloud server is busy right now. Try again shortly.'
};

/** Maps Cloud server error codes to short inline messages for the account UI. */
export function accountErrorMessage(code: string | null | undefined, serverMessage?: string | null): string {
  const key = typeof code === 'string' ? code.trim().toLowerCase() : '';
  if (key && ACCOUNT_ERROR_MESSAGES[key]) return ACCOUNT_ERROR_MESSAGES[key];
  const fallback = typeof serverMessage === 'string' ? serverMessage.trim().slice(0, 240) : '';
  if (fallback.length > 0) return fallback;
  return 'Something went wrong. Please try again.';
}

export function accountPlanLabel(plan: string | null | undefined): 'Free' | 'Member' | 'Operator' {
  const value = typeof plan === 'string' ? plan.trim().toLowerCase() : '';
  if (value === 'member') return 'Member';
  if (value === 'operator') return 'Operator';
  return 'Free';
}
