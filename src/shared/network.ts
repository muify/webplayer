/** Network URL helpers shared by direct links and remote sources. */

export interface UrlValidationResult {
  ok: boolean;
  url?: string;
  error?: string;
}

export function isPrivateHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().trim().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return true;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split('.').map(Number);
    if (parts.some((part) => part > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1') return true;
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80') || host.startsWith('::ffff:')) return true;
  return false;
}

export function validateHttpsUrl(raw: string): UrlValidationResult {
  if (typeof raw !== 'string') return { ok: false, error: 'Enter a valid https:// audio link.' };
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4096 || /\s/.test(trimmed)) {
    return { ok: false, error: 'Enter a valid https:// audio link.' };
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid https:// audio link.' };
  }
  if (url.protocol !== 'https:') return { ok: false, error: 'Only https:// links are supported.' };
  if (url.username || url.password) return { ok: false, error: "Links with embedded credentials aren't allowed." };
  if (!url.hostname || isPrivateHostname(url.hostname)) {
    return { ok: false, error: "Local network and private addresses aren't allowed." };
  }
  url.hash = '';
  return { ok: true, url: url.toString() };
}
