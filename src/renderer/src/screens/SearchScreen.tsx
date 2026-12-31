import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { compareText, formatDuration, resolveTracks } from '../../../shared/library';
import { searchLibrary } from '../../../shared/search';
import type { Album, Artist, Playlist, Track } from '../../../shared/types';
import type { ArchiveSearchItem } from '../../../shared/archive';
import type { CatalogAlbum, CatalogArtist, CatalogSearchResult, CatalogTrackHit } from '../../../shared/catalog';
import { SectionHeader } from '../components/Cards';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import {
  AlbumIcon,
  CloseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderPlusIcon,
  HeartIcon,
  LibraryIcon,
  MicIcon,
  MoreIcon,
  MusicNoteIcon,
  PauseIcon,
  PlayIcon,
  SearchIcon,
  SparklesIcon
} from '../components/Icons';
import { AlbumCard, ArtistCard, CreatePlaylistCard, LikedCard, PlaylistCard } from '../components/LibraryCards';
import { useAlbumMenu, useArtistMenu, usePlaylistMenu, useTrackMenu } from '../components/menus';
import { TrackList } from '../components/TrackList';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { useNavigation, useSearch } from '../state/navigation';
import { usePlayer } from '../state/player';
import { performTrackActivation } from '../state/player-logic';
import { useToast } from '../state/toast';
import { useUI } from '../state/ui';
import { cleanErrorMessage, cx, safeWebLink } from '../utils';
import { useI18n, useT } from '../i18n';
import type { TFunction } from '../i18n';
import { albumCountLabel, artistCountLabel, formatNumber, playlistCountLabel, songCountLabel } from '../i18n/format';
import { localizeBackendMessage } from '../i18n/backend';
import { localizePlaylist } from '../i18n/helpers';

type BrowseKind = 'all' | 'artists' | 'albums' | 'playlists';
type ResultFilter = 'all' | 'songs' | 'artists' | 'albums' | 'playlists';

interface BrowseState {
  kind: BrowseKind;
  title: string;
  colorIndex: number;
}

const TILE_GRADIENTS: Array<[string, string]> = [
  ['#14934a', '#0a4a27'],
  ['#6d4bd8', '#2e1a7a'],
  ['#b45309', '#5b2606'],
  ['#1d6fb8', '#0c355e'],
  ['#b83272', '#5c1238'],
  ['#5b7a16', '#2a3b08'],
  ['#3b5bdb', '#1b2c7a'],
  ['#b43c2f', '#591712'],
  ['#0f7c78', '#073c3a'],
  ['#7a3fb0', '#371755']
];

function tileStyle(index: number): { background: string } {
  const [from, to] = TILE_GRADIENTS[index % TILE_GRADIENTS.length];
  return { background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)` };
}

function filtersFor(t: TFunction): Array<{ id: ResultFilter; label: string }> {
  return [
    { id: 'all', label: t('search.filter.all') },
    { id: 'songs', label: t('search.filter.songs') },
    { id: 'artists', label: t('search.filter.artists') },
    { id: 'albums', label: t('search.filter.albums') },
    { id: 'playlists', label: t('search.filter.playlists') }
  ];
}

interface RemoteState {
  loading: boolean;
  catalog: CatalogSearchResult | null;
  archive: ArchiveSearchItem[];
  catalogError: string | null;
  archiveError: string | null;
}

const EMPTY_REMOTE: RemoteState = {
  loading: false,
  catalog: null,
  archive: [],
  catalogError: null,
  archiveError: null
};

export function SearchScreen() {
  const { t, language } = useI18n();
  const { navigate } = useNavigation();
  const { searchQuery, setSearchQuery, openSearch } = useSearch();
  const {
    library,
    tracksById,
    tracks,
    albums,
    artists,
    playlistsData,
    genres,
    likedCount,
    playlists: allPlaylists,
    coverIdsForPlaylist,
    stats,
    addFolders,
    isAddingFolder,
    history,
    addRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
    isTrackPlayable,
    hasLocalFile,
    cloud,
    requestCloudTrack,
    materializeCatalogTrack,
    ensureCatalogAlbum,
    ensureCatalogArtist
  } = useLibrary();
  const { state, currentTrack, playTrack, playContext, togglePlay } = usePlayer();
  const { downloadTaskFor, smartStateFor } = useActivity();
  const { openContextMenuAtElement } = useUI();
  const { toast } = useToast();
  const trackMenu = useTrackMenu();
  const albumMenu = useAlbumMenu();
  const artistMenu = useArtistMenu();
  const playlistMenu = usePlaylistMenu();
  const [browse, setBrowse] = useState<BrowseState | null>(null);
  const [filter, setFilter] = useState<ResultFilter>('all');
  const [remote, setRemote] = useState<RemoteState>(EMPTY_REMOTE);
  const [busyRemoteKey, setBusyRemoteKey] = useState<string | null>(null);
  const remoteSeq = useRef(0);

  const query = searchQuery.trim();
  const deferredQuery = useDeferredValue(searchQuery);
  const results = useMemo(
    () => searchLibrary(library, playlistsData, deferredQuery, { limitPerSection: 50, albums, artists }),
    [library, playlistsData, deferredQuery, albums, artists]
  );
  const recent = state.recentlyPlayed[0] ?? null;

  useEffect(() => {
    if (query.length === 0) setFilter('all');
    if (query.length > 0 && browse !== null) setBrowse(null);
  }, [query, browse]);

  useEffect(() => {
    const q = searchQuery.trim();
    remoteSeq.current += 1;
    const seq = remoteSeq.current;
    if (q.length < 2) {
      setRemote(EMPTY_REMOTE);
      return;
    }
    setRemote((current) => ({ ...current, loading: true, catalogError: null, archiveError: null }));
    const timer = window.setTimeout(async () => {
      const [catalogResult, archiveResult] = await Promise.allSettled([
        window.muify.searchCatalog(q),
        window.muify.searchArchive(q, { rows: 8, page: 1 })
      ]);
      if (seq !== remoteSeq.current) return;
      setRemote({
        loading: false,
        catalog: catalogResult.status === 'fulfilled' ? catalogResult.value : null,
        archive: archiveResult.status === 'fulfilled' ? archiveResult.value : [],
        catalogError:
          catalogResult.status === 'rejected'
            ? localizeBackendMessage(t, language, cleanErrorMessage(catalogResult.reason, t('search.catalogueError')))
            : null,
        archiveError:
          archiveResult.status === 'rejected'
            ? localizeBackendMessage(t, language, cleanErrorMessage(archiveResult.reason, t('search.archiveError')))
            : null
      });
    }, 220);
    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery, t, language]);

  const handleClear = () => {
    setSearchQuery('');
    setBrowse(null);
    setFilter('all');
    openSearch({ focus: true });
  };

  const runRecent = (value: string) => {
    setSearchQuery(value);
    setFilter('all');
    openSearch({ query: value, focus: true });
    void addRecentSearch(value);
  };

  if (stats.trackCount === 0 && query.length < 2) {
    return (
      <div className="screen search-screen">
        <EmptyState
          icon={<SearchIcon size={30} />}
          eyebrow={t('search.eyebrow')}
          title={t('search.nothingTitle')}
          description={t('search.nothingDescription')}
          actions={
            <button
              type="button"
              className="btn btn--primary btn--lg"
              onClick={() => {
                if (!isAddingFolder) void addFolders();
              }}
              disabled={isAddingFolder}
            >
              <FolderPlusIcon size={20} />
              {isAddingFolder ? t('home.firstRun.openingPicker') : t('search.addFolder')}
            </button>
          }
        />
      </div>
    );
  }

  const activeBrowse = query.length === 0 ? browse : null;
  const activateTrack = (track: Track, listIds: string[]) => {
    const task = downloadTaskFor(track.id);
    const smart = smartStateFor(track.id);
    performTrackActivation(
      {
        track,
        cloud,
        hasLocalFile: hasLocalFile(track),
        downloadStatus: task?.status ?? null,
        smartPhase: smart?.phase ?? null,
        smartMessage: smart?.message,
        isCurrentTrack: currentTrack?.id === track.id
      },
      {
        play: () => playTrack(track.id, { listIds }),
        togglePlay,
        requestCloudTrack: () => {
          void requestCloudTrack(track.id);
        },
        info: (message) => toast(message, 'info')
      },
      {
        paused: (title) => t('player.activationPaused', { title }),
        waiting: (title) => t('player.activationWaiting', { title }),
        downloading: (title) => t('player.activationDownloading', { title }),
        looking: () => t('player.activationLooking'),
        offlineDownloading: (title) => t('player.activationOfflineDownloading', { title }),
        offlineQueued: (title) => t('player.activationOfflineQueued', { title }),
        cloudAcquiring: (title) => t('player.activationCloudAcquiring', { title }),
        cloudQueued: (title) => t('player.activationCloudQueued', { title }),
        useDownload: () => t('player.activationUseDownload')
      }
    );
  };

  const renderTopResult = () => {
    const top = results.top;
    if (!top) return null;
    let title = '';
    let subtitle = '';
    let cover: React.ReactNode = null;
    let onOpen: () => void = () => undefined;
    let onPlay: () => void = () => undefined;
    let playing = false;
    let onMore: ((button: HTMLElement) => void) | null = null;
    let onContextMenu: ((event: React.MouseEvent) => void) | null = null;
    let menuLabel = '';

    if (top.type === 'track') {
      const track: Track = top.track;
      const listIds = results.songs.map((item) => item.id);
      const isThis = currentTrack?.id === track.id;
      title = track.title;
      subtitle = t('search.songMeta', { artist: track.artist });
      cover = <CoverArt kind="track" coverId={track.coverId} coverUrl={track.coverUrl} seed={track.album} alt={t('common.coverAlt', { name: track.title })} />;
      onOpen = () => activateTrack(track, listIds);
      onPlay = () => activateTrack(track, listIds);
      playing = isThis && state.isPlaying;
      onMore = (button) => trackMenu.openTrackMenuFromButton(button, track, { listIds });
      onContextMenu = (event) => trackMenu.openTrackMenuAt(event, track, { listIds });
      menuLabel = t('common.moreOptionsFor', { name: track.title });
    } else if (top.type === 'album') {
      const album: Album = top.album;
      const active = recent?.type === 'album' && recent.id === album.id && Boolean(currentTrack && album.trackIds.includes(currentTrack.id));
      title = album.title;
      subtitle = t('search.albumMeta', { artist: album.artist });
      cover = <CoverArt kind="album" coverId={album.coverId} seed={album.id} alt={t('common.coverAlt', { name: album.title })} />;
      onOpen = () => navigate({ name: 'album', id: album.id });
      onPlay = () => {
        const playable = album.trackIds.filter((id) => tracksById[id] && isTrackPlayable(tracksById[id]));
        if (playable.length === 0) {
          const missing = album.trackIds.filter((id) => tracksById[id] && !isTrackPlayable(tracksById[id]));
          if (missing.length > 0) navigate({ name: 'album', id: album.id });
          return;
        }
        if (active) togglePlay();
        else playContext(playable, { recent: { type: 'album', id: album.id } });
      };
      playing = active && state.isPlaying;
      onMore = (button) => albumMenu.openFromButton(button, album);
      onContextMenu = (event) => albumMenu.openAt(event, album);
      menuLabel = t('common.moreOptionsFor', { name: album.title });
    } else if (top.type === 'artist') {
      const artist: Artist = top.artist;
      const active = recent?.type === 'artist' && recent.id === artist.id && Boolean(currentTrack && artist.trackIds.includes(currentTrack.id));
      title = artist.name;
      subtitle = t('common.artist');
      cover = <CoverArt kind="artist" coverId={artist.coverId} seed={artist.id} alt={`${artist.name}`} />;
      onOpen = () => navigate({ name: 'artist', id: artist.id });
      onPlay = () => {
        const playable = artist.trackIds.filter((id) => tracksById[id] && isTrackPlayable(tracksById[id]));
        if (playable.length === 0) {
          navigate({ name: 'artist', id: artist.id });
          return;
        }
        if (active) togglePlay();
        else playContext(playable, { recent: { type: 'artist', id: artist.id } });
      };
      playing = active && state.isPlaying;
      onMore = (button) => artistMenu.openFromButton(button, artist);
      onContextMenu = (event) => artistMenu.openAt(event, artist);
      menuLabel = t('common.moreOptionsFor', { name: artist.name });
    } else {
      const playlist: Playlist = top.playlist;
      const ids = resolveTracks(playlist.trackIds, tracksById).map((track) => track.id);
      const playable = ids.filter((id) => tracksById[id] && isTrackPlayable(tracksById[id]));
      const active = recent?.type === 'playlist' && recent.id === playlist.id && Boolean(currentTrack && ids.includes(currentTrack.id));
      const display = localizePlaylist(playlist, t);
      title = display.name;
      subtitle = t('search.playlistMeta', { songs: songCountLabel(t, language, ids.length) });
      cover = (
        <CoverArt
          kind="playlist"
          coverIds={coverIdsForPlaylist(playlist)}
          seed={playlist.id}
          alt={t('common.coverAlt', { name: localizePlaylist(playlist, t).name })}
        />
      );
      onOpen = () => navigate({ name: 'playlist', id: playlist.id });
      onPlay = () => {
        if (playable.length === 0) {
          navigate({ name: 'playlist', id: playlist.id });
          return;
        }
        if (active) togglePlay();
        else playContext(playable, { recent: { type: 'playlist', id: playlist.id } });
      };
      playing = active && state.isPlaying;
      onMore = (button) => playlistMenu.openFromButton(button, playlist.id);
      onContextMenu = (event) => playlistMenu.openAt(event, playlist);
      menuLabel = t('common.moreOptionsFor', { name: localizePlaylist(playlist, t).name });
    }

    return (
      <div className="top-card" onContextMenu={onContextMenu ?? undefined}>
        <div className="top-card__art-wrap">
          <button
            type="button"
            className="top-card__art-btn"
            onClick={onOpen}
            tabIndex={-1}
            aria-label={
              top.type === 'track'
                ? (() => {
                    const topTrack = (top as { track: Track }).track;
                    const playable =
                      isTrackPlayable(topTrack) ||
                      Boolean(cloud.enabled && cloud.hasToken && topTrack.cloud?.trackId);
                    return playable ? t('common.playNamed', { name: title }) : t('common.openNamed', { name: title });
                  })()
                : t('common.openNamed', { name: title })
            }
          >
            {cover}
          </button>
          <button
            type="button"
            className="top-card__play"
            onClick={onPlay}
            aria-label={playing ? t('common.pauseNamed', { name: title }) : t('common.playNamed', { name: title })}
            title={playing ? t('common.pause') : t('common.play')}
          >
            {playing ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
          </button>
        </div>
        <div className="top-card__meta">
          <button type="button" className="top-card__title" onClick={onOpen} title={title}>
            {title}
          </button>
          <span className="top-card__sub" title={subtitle}>
            {subtitle}
          </span>
        </div>
        {onMore ? (
          <button
            type="button"
            className="icon-btn top-card__more"
            onClick={(event) => onMore?.(event.currentTarget)}
            aria-label={menuLabel}
            title={t('common.moreOptions')}
          >
            <MoreIcon size={20} />
          </button>
        ) : null}
      </div>
    );
  };

  const allTracksSorted = useMemo(
    () =>
      query.length === 0 && (browse === null || browse.kind === 'all')
        ? tracks.slice().sort((a, b) => compareText(a.title, b.title))
        : [],
    [tracks, query.length, browse]
  );

  const renderBrowse = (active: BrowseState) => {
    let body: React.ReactNode;
    if (active.kind === 'all') {
      body =
        allTracksSorted.length > 0 ? (
          <TrackList
            tracks={allTracksSorted}
            contextIds={allTracksSorted.map((track) => track.id)}
            showAlbum
            showDateAdded
            showCover
            label={t('search.allSongsLabel')}
          />
        ) : (
          <p className="browse-empty">{t('search.browseEmpty')}</p>
        );
    } else if (active.kind === 'albums') {
      body = (
        <div className="card-grid">
          {albums.map((album) => (
            <AlbumCard key={album.id} album={album} />
          ))}
        </div>
      );
    } else if (active.kind === 'artists') {
      body = (
        <div className="card-grid">
          {artists.map((artist) => (
            <ArtistCard key={artist.id} artist={artist} />
          ))}
        </div>
      );
    } else {
      body = (
        <div className="card-grid">
          <LikedCard />
          {allPlaylists.map((playlist) => (
            <PlaylistCard key={playlist.id} playlist={playlist} />
          ))}
          <CreatePlaylistCard />
        </div>
      );
    }
    const countLabel =
      active.kind === 'all'
        ? songCountLabel(t, language, allTracksSorted.length)
        : active.kind === 'albums'
          ? albumCountLabel(t, language, albums.length)
          : active.kind === 'artists'
            ? artistCountLabel(t, language, artists.length)
            : playlistCountLabel(t, language, allPlaylists.length + 1);
    return (
      <div className="browse-view">
        <div className="browse-view__head">
          <button type="button" className="btn btn--outline btn--sm" onClick={() => setBrowse(null)}>
            {t('search.backToBrowse')}
          </button>
          <div>
            <h2 className="browse-view__title">{active.title}</h2>
            <p className="browse-view__count">{countLabel}</p>
          </div>
        </div>
        {body}
      </div>
    );
  };

  const addCatalogTrack = async (hit: CatalogTrackHit, key: string) => {
    if (busyRemoteKey) return;
    setBusyRemoteKey(key);
    try {
      await materializeCatalogTrack(hit);
      toast(t('search.addedCatalogTrack', { title: hit.track.title }), 'success');
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('search.catalogueTrackError'))), 'error');
    } finally {
      setBusyRemoteKey(null);
    }
  };

  const openCatalogAlbum = async (album: CatalogAlbum, key: string) => {
    if (busyRemoteKey) return;
    setBusyRemoteKey(key);
    try {
      const albumId = await ensureCatalogAlbum(album);
      if (!albumId) return;
      toast(t('search.openedAlbum', { title: album.title }), 'success');
      navigate({ name: 'album', id: albumId });
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('search.catalogueAlbumError'))), 'error');
    } finally {
      setBusyRemoteKey(null);
    }
  };

  const openCatalogArtist = async (artist: CatalogArtist, key: string) => {
    if (busyRemoteKey) return;
    setBusyRemoteKey(key);
    try {
      const artistId = await ensureCatalogArtist(artist);
      if (!artistId) return;
      navigate({ name: 'artist', id: artistId });
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('search.catalogueArtistError'))), 'error');
    } finally {
      setBusyRemoteKey(null);
    }
  };

  const renderRemote = () => {
    if (query.length < 2) return null;
    const catalog = remote.catalog;
    const showCatalogSongs = filter === 'all' || filter === 'songs';
    const showCatalogAlbums = filter === 'all' || filter === 'albums';
    const showCatalogArtists = filter === 'all' || filter === 'artists';
    const showArchive = filter === 'all' || filter === 'songs' || filter === 'albums';
    const hasCatalog =
      catalog && (showCatalogSongs ? catalog.tracks.length > 0 : false || (showCatalogAlbums && catalog.albums.length > 0) || (showCatalogArtists && catalog.artists.length > 0));
    const hasAnything = Boolean(hasCatalog || (catalog && (catalog.tracks.length || catalog.albums.length || catalog.artists.length)) || remote.archive.length > 0 || remote.loading || remote.catalogError || remote.archiveError);
    if (!hasAnything) return null;
    return (
      <div className="remote-results">
        {(remote.loading || remote.catalogError || (catalog && (showCatalogSongs || showCatalogAlbums || showCatalogArtists))) ? (
          <section className="home-section" aria-label={t('search.fromCatalogue')}>
            <SectionHeader title={t('search.fromCatalogue')} />
            {remote.loading && !catalog ? (
              <div className="source-loading" role="status">
                <span className="spinner" aria-hidden="true" /> {t('search.searchingCatalogues')}
              </div>
            ) : remote.catalogError ? (
              <p className="settings-note settings-note--warn">{remote.catalogError}</p>
            ) : catalog ? (
              <div className="remote-list">
                {showCatalogSongs && catalog.tracks.length > 0 ? (
                  <ul className="remote-rows" aria-label={t('search.catalogueSongs')}>
                    {catalog.tracks.slice(0, filter === 'songs' ? 15 : 5).map((hit, index) => {
                      const key = `cat-track-${hit.providerId}-${index}`;
                      return (
                        <li key={key} className="remote-row">
                          <span className="remote-row__icon" aria-hidden="true">
                            <MusicNoteIcon size={18} />
                          </span>
                          <span className="remote-row__text">
                            <strong>{hit.track.title}</strong>
                            <span>
                              {hit.track.artists.join(', ') || hit.albumArtist}
                              {hit.albumTitle ? ` · ${hit.albumTitle}` : ''}
                              {hit.track.durationMs > 0 ? ` · ${formatDuration(hit.track.durationMs)}` : ''} · {hit.providerId}
                            </span>
                          </span>
                          <button
                            type="button"
                            className="btn btn--outline btn--sm"
                            disabled={busyRemoteKey !== null}
                            onClick={() => void addCatalogTrack(hit, key)}
                          >
                            <DownloadIcon size={14} />
                            {busyRemoteKey === key ? t('common.adding') : t('search.add')}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {showCatalogAlbums && catalog.albums.length > 0 ? (
                  <ul className="remote-rows" aria-label={t('search.catalogueAlbums')}>
                    {catalog.albums.slice(0, filter === 'albums' ? 12 : 4).map((album, index) => {
                      const key = `cat-album-${album.providerId}-${index}`;
                      return (
                        <li key={key} className="remote-row">
                          <CoverArt kind="album" coverUrl={album.coverUrl ?? null} seed={album.title} className="remote-row__art" alt="" />
                          <span className="remote-row__text">
                            <strong>{album.title}</strong>
                            <span>
                              {t('common.album')} · {album.artistName}
                              {album.year ? ` · ${album.year}` : ''}
                              {album.trackCount ? ` · ${t('search.albumTracks', { count: formatNumber(language, album.trackCount) })}` : ''}
                            </span>
                          </span>
                          <button
                            type="button"
                            className="btn btn--outline btn--sm"
                            disabled={busyRemoteKey !== null}
                            onClick={() => void openCatalogAlbum(album, key)}
                          >
                            <AlbumIcon size={14} />
                            {busyRemoteKey === key ? t('common.loading') : t('common.open')}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {showCatalogArtists && catalog.artists.length > 0 ? (
                  <ul className="remote-rows" aria-label={t('search.catalogueArtists')}>
                    {catalog.artists.slice(0, filter === 'artists' ? 12 : 4).map((artist, index) => {
                      const key = `cat-artist-${artist.providerId}-${index}`;
                      return (
                        <li key={key} className="remote-row">
                          <CoverArt kind="artist" coverUrl={artist.imageUrl ?? null} seed={artist.name} className="remote-row__art remote-row__art--round" alt="" />
                          <span className="remote-row__text">
                            <strong>{artist.name}</strong>
                            <span>{t('common.artist')}{artist.genres.length > 0 ? ` · ${artist.genres.slice(0, 3).join(', ')}` : ''}</span>
                          </span>
                          <button
                            type="button"
                            className="btn btn--outline btn--sm"
                            disabled={busyRemoteKey !== null}
                            onClick={() => void openCatalogArtist(artist, key)}
                          >
                            <MicIcon size={14} />
                            {t('common.open')}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {catalog.tracks.length === 0 && catalog.albums.length === 0 && catalog.artists.length === 0 ? (
                  <p className="browse-empty">{t('search.noCatalogueMatches', { query })}</p>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {showArchive ? (
          <section className="home-section" aria-label={t('search.fromArchive')}>
            <SectionHeader
              title={t('search.fromArchive')}
              actionLabel={t('search.viewAll')}
              onAction={() => navigate({ name: 'archiveSearch', query })}
            />
            {remote.loading && remote.archive.length === 0 && !remote.archiveError ? (
              <div className="source-loading" role="status">
                <span className="spinner" aria-hidden="true" /> {t('search.searchingArchive')}
              </div>
            ) : remote.archiveError ? (
              <p className="settings-note settings-note--warn">{remote.archiveError}</p>
            ) : remote.archive.length > 0 ? (
              <ul className="remote-rows" aria-label={t('search.archiveReleases')}>
                {remote.archive.map((item) => (
                  <li key={item.identifier} className="remote-row">
                    <CoverArt kind="album" coverUrl={item.coverUrl} seed={item.identifier} className="remote-row__art" alt="" />
                    <span className="remote-row__text">
                      <strong>{item.title}</strong>
                      <span>
                        {item.creator || t('common.unknownCreator')}
                        {item.year ? ` · ${item.year}` : ''} · {item.licenseLabel}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => navigate({ name: 'archive', identifier: item.identifier })}
                    >
                      <ExternalLinkIcon size={14} />
                      {t('search.viewRelease')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="browse-empty">{t('search.noArchiveMatches', { query })}</p>
            )}
          </section>
        ) : null}
      </div>
    );
  };

  if (query.length === 0) {
    // Genres available as search shortcuts, plus the core browse categories.
    const categoryTiles: Array<{ key: string; label: string; icon: React.ReactNode; colorIndex: number; onClick: () => void }> = [];
    let tileColor = 0;
    if (likedCount > 0) {
      categoryTiles.push({
        key: 'liked',
        label: t('liked.title'),
        icon: <HeartIcon size={44} filled />,
        colorIndex: tileColor++,
        onClick: () => navigate({ name: 'liked' })
      });
    }
    categoryTiles.push(
      {
        key: 'all',
        label: t('search.allSongs'),
        icon: <MusicNoteIcon size={44} />,
        colorIndex: tileColor++,
        onClick: () => setBrowse({ kind: 'all', title: t('search.allSongs'), colorIndex: 0 })
      },
      {
        key: 'artists',
        label: t('search.artists'),
        icon: <MicIcon size={44} />,
        colorIndex: tileColor++,
        onClick: () => setBrowse({ kind: 'artists', title: t('search.artists'), colorIndex: 1 })
      },
      {
        key: 'albums',
        label: t('search.albums'),
        icon: <AlbumIcon size={44} />,
        colorIndex: tileColor++,
        onClick: () => setBrowse({ kind: 'albums', title: t('search.albums'), colorIndex: 2 })
      },
      {
        key: 'playlists',
        label: t('search.playlists'),
        icon: <LibraryIcon size={44} />,
        colorIndex: tileColor++,
        onClick: () => setBrowse({ kind: 'playlists', title: t('search.playlists'), colorIndex: 3 })
      }
    );
    for (const genre of genres.slice(0, 8)) {
      const index = tileColor++;
      categoryTiles.push({
        key: `genre-${genre.name}`,
        label: genre.name,
        icon: <SparklesIcon size={44} />,
        colorIndex: index,
        onClick: () => setSearchQuery(genre.name)
      });
    }

    if (activeBrowse) return <div className="screen search-screen">{renderBrowse(activeBrowse)}</div>;

    return (
      <div className="screen search-screen">
        {history.recentSearches.length > 0 ? (
          <section className="recent-searches" aria-label={t('search.recent')}>
            <div className="recent-searches__head">
              <h2 className="block-title">{t('search.recent')}</h2>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => void clearRecentSearches()}>
                {t('search.clearAll')}
              </button>
            </div>
            <div className="recent-search-chips">
              {history.recentSearches.map((entry) => (
                <span key={entry} className="recent-search-chip">
                  <button type="button" className="recent-search-chip__main" onClick={() => runRecent(entry)}>
                    <SearchIcon size={14} />
                    {entry}
                  </button>
                  <button
                    type="button"
                    className="recent-search-chip__remove"
                    onClick={() => void removeRecentSearch(entry)}
                    aria-label={t('search.removeRecent', { query: entry })}
                  >
                    <CloseIcon size={13} />
                  </button>
                </span>
              ))}
            </div>
          </section>
        ) : null}
        <div className="browse">
          <div className="browse__head">
            <h1 className="browse__title">{t('search.browseTitle')}</h1>
            <p className="browse__sub">{t('search.browseSub')}</p>
          </div>
          <div className="browse-grid">
            {categoryTiles.map((tile) => (
              <button
                key={tile.key}
                type="button"
                className="browse-tile"
                style={tileStyle(tile.colorIndex)}
                onClick={tile.onClick}
              >
                <span className="browse-tile__label">{tile.label}</span>
                <span className="browse-tile__icon" aria-hidden="true">
                  {tile.icon}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const hasNoLocal =
    results.songs.length === 0 &&
    results.albums.length === 0 &&
    results.artists.length === 0 &&
    results.playlists.length === 0;
  const localSongs = filter === 'songs' ? results.songs : results.songs.slice(0, 5);
  const localArtists = filter === 'artists' ? results.artists : results.artists.slice(0, 6);
  const localAlbums = filter === 'albums' ? results.albums : results.albums.slice(0, 6);
  const localPlaylists = filter === 'playlists' ? results.playlists : results.playlists.slice(0, 6);

  return (
    <div className="screen search-screen">
      <div className="search-filters" role="tablist" aria-label={t('search.resultsFilter')}>
        {filtersFor(t).map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={filter === entry.id}
            className={cx('pill-tab', filter === entry.id && 'is-active')}
            onClick={() => setFilter(entry.id)}
          >
            {entry.label}
          </button>
        ))}
        <button type="button" className="btn btn--ghost btn--sm search-filters__clear" onClick={handleClear}>
          {t('search.clear')}
        </button>
      </div>

      {filter === 'all' && !hasNoLocal ? (
        <div className="search-results">
          <div className={cx('search-results__top', results.songs.length === 0 && 'search-results__top--single')}>
            <section aria-label={t('search.topResultAria')}>
              <h2 className="block-title">{t('search.topResult')}</h2>
              {renderTopResult()}
            </section>
            {results.songs.length > 0 ? (
              <section className="search-results__songs" aria-label={t('search.songsAria')}>
                <h2 className="block-title">{t('search.songs')}</h2>
                <div className="search-songs-panel">
                  <TrackListSlice songs={results.songs} />
                </div>
              </section>
            ) : null}
          </div>

          {results.artists.length > 0 ? (
            <section className="home-section" aria-label={t('search.artistsAria')}>
              <SectionHeader title={t('search.artists')} />
              <div className="card-grid">
                {localArtists.map((artist) => (
                  <ArtistCard key={artist.id} artist={artist} />
                ))}
              </div>
            </section>
          ) : null}

          {results.albums.length > 0 ? (
            <section className="home-section" aria-label={t('search.albumsAria')}>
              <SectionHeader title={t('search.albums')} />
              <div className="card-grid">
                {localAlbums.map((album) => (
                  <AlbumCard key={album.id} album={album} />
                ))}
              </div>
            </section>
          ) : null}

          {results.playlists.length > 0 ? (
            <section className="home-section" aria-label={t('search.playlistsAria')}>
              <SectionHeader title={t('search.playlists')} />
              <div className="card-grid">
                {localPlaylists.map((playlist) => (
                  <PlaylistCard key={playlist.id} playlist={playlist} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {filter !== 'all' ? (
        <div className="search-filtered">
          {filter === 'songs' ? (
            results.songs.length > 0 ? (
              <TrackList
                tracks={results.songs}
                contextIds={results.songs.map((track) => track.id)}
                showAlbum
                showDateAdded
                showCover
                label={t('search.songSearchResults')}
              />
            ) : (
              <p className="browse-empty">{t('search.noSongsMatch', { query })}</p>
            )
          ) : null}
          {filter === 'artists' ? (
            results.artists.length > 0 ? (
              <div className="card-grid">
                {results.artists.map((artist) => (
                  <ArtistCard key={artist.id} artist={artist} />
                ))}
              </div>
            ) : (
              <p className="browse-empty">{t('search.noArtistsMatch', { query })}</p>
            )
          ) : null}
          {filter === 'albums' ? (
            results.albums.length > 0 ? (
              <div className="card-grid">
                {results.albums.map((album) => (
                  <AlbumCard key={album.id} album={album} />
                ))}
              </div>
            ) : (
              <p className="browse-empty">{t('search.noAlbumsMatch', { query })}</p>
            )
          ) : null}
          {filter === 'playlists' ? (
            results.playlists.length > 0 ? (
              <div className="card-grid">
                {results.playlists.map((playlist) => (
                  <PlaylistCard key={playlist.id} playlist={playlist} />
                ))}
              </div>
            ) : (
              <p className="browse-empty">{t('search.noPlaylistsMatch', { query })}</p>
            )
          ) : null}
        </div>
      ) : null}

      {filter === 'all' && hasNoLocal ? (
        <div className="search-local-empty">
          <p>
            <SearchIcon size={16} /> {t('search.noLocalMatches', { query })}
          </p>
          <button type="button" className="btn btn--outline btn--sm" onClick={handleClear}>
            {t('search.clear')}
          </button>
        </div>
      ) : null}

      {renderRemote()}
    </div>
  );
}

function TrackListSlice({ songs }: { songs: Track[] }) {
  const t = useT();
  const contextIds = songs.map((track) => track.id);
  return (
    <TrackList
      tracks={songs.slice(0, 5)}
      contextIds={contextIds}
      showCover
      showHeader={false}
      label={t('search.songResults')}
    />
  );
}
