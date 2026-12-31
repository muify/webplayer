import type { InstallInfo, InstallInstructions } from '../../../shared/update-core';
import type { AppLanguage } from '../../../shared/i18n';
import type { TFunction, TranslationKey } from './core';

/** Localizes main-process / backend strings at the renderer boundary. */

const EXACT_MESSAGES: Record<string, TranslationKey> = {
  // Cloud
  'The cloud archive rejected the API token. Reconnect your cloud archive.': 'backend.cloud.rejectedToken',
  "Couldn't reach the cloud archive.": 'backend.cloud.unreachable',
  'Cloud archive sync failed.': 'backend.cloud.syncFailed',
  'Cloud audio download failed.': 'backend.cloud.audioFailed',
  'Cloud request failed.': 'backend.cloud.requestFailed',
  'Cloud audio is not available for this track yet.': 'backend.cloud.audioUnavailable',
  'The cloud track id is invalid.': 'backend.cloud.invalidTrackId',
  'That cloud API token was rejected. Reconnect your cloud archive.': 'backend.cloud.rejectedToken',
  'The cloud archive returned an empty audio response.': 'backend.cloud.emptyAudio',
  'That cloud audio file is too large to download.': 'backend.cloud.audioTooLarge',
  'Enter a valid http(s) cloud archive URL.': 'backend.cloud.invalidConfig',
  'That cloud API token contains invalid characters.': 'backend.cloud.tokenInvalid',
  'Paste your cloud API token to connect.': 'backend.cloud.tokenMissing',
  'Invalid setting value.': 'backend.cloud.settingInvalid',
  'Stop the current sync before changing this setting.': 'backend.cloud.stopSyncFirst',
  'A cloud sync is already running.': 'backend.cloud.syncRunning',
  'Cloud archive is not enabled. Connect an archive in Settings → Music sources.': 'backend.cloud.notEnabled',
  'Connect your cloud archive first.': 'backend.cloud.notEnabled',
  'You’ve reached today’s streaming limit. It resets at midnight.': 'account.error.daily_stream_limit',
  'You’ve reached today’s download limit. It resets at midnight.': 'account.error.daily_download_limit',
  'You’ve reached today’s request limit. It resets at midnight.': 'account.error.daily_request_limit',
  'Your download allowance is used up.': 'account.error.download_quota',
  'This feature needs a Premium subscription.': 'account.error.plan_required',
  // Shared entity errors
  'That track is no longer in your library.': 'backend.cloud.trackMissing',
  'That album was not found in your library.': 'backend.cloud.albumMissing',
  'That artist was not found in your library.': 'backend.cloud.artistMissing',
  // Enrichment
  'No encyclopedia match was found.': 'backend.enrichment.noMatch',
  Cancelled: 'backend.enrichment.cancelled',
  'Tracklist failed.': 'backend.enrichment.tracklistFailed',
  'Artist enrichment failed.': 'backend.enrichment.artistFailed',
  "Couldn't load the complete tracklist. Check your connection and try again.": 'backend.enrichment.tracklistFailed',
  // Smart downloads
  'That track is already saved on this computer.': 'backend.download.alreadySaved',
  'Finding best audio match…': 'backend.download.finding',
  'Download complete.': 'backend.download.complete',
  'Download could not start.': 'backend.download.couldNotStart',
  // Telegram
  'Connect your Telegram bot first.': 'backend.telegram.error.notConnected',
  'Could not connect to Telegram.': 'backend.telegram.error.connectFailed',
  'Telegram sync is already running.': 'backend.telegram.error.syncRunning',
  // Main-process validation errors
  'Folder paths must be absolute paths.': 'backend.validation.absolutePaths',
  'Invalid folder path.': 'backend.validation.invalidFolder',
  'Provide between 1 and 32 folder paths.': 'backend.validation.tooManyFolders',
  'Torrents are off. Enable them in Settings → Cloud archive, Telegram & sources first.': 'backend.validation.torrentsOff',
  'Invalid cloud configuration.': 'backend.validation.invalidCloudConfig',
  'Enter a valid Cloud server URL.': 'backend.validation.invalidServerUrl',
  'Enter a valid email address.': 'backend.validation.enterEmail',
  'Enter a password.': 'backend.validation.enterPassword',
  'Paste your BotFather bot token.': 'backend.validation.botToken',
  'Paste your BotFather bot token first.': 'backend.validation.botTokenFirst',
  "That doesn't look like a BotFather token. It should be digits, a colon and the secret (for example 123456789:AA…).":
    'backend.validation.botTokenFormat',
  Unauthorized: 'backend.telegram.error.unauthorized',
  'Enter a valid Bot API server URL.': 'backend.validation.botServerUrl',
  'Enter a valid proxy URL.': 'backend.validation.proxyUrl',
  'No download link is available for this track.': 'backend.validation.noDownloadLink',
  'Enter a valid magnet link.': 'backend.validation.invalidMagnet',
  'Enter a valid .torrent link.': 'backend.validation.invalidTorrentLink',
  'Choose a .torrent file.': 'backend.validation.chooseTorrent',
  'That track is not part of this release.': 'backend.validation.trackNotInRelease',
  'That album is no longer in your library.': 'backend.cloud.albumMissing',
  'Search query is too long.': 'backend.validation.queryTooLong',
  'No setting to update was provided.': 'backend.validation.noSetting',
  'language must be fa or en.': 'backend.validation.invalidLanguage'
};

const CLOUD_PHASES: Record<string, TranslationKey> = {
  'Checking archive': 'backend.cloud.phase.checking',
  'Fetching artists': 'backend.cloud.phase.artists',
  'Fetching albums': 'backend.cloud.phase.albums',
  'Fetching tracks': 'backend.cloud.phase.tracks',
  Merging: 'backend.cloud.phase.merging'
};

const TELEGRAM_PHASES: Record<string, TranslationKey> = {
  'Checking bot': 'backend.telegram.phase.checking',
  Downloading: 'backend.telegram.phase.downloading',
  Importing: 'backend.telegram.phase.importing',
  'Reading updates': 'backend.telegram.phase.reading',
  'Reading more updates': 'backend.telegram.phase.readingMore'
};

const SIMPLE_MESSAGES: Record<string, TranslationKey> = {
  'Contacting the cloud archive…': 'backend.cloud.msg.contacting',
  'Cloud archive is up to date.': 'backend.cloud.upToDate',
  'Checking for new Telegram files…': 'backend.telegram.msg.checking',
  'Checking more Telegram updates…': 'backend.telegram.msg.checkingMore',
  'Connecting to Telegram…': 'backend.telegram.msg.connecting',
  'Up to date — no new audio': 'backend.telegram.upToDate'
};

function localizeBytesPart(
  t: TFunction,
  language: AppLanguage,
  part: string
): string {
  let match = part.match(/^\+(\d+) tracks, (\d+) updated, (\d+) artists, (\d+) albums$/);
  if (match) {
    return t('backend.cloud.partCounts', {
      added: match[1],
      updated: match[2],
      artists: match[3],
      albums: match[4]
    });
  }
  match = part.match(/^removed (\d+) unavailable cloud (track|tracks)$/);
  if (match) {
    return t(match[2] === 'track' ? 'backend.cloud.partRemoved.one' : 'backend.cloud.partRemoved.other', {
      count: match[1]
    });
  }
  match = part.match(/^downloaded (\d+) cloud audio (file|files)$/);
  if (match) {
    return t(match[2] === 'file' ? 'backend.cloud.partDownloaded.one' : 'backend.cloud.partDownloaded.other', {
      count: match[1]
    });
  }
  void language;
  return part;
}

function localizeCloudSummary(t: TFunction, language: AppLanguage, message: string): string | null {
  if (message === 'Cloud archive is up to date.') return t('backend.cloud.upToDate');
  if (message.startsWith('Cloud archive merged: ')) {
    const parts = message.slice('Cloud archive merged: '.length).split(' · ');
    return t('backend.cloud.merged', {
      parts: parts.map((part) => localizeBytesPart(t, language, part)).join(' · ')
    });
  }
  return null;
}

function localizeTelegramSummary(t: TFunction, message: string): string | null {
  if (message === 'Up to date — no new audio') return t('backend.telegram.upToDate');
  if (
    message.startsWith('Imported ') ||
    message.includes('over 20 MB waiting') ||
    message.includes('above the 2 GB Bot API limit') ||
    message.endsWith(' failed') ||
    message.includes('more updates pending')
  ) {
    const parts = message.split(' · ');
    const out: string[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const pending = part.match(/^(\d+) over 20 MB waiting — add a local Bot API server$/);
      if (pending) {
        out.push(t('backend.telegram.pendingLarge', { count: pending[1] }));
        continue;
      }
      const limit = part.match(/^(\d+) above the 2 GB Bot API limit$/);
      if (limit) {
        out.push(t('backend.telegram.above2GB', { count: limit[1] }));
        continue;
      }
      const failed = part.match(/^(\d+) failed$/);
      if (failed) {
        out.push(t('backend.telegram.failed', { count: failed[1] }));
        continue;
      }
      if (part === 'more updates pending — sync again') {
        out.push(t('backend.telegram.morePending'));
        continue;
      }
      const imported = part.match(/^Imported (\d+) (file|files?)( to Telegram Files)?$/);
      if (imported) {
        const sentence = t(imported[2].startsWith('file') && imported[2] !== 'files' ? 'backend.telegram.imported.one' : 'backend.telegram.imported.other', {
          count: imported[1]
        });
        out.push(imported[3] ? t('backend.telegram.toTelegramFiles', { text: sentence }) : sentence);
        continue;
      }
      if (part === 'to Telegram Files' && i > 0 && out.length > 0) {
        out[out.length - 1] = t('backend.telegram.toTelegramFiles', { text: out[out.length - 1] });
        continue;
      }
      if (/^\d+ over 20 MB waiting/.test(part)) {
        const count = part.match(/^(\d+)/)?.[1] ?? '';
        out.push(t('backend.telegram.pendingLarge', { count }));
        continue;
      }
      if (/^(\d+) failed/.test(part)) {
        out.push(t('backend.telegram.failed', { count: part.match(/^(\d+)/)?.[1] ?? '' }));
        continue;
      }
      out.push(part);
    }
    return out.join(' · ');
  }
  return null;
}

export function localizeCloudPhase(t: TFunction, phase: string): string {
  const key = CLOUD_PHASES[phase.trim()];
  return key ? t(key) : phase;
}

export function localizeCloudProgressMessage(
  t: TFunction,
  language: AppLanguage,
  message: string
): string {
  const exact = SIMPLE_MESSAGES[message.trim()];
  if (exact) return t(exact);
  if (message.startsWith('Fetching archive artists…')) {
    return t('backend.cloud.msg.artists', { progress: message.slice('Fetching archive artists…'.length).trim() });
  }
  if (message.startsWith('Fetching archive albums…')) {
    return t('backend.cloud.msg.albums', { progress: message.slice('Fetching archive albums…'.length).trim() });
  }
  if (message.startsWith('Fetching archive tracks…')) {
    return t('backend.cloud.msg.tracks', { progress: message.slice('Fetching archive tracks…'.length).trim() });
  }
  const merging = message.match(/^Merging (.+) tracks into your library…$/);
  if (merging) return t('backend.cloud.msg.merging', { count: merging[1] });
  void language;
  return message;
}

export function localizeTelegramPhase(t: TFunction, phase: string): string {
  const key = TELEGRAM_PHASES[phase.trim()];
  return key ? t(key) : phase;
}

export function localizeTelegramProgressMessage(t: TFunction, message: string): string {
  const exact = SIMPLE_MESSAGES[message.trim()];
  if (exact) return t(exact);
  let match = message.match(/^Downloading “(.*)”…$/);
  if (match) return t('backend.telegram.msg.downloading', { name: match[1] });
  match = message.match(/^Imported “(.*)”$/);
  if (match) return t('backend.telegram.msg.imported', { name: match[1] });
  match = message.match(/^Couldn't import “(.*)”$/);
  if (match) return t('backend.telegram.msg.importFailed', { name: match[1] });
  match = message.match(/^Retrying “(.*)”…$/);
  if (match) return t('backend.telegram.msg.retrying', { name: match[1] });
  match = message.match(/^“(.*)” is above the 2 GB Bot API limit$/);
  if (match) return t('backend.telegram.msg.above2GB', { name: match[1] });
  match = message.match(/^Kept “(.*)” pending — over 20 MB$/);
  if (match) return t('backend.telegram.msg.pendingLarge', { name: match[1] });
  return message;
}

export function localizeEnrichmentPhase(t: TFunction, phase: string): string {
  if (phase === 'Enriching artist') return t('backend.enrichment.phase.artist');
  if (phase === 'Loading complete tracklist') return t('backend.enrichment.phase.tracklist');
  return phase;
}

export function localizeBackendMessage(
  t: TFunction,
  language: AppLanguage,
  message: string | null | undefined
): string {
  if (!message) return '';
  const trimmed = message.trim();
  const exactKey = EXACT_MESSAGES[trimmed];
  if (exactKey) return t(exactKey);
  const cloud = localizeCloudSummary(t, language, trimmed);
  if (cloud) return cloud;
  const telegram = localizeTelegramSummary(t, trimmed);
  if (telegram) return telegram;
  const progressCloud = localizeCloudProgressMessage(t, language, trimmed);
  if (progressCloud !== trimmed) return progressCloud;
  const progressTelegram = localizeTelegramProgressMessage(t, trimmed);
  if (progressTelegram !== trimmed) return progressTelegram;
  if (trimmed.startsWith('Downloading from ') && trimmed.endsWith('…')) {
    return t('backend.download.fromSource', { source: trimmed.slice('Downloading from '.length, -1) });
  }
  if (trimmed.startsWith('Cloud audio download failed (')) {
    const status = trimmed.match(/\((\d+)\)/)?.[1] ?? '';
    return t('backend.cloud.audioFailedHttp', { status });
  }
  if (trimmed.startsWith('That cloud API token')) return t('backend.cloud.rejectedToken');
  if (trimmed.startsWith('Cloud archive is not enabled')) return t('backend.cloud.notEnabled');
  return message;
}

const UPDATE_ERROR_EXACT: Record<string, TranslationKey> = {
  'No releases have been published yet. Check back soon.': 'updateError.noReleases',
  'GitHub’s request limit was reached. Please try again in a little while.': 'updateError.rateLimit',
  'There is no update ready to download. Check for updates first.': 'updateError.noUpdateToDownload',
  'The update download was redirected to an untrusted host and was stopped.': 'updateError.untrustedHost',
  'The download response was empty.': 'updateError.emptyResponse',
  'The update file is larger than the safety limit and was not downloaded.': 'updateError.fileTooLarge',
  'The update download exceeded the expected file size and was stopped.': 'updateError.exceededSize',
  'The downloaded update was empty.': 'updateError.emptyDownload',
  'The update download was incomplete. Please try again.': 'updateError.incomplete',
  'The checksum download was redirected to an untrusted host.': 'updateError.checksumUntrusted',
  'Checksum file was unexpectedly large.': 'updateError.checksumTooLarge',
  'The published checksum file could not be read.': 'updateError.checksumUnreadable',
  'Couldn’t download the checksum file for verification.': 'updateError.checksumDownloadFailed',
  'Muify couldn’t read the downloaded file to verify it.': 'updateError.checksumReadFailed',
  'The downloaded update did not match its published SHA-256 checksum. The file was removed.':
    'updateError.checksumMismatch',
  'There is no downloaded update ready to install.': 'updateError.noDownloadedUpdate',
  'The downloaded update file is no longer available. Please download it again.': 'updateError.downloadedGone',
  'The downloaded update file is invalid. Please download it again.': 'updateError.downloadedInvalid',
  'This update could not be verified against a published SHA-256 checksum, so it was not installed.':
    'updateError.unverified',
  'Muify could not determine where to place the updated AppImage.': 'updateError.noAppImagePlan',
  'The update staging file was not created safely.': 'updateError.stagingUnsafe',
  'Muify doesn’t have permission to replace the AppImage in its current folder. Move the AppImage to a writable folder or install the .deb package instead.':
    'updateError.permission',
  'The AppImage could not be replaced. Your existing version is unchanged.': 'updateError.replaceFailed',
  'The update asset has an unsafe file name.': 'updateError.unsafeFileName',
  'GitHub took too long to respond. Check your connection and try again.': 'updateError.githubTimeout',
  'Couldn’t reach GitHub. Check your internet connection and try again.': 'updateError.githubUnreachable'
};

export function localizeUpdateError(t: TFunction, message: string | null | undefined): string {
  if (!message) return '';
  const trimmed = message.trim();
  const exact = UPDATE_ERROR_EXACT[trimmed];
  if (exact) return t(exact);
  let match = trimmed.match(/^(.+) was unexpectedly large\.$/);
  if (match) return t('updateError.payloadTooLarge', { label: match[1] });
  match = trimmed.match(/^GitHub returned a (.+) that Muify could not read\.$/);
  if (match) return t('updateError.payloadUnreadable', { label: match[1] });
  match = trimmed.match(/^GitHub returned an unexpected response \(HTTP (\d+)\)\.$/);
  if (match) return t('updateError.http', { status: match[1] });
  match = trimmed.match(/^The download failed \(HTTP (\d+)\)\. Please try again\.$/);
  if (match) return t('updateError.downloadHttp', { status: match[1] });
  match = trimmed.match(/^Checksum download failed \(HTTP (\d+)\)\.$/);
  if (match) return t('updateError.checksumHttp', { status: match[1] });
  return message;
}

export function localizeInstallMessage(t: TFunction, message: string | null | undefined): string {
  if (!message) return '';
  if (message === 'The update was installed. Muify will restart in a moment.') {
    return t('updateInstall.installed');
  }
  if (message === 'The Debian package is ready. Install it with the command below, then relaunch Muify.') {
    return t('updateInstall.debReady');
  }
  if (message === 'The new AppImage is ready. Make it executable and run it to use the update.') {
    return t('updateInstall.appImageReady');
  }
  return message;
}

export function localizeInstallInstructions(
  t: TFunction,
  kind: 'deb' | 'appimage',
  instructions: InstallInstructions | null
): InstallInstructions | null {
  if (!instructions) return null;
  if (kind === 'deb') {
    return {
      ...instructions,
      title: t('updateInstall.debTitle'),
      steps: [t('updateInstall.debStep1'), t('updateInstall.debStep2'), t('updateInstall.debStep3')]
    };
  }
  return {
    ...instructions,
    title: t('updateInstall.appImageTitle'),
    steps: [t('updateInstall.appImageStep1'), t('updateInstall.appImageStep2'), t('updateInstall.appImageStep3')]
  };
}

export function localizeInstallInfo(t: TFunction, install: InstallInfo): InstallInfo {
  return {
    ...install,
    message: localizeInstallMessage(t, install.message),
    instructions: localizeInstallInstructions(t, install.kind, install.instructions)
  };
}
