import { countTracks } from '../../../shared/library';
import type { LibraryTab, Playlist } from '../../../shared/types';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { useUI } from '../state/ui';
import { cx } from '../utils';
import { useI18n } from '../i18n';
import type { AppLanguage, TFunction } from '../i18n';
import { formatLocalLongDuration, formatNumber, songCountLabel } from '../i18n/format';
import { localizePlaylist } from '../i18n/helpers';
import { CoverArt } from './CoverArt';
import { DownloadIcon, FolderPlusIcon, HomeIcon, LibraryIcon, MoreIcon, PinIcon, PlusIcon, SearchIcon } from './Icons';
import { usePlaylistMenu } from './menus';

function scanLabel(t: TFunction, phase: string): string {
  switch (phase) {
    case 'discovering':
      return t('nav.scan.discovering');
    case 'reading':
      return t('nav.scan.reading');
    case 'saving':
      return t('nav.scan.saving');
    default:
      return t('nav.scan.scanning');
  }
}

export function Sidebar() {
  const { route, navigate } = useNavigation();
  const { t, language } = useI18n();
  const libraryTabs: Array<{ tab: LibraryTab; label: string }> = [
    { tab: 'playlists', label: t('library.tab.playlists') },
    { tab: 'albums', label: t('library.tab.albums') },
    { tab: 'artists', label: t('library.tab.artists') }
  ];
  const {
    playlists,
    tracksById,
    likedCount,
    stats,
    addFolders,
    isAddingFolder,
    coverIdsForPlaylist,
    settings
  } = useLibrary();
  const { scan, isScanning, downloads } = useActivity();
  const { openModal } = useUI();
  const { openAt: openPlaylistMenuAt, openFromButton: openPlaylistMenuFromButton } = usePlaylistMenu();

  const libraryActive =
    route.name === 'library' ||
    route.name === 'playlist' ||
    route.name === 'album' ||
    route.name === 'artist' ||
    route.name === 'collection' ||
    route.name === 'liked';
  const activeDownloads = downloads.filter((task) => task.status === 'downloading' || task.status === 'queued').length;

  const scanPercent =
    scan && scan.phase === 'reading' && scan.total > 0
      ? Math.round((scan.processed / scan.total) * 100)
      : scan && (scan.phase === 'saving' || scan.phase === 'done')
        ? 100
        : 0;

  const handleCreate = () => openModal({ type: 'createPlaylist' });
  const handleAddMusic = () => {
    if (!isAddingFolder) void addFolders();
  };

  return (
    <aside className="sidebar panel" aria-label={t('nav.sidebarLabel')}>
      <button type="button" className="brand" onClick={() => navigate({ name: 'home' })} aria-label={t('nav.brandHome')}>
        <img className="brand__icon" src="./icons/muify-icon.svg" alt="" width={30} height={30} draggable={false} />
        <span className="brand__word">Muify</span>
      </button>

      <nav className="side-nav" aria-label={t('nav.primary')}>
        <button
          type="button"
          className={cx('side-nav__item', route.name === 'home' && 'is-active')}
          onClick={() => navigate({ name: 'home' })}
          aria-current={route.name === 'home' ? 'page' : undefined}
          title={t('nav.home')}
        >
          <HomeIcon size={24} />
          <span className="side-label">{t('nav.home')}</span>
        </button>
        <button
          type="button"
          className={cx('side-nav__item', route.name === 'search' && 'is-active')}
          onClick={() => navigate({ name: 'search' })}
          aria-current={route.name === 'search' ? 'page' : undefined}
          title={t('nav.search')}
        >
          <SearchIcon size={24} />
          <span className="side-label">{t('nav.search')}</span>
        </button>
        <button
          type="button"
          className={cx('side-nav__item', libraryActive && 'is-active')}
          onClick={() => navigate({ name: 'library' })}
          aria-current={libraryActive ? 'page' : undefined}
          title={t('nav.library')}
        >
          <LibraryIcon size={24} />
          <span className="side-label">{t('nav.library')}</span>
        </button>
        <button
          type="button"
          className={cx('side-nav__item', route.name === 'downloads' && 'is-active')}
          onClick={() => navigate({ name: 'downloads' })}
          aria-current={route.name === 'downloads' ? 'page' : undefined}
          title={t('nav.downloads')}
        >
          <DownloadIcon size={24} />
          <span className="side-label">{settings.torrentsEnabled ? t('nav.downloadsAndTorrents') : t('nav.downloads')}</span>
          {activeDownloads > 0 ? <span className="side-nav__badge">{activeDownloads}</span> : null}
        </button>
      </nav>

      <div className="side-library">
        <div className="side-library__head">
          <span className="side-library__title side-label">{t('nav.library')}</span>
          <div className="side-library__tools">
            <button
              type="button"
              className="icon-btn side-tool"
              onClick={handleCreate}
              aria-label={t('nav.createPlaylist')}
              title={t('nav.createPlaylist')}
            >
              <PlusIcon size={20} />
            </button>
            <button
              type="button"
              className="icon-btn side-tool"
              onClick={handleAddMusic}
              disabled={isAddingFolder}
              aria-label={t('nav.addMusicFolder')}
              title={t('nav.addMusicFolder')}
            >
              <FolderPlusIcon size={20} />
            </button>
          </div>
        </div>

        <div className="side-chips" role="group" aria-label={t('nav.browseLibrary')}>
          {libraryTabs.map(({ tab, label }) => {
            const active = route.name === 'library' && (route.tab ?? 'playlists') === tab;
            return (
              <button
                key={tab}
                type="button"
                className={cx('side-chip', active && 'is-active')}
                onClick={() => navigate({ name: 'library', tab })}
                aria-pressed={active}
              >
                {label}
              </button>
            );
          })}
        </div>

        <ul className="side-list" aria-label={t('nav.playlists')}>
          <li className={cx('side-item', route.name === 'liked' && 'is-active')}>
            <button
              type="button"
              className="side-item__btn"
              onClick={() => navigate({ name: 'liked' })}
              title={t('nav.likedSongs')}
            >
              <CoverArt kind="liked" className="side-item__art" />
              <span className="side-item__text side-label">
                <span className="side-item__title">{t('nav.likedSongs')}</span>
                <span className="side-item__sub">
                  {t('common.playlist')} • {songCountLabel(t, language, likedCount)}
                </span>
              </span>
            </button>
          </li>
          {playlists.map((playlist: Playlist) => {
            const active = route.name === 'playlist' && route.id === playlist.id;
            const count = countTracks(playlist.trackIds, tracksById);
            const display = localizePlaylist(playlist, t);
            return (
              <li
                key={playlist.id}
                className={cx('side-item', active && 'is-active')}
                onContextMenu={(event) => openPlaylistMenuAt(event, playlist)}
              >
                <button
                  type="button"
                  className="side-item__btn"
                  onClick={() => navigate({ name: 'playlist', id: playlist.id })}
                  title={display.name}
                >
                  <CoverArt
                    kind="playlist"
                    coverIds={coverIdsForPlaylist(playlist)}
                    seed={playlist.id}
                    className="side-item__art"
                  />
                  <span className="side-item__text side-label">
                    <span className="side-item__title">
                      {display.name}
                      {playlist.pinned ? <PinIcon size={12} className="side-item__pin" /> : null}
                    </span>
                    <span className="side-item__sub">
                      {playlist.system ? t('common.automatic') : t('common.playlist')} • {songCountLabel(t, language, count)}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn side-item__more"
                  aria-label={t('nav.moreForPlaylist', { name: display.name })}
                  title={t('common.moreOptions')}
                  onClick={(event) => {
                    event.stopPropagation();
                    openPlaylistMenuFromButton(event.currentTarget, playlist.id);
                  }}
                >
                  <MoreIcon size={18} />
                </button>
              </li>
            );
          })}
        </ul>

        {playlists.length === 0 ? (
          <div className="side-empty side-label">
            <p>{t('nav.noPlaylists')}</p>
            <button type="button" className="side-empty__link" onClick={handleCreate}>
              {t('nav.createFirstPlaylist')}
            </button>
          </div>
        ) : null}
      </div>

      <div className="side-footer">
        {isScanning && scan ? (
          <div className="side-scan" role="status" aria-live="polite">
            <div className="side-scan__row side-label">
              <span className="side-scan__label">
                {scanLabel(t, scan.phase)}
                {scan.phase === 'discovering'
                  ? ` · ${t('nav.scan.found', { count: formatNumber(language, scan.found) })}`
                  : scan.total > 0
                    ? ` · ${formatNumber(language, scan.processed)}/${formatNumber(language, scan.total)}`
                    : ''}
              </span>
              <span className="side-scan__percent">{scan.phase === 'discovering' ? '' : `${scanPercent}%`}</span>
            </div>
            <div
              className="progress-bar side-label"
              role="progressbar"
              aria-label={t('nav.libraryScanProgress')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={scan.phase === 'discovering' ? undefined : scanPercent}
            >
              <span
                className={cx('progress-bar__fill', scan.phase === 'discovering' && 'progress-bar__fill--indeterminate')}
                style={{ width: scan.phase === 'discovering' ? '35%' : `${Math.max(3, scanPercent)}%` }}
              />
            </div>
          </div>
        ) : null}
        <div className="side-footer__stats side-label">
          {stats.trackCount > 0
            ? t('nav.libraryStats', {
                songs: songCountLabel(t, language, stats.trackCount),
                duration: formatLocalLongDuration(t, language, stats.totalDurationMs)
              })
            : t('nav.libraryEmpty')}
        </div>
        <button
          type="button"
          className="side-add"
          onClick={handleAddMusic}
          disabled={isAddingFolder}
          title={t('nav.addMusicTitle')}
        >
          <FolderPlusIcon size={20} />
          <span className="side-label">{isAddingFolder ? t('common.opening') : t('nav.addMusic')}</span>
        </button>
      </div>
    </aside>
  );
}
