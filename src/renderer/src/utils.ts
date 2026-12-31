import { hashString } from '../../shared/library';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** Turn Electron IPC rejections into a short, user-readable sentence. */
export function cleanErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  let message = '';
  if (typeof error === 'string') message = error;
  else if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    message = (error as { message: string }).message;
  }
  message = message
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^(?:[A-Za-z][A-Za-z0-9]*Error|ValidationError):\s*/, '');
  return message.trim() || fallback;
}

const COVER_GRADIENTS: Array<[string, string]> = [
  ['#2bbf6a', '#0c5c33'],
  ['#7b5cff', '#2c1a7a'],
  ['#22a7e0', '#0b4a6b'],
  ['#f08a3c', '#7a3413'],
  ['#e2558f', '#6d1b45'],
  ['#d9b23a', '#66501a'],
  ['#2cc7b8', '#0f5650'],
  ['#5f7df5', '#24348a'],
  ['#eb6157', '#742320'],
  ['#7cc544', '#2e5517'],
  ['#b36ae6', '#4b2274'],
  ['#3d9be9', '#164277']
];

export function gradientFor(seed: string): { from: string; to: string; angle: number } {
  const hash = hashString(seed || 'muify');
  const [from, to] = COVER_GRADIENTS[hash % COVER_GRADIENTS.length];
  return { from, to, angle: 130 + (hash % 50) };
}

export function coverGradientStyle(seed: string): { background: string } {
  const { from, to, angle } = gradientFor(seed);
  return { background: `linear-gradient(${angle}deg, ${from} 0%, ${to} 100%)` };
}

const HERO_TOPS = ['#1f4d3a', '#35295e', '#184258', '#54283b', '#4f3b26', '#23405b', '#452a58', '#1d4a47', '#4a2f2a'];

export function heroTopFor(seed: string): string {
  return HERO_TOPS[hashString(seed || 'muify') % HERO_TOPS.length];
}

export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function formatClockTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function safeExternalLink(url: string): void {
  void window.muify.openExternal(url).catch(() => undefined);
}

/** Open an external web page (source links, licences, documentation) through main's validator. */
export function safeWebLink(url: string | null | undefined): void {
  if (!url) return;
  void window.muify.openWebUrl(url).catch(() => undefined);
}

export const PROJECT_URL = 'https://github.com/muify/linux';
export const RELEASES_URL = 'https://github.com/muify/linux/releases';
export const ISSUES_URL = 'https://github.com/muify/linux/issues';
export const LICENSE_URL = 'https://github.com/muify/linux/blob/main/LICENSE';
