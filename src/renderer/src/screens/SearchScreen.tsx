import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { compareText, formatDuration, resolveTracks } from '../../../shared/library';
import { searchLibrary } from '../../../shared/search';
import { buildUnifiedSearchView } from '../../../shared/unified-search';
import type {
  UnifiedAlbumItem,
  UnifiedArtistItem,
  UnifiedTrackItem
} from '../../../shared/unified-search';
import type { Album, Artist, Playlist, Track } from '../../../shared/types';
import type { ArchiveSearchItem } from '../../../shared/archive';
import type { CatalogSearchResult } from '../../../shared/catalog';
import { MediaCard, SectionHeader } from '../components/Cards';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import {
  AlbumIcon,
  CloseIcon,
  CloudIcon,
  DownloadIcon,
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
import { cleanErrorMessage, cx } from '../utils';
import { useI18n } from '../i18n';
import type { TFunction } from '../i18n';
import { albumCountLabel, artistCountLabel, formatNumber, playlistCountLabel, songCountLabel } from '../i18n/format';
import { localizeBackendMessage } from '../i18n/backend';
import { localizePlaylist } from '../i18n/helpers';
import { getCloudTrackMeta } from '../../../web/cloud-api';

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
  catalogLoading: boolean;
  archiveLoading: boolean;
  catalog: CatalogSearchResult | null;
  archive: ArchiveSearchItem[];
  catalogError: string | null;
  archiveError: string | null;
}

const EMPTY_REMOTE: RemoteState = {
  catalogLoading: false,
  archiveLoading: false,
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
  const { toast } = useToast();
  const trackMenu = useTrackMenu();
  const albumMenu = useAlbumMenu();
  const artistMenu = useArtistMenu();
  const playlistMenu = usePlaylistMenu();
  const [browse, setBrowse] = useState<BrowseState | null>(null);
  const [filter, setFilter] = useState<ResultFilter>('all');
  const [remote, setRemote] = useState<RemoteState>(EMPTY_REMOTE);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [remoteRetryKey, setRemoteRetryKey] = useState(0);
  const remoteSeq = useRef(0);

  const query = searchQuery.trim();
  const deferredQuery = useDeferredValue(searchQuery);
  const results = useMemo(
    () => searchLibrary(library, playlistsData, deferredQuery, { limitPerSection: 50, albums, artists }),
    [library, playlistsData, deferredQuery, albums, artists]
  );
  const unified = useMemo(
    () =>
      buildUnifiedSearchView({
        query: deferredQuery,
        local: results,
        catalog: remote.catalog,
        archive: remote.archive
      }),
    [deferredQuery, results, remote.catalog, remote.archive]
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
    setRemote((current) => ({
      ...current,
      catalogLoading: true,
      archiveLoading: false,
      catalogError: null,
      archiveError: null
    }));
    const timer = window.setTimeout(() => {
      // Provider-first: GET /v1/search already merges Cloud Archive + Deezer + iTunes + Internet Archive.
      // Fall back to direct Internet Archive search only when the provider fails (offline/unreachable).
      void window.muify
        .searchCatalog(q)
        .then((value) => {
          if (seq !== remoteSeq.current) return;
          setRemote({
            catalogLoading: false,
            archiveLoading: false,
            catalog: value,
            archive: [],
            catalogError: null,
            archiveError: null
          });
        })
        .catch((reason) => {
          if (seq !== remoteSeq.current) return;
          const catalogError = localizeBackendMessage(t, language, cleanErrorMessage(reason, t('search.loadError')));
          setRemote((current) => ({
            ...current,
            catalogLoading: false,
            archiveLoading: true,
            catalog: null,
            catalogError
          }));
          void window.muify
            .searchArchive(q, { rows: 6, page: 1 })
            .then((value) => {
              if (seq !== remoteSeq.current) return;
              setRemote((current) => ({ ...current, archiveLoading: false, archive: value, archiveError: null }));
            })
            .catch((archiveErr) => {
              if (seq !== remoteSeq.current) return;
              setRemote((current) => ({
                ...current,
                archiveLoading: false,
                archive: [],
                archiveError: localizeBackendMessage(t, language, cleanErrorMessage(archiveErr, t('search.loadError')))
              }));
            });
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery, t, language, remoteRetryKey]);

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

  if (stats.trackCount === 0 && query.length === 0) {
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

  const activateLocalTrack = (track: Track, listIds: string[]) => {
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

  const openUnifiedTrack = async (item: UnifiedTrackItem, autoPlay = false) => {
    if (item.origin === 'local') {
      activateLocalTrack(item.track, results.songs.map((track) => track.id));
      return;
    }
    if (busyKey) return;
    setBusyKey(item.key);
    try {
      const localId = await materializeCatalogTrack(item.hit);
      const cloudId = item.hit.track.providerId;
      const meta = getCloudTrackMeta(cloudId);
      if (autoPlay && meta?.audioAvailable && localId) {
        playTrack(localId, { listIds: [localId] });
      } else {
        toast(t('search.trackAdded', { title: item.hit.track.title }), 'success');
      }
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('search.trackError'))), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const openUnifiedAlbum = async (item: UnifiedAlbumItem) => {
    if (item.origin === 'local') {
      navigate({ name: 'album', id: item.album.id });
      return;
    }
    if (item.origin === 'archive') {
      navigate({ name: 'archive', identifier: item.item.identifier });
      return;
    }
    if (busyKey) return;
    const iaId = item.album.externalIds?.archive;
    if (iaId && item.album.inArchive === false && !item.album.externalIds?.deezer && !item.album.externalIds?.itunes) {
      navigate({ name: 'archive', identifier: iaId });
      return;
    }
    setBusyKey(item.key);
    try {
      const albumId = await ensureCatalogAlbum(item.album);
      if (albumId) navigate({ name: 'album', id: albumId });
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('search.albumError'))), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const openUnifiedArtist = async (item: UnifiedArtistItem) => {
    if (item.origin === 'local') {
      navigate({ name: 'artist', id: item.artist.id });
      return;
    }
    if (busyKey) return;
    setBusyKey(item.key);
    try {
      const artistId = await ensureCatalogArtist(item.artist);
      if (artistId) navigate({ name: 'artist', id: artistId });
    } catch (reason) {
      toast(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('search.artistError'))), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const renderTopResult = () => {
    const top = unified.top;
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
    let round = false;

    if (top.kind === 'track') {
      const item = top.item;
      if (item.origin === 'local') {
        const track = item.track;
        const listIds = results.songs.map((entry) => entry.id);
        const isThis = currentTrack?.id === track.id;
        title = track.title;
        subtitle = t('search.songMeta', { artist: track.artist });
        cover = <CoverArt kind="track" coverId={track.coverId} coverUrl={item.coverUrl ?? track.coverUrl} seed={track.album} alt={t('common.coverAlt', { name: track.title })} eager />;
        onOpen = () => activateLocalTrack(track, listIds);
        onPlay = () => activateLocalTrack(track, listIds);
        playing = isThis && state.isPlaying;
        onMore = (button) => trackMenu.openTrackMenuFromButton(button, track, { listIds });
        onContextMenu = (event) => trackMenu.openTrackMenuAt(event, track, { listIds });
        menuLabel = t('common.moreOptionsFor', { name: track.title });
      } else {
        const artistLine = item.hit.track.artists.join(', ') || item.hit.albumArtist;
        title = item.hit.track.title;
        subtitle = t('search.songMeta', { artist: artistLine });
        cover = <CoverArt kind="track" coverUrl={item.coverUrl} seed={item.hit.albumTitle || title} alt={t('common.coverAlt', { name: title })} eager />;
        onOpen = () => void openUnifiedTrack(item, true);
        onPlay = () => void openUnifiedTrack(item, true);
      }
    } else if (top.kind === 'album') {
      const item = top.item;
      if (item.origin === 'local') {
        const album = item.album;
        const active = recent?.type === 'album' && recent.id === album.id && Boolean(currentTrack && album.trackIds.includes(currentTrack.id));
        title = album.title;
        subtitle = t('search.albumMeta', { artist: album.artist });
        cover = <CoverArt kind="album" coverId={album.coverId} coverUrl={item.coverUrl} seed={album.id} alt={t('common.coverAlt', { name: album.title })} eager />;
        onOpen = () => navigate({ name: 'album', id: album.id });
        onPlay = () => {
          const playable = album.trackIds.filter((id) => tracksById[id] && isTrackPlayable(tracksById[id]));
          if (playable.length === 0) {
            navigate({ name: 'album', id: album.id });
            return;
          }
          if (active) togglePlay();
          else playContext(playable, { recent: { type: 'album', id: album.id } });
        };
        playing = active && state.isPlaying;
        onMore = (button) => albumMenu.openFromButton(button, album);
        onContextMenu = (event) => albumMenu.openAt(event, album);
        menuLabel = t('common.moreOptionsFor', { name: album.title });
      } else if (item.origin === 'catalog') {
        title = item.album.title;
        subtitle = t('search.albumMeta', { artist: item.album.artistName });
        cover = <CoverArt kind="album" coverUrl={item.coverUrl} seed={item.album.title} alt={t('common.coverAlt', { name: title })} eager />;
        onOpen = () => void openUnifiedAlbum(item);
        onPlay = () => void openUnifiedAlbum(item);
      } else {
        title = item.item.title;
        subtitle = t('search.albumMeta', { artist: item.item.creator || t('common.unknownCreator') });
        cover = <CoverArt kind="album" coverUrl={item.coverUrl} seed={item.item.identifier} alt={t('common.coverAlt', { name: title })} eager />;
        onOpen = () => void openUnifiedAlbum(item);
        onPlay = () => void openUnifiedAlbum(item);
      }
    } else if (top.kind === 'artist') {
      round = true;
      const item = top.item;
      if (item.origin === 'local') {
        const artist = item.artist;
        const active = recent?.type === 'artist' && recent.id === artist.id && Boolean(currentTrack && artist.trackIds.includes(currentTrack.id));
        title = artist.name;
        subtitle = t('common.artist');
        cover = <CoverArt kind="artist" coverId={artist.coverId} coverUrl={item.imageUrl} seed={artist.id} alt={artist.name} eager />;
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
        title = item.artist.name;
        subtitle = t('common.artist');
        cover = <CoverArt kind="artist" coverUrl={item.imageUrl} seed={title} alt={title} eager />;
        onOpen = () => void openUnifiedArtist(item);
        onPlay = () => void openUnifiedArtist(item);
      }
    } else {
      const playlist: Playlist = top.playlist;
      const ids = resolveTracks(playlist.trackIds, tracksById).map((track) => track.id);
      const playable = ids.filter((id) => tracksById[id] && isTrackPlayable(tracksById[id]));
      const active = recent?.type === 'playlist' && recent.id === playlist.id && Boolean(currentTrack && ids.includes(currentTrack.id));
      const display = localizePlaylist(playlist, t);
      title = display.name;
      subtitle = t('search.playlistMeta', { songs: songCountLabel(t, language, ids.length) });
      cover = <CoverArt kind="playlist" coverIds={coverIdsForPlaylist(playlist)} seed={playlist.id} alt={t('common.coverAlt', { name: display.name })} eager />;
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
      menuLabel = t('common.moreOptionsFor', { name: display.name });
    }

    return (
      <div className={cx('top-card', round && 'top-card--round')} onContextMenu={onContextMenu ?? undefined}>
        <div className="top-card__art-wrap">
          <button
            type="button"
            className={cx('top-card__art-btn', round && 'top-card__art-btn--round')}
            onClick={onOpen}
            tabIndex={-1}
            aria-label={t('common.openNamed', { name: title })}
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

  const renderUnifiedSongRow = (item: UnifiedTrackItem, index: number, eager: boolean) => {
    if (item.origin === 'local') {
      const track = item.track;
      const isCurrent = currentTrack?.id === track.id;
      const isPlaying = isCurrent && state.isPlaying;
      const cloudReady = Boolean(cloud.enabled && cloud.hasToken && track.cloud?.audioAvailable && !hasLocalFile(track));
      return (
        <li
          key={item.key}
          className={cx('unified-song-row', isCurrent && 'is-current', isPlaying && 'is-playing')}
          onContextMenu={(event) => trackMenu.openTrackMenuAt(event, track, { listIds: results.songs.map((s) => s.id) })}
        >
          <button
            type="button"
            className="unified-song-row__index"
            onClick={() => void openUnifiedTrack(item, true)}
            aria-label={isPlaying ? t('common.pauseNamed', { name: track.title }) : t('common.playNamed', { name: track.title })}
          >
            <span className="unified-song-row__num">{index + 1}</span>
            <span className="unified-song-row__play">{isPlaying ? <PauseIcon size={14} /> : <PlayIcon size={14} />}</span>
          </button>
          <CoverArt kind="track" coverId={track.coverId} coverUrl={item.coverUrl ?? track.coverUrl} seed={track.album || track.title} className="unified-song-row__art" alt="" eager={eager} />
          <button type="button" className="unified-song-row__meta" onClick={() => void openUnifiedTrack(item, true)}>
            <span className="unified-song-row__title">{track.title}</span>
            <span className="unified-song-row__sub">
              <span className="unified-song-row__artist">{track.artist}</span>
              {cloudReady ? (
                <span className="track-cloud-pill">
                  <CloudIcon size={12} />
                  {t('trackList.streamsFromCloud')}
                </span>
              ) : null}
            </span>
          </button>
          <span className="unified-song-row__dur">{track.durationMs > 0 ? formatDuration(track.durationMs) : ''}</span>
          <button
            type="button"
            className="icon-btn unified-song-row__action"
            onClick={(event) => trackMenu.openTrackMenuFromButton(event.currentTarget, track, { listIds: results.songs.map((s) => s.id) })}
            aria-label={t('common.moreOptionsFor', { name: track.title })}
            title={t('common.moreOptions')}
          >
            <MoreIcon size={18} />
          </button>
        </li>
      );
    }

    const title = item.hit.track.title;
    const artistLine = item.hit.track.artists.join(', ') || item.hit.albumArtist;
    const durationMs = item.hit.track.durationMs;
    const meta = getCloudTrackMeta(item.hit.track.providerId);
    const cloudStreamable = Boolean(meta?.audioAvailable);
    const isBusy = busyKey === item.key;

    return (
      <li key={item.key} className="unified-song-row">
        <button
          type="button"
          className="unified-song-row__index"
          disabled={busyKey !== null}
          onClick={() => void openUnifiedTrack(item, true)}
          aria-label={t('common.playNamed', { name: title })}
        >
          <span className="unified-song-row__num">{index + 1}</span>
          <span className="unified-song-row__play"><PlayIcon size={14} /></span>
        </button>
        <CoverArt kind="track" coverUrl={item.coverUrl} seed={`${artistLine}-${title}`} className="unified-song-row__art" alt="" eager={eager} />
        <button
          type="button"
          className="unified-song-row__meta"
          disabled={busyKey !== null}
          onClick={() => void openUnifiedTrack(item, true)}
        >
          <span className="unified-song-row__title">{title}</span>
          <span className="unified-song-row__sub">
            <span className="unified-song-row__artist">{artistLine}</span>
            {cloudStreamable ? (
              <span className="track-cloud-pill">
                <CloudIcon size={12} />
                {t('trackList.streamsFromCloud')}
              </span>
            ) : null}
          </span>
        </button>
        <span className="unified-song-row__dur">{durationMs > 0 ? formatDuration(durationMs) : ''}</span>
        <button
          type="button"
          className="icon-btn unified-song-row__action"
          disabled={busyKey !== null}
          onClick={() => void openUnifiedTrack(item, false)}
          aria-label={t('search.add')}
          title={t('search.add')}
        >
          {isBusy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <DownloadIcon size={16} />}
        </button>
      </li>
    );
  };

  const renderUnifiedArtistCard = (item: UnifiedArtistItem) => {
    if (item.origin === 'local') return <ArtistCard key={item.key} artist={item.artist} />;
    const name = item.artist.name;
    return (
      <MediaCard
        key={item.key}
        title={name}
        subtitle={t('common.artist')}
        round
        cover={<CoverArt kind="artist" coverUrl={item.imageUrl} seed={name} alt={name} />}
        onOpen={() => void openUnifiedArtist(item)}
        onPlay={() => void openUnifiedArtist(item)}
      />
    );
  };

  const renderUnifiedAlbumCard = (item: UnifiedAlbumItem) => {
    if (item.origin === 'local') return <AlbumCard key={item.key} album={item.album} />;
    const title = item.origin === 'catalog' ? item.album.title : item.item.title;
    const artistName = item.origin === 'catalog' ? item.album.artistName : item.item.creator || t('common.unknownCreator');
    const subtitle = item.year ? `${artistName} • ${formatNumber(language, item.year)}` : artistName;
    return (
      <MediaCard
        key={item.key}
        title={title}
        subtitle={subtitle}
        cover={<CoverArt kind="album" coverUrl={item.coverUrl} seed={item.key} alt={t('common.coverAlt', { name: title })} />}
        onOpen={() => void openUnifiedAlbum(item)}
        onPlay={() => void openUnifiedAlbum(item)}
      />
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
          <TrackList tracks={allTracksSorted} contextIds={allTracksSorted.map((track) => track.id)} showAlbum showDateAdded showCover label={t('search.allSongsLabel')} />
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

  if (query.length === 0) {
    const categoryTiles: Array<{ key: string; label: string; icon: React.ReactNode; colorIndex: number; onClick: () => void }> = [];
    let tileColor = 0;
    if (likedCount > 0) {
      categoryTiles.push({ key: 'liked', label: t('liked.title'), icon: <HeartIcon size={44} filled />, colorIndex: tileColor++, onClick: () => navigate({ name: 'liked' }) });
    }
    categoryTiles.push(
      { key: 'all', label: t('search.allSongs'), icon: <MusicNoteIcon size={44} />, colorIndex: tileColor++, onClick: () => setBrowse({ kind: 'all', title: t('search.allSongs'), colorIndex: 0 }) },
      { key: 'artists', label: t('search.artists'), icon: <MicIcon size={44} />, colorIndex: tileColor++, onClick: () => setBrowse({ kind: 'artists', title: t('search.artists'), colorIndex: 1 }) },
      { key: 'albums', label: t('search.albums'), icon: <AlbumIcon size={44} />, colorIndex: tileColor++, onClick: () => setBrowse({ kind: 'albums', title: t('search.albums'), colorIndex: 2 }) },
      { key: 'playlists', label: t('search.playlists'), icon: <LibraryIcon size={44} />, colorIndex: tileColor++, onClick: () => setBrowse({ kind: 'playlists', title: t('search.playlists'), colorIndex: 3 }) }
    );
    for (const genre of genres.slice(0, 8)) {
      const index = tileColor++;
      categoryTiles.push({ key: `genre-${genre.name}`, label: genre.name, icon: <SparklesIcon size={44} />, colorIndex: index, onClick: () => setSearchQuery(genre.name) });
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
                  <button type="button" className="recent-search-chip__remove" onClick={() => void removeRecentSearch(entry)} aria-label={t('search.removeRecent', { query: entry })}>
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
              <button key={tile.key} type="button" className="browse-tile" style={tileStyle(tile.colorIndex)} onClick={tile.onClick}>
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

  const anyRemoteLoading = remote.catalogLoading || remote.archiveLoading;
  const allRemoteFailed = !anyRemoteLoading && remote.catalogError !== null && remote.archiveError !== null;
  const hasAnyResults =
    unified.songs.length > 0 ||
    unified.artists.length > 0 ||
    unified.albums.length > 0 ||
    unified.playlists.length > 0;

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
        {anyRemoteLoading ? (
          <span className="search-filters__loading" role="status" aria-label={t('search.searching')}>
            <span className="spinner spinner--sm" aria-hidden="true" />
          </span>
        ) : null}
        <button type="button" className="btn btn--ghost btn--sm search-filters__clear" onClick={handleClear}>
          {t('search.clear')}
        </button>
      </div>

      {filter === 'all' && hasAnyResults ? (
        <div className="search-results">
          <div className={cx('search-results__top', unified.songs.length === 0 && 'search-results__top--single')}>
            <section aria-label={t('search.topResultAria')}>
              <h2 className="block-title">{t('search.topResult')}</h2>
              {renderTopResult()}
            </section>
            {unified.songs.length > 0 ? (
              <section className="search-results__songs" aria-label={t('search.songsAria')}>
                <h2 className="block-title">{t('search.songs')}</h2>
                <div className="search-songs-panel">
                  <ul className="unified-song-list" aria-label={t('search.songResults')}>
                    {unified.songs.slice(0, 5).map((item, idx) => renderUnifiedSongRow(item, idx, true))}
                  </ul>
                </div>
              </section>
            ) : null}
          </div>

          {unified.artists.length > 0 ? (
            <section className="home-section" aria-label={t('search.artistsAria')}>
              <SectionHeader title={t('search.artists')} />
              <div className="card-grid">{unified.artists.slice(0, 6).map((item) => renderUnifiedArtistCard(item))}</div>
            </section>
          ) : null}

          {unified.albums.length > 0 ? (
            <section className="home-section" aria-label={t('search.albumsAria')}>
              <SectionHeader title={t('search.albums')} />
              <div className="card-grid">{unified.albums.slice(0, 6).map((item) => renderUnifiedAlbumCard(item))}</div>
            </section>
          ) : null}

          {unified.playlists.length > 0 ? (
            <section className="home-section" aria-label={t('search.playlistsAria')}>
              <SectionHeader title={t('search.playlists')} />
              <div className="card-grid">
                {unified.playlists.slice(0, 6).map((playlist) => (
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
            unified.songs.length > 0 ? (
              <div className="search-songs-panel">
                <ul className="unified-song-list" aria-label={t('search.songSearchResults')}>
                  {unified.songs.map((item, idx) => renderUnifiedSongRow(item, idx, idx < 8))}
                </ul>
              </div>
            ) : !anyRemoteLoading ? (
              <p className="browse-empty">{t('search.noMatches', { query })}</p>
            ) : null
          ) : null}
          {filter === 'artists' ? (
            unified.artists.length > 0 ? (
              <div className="card-grid">{unified.artists.map((item) => renderUnifiedArtistCard(item))}</div>
            ) : !anyRemoteLoading ? (
              <p className="browse-empty">{t('search.noMatches', { query })}</p>
            ) : null
          ) : null}
          {filter === 'albums' ? (
            unified.albums.length > 0 ? (
              <div className="card-grid">{unified.albums.map((item) => renderUnifiedAlbumCard(item))}</div>
            ) : !anyRemoteLoading ? (
              <p className="browse-empty">{t('search.noMatches', { query })}</p>
            ) : null
          ) : null}
          {filter === 'playlists' ? (
            unified.playlists.length > 0 ? (
              <div className="card-grid">
                {unified.playlists.map((playlist) => (
                  <PlaylistCard key={playlist.id} playlist={playlist} />
                ))}
              </div>
            ) : (
              <p className="browse-empty">{t('search.noPlaylistsMatch', { query })}</p>
            )
          ) : null}
        </div>
      ) : null}

      {filter === 'all' && !hasAnyResults && !anyRemoteLoading ? (
        <div className="search-local-empty">
          <p>
            <SearchIcon size={16} /> {allRemoteFailed ? t('search.loadError') : t('search.noMatches', { query })}
          </p>
          {allRemoteFailed ? (
            <button type="button" className="btn btn--outline btn--sm" onClick={() => setRemoteRetryKey((value) => value + 1)}>
              {t('common.retry')}
            </button>
          ) : (
            <button type="button" className="btn btn--outline btn--sm" onClick={handleClear}>
              {t('search.clear')}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
