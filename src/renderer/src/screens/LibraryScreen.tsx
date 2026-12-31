import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { compareText, normalizeText } from '../../../shared/library';
import type { LibraryTab } from '../../../shared/types';
import { EmptyState } from '../components/EmptyState';
import { DownloadIcon, FilterIcon, FolderPlusIcon, MicIcon, AlbumIcon, PlusIcon, LibraryIcon, SearchIcon } from '../components/Icons';
import { AlbumCard, ArtistCard, CreatePlaylistCard, LikedCard, PlaylistCard } from '../components/LibraryCards';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { useUI } from '../state/ui';
import { cx } from '../utils';
import { useI18n } from '../i18n';
import type { TFunction } from '../i18n';
import { albumCountLabel, artistCountLabel, formatLocalLongDuration, formatNumber, songCountLabel } from '../i18n/format';

const TAB_IDS: LibraryTab[] = ['playlists', 'artists', 'albums', 'downloaded'];

function tabLabel(t: TFunction, id: LibraryTab): string {
  switch (id) {
    case 'playlists':
      return t('library.tab.playlists');
    case 'artists':
      return t('library.tab.artists');
    case 'albums':
      return t('library.tab.albums');
    default:
      return t('library.tab.downloaded');
  }
}

type SortMode = 'name' | 'added' | 'year' | 'tracks';

const LIBRARY_PAGE_SIZE = 120;

export function LibraryScreen() {
  const { t, language } = useI18n();
  const { route, navigate } = useNavigation();
  const { playlists, albums, artists, stats, addFolders, isAddingFolder, tracksById } = useLibrary();
  const { openModal } = useUI();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<SortMode>('name');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [visibleCount, setVisibleCount] = useState(LIBRARY_PAGE_SIZE);
  const activeTab: LibraryTab = route.name === 'library' ? route.tab ?? 'playlists' : 'playlists';
  const normalizedFilter = normalizeText(filter);

  useEffect(() => {
    setVisibleCount(LIBRARY_PAGE_SIZE);
  }, [activeTab, normalizedFilter, sort, view]);

  const downloadedAlbums = useMemo(
    () => albums.filter((album) => album.trackIds.some((id) => Boolean(tracksById[id]?.path))),
    [albums, tracksById]
  );
  const downloadedTrackCount = useMemo(
    () => Object.values(tracksById).filter((track) => Boolean(track.path)).length,
    [tracksById]
  );

  const selectTab = (tab: LibraryTab) => {
    navigate({ name: 'library', tab });
  };

  const handleTabKeys = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const currentIndex = TAB_IDS.indexOf(activeTab);
    let nextIndex = currentIndex;
    const rtl = language === 'fa';
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + (rtl ? -1 : 1) + TAB_IDS.length) % TAB_IDS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex + (rtl ? 1 : -1) + TAB_IDS.length) % TAB_IDS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = TAB_IDS.length - 1;
    else return;
    event.preventDefault();
    selectTab(TAB_IDS[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  };

  const counts: Record<LibraryTab, number> = {
    playlists: playlists.length + 1,
    artists: artists.length,
    albums: albums.length,
    downloaded: downloadedAlbums.length
  };

  const filteredPlaylists = useMemo(() => {
    const list = playlists.filter((playlist) =>
      normalizedFilter.length === 0 ? true : normalizeText(`${playlist.name} ${playlist.description}`).includes(normalizedFilter)
    );
    const byPinned = (a: (typeof list)[number], b: (typeof list)[number]) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (sort === 'tracks') return list.slice().sort((a, b) => byPinned(a, b) || b.trackIds.length - a.trackIds.length);
    if (sort === 'added') return list.slice().sort((a, b) => byPinned(a, b) || b.createdAt - a.createdAt);
    return list
      .slice()
      .sort((a, b) => byPinned(a, b) || compareText(a.name, b.name));
  }, [normalizedFilter, playlists, sort]);

  const filteredArtists = useMemo(() => {
    const list = artists.filter((artist) =>
      normalizedFilter.length === 0 ? true : normalizeText(`${artist.name} ${artist.genre ?? ''}`).includes(normalizedFilter)
    );
    if (sort === 'tracks') return list.slice().sort((a, b) => b.trackIds.length - a.trackIds.length);
    if (sort === 'added') return list.slice().sort((a, b) => b.addedAt - a.addedAt);
    return list.slice().sort((a, b) => compareText(a.name, b.name));
  }, [artists, normalizedFilter, sort]);

  const filteredAlbums = useMemo(() => {
    const list = (activeTab === 'downloaded' ? downloadedAlbums : albums).filter((album) =>
      normalizedFilter.length === 0
        ? true
        : normalizeText(`${album.title} ${album.artist} ${album.albumArtist}`).includes(normalizedFilter)
    );
    if (sort === 'year') return list.slice().sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || compareText(a.title, b.title));
    if (sort === 'added') return list.slice().sort((a, b) => b.addedAt - a.addedAt);
    if (sort === 'tracks') return list.slice().sort((a, b) => b.trackIds.length - a.trackIds.length);
    return list.slice().sort((a, b) => compareText(a.title, b.title));
  }, [activeTab, albums, downloadedAlbums, normalizedFilter, sort]);

  const addMusicButton = (variant: 'primary' | 'outline' = 'outline') => (
    <button
      type="button"
      className={cx('btn', variant === 'primary' ? 'btn--primary' : 'btn--outline')}
      onClick={() => {
        if (!isAddingFolder) void addFolders();
      }}
      disabled={isAddingFolder}
    >
      <FolderPlusIcon size={18} />
      {isAddingFolder ? t('common.opening') : t('library.addMusic')}
    </button>
  );

  const isList = view === 'list';

  return (
    <div className="screen library-screen">
      <header className="library-head">
        <div className="library-head__text">
          <p className="eyebrow">{t('library.eyebrow')}</p>
          <h1 className="page-title">{t('library.title')}</h1>
          <p className="library-head__sub">
            {stats.trackCount > 0
              ? `${songCountLabel(t, language, stats.trackCount)} • ${albumCountLabel(t, language, stats.albumCount)} • ${artistCountLabel(t, language, stats.artistCount)} • ${formatLocalLongDuration(t, language, stats.totalDurationMs)}`
              : t('library.subEmpty')}
          </p>
        </div>
        <div className="library-head__actions">
          <button type="button" className="btn btn--outline" onClick={() => openModal({ type: 'createPlaylist' })}>
            <PlusIcon size={18} />
            {t('library.createPlaylist')}
          </button>
          {addMusicButton(stats.trackCount === 0 ? 'primary' : 'outline')}
        </div>
      </header>

      <div className="pill-tabs" role="tablist" aria-label={t('library.views')} onKeyDown={handleTabKeys}>
        {TAB_IDS.map((tab, index) => (
          <button
            key={tab}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`library-tab-${tab}`}
            aria-selected={activeTab === tab}
            aria-controls="library-tabpanel"
            tabIndex={activeTab === tab ? 0 : -1}
            className={cx('pill-tab', activeTab === tab && 'is-active')}
            onClick={() => selectTab(tab)}
          >
            {tabLabel(t, tab)}
            <span className="pill-tab__count">{formatNumber(language, counts[tab])}</span>
          </button>
        ))}
      </div>

      <div className="library-toolbar">
        <div className="picker-search library-toolbar__search">
          <SearchIcon size={18} className="picker-search__icon" />
          <input
            className="picker-search__input"
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={t('library.searchPlaceholder', { tab: tabLabel(t, activeTab) })}
            aria-label={t('library.searchPlaceholder', { tab: tabLabel(t, activeTab) })}
            spellCheck={false}
          />
        </div>
        <label className="library-toolbar__sort">
          <FilterIcon size={16} />
          <span>{t('library.sort')}</span>
          <select className="input input--compact" value={sort} onChange={(event) => setSort(event.target.value as SortMode)} aria-label={t('library.sortAria')}>
            <option value="name">{t('library.sort.name')}</option>
            <option value="added">{t('library.sort.added')}</option>
            <option value="year">{t('library.sort.year')}</option>
            <option value="tracks">{t('library.sort.tracks')}</option>
          </select>
        </label>
        <div className="view-toggle" role="group" aria-label={t('library.layout')}>
          <button type="button" className={cx('btn btn--sm', view === 'grid' ? 'btn--primary' : 'btn--ghost')} onClick={() => setView('grid')} aria-pressed={view === 'grid'}>
            {t('library.grid')}
          </button>
          <button type="button" className={cx('btn btn--sm', view === 'list' ? 'btn--primary' : 'btn--ghost')} onClick={() => setView('list')} aria-pressed={view === 'list'}>
            {t('library.list')}
          </button>
        </div>
      </div>

      <div
        className="library-panel"
        id="library-tabpanel"
        role="tabpanel"
        aria-labelledby={`library-tab-${activeTab}`}
      >
        {stats.trackCount === 0 ? (
          <EmptyState
            icon={<FolderPlusIcon size={30} />}
            title={t('library.emptyTitle')}
            description={t('library.emptyDescription')}
            actions={
              <>
                {addMusicButton('primary')}
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => openModal({ type: 'createPlaylist' })}
                >
                  <PlusIcon size={18} />
                  {t('library.createPlaylist')}
                </button>
              </>
            }
          />
        ) : activeTab === 'playlists' ? (
          filteredPlaylists.length > 0 || normalizedFilter.length === 0 ? (
            <div className={cx('card-grid', isList && 'card-grid--list')}>
              <LikedCard />
              {filteredPlaylists.slice(0, visibleCount).map((playlist) => (
                <PlaylistCard key={playlist.id} playlist={playlist} />
              ))}
              {normalizedFilter.length === 0 ? <CreatePlaylistCard /> : null}
            </div>
          ) : (
            <EmptyState compact icon={<SearchIcon size={26} />} title={t('library.noPlaylistsMatchTitle')} description={t('library.noPlaylistsMatch', { query: filter.trim() })} />
          )
        ) : activeTab === 'artists' ? (
          filteredArtists.length > 0 ? (
            <div className={cx('card-grid', isList && 'card-grid--list')}>
              {filteredArtists.slice(0, visibleCount).map((artist) => (
                <ArtistCard key={artist.id} artist={artist} />
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              icon={<MicIcon size={26} />}
              title={normalizedFilter.length > 0 ? t('library.noArtistsMatchTitle') : t('library.noArtistsYet')}
              description={
                normalizedFilter.length > 0
                  ? t('library.noArtistsMatch', { query: filter.trim() })
                  : t('library.noArtistsYetDescription')
              }
            />
          )
        ) : filteredAlbums.length > 0 ? (
          <>
            <div className={cx('card-grid', isList && 'card-grid--list')}>
              {filteredAlbums.slice(0, visibleCount).map((album) => (
                <AlbumCard key={album.id} album={album} />
              ))}
            </div>
            {filteredAlbums.length > visibleCount ? (
              <div className="library-more">
                <button type="button" className="btn btn--outline" onClick={() => setVisibleCount((count) => count + LIBRARY_PAGE_SIZE)}>
                  {t('library.showMore', {
                    count: formatNumber(language, Math.min(LIBRARY_PAGE_SIZE, filteredAlbums.length - visibleCount)),
                    remaining: formatNumber(language, filteredAlbums.length - visibleCount)
                  })}
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <EmptyState
            compact
            icon={activeTab === 'downloaded' ? <DownloadIcon size={26} /> : <AlbumIcon size={26} />}
            title={
              normalizedFilter.length > 0
                ? t('library.noAlbumsMatchTitle')
                : activeTab === 'downloaded'
                  ? t('library.nothingDownloaded')
                  : t('library.noAlbumsYet')
            }
            description={
              normalizedFilter.length > 0
                ? t('library.noAlbumsMatch', { query: filter.trim() })
                : activeTab === 'downloaded'
                  ? `${downloadedTrackCount > 0 ? `${t('library.downloadedAvailable', { count: formatNumber(language, downloadedTrackCount) })} ` : ''}${t('library.downloadedDescription')}`
                  : t('library.albumsDescription')
            }
          />
        )}
      </div>

      {stats.trackCount === 0 ? (
        <p className="library-footnote">
          <LibraryIcon size={16} /> {t('library.tip')}
        </p>
      ) : null}
    </div>
  );
}
