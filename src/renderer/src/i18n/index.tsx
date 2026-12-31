import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { DEFAULT_LANGUAGE, htmlLanguageAttributes, normalizeLanguage } from '../../../shared/i18n';
import type { AppLanguage } from '../../../shared/i18n';
import type { TFunction, TranslationKey } from './core';
import { en, fa, hasTranslationKey, translate } from './core';

interface I18nContextValue {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => void;
  t: TFunction;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  initialLanguage = DEFAULT_LANGUAGE,
  children
}: {
  initialLanguage?: AppLanguage;
  children: ReactNode;
}) {
  const [language, setLanguageState] = useState<AppLanguage>(() => normalizeLanguage(initialLanguage));
  const setLanguage = useCallback((next: AppLanguage) => {
    setLanguageState(normalizeLanguage(next));
  }, []);

  // Keep <html lang dir> in sync with the active language so the layout and
  // assistive technology follow it immediately.
  useEffect(() => {
    const attrs = htmlLanguageAttributes(language);
    const root = document.documentElement;
    root.lang = attrs.lang;
    root.dir = attrs.dir;
  }, [language]);

  const t = useCallback<TFunction>(
    (key, vars) => translate(language, key, vars),
    [language]
  );

  const value = useMemo<I18nContextValue>(() => ({ language, setLanguage, t }), [language, setLanguage, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}

/** Convenience hook returning only the translator function. */
export function useT(): TFunction {
  return useI18n().t;
}

export type { AppLanguage, TranslationKey, TFunction };
export { en, fa, hasTranslationKey, translate };
