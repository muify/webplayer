import {
  accountErrorMessage,
  sanitizeAccountCaptcha,
  sanitizeAccountUsage,
  sanitizeAccountUser
} from '../shared/account';
import type {
  AccountAuthResult,
  AccountCaptchaResult,
  AccountLoginInput,
  AccountRegisterInput,
  AccountStatus
} from '../shared/account';

/**
 * Browser account client talking to same-origin `/v1/auth/*` endpoints
 * with HttpOnly `muify_session` cookies and `X-Muify-CSRF` headers.
 */

export const DEFAULT_WEB_BASE_URL = typeof window !== 'undefined' ? window.location.origin : '';
export const TELEGRAM_SUPPORT_URL = 'https://t.me/muifysupport';

export interface AccountMeResponse {
  kind: string;
  plan: string;
  user: AccountStatus['user'];
  usage: AccountStatus['usage'];
  csrfToken?: string;
}

export class WebAccountApi {
  private csrfToken: string | null = null;
  private status: AccountStatus;
  private readonly listeners = new Set<(status: AccountStatus) => void>();

  constructor(
    private baseUrl = '',
    private readonly fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.status = {
      signedIn: false,
      expired: false,
      email: null,
      username: null,
      displayName: '',
      plan: 'free',
      user: null,
      usage: null,
      baseUrl: this.baseUrl || DEFAULT_WEB_BASE_URL,
      googleEnabled: false,
      device: null,
      tokenStorage: 'none'
    };
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/+$/, '');
    this.status = { ...this.status, baseUrl: this.baseUrl || DEFAULT_WEB_BASE_URL };
    this.emit();
  }

  getStatus(): AccountStatus {
    return this.status;
  }

  getCsrfToken(): string | null {
    return this.csrfToken;
  }

  onChange(listener: (status: AccountStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.status);
  }

  private endpoint(pathname: string): string {
    return this.baseUrl ? `${this.baseUrl}${pathname}` : pathname;
  }

  private async request(
    pathname: string,
    init: { method?: 'GET' | 'POST'; body?: unknown; csrf?: boolean; bearer?: string | null } = {}
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; errorCode: string; errorMessage: string }> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.csrf && this.csrfToken) headers['X-Muify-CSRF'] = this.csrfToken;
    if (init.bearer) headers.Authorization = `Bearer ${init.bearer}`;

    try {
      const res = await this.fetchImpl(this.endpoint(pathname), {
        method: init.method ?? 'GET',
        headers,
        credentials: 'include',
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined
      });
      let data: Record<string, unknown> = {};
      try {
        const parsed = await res.json();
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        }
      } catch {
        data = {};
      }
      if (!res.ok) {
        const errObj = data.error && typeof data.error === 'object' ? (data.error as Record<string, unknown>) : null;
        const code =
          typeof errObj?.code === 'string' && errObj.code.trim()
            ? errObj.code.trim()
            : res.status === 401
              ? 'unauthorized'
              : res.status === 429
                ? 'rate_limited'
                : `http_${res.status}`;
        const message =
          typeof errObj?.message === 'string' && errObj.message.trim()
            ? errObj.message.trim()
            : accountErrorMessage(code);
        return { ok: false, status: res.status, data, errorCode: code, errorMessage: message };
      }
      return { ok: true, status: res.status, data, errorCode: '', errorMessage: '' };
    } catch {
      return {
        ok: false,
        status: 0,
        data: {},
        errorCode: 'network',
        errorMessage: accountErrorMessage('network')
      };
    }
  }

  private applySession(data: Record<string, unknown>, tokenStorage: 'encrypted' | 'file' | 'none' = 'none'): void {
    const user = sanitizeAccountUser(data.user);
    const usage = sanitizeAccountUsage(data.usage);
    const plan =
      (typeof data.plan === 'string' && data.plan.trim()) ||
      usage?.plan ||
      user?.plan ||
      'free';
    if (typeof data.csrfToken === 'string' && data.csrfToken.trim()) {
      this.csrfToken = data.csrfToken.trim();
    }
    this.status = {
      ...this.status,
      signedIn: true,
      expired: false,
      user,
      usage,
      plan,
      username: user?.username || null,
      email: user?.email || null,
      displayName: user?.displayName || user?.username || user?.email || '',
      tokenStorage
    };
    this.emit();
  }

  private clearSession(expired = false): void {
    this.csrfToken = null;
    this.status = {
      ...this.status,
      signedIn: false,
      expired,
      user: null,
      usage: null,
      plan: 'free',
      username: null,
      email: null,
      displayName: '',
      device: null,
      tokenStorage: 'none'
    };
    this.emit();
  }

  async loadConfig(): Promise<void> {
    const res = await this.request('/v1/auth/config');
    if (res.ok) {
      this.status = { ...this.status, googleEnabled: Boolean(res.data.googleEnabled) };
      this.emit();
    }
  }

  async refresh(bearerToken?: string | null): Promise<AccountStatus> {
    const res = await this.request('/v1/auth/me', { bearer: bearerToken || null });
    if (res.ok) {
      this.applySession(res.data, bearerToken ? 'encrypted' : 'none');
      return this.status;
    }
    if (res.status === 401) {
      if (this.status.signedIn) this.clearSession(Boolean(bearerToken));
      else this.clearSession(false);
    }
    return this.status;
  }

  async getCaptcha(): Promise<AccountCaptchaResult> {
    const res = await this.request('/v1/auth/captcha');
    if (!res.ok) {
      return {
        ok: false,
        status: this.status,
        error: { code: res.errorCode, message: res.errorMessage }
      };
    }
    const captcha = sanitizeAccountCaptcha(res.data);
    if (!captcha) {
      return {
        ok: false,
        status: this.status,
        error: { code: 'invalid_response', message: accountErrorMessage('invalid_response') }
      };
    }
    return { ok: true, status: this.status, captcha };
  }

  async register(input: AccountRegisterInput): Promise<AccountAuthResult> {
    const res = await this.request('/v1/auth/register', {
      method: 'POST',
      body: {
        username: input.username.trim(),
        password: input.password,
        captchaId: input.captchaId,
        captchaAnswer: input.captchaAnswer?.trim(),
        client: 'web',
        label: 'Muify Web App'
      }
    });
    if (!res.ok) {
      const captcha =
        res.errorCode === 'captcha_invalid' || res.errorCode === 'captcha_required'
          ? (await this.getCaptcha()).captcha
          : undefined;
      return {
        ok: false,
        status: this.status,
        error: { code: res.errorCode, message: res.errorMessage },
        captcha
      };
    }
    this.applySession(res.data, 'none');
    return { ok: true, status: this.status };
  }

  async login(input: AccountLoginInput): Promise<AccountAuthResult> {
    const id = input.identifier.trim();
    const payload: Record<string, unknown> = {
      email: id,
      password: input.password,
      client: 'web',
      label: 'Muify Web App'
    };
    if (input.captchaId && input.captchaAnswer) {
      payload.captchaId = input.captchaId;
      payload.captchaAnswer = input.captchaAnswer.trim();
    }
    const res = await this.request('/v1/auth/login', {
      method: 'POST',
      body: payload
    });
    if (!res.ok) {
      const captcha =
        res.errorCode === 'captcha_required' || res.errorCode === 'captcha_invalid'
          ? (await this.getCaptcha()).captcha
          : undefined;
      return {
        ok: false,
        status: this.status,
        error: { code: res.errorCode, message: res.errorMessage },
        captcha
      };
    }
    this.applySession(res.data, 'none');
    return { ok: true, status: this.status };
  }

  async signOut(): Promise<AccountStatus> {
    await this.request('/v1/auth/logout', { method: 'POST', csrf: true });
    this.clearSession(false);
    return this.status;
  }

  async signOutEverywhere(): Promise<{ ok: boolean; revoked: number; status: AccountStatus }> {
    const res = await this.request('/v1/auth/sessions/revoke-all', { method: 'POST', csrf: true });
    const revoked = typeof res.data.revoked === 'number' ? res.data.revoked : 0;
    return { ok: res.ok, revoked, status: this.status };
  }
}
