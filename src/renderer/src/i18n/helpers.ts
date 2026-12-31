import { accountPlanLabel } from '../../../shared/account';
import type { AccountError } from '../../../shared/account';
import { MAX_PLAYLIST_DESCRIPTION, MAX_PLAYLIST_NAME } from '../../../shared/playlists';
import type { Mix, Playlist, TrackSource } from '../../../shared/types';
import type { AppLanguage } from '../../../shared/i18n';
import { hasTranslationKey } from './core';
import type { TFunction, TranslationKey } from './core';

/** Boundary helpers that turn backend/validation English into localized UI text. */

export function playlistValidationMessage(
  t: TFunction,
  name: string,
  description = ''
): string | null {
  const cleanName = name.replace(/\s+/g, ' ').trim();
  if (cleanName.length === 0) return t('modal.validation.nameRequired');
  if (cleanName.length > MAX_PLAYLIST_NAME) {
    return t('modal.validation.nameTooLong', { max: MAX_PLAYLIST_NAME });
  }
  if (description.trim().length > MAX_PLAYLIST_DESCRIPTION) {
    return t('modal.validation.descriptionTooLong', { max: MAX_PLAYLIST_DESCRIPTION });
  }
  return null;
}

export function localizeUrlValidationError(t: TFunction, error: string | null | undefined): string {
  switch ((error ?? '').trim()) {
    case 'Only https:// links are supported.':
      return t('validation.url.httpsOnly');
    case "Links with embedded credentials aren't allowed.":
      return t('validation.url.credentials');
    case "Local network and private addresses aren't allowed.":
      return t('validation.url.private');
    default:
      return t('validation.url.invalid');
  }
}

export function localizeAccountError(
  t: TFunction,
  error: AccountError | null | undefined,
  fallbackKey: TranslationKey = 'account.error.generic'
): string {
  const code = typeof error?.code === 'string' ? error.code.trim().toLowerCase() : '';
  if (code) {
    const key = `account.error.${code}`;
    if (hasTranslationKey(key)) return t(key);
  }
  const message = typeof error?.message === 'string' ? error.message.trim() : '';
  if (message.length > 0) return message;
  return t(fallbackKey);
}

export function localizeAccountPlan(t: TFunction, plan: string | null | undefined): string {
  const label = accountPlanLabel(plan);
  if (label === 'Member') return t('sources.cloud.plan.member');
  if (label === 'Operator') return t('sources.cloud.plan.operator');
  return t('sources.cloud.plan.free');
}

const SOURCE_KEYS: Record<TrackSource, TranslationKey> = {
  local: 'common.source.local',
  cloud: 'common.source.cloud',
  spotify: 'common.source.spotify',
  telegram: 'common.source.telegram',
  archive: 'common.source.archive',
  direct: 'common.source.direct',
  torrent: 'common.source.torrent',
  catalog: 'common.source.catalog',
  import: 'common.source.import'
};

export function localizeSourceName(t: TFunction, source: string | null | undefined): string {
  if (!source) return t('common.source.local');
  const key = SOURCE_KEYS[source as TrackSource];
  return key ? t(key) : source;
}

const SYSTEM_PLAYLISTS: Record<string, { name: TranslationKey; description?: TranslationKey }> = {
  pl_recent_plays: {
    name: 'systemPlaylist.recentPlays',
    description: 'systemPlaylist.recentPlaysDescription'
  },
  pl_local_files: {
    name: 'systemPlaylist.localFiles',
    description: 'systemPlaylist.localFilesDescription'
  },
  pl_recently_downloaded: {
    name: 'systemPlaylist.recentlyDownloaded',
    description: 'systemPlaylist.recentlyDownloadedDescription'
  },
  pl_telegram_files: { name: 'systemPlaylist.telegramFiles' }
};

/** Localizes the display name/description of built-in system playlists. */
export function localizePlaylist(playlist: Playlist, t: TFunction): Playlist {
  const entry = playlist.system ? SYSTEM_PLAYLISTS[playlist.id] : undefined;
  if (!entry) return playlist;
  return {
    ...playlist,
    name: t(entry.name),
    description: entry.description ? t(entry.description) : playlist.description
  };
}

/** Localizes the generated "Made for you" mix title, description and subtitle. */
export function localizeMix(mix: Mix, t: TFunction, language: AppLanguage): Mix {
  if (mix.id === 'mix:liked') {
    const count = mix.trackIds.length;
    return {
      ...mix,
      title: t('mix.likedTitle'),
      description: t('mix.likedDescription'),
      subtitle: mix.subtitle === 'From your library'
        ? t('mix.fromLibrary')
        : t('mix.likedSubtitle', {
            songs: new Intl.NumberFormat(language === 'fa' ? 'fa-IR' : 'en-US').format(count)
          })
    };
  }
  if (mix.id === 'mix:library') {
    return {
      ...mix,
      title: t('mix.libraryTitle'),
      description: t('mix.libraryDescription'),
      subtitle: mix.subtitle === 'From your library' ? t('mix.fromLibrary') : mix.subtitle
    };
  }
  if (mix.id.startsWith('mix:genre:')) {
    const genre = mix.title.replace(/ Mix$/, '');
    return {
      ...mix,
      title: t('mix.genreTitle', { genre }),
      description: t('mix.genreDescription', { genre }),
      subtitle: mix.subtitle === 'From your library' ? t('mix.fromLibrary') : mix.subtitle
    };
  }
  return mix;
}

const PLAYBACK_PREFIX_RE = /^Couldn’t play “([^”]*)”\.\s*/;

const PLAYBACK_DETAIL_KEYS: Record<string, TranslationKey> = {
  'Connect to the cloud archive to stream this track, or download it to this computer.':
    'player.couldNotPlayConnectDetail',
  'This track has no audio in the cloud archive yet. Request it from the cloud archive or attach a file.':
    'player.couldNotPlayNoAudioDetail',
  'This song is metadata-only right now. Add audio from a file, the cloud archive, or Telegram.':
    'player.couldNotPlayMetadataDetail',
  'The file may be missing, damaged or in a format this system can’t play.': 'player.errorDamagedDetail',
  'The file may have moved or become unavailable.': 'player.errorMovedDetail',
  'This track could not be streamed from the cloud archive. Check your connection and try again.':
    'player.errorStreamDetail',
  'Web Audio is unavailable on this system.': 'player.errorWebAudioDetail',
  'Audio playback could not be initialized.': 'player.errorInitDetail',
  'This track contains no playable audio.': 'player.errorNoPlayableDetail',
  'This track contains no audible audio.': 'player.errorNoPlayableDetail',
  'The audio could not be loaded.': 'player.errorNoPlayableDetail'
};

function splitPlaybackMessage(message: string): { title: string | null; detail: string } {
  const match = message.match(PLAYBACK_PREFIX_RE);
  if (!match) return { title: null, detail: message.trim() };
  return { title: match[1], detail: message.slice(match[0].length).trim() };
}

export function localizePlaybackDetail(t: TFunction, message: string): string {
  const { detail } = splitPlaybackMessage(message);
  const key = PLAYBACK_DETAIL_KEYS[detail];
  return key ? t(key) : detail;
}

export function localizePlaybackError(t: TFunction, message: string): string {
  const { title, detail } = splitPlaybackMessage(message);
  const key = PLAYBACK_DETAIL_KEYS[detail];
  if (!key) return message;
  if (title === null) return t(key);
  return t('player.errorWithTitle', { title, detail: t(key) });
}
