/**
 * Pure i18n primitives shared by the main-process validation layer and the
 * renderer. Keep this file free of React, DOM and Node APIs.
 */

export type AppLanguage = 'fa' | 'en';

export const APP_LANGUAGES: readonly AppLanguage[] = ['fa', 'en'];
export const DEFAULT_LANGUAGE: AppLanguage = 'fa';

/** Anything other than the explicitly supported languages falls back to Persian. */
export function normalizeLanguage(value: unknown): AppLanguage {
  return value === 'en' ? 'en' : 'fa';
}

export function isAppLanguage(value: unknown): value is AppLanguage {
  return value === 'fa' || value === 'en';
}

export function languageDirection(language: AppLanguage): 'rtl' | 'ltr' {
  return language === 'fa' ? 'rtl' : 'ltr';
}

/** HTML attributes for the root element (`<html lang dir>`). */
export function htmlLanguageAttributes(language: AppLanguage): { lang: AppLanguage; dir: 'rtl' | 'ltr' } {
  return { lang: language, dir: languageDirection(language) };
}

const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;

/** Replaces `{name}` placeholders with values from `vars`. */
export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(PLACEHOLDER_RE, (match, name: string) => {
    if (!(name in vars)) return match;
    const value = vars[name];
    return value === undefined || value === null ? '' : String(value);
  });
}
