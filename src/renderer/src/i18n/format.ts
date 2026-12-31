import type { AppLanguage } from '../../../shared/i18n';
import type { TFunction } from './core';

/** Locale-aware helpers layered on top of the renderer translator. */

export function formatNumber(language: AppLanguage, value: number): string {
  if (!Number.isFinite(value)) return '0';
  try {
    return new Intl.NumberFormat(language === 'fa' ? 'fa-IR' : 'en-US').format(value);
  } catch {
    return String(value);
  }
}

export function songCountLabel(t: TFunction, language: AppLanguage, count: number): string {
  return t(count === 1 ? 'common.songCount.one' : 'common.songCount.other', {
    count: formatNumber(language, count)
  });
}

export function trackCountLabel(t: TFunction, language: AppLanguage, count: number): string {
  return t(count === 1 ? 'common.trackCount.one' : 'common.trackCount.other', {
    count: formatNumber(language, count)
  });
}

export function albumCountLabel(t: TFunction, language: AppLanguage, count: number): string {
  return t(count === 1 ? 'common.albumCount.one' : 'common.albumCount.other', {
    count: formatNumber(language, count)
  });
}

export function artistCountLabel(t: TFunction, language: AppLanguage, count: number): string {
  return t(count === 1 ? 'common.artistCount.one' : 'common.artistCount.other', {
    count: formatNumber(language, count)
  });
}

export function playlistCountLabel(t: TFunction, language: AppLanguage, count: number): string {
  return t(count === 1 ? 'common.playlistCount.one' : 'common.playlistCount.other', {
    count: formatNumber(language, count)
  });
}

export function formatLocalDate(language: AppLanguage, value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(language === 'fa' ? 'fa-IR-u-ca-gregory' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
  }
}

export function formatToday(language: AppLanguage, date: Date): string {
  try {
    return new Intl.DateTimeFormat(language === 'fa' ? 'fa-IR-u-ca-gregory' : 'en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric'
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(date);
  }
}

export function formatLocalRelative(
  t: TFunction,
  language: AppLanguage,
  value: number | null | undefined,
  now: number = Date.now()
): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return t('common.never');
  const diff = Math.max(0, now - value);
  const minute = 60000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return t('common.justNow');
  if (diff < hour) {
    return t('common.minutesAgo', { count: formatNumber(language, Math.floor(diff / minute)) });
  }
  if (diff < day) {
    return t('common.hoursAgo', { count: formatNumber(language, Math.floor(diff / hour)) });
  }
  if (diff < 2 * day) return t('common.yesterday');
  if (diff < 7 * day) {
    return t('common.daysAgo', { count: formatNumber(language, Math.floor(diff / day)) });
  }
  return formatLocalDate(language, value);
}

export function formatLocalLongDuration(t: TFunction, language: AppLanguage, ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return t('common.duration.minutes', { count: formatNumber(language, 0) });
  }
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 1) return t('common.duration.lessThanMinute');
  if (totalMinutes < 60) {
    return t('common.duration.minutes', { count: formatNumber(language, totalMinutes) });
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (minutes > 0) {
    return t('common.duration.hoursMinutes', {
      hours: formatNumber(language, hours),
      minutes: formatNumber(language, minutes)
    });
  }
  return t('common.duration.hours', { hours: formatNumber(language, hours) });
}
