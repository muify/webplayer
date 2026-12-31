import { interpolate } from '../../../shared/i18n';
import type { AppLanguage } from '../../../shared/i18n';
import type { TranslationKey } from './en';
import { en } from './en';
import { fa } from './fa';

export type TFunction = (key: TranslationKey, vars?: Record<string, string | number>) => string;

const DICTIONARIES: Record<AppLanguage, Record<TranslationKey, string>> = { fa, en };

/** Pure translation helper usable outside React (state callbacks, tests). */
export function translate(language: AppLanguage, key: TranslationKey, vars?: Record<string, string | number>): string {
  const dictionary = DICTIONARIES[language] ?? fa;
  const template = dictionary[key] ?? fa[key] ?? en[key] ?? key;
  return interpolate(template, vars);
}

export function hasTranslationKey(key: string): key is TranslationKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}

export type { TranslationKey };
export { en, fa };
