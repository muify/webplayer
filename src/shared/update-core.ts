import { PROJECT_URL } from './types';

/**
 * Pure update logic: SemVer parsing/comparison, GitHub release validation,
 * release-asset selection, checksum parsing and update path planning.
 * No Node, DOM or Electron APIs are used here so the logic is fully testable
 * and shared with the renderer.
 */

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: Array<string | number>;
  build: string[];
}

const SEMVER_RE =
  /^[vV]?\s*(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

/** Parse a SemVer 2.0.0 string. A single leading `v`/`V` is accepted. */
export function parseSemver(input: string): SemVer | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 128) return null;
  const match = SEMVER_RE.exec(trimmed);
  if (!match) return null;
  const [, major, minor, patch, pre, build] = match;
  const prerelease: Array<string | number> = [];
  if (pre) {
    for (const rawPart of pre.split('.')) {
      if (rawPart.length === 0) return null;
      if (/^\d+$/.test(rawPart)) {
        if (rawPart.length > 1 && rawPart.startsWith('0')) return null;
        const num = Number(rawPart);
        if (!Number.isSafeInteger(num)) return null;
        prerelease.push(num);
      } else {
        prerelease.push(rawPart);
      }
    }
  }
  const buildParts = build ? build.split('.') : [];
  if (buildParts.some((part) => part.length === 0)) return null;
  const majorNum = Number(major);
  const minorNum = Number(minor);
  const patchNum = Number(patch);
  if (![majorNum, minorNum, patchNum].every((n) => Number.isSafeInteger(n))) return null;
  return { major: majorNum, minor: minorNum, patch: patchNum, prerelease, build: buildParts };
}

export function formatSemver(version: SemVer): string {
  const core = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease.length > 0 ? `${core}-${version.prerelease.join('.')}` : core;
}

function compareIdentifiers(a: string | number, b: string | number): number {
  const aNum = typeof a === 'number';
  const bNum = typeof b === 'number';
  if (aNum && bNum) return a === b ? 0 : a < b ? -1 : 1;
  if (aNum) return -1;
  if (bNum) return 1;
  const as = String(a);
  const bs = String(b);
  return as === bs ? 0 : as < bs ? -1 : 1;
}

/** SemVer precedence comparison (-1, 0, 1). Build metadata is ignored. */
export function compareSemver(a: SemVer, b: SemVer): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i += 1) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const cmp = compareIdentifiers(ai, bi);
    if (cmp !== 0) return cmp;
  }
  return 0;
}

/** Compare two version strings. Returns null if either is not valid SemVer. */
export function compareVersionStrings(a: string, b: string): number | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  return compareSemver(pa, pb);
}

/** True when `candidate` is a strictly newer SemVer than `current`. */
export function isNewerVersion(candidate: string | SemVer, current: string | SemVer): boolean {
  const c = typeof candidate === 'string' ? parseSemver(candidate) : candidate;
  const cur = typeof current === 'string' ? parseSemver(current) : current;
  if (!c || !cur) return false;
  return compareSemver(c, cur) > 0;
}

export type UpdateAssetKind = 'appimage' | 'deb';

export interface ReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
  contentType: string | null;
  digest: string | null;
}

export interface ReleaseInfo {
  tag: string;
  version: SemVer;
  versionString: string;
  title: string;
  notes: string;
  publishedAt: string;
  htmlUrl: string;
  assets: ReleaseAsset[];
}

export type UpdateStatus = 'available' | 'up-to-date' | 'ignored';

export type UpdateReason =
  | 'draft'
  | 'prerelease'
  | 'invalid-release'
  | 'invalid-version'
  | 'no-compatible-asset'
  | 'invalid-current-version';

export interface UpdateCheckResult {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion: string | null;
  release: ReleaseInfo | null;
  asset: ReleaseAsset | null;
  kind: UpdateAssetKind | null;
  reason: UpdateReason | null;
}

/** Only GitHub-hosted HTTPS URLs are accepted for update downloads. */
export function isTrustedDownloadUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  const host = url.hostname.toLowerCase();
  return (
    host === 'github.com' ||
    host === 'api.github.com' ||
    host === 'objects.githubusercontent.com' ||
    host === 'release-assets.githubusercontent.com' ||
    host === 'github-releases.githubusercontent.com'
  );
}

/** Validate an asset file name: a single safe path segment, never a traversal. */
export function sanitizeAssetFileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (name.length === 0 || name.length > 200) return null;
  if (name === '.' || name === '..') return null;
  if (/[/\\\0]/.test(name)) return null;
  if (/[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

function parseAsset(raw: unknown): ReleaseAsset | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const name = sanitizeAssetFileName(record.name);
  if (!name) return null;
  if (typeof record.browser_download_url !== 'string' || !isTrustedDownloadUrl(record.browser_download_url)) {
    return null;
  }
  const size =
    typeof record.size === 'number' && Number.isFinite(record.size) && record.size >= 0
      ? Math.trunc(record.size)
      : 0;
  const contentType = typeof record.content_type === 'string' ? record.content_type : null;
  const digest = typeof record.digest === 'string' ? record.digest : null;
  return { name, size, downloadUrl: record.browser_download_url, contentType, digest };
}

export function assetKindForName(name: string): UpdateAssetKind | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.appimage')) return 'appimage';
  if (lower.endsWith('.deb')) return 'deb';
  return null;
}

function isForeignArchitectureName(name: string): boolean {
  return /(?:^|[^a-z0-9])(arm64|aarch64|armv7|armhf|armel|arm|ppc64le|s390x|riscv64)(?=[^a-z0-9]|$)/i.test(name);
}

/** Prefer x64 `.AppImage`, then x64 `.deb`. Checksum files and foreign arches never match. */
export function chooseReleaseAsset(
  assets: readonly ReleaseAsset[]
): { asset: ReleaseAsset; kind: UpdateAssetKind } | null {
  const compatible = assets.filter((asset) => !isForeignArchitectureName(asset.name));
  const appImages = compatible.filter((asset) => assetKindForName(asset.name) === 'appimage');
  if (appImages.length > 0) return { asset: appImages[0], kind: 'appimage' };
  const debs = compatible.filter((asset) => assetKindForName(asset.name) === 'deb');
  if (debs.length > 0) return { asset: debs[0], kind: 'deb' };
  return null;
}

function fallbackReleaseUrl(tag: string): string {
  const safeTag = encodeURIComponent(tag);
  return `${PROJECT_URL}/releases/tag/${safeTag}`;
}

/**
 * Validate and normalize a GitHub release payload. Drafts, prereleases and
 * malformed payloads are discarded (returns null).
 */
export function parseReleasePayload(raw: unknown): ReleaseInfo | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (record.draft === true || record.prerelease === true) return null;
  if (typeof record.tag_name !== 'string') return null;
  const version = parseSemver(record.tag_name);
  if (!version) return null;
  const tag = record.tag_name.trim();
  const versionString = formatSemver(version);
  const title =
    typeof record.name === 'string' && record.name.trim().length > 0 ? record.name.trim() : `Muify v${versionString}`;
  const notes = typeof record.body === 'string' ? record.body : '';
  const publishedAt =
    typeof record.published_at === 'string' && !Number.isNaN(Date.parse(record.published_at))
      ? record.published_at
      : '';
  let htmlUrl = fallbackReleaseUrl(tag);
  if (typeof record.html_url === 'string') {
    try {
      const parsed = new URL(record.html_url);
      if (parsed.protocol === 'https:') htmlUrl = parsed.toString();
    } catch {
      // keep fallback
    }
  }
  const rawAssets = Array.isArray(record.assets) ? record.assets : [];
  const assets: ReleaseAsset[] = [];
  for (const item of rawAssets) {
    const asset = parseAsset(item);
    if (asset) assets.push(asset);
  }
  return { tag, version, versionString, title, notes, publishedAt, htmlUrl, assets };
}

/**
 * Evaluate a GitHub "latest release" payload against the running version.
 * Draft/prerelease releases are ignored. An asset is required for status
 * `available`: AppImage is preferred over deb.
 */
export function evaluateRelease(currentVersion: string, raw: unknown): UpdateCheckResult {
  const current = parseSemver(currentVersion);
  if (!current) {
    return {
      status: 'ignored',
      currentVersion,
      latestVersion: null,
      release: null,
      asset: null,
      kind: null,
      reason: 'invalid-current-version'
    };
  }
  if (typeof raw !== 'object' || raw === null) {
    return {
      status: 'ignored',
      currentVersion,
      latestVersion: null,
      release: null,
      asset: null,
      kind: null,
      reason: 'invalid-release'
    };
  }
  const record = raw as Record<string, unknown>;
  if (record.draft === true) {
    return { status: 'ignored', currentVersion, latestVersion: null, release: null, asset: null, kind: null, reason: 'draft' };
  }
  if (record.prerelease === true) {
    return {
      status: 'ignored',
      currentVersion,
      latestVersion: null,
      release: null,
      asset: null,
      kind: null,
      reason: 'prerelease'
    };
  }
  const release = parseReleasePayload(raw);
  if (!release) {
    return {
      status: 'ignored',
      currentVersion,
      latestVersion: null,
      release: null,
      asset: null,
      kind: null,
      reason: 'invalid-version'
    };
  }
  if (release.version.prerelease.length > 0) {
    return {
      status: 'ignored',
      currentVersion,
      latestVersion: null,
      release,
      asset: null,
      kind: null,
      reason: 'prerelease'
    };
  }
  if (compareSemver(release.version, current) <= 0) {
    return {
      status: 'up-to-date',
      currentVersion: formatSemver(current),
      latestVersion: release.versionString,
      release,
      asset: null,
      kind: null,
      reason: null
    };
  }
  const chosen = chooseReleaseAsset(release.assets);
  if (!chosen) {
    return {
      status: 'ignored',
      currentVersion: formatSemver(current),
      latestVersion: release.versionString,
      release,
      asset: null,
      kind: null,
      reason: 'no-compatible-asset'
    };
  }
  return {
    status: 'available',
    currentVersion: formatSemver(current),
    latestVersion: release.versionString,
    release,
    asset: chosen.asset,
    kind: chosen.kind,
    reason: null
  };
}

const CHECKSUM_CANDIDATE_NAMES = ['sha256sums.txt', 'sha256sums', 'sha256sums.txt.sha256', 'checksums.txt'];

/**
 * Find the checksum asset for a downloaded asset. Per-asset `<name>.sha256`
 * files take precedence; release-wide checksum lists are used as a fallback.
 */
export function findChecksumAsset(assets: readonly ReleaseAsset[], targetAssetName: string): ReleaseAsset | null {
  const target = targetAssetName.toLowerCase();
  const byLowerName = new Map<string, ReleaseAsset>();
  for (const asset of assets) byLowerName.set(asset.name.toLowerCase(), asset);
  const exactCandidates = [`${target}.sha256`, `${target}.sha256sum`];
  for (const candidate of exactCandidates) {
    const found = byLowerName.get(candidate);
    if (found) return found;
  }
  for (const candidate of CHECKSUM_CANDIDATE_NAMES) {
    const found = byLowerName.get(candidate);
    if (found) return found;
  }
  // Accept a `.sha256` asset that is clearly derived from this exact target
  // name (e.g. `<target>.sha256.txt`). Never borrow another package's checksum.
  for (const asset of assets) {
    const lower = asset.name.toLowerCase();
    if (lower.endsWith('.sha256') && lower.startsWith(`${target}.`)) return asset;
  }
  return null;
}

/** Parse GitHub's `digest` field (`sha256:<hex>`), if present. */
export function parseDigest(digest: unknown): string | null {
  if (typeof digest !== 'string') return null;
  const match = /^sha256:([a-fA-F0-9]{64})$/i.exec(digest.trim());
  return match ? match[1].toLowerCase() : null;
}

function baseNameOf(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] ?? filePath;
}

/**
 * Extract a SHA-256 hex digest from a checksum file. Supports `sha256sum`
 * output (`<hex>  <file>`, `<hex> *<file>`) and bare hex lines. When a file
 * name is given, a matching line wins; a single-hash file is accepted too.
 */
export function parseChecksumText(text: string, expectedFileName?: string): string | null {
  if (typeof text !== 'string') return null;
  const entries: Array<{ hash: string; name: string | null }> = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) continue;
    const bare = /^([a-fA-F0-9]{64})$/.exec(line);
    if (bare) {
      entries.push({ hash: bare[1].toLowerCase(), name: null });
      continue;
    }
    const withName = /^([a-fA-F0-9]{64})\s+[* ]?(.+)$/.exec(line);
    if (withName) {
      entries.push({ hash: withName[1].toLowerCase(), name: withName[2].trim() });
    }
  }
  if (entries.length === 0) return null;
  if (expectedFileName) {
    const expected = baseNameOf(expectedFileName);
    const matched = entries.find((entry) => entry.name !== null && baseNameOf(entry.name) === expected);
    if (matched) return matched.hash;
    // Some publishers name the checksum line after the file inside a folder.
    const matchedSuffix = entries.find((entry) => entry.name !== null && entry.name.endsWith(expected));
    if (matchedSuffix) return matchedSuffix.hash;
    if (entries.length === 1) return entries[0].hash;
    return null;
  }
  return entries[0].hash;
}

export function trimTrailingSlashes(input: string): string {
  if (input === '/') return '/';
  return input.replace(/\/+$/, '');
}

/** Directory where downloads are stored: `<userData>/updates`. */
export function updatesDirectory(userDataDir: string): string {
  return `${trimTrailingSlashes(userDataDir)}/updates`;
}

/**
 * Path of a downloaded asset inside `<userData>/updates`. Returns null when the
 * asset name is unsafe or the joined path would escape the updates directory.
 */
export function downloadTargetPath(userDataDir: string, assetName: string): string | null {
  const safeName = sanitizeAssetFileName(assetName);
  if (!safeName) return null;
  const dir = updatesDirectory(userDataDir);
  const result = `${dir}/${safeName}`;
  if (result !== `${dir}/${safeName}` || !result.startsWith(`${dir}/`)) return null;
  return result;
}

function posixDirname(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  if (idx < 0) return '.';
  if (idx === 0) return '/';
  return filePath.slice(0, idx);
}

function posixBasename(filePath: string): string {
  const trimmed = trimTrailingSlashes(filePath);
  const idx = trimmed.lastIndexOf('/');
  return idx < 0 ? trimmed : trimmed.slice(idx + 1);
}

export interface AppImageInstallPlan {
  targetPath: string;
  stagingPath: string;
  backupPath: string;
}

/**
 * Plan an atomic AppImage replacement. The staging file lives next to the
 * running AppImage so `rename(2)` is atomic on the same filesystem.
 *
 * The path does not need an `.AppImage` suffix: the one-command installer puts
 * the AppImage at `~/.local/bin/muify`, and the AppImage runtime sets
 * `APPIMAGE` to that exact path. `nonce` adds unpredictability to the staging
 * name so a shared-writable directory cannot pre-plant a symlink.
 */
export function planAppImageInstall(appImagePath: string, pid: number, nonce = ''): AppImageInstallPlan | null {
  if (typeof appImagePath !== 'string' || !appImagePath.startsWith('/') || appImagePath.length > 4096) return null;
  // Any extensionless executable path is allowed (install.sh uses ~/.local/bin/muify), but
  // never treat a package archive as an AppImage.
  if (/\.(deb|rpm|tar|tgz|zip|7z)$/i.test(appImagePath) || /\.tar\.(gz|xz|bz2|zst)$/i.test(appImagePath)) return null;
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const targetPath = trimTrailingSlashes(appImagePath);
  const base = posixBasename(targetPath);
  if (base.length === 0 || base === '.' || base === '..') return null;
  const dir = posixDirname(targetPath);
  const prefix = dir === '/' ? '' : dir;
  const safeNonce = typeof nonce === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(nonce) ? `-${nonce}` : '';
  return {
    targetPath,
    stagingPath: `${prefix}/.${base}.muify-update-${pid}${safeNonce}.part`,
    backupPath: `${prefix}/.${base}.muify-previous-${pid}${safeNonce}`
  };
}

export interface InstallInstructions {
  title: string;
  command: string;
  steps: string[];
}

/** Quote a path for a POSIX shell command in a readable, copy-safe way. */
export function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Human instructions for installing an update that cannot self-replace. */
export function installInstructions(kind: UpdateAssetKind, filePath: string): InstallInstructions {
  const quoted = shellQuote(filePath);
  if (kind === 'deb') {
    return {
      title: 'Install the Debian package',
      command: `sudo apt install ${quoted}`,
      steps: [
        'Open a terminal and run the command below.',
        'Enter your password when apt asks for it.',
        'Launch Muify again from your applications menu. Your library and playlists stay in place.'
      ]
    };
  }
  return {
    title: 'Run the new AppImage',
    command: `chmod +x ${quoted} && ${quoted}`,
    steps: [
      'Make the downloaded AppImage executable and run it from a terminal, or mark it executable in your file manager.',
      'Optionally move it over your existing AppImage.',
      'Your library, playlists and settings stay in place.'
    ]
  };
}

export type DownloadStatus = 'downloading' | 'verifying' | 'ready' | 'error';

export interface DownloadInfo {
  status: DownloadStatus;
  fileName: string;
  kind: UpdateAssetKind;
  received: number;
  total: number;
  percent: number;
  verified: boolean;
  filePath: string | null;
  error: string | null;
}

export type InstallAction = 'replaced' | 'revealed';

export interface InstallInfo {
  action: InstallAction;
  kind: UpdateAssetKind;
  filePath: string;
  message: string;
  instructions: InstallInstructions | null;
}

/** Automatic update checks run at most once per 24 hours. */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Whether an automatic (non-manual) update check may run now. Disabled checks
 * never run; a missing/invalid timestamp counts as due; a clock that moved
 * backwards is treated as due rather than silently suppressing checks.
 */
export function isAutomaticUpdateCheckDue(
  enabled: boolean,
  lastCheckAt: number | null | undefined,
  now: number
): boolean {
  if (!enabled) return false;
  if (typeof lastCheckAt !== 'number' || !Number.isFinite(lastCheckAt)) return true;
  const elapsed = now - lastCheckAt;
  return elapsed < 0 || elapsed >= UPDATE_CHECK_INTERVAL_MS;
}

/**
 * Whether the bottom update prompt should be visible for an available version.
 * Blank versions never prompt; dismissing a version keeps it hidden while a
 * different (newer) version prompts again.
 */
export function shouldShowUpdatePrompt(
  availableVersion: string | null | undefined,
  dismissedVersion: string | null | undefined
): boolean {
  const available = typeof availableVersion === 'string' ? availableVersion.trim() : '';
  if (!available) return false;
  const dismissed = typeof dismissedVersion === 'string' ? dismissedVersion.trim() : '';
  return available !== dismissed;
}

/** Default swipe distance (px) that dismisses the update prompt. */
const SWIPE_DISTANCE_THRESHOLD = 56;
/** Default fling velocity (px/s) that dismisses the update prompt. */
const SWIPE_FLING_THRESHOLD = 520;

export interface UpdateSwipeGesture {
  offsetX: number;
  offsetY: number;
  velocityX: number;
  velocityY: number;
  distanceThreshold?: number;
  flingThreshold?: number;
}

/**
 * Decide whether a swipe gesture on the update prompt should dismiss it.
 * Horizontal drags count in either direction; vertical dismissal requires a
 * downward drag (`offsetY > 0`), so upward drags and upward flings never
 * dismiss. Both distance (px) and fling velocity (px/s) are compared against
 * their thresholds. Accepts positional values or a single gesture object.
 */
export function shouldDismissUpdateSwipe(gesture: UpdateSwipeGesture): boolean;
export function shouldDismissUpdateSwipe(
  offsetX: number,
  offsetY: number,
  velocityX: number,
  velocityY: number,
  distanceThreshold?: number,
  flingThreshold?: number
): boolean;
export function shouldDismissUpdateSwipe(
  input: number | UpdateSwipeGesture,
  offsetY?: number,
  velocityX?: number,
  velocityY?: number,
  distanceThreshold = SWIPE_DISTANCE_THRESHOLD,
  flingThreshold = SWIPE_FLING_THRESHOLD
): boolean {
  let offsetX: number;
  let verticalOffset: number;
  let horizontalVelocity: number;
  let verticalVelocity: number;
  let distance: number;
  let fling: number;
  if (typeof input === 'object' && input !== null) {
    offsetX = input.offsetX;
    verticalOffset = input.offsetY;
    horizontalVelocity = input.velocityX;
    verticalVelocity = input.velocityY;
    distance = input.distanceThreshold ?? SWIPE_DISTANCE_THRESHOLD;
    fling = input.flingThreshold ?? SWIPE_FLING_THRESHOLD;
  } else {
    offsetX = input;
    verticalOffset = offsetY ?? Number.NaN;
    horizontalVelocity = velocityX ?? Number.NaN;
    verticalVelocity = velocityY ?? Number.NaN;
    distance = distanceThreshold;
    fling = flingThreshold;
  }
  if (
    !Number.isFinite(offsetX) ||
    !Number.isFinite(verticalOffset) ||
    !Number.isFinite(horizontalVelocity) ||
    !Number.isFinite(verticalVelocity) ||
    !Number.isFinite(distance) ||
    !Number.isFinite(fling)
  ) {
    return false;
  }
  const horizontalDismiss = Math.abs(offsetX) >= distance || Math.abs(horizontalVelocity) >= fling;
  const downwardDismiss =
    verticalOffset > 0 && (verticalOffset >= distance || verticalVelocity >= fling);
  return horizontalDismiss || downwardDismiss;
}

/** State of the update subsystem as shown in Settings. */
export interface UpdateUiState {
  currentVersion: string;
  checking: boolean;
  checkedAt: number | null;
  result: UpdateCheckResult | null;
  error: string | null;
  download: DownloadInfo | null;
  install: InstallInfo | null;
  appImagePath: string | null;
}
