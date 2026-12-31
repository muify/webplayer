import { useMemo, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { resolveTracks } from '../../../shared/library';
import type { Album, Artist, Mix, Playlist } from '../../../shared/types';
import { MediaCard, QuickTile, SectionHeader } from '../components/Cards';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import {
  DownloadIcon,
  FolderIcon,
  FolderPlusIcon,
  NextIcon,
  PlayIcon,
  PlusIcon,
  QueueIcon,
  SearchIcon,
  ShieldIcon,
  SparklesIcon,
  MusicNoteIcon,
  HeadphonesIcon
} from '../components/Icons';
import { useAlbumMenu, useArtistMenu, usePlaylistMenu } from '../components/menus';
import { TrackList } from '../components/TrackList';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { usePlayer } from '../state/player';
import { useToast } from '../state/toast';
import { useUI } from '../state/ui';
import type { MenuItem } from '../state/ui';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { formatLocalLongDuration, formatNumber, formatToday as formatTodayLocal, songCountLabel } from '../i18n/format';
import { localizeMix, localizePlaylist } from '../i18n/helpers';

function greetingKeyForHour(hour: number): TranslationKey {
  if (hour >= 5 && hour < 12) return 'home.greeting.morning';
  if (hour >= 12 && hour < 18) return 'home.greeting.afternoon';
  return 'home.greeting.evening';
}

type RecentCard =
  | { key: string; kind: 'playlist'; playlist: Playlist }
  | { key: string; kind: 'album'; album: Album }
  | { key: string; kind: 'artist'; artist: Artist }
  | { key: string; kind: 'mix'; mix: Mix }
  | { key: string; kind: 'liked' };

export function HomeScreen() {
  const { t, language } = useI18n();
  const {
    library,
    tracksById,
    albums,
    artists,
    mixes,
    playlists,
    playlistsData,
    stats,
    likedCount,
    isAddingFolder,
    addFolders,
    coverIdsForPlaylist,
    isTrackPlayable,
    history
  } = useLibrary();
  const { navigate } = useNavigation();
  const { state, currentTrack, playContext, togglePlay, toggleShuffle, playNext, addToQueue } = usePlayer();
  const { openContextMenu, openContextMenuAtElement, openModal } = useUI();
  const { toast } = useToast();
  const playlistMenu = usePlaylistMenu();
  const albumMenu = useAlbumMenu();
  const artistMenu = useArtistMenu();

  const now = useMemo(() => new Date(), []);
  const greeting = t(greetingKeyForHour(now.getHours()));
  const todayLabel = useMemo(() => formatTodayLocal(language, now), [now, language]);
  const isEmpty = stats.trackCount === 0;
  const activeContext = state.recentlyPlayed[0] ?? null;
  const [contentFilter, setContentFilter] = useState<'all' | 'music' | 'playlists'>('all');

  const likedIds = useMemo(
    () => resolveTracks(playlistsData.likedTrackIds, tracksById).map((track) => track.id),
    [playlistsData.likedTrackIds, tracksById]
  );
  const playableOf = (ids: string[]) =>
    ids.filter((id) => {
      const track = tracksById[id];
      return Boolean(track && isTrackPlayable(track));
    });

  const isContextActive = (type: string, id: string, ids: readonly string[]) =>
    Boolean(
      activeContext &&
        activeContext.type === type &&
        activeContext.id === id &&
        currentTrack &&
        ids.includes(currentTrack.id)
    );

  const playlistIds = (playlist: Playlist) => resolveTracks(playlist.trackIds, tracksById).map((track) => track.id);

  const playLiked = () => {
    const ids = playableOf(likedIds);
    if (ids.length === 0) return;
    if (isContextActive('liked', 'liked', likedIds)) togglePlay();
    else playContext(ids, { recent: { type: 'liked', id: 'liked' } });
  };
  const playPlaylist = (playlist: Playlist) => {
    const ids = playableOf(playlistIds(playlist));
    if (ids.length === 0) return;
    if (isContextActive('playlist', playlist.id, ids)) togglePlay();
    else playContext(ids, { recent: { type: 'playlist', id: playlist.id } });
  };
  const playAlbum = (album: Album) => {
    const ids = playableOf(album.trackIds);
    if (ids.length === 0) return;
    if (isContextActive('album', album.id, ids)) togglePlay();
    else playContext(ids, { recent: { type: 'album', id: album.id } });
  };
  const playArtist = (artist: Artist) => {
    const ids = playableOf(artist.trackIds);
    if (ids.length === 0) return;
    if (isContextActive('artist', artist.id, ids)) togglePlay();
    else playContext(ids, { recent: { type: 'artist', id: artist.id } });
  };
  const playMix = (mix: Mix) => {
    const ids = playableOf(mix.trackIds);
    if (ids.length === 0) return;
    if (isContextActive('mix', mix.id, ids)) togglePlay();
    else playContext(ids, { recent: { type: 'mix', id: mix.id } });
  };

  const mixMenuItems = (mix: Mix): MenuItem[] => [
    {
      label: t('menu.play'),
      icon: <PlayIcon size={18} />,
      onSelect: () => playMix(mix)
    },
    {
      label: t('menu.playNext'),
      icon: <NextIcon size={18} />,
      onSelect: () => {
        if (playNext(mix.trackIds)) toast(t('home.mixNextToast', { title: mix.title }), 'success');
      }
    },
    {
      label: t('menu.addToQueue'),
      icon: <QueueIcon size={18} />,
      onSelect: () => {
        if (addToQueue(mix.trackIds)) {
          toast(
            t('home.mixQueuedToast', {
              songs: songCountLabel(t, language, mix.trackIds.length),
              title: mix.title
            }),
            'success'
          );
        }
      }
    }
  ];

  const openMixMenuAt = (event: ReactMouseEvent, mix: Mix) => {
    event.preventDefault();
    event.stopPropagation();
    openContextMenu({ x: event.clientX, y: event.clientY }, mixMenuItems(mix));
  };
  const openMixMenuFromButton = (button: HTMLElement, mix: Mix) => {
    openContextMenuAtElement(button, mixMenuItems(mix));
  };

  // Resolve recently played entries to items that still exist in the library.
  const recentCards = useMemo<RecentCard[]>(() => {
    const out: RecentCard[] = [];
    const seen = new Set<string>();
    for (const item of state.recentlyPlayed) {
      let card: RecentCard | null = null;
      if (item.type === 'playlist') {
        const playlist = playlists.find((entry) => entry.id === item.id);
        if (playlist) card = { key: `playlist-${playlist.id}`, kind: 'playlist', playlist };
      } else if (item.type === 'album') {
        const album = albums.find((entry) => entry.id === item.id);
        if (album) card = { key: `album-${album.id}`, kind: 'album', album };
      } else if (item.type === 'artist') {
        const artist = artists.find((entry) => entry.id === item.id);
        if (artist) card = { key: `artist-${artist.id}`, kind: 'artist', artist };
      } else if (item.type === 'mix') {
        const mix = mixes.find((entry) => entry.id === item.id);
        if (mix) card = { key: `mix-${mix.id}`, kind: 'mix', mix };
      } else if (item.type === 'liked') {
        if (likedCount > 0) card = { key: 'liked', kind: 'liked' };
      }
      if (card && !seen.has(card.key)) {
        seen.add(card.key);
        out.push(card);
      }
      if (out.length >= 6) break;
    }
    return out;
  }, [state.recentlyPlayed, playlists, albums, artists, mixes, likedCount]);

  const recentlyAddedAlbums = useMemo(
    () => albums.slice().sort((a, b) => b.addedAt - a.addedAt).slice(0, 5),
    [albums]
  );

  const recentPlayTracks = useMemo(
    () => resolveTracks(history.recentTrackIds, tracksById),
    [history.recentTrackIds, tracksById]
  );
  const downloadedAlbums = useMemo(
    () =>
      albums
        .filter((album) => album.trackIds.some((id) => Boolean(tracksById[id]?.path)))
        .slice()
        .sort((a, b) => b.addedAt - a.addedAt)
        .slice(0, 6),
    [albums, tracksById]
  );

  if (isEmpty) {
    return (
      <div className="home home--empty">
        <EmptyState
          className="first-run"
          icon={
            <span className="first-run__art">
              <img src="./icons/muify-icon.svg" alt="" width={88} height={88} draggable={false} />
            </span>
          }
          eyebrow={t('home.firstRun.eyebrow')}
          title={t('home.firstRun.title', { greeting })}
          description={<>{t('home.firstRun.description')}</>}
          actions={
            <>
              <button
                type="button"
                className="btn btn--primary btn--lg"
                onClick={() => {
                  if (!isAddingFolder) void addFolders();
                }}
                disabled={isAddingFolder}
              >
                <FolderPlusIcon size={20} />
                {isAddingFolder ? t('home.firstRun.openingPicker') : t('home.firstRun.addFolder')}
              </button>
              <button type="button" className="btn btn--outline btn--lg" onClick={() => openModal({ type: 'createPlaylist' })}>
                <PlusIcon size={20} />
                {t('home.firstRun.createPlaylist')}
              </button>
            </>
          }
        />
        <div className="first-run__drop" role="note">
          <FolderIcon size={18} />
          <span>{t('home.firstRun.drop')}</span>
        </div>
        <ul className="first-run__features" aria-label={t('home.firstRun.why')}>
          <li>
            <span className="first-run__feature-icon" aria-hidden="true">
              <ShieldIcon size={20} />
            </span>
            <div>
              <strong>{t('home.firstRun.localTitle')}</strong>
              <span>{t('home.firstRun.localText')}</span>
            </div>
          </li>
          <li>
            <span className="first-run__feature-icon" aria-hidden="true">
              <MusicNoteIcon size={20} />
            </span>
            <div>
              <strong>{t('home.firstRun.tagsTitle')}</strong>
              <span>{t('home.firstRun.tagsText')}</span>
            </div>
          </li>
          <li>
            <span className="first-run__feature-icon" aria-hidden="true">
              <HeadphonesIcon size={20} />
            </span>
            <div>
              <strong>{t('home.firstRun.playTitle')}</strong>
              <span>{t('home.firstRun.playText')}</span>
            </div>
          </li>
        </ul>
      </div>
    );
  }

  // Quick tiles: Liked Songs, playlists, mixes, then albums to fill the grid.
  const quickTiles: Array<
    | { key: string; kind: 'liked' }
    | { key: string; kind: 'playlist'; playlist: Playlist }
    | { key: string; kind: 'mix'; mix: Mix }
    | { key: string; kind: 'album'; album: Album }
  > = [{ key: 'liked', kind: 'liked' }];
  for (const playlist of playlists.slice(0, 2)) quickTiles.push({ key: `pl-${playlist.id}`, kind: 'playlist', playlist });
  for (const mix of mixes.slice(0, 3)) quickTiles.push({ key: `mix-${mix.id}`, kind: 'mix', mix });
  for (const album of albums) {
    if (quickTiles.length >= 6) break;
    quickTiles.push({ key: `al-${album.id}`, kind: 'album', album });
  }
  const tiles = quickTiles.slice(0, 6);

  const renderRecentCard = (card: RecentCard) => {
    if (card.kind === 'liked') {
      return (
        <MediaCard
          key={card.key}
          title={t('liked.title')}
          subtitle={`${t('common.playlist')} • ${songCountLabel(t, language, likedCount)}`}
          cover={<CoverArt kind="liked" alt={t('liked.title')} />}
          onOpen={() => navigate({ name: 'liked' })}
          onPlay={playLiked}
          playing={state.isPlaying && isContextActive('liked', 'liked', likedIds)}
        />
      );
    }
    if (card.kind === 'playlist') {
      const { playlist } = card;
      const count = playlistIds(playlist).length;
      const display = localizePlaylist(playlist, t);
      return (
        <MediaCard
          key={card.key}
          title={display.name}
          subtitle={`${t('common.playlist')} • ${songCountLabel(t, language, count)}`}
          cover={
            <CoverArt
              kind="playlist"
              coverIds={coverIdsForPlaylist(playlist)}
              seed={playlist.id}
              alt={t('common.coverAlt', { name: display.name })}
            />
          }
          onOpen={() => navigate({ name: 'playlist', id: playlist.id })}
          onPlay={() => playPlaylist(playlist)}
          playing={state.isPlaying && isContextActive('playlist', playlist.id, playlistIds(playlist))}
          onMore={(button) => playlistMenu.openFromButton(button, playlist.id)}
          onContextMenu={(event) => playlistMenu.openAt(event, playlist)}
          menuLabel={t('common.moreOptionsFor', { name: display.name })}
        />
      );
    }
    if (card.kind === 'album') {
      const { album } = card;
      return (
        <MediaCard
          key={card.key}
          title={album.title}
          subtitle={album.artist}
          cover={<CoverArt kind="album" coverId={album.coverId} seed={album.id} alt={t('common.coverAlt', { name: album.title })} />}
          onOpen={() => navigate({ name: 'album', id: album.id })}
          onPlay={() => playAlbum(album)}
          playing={state.isPlaying && isContextActive('album', album.id, album.trackIds)}
          onMore={(button) => albumMenu.openFromButton(button, album)}
          onContextMenu={(event) => albumMenu.openAt(event, album)}
          menuLabel={t('common.moreOptionsFor', { name: album.title })}
        />
      );
    }
    if (card.kind === 'artist') {
      const { artist } = card;
      return (
        <MediaCard
          key={card.key}
          title={artist.name}
          subtitle={t('common.artist')}
          round
          cover={<CoverArt kind="artist" coverId={artist.coverId} seed={artist.id} alt={`${artist.name}`} />}
          onOpen={() => navigate({ name: 'artist', id: artist.id })}
          onPlay={() => playArtist(artist)}
          playing={state.isPlaying && isContextActive('artist', artist.id, artist.trackIds)}
          onMore={(button) => artistMenu.openFromButton(button, artist)}
          onContextMenu={(event) => artistMenu.openAt(event, artist)}
          menuLabel={t('common.moreOptionsFor', { name: artist.name })}
        />
      );
    }
    const mix = localizeMix(card.mix, t, language);
    return (
      <MediaCard
        key={card.key}
        title={mix.title}
        subtitle={mix.subtitle}
        cover={<CoverArt kind="mix" coverIds={mix.coverIds} seed={mix.id} alt={t('common.coverAlt', { name: mix.title })} />}
        onOpen={() => navigate({ name: 'mix', id: mix.id })}
        onPlay={() => playMix(mix)}
        playing={state.isPlaying && isContextActive('mix', mix.id, mix.trackIds)}
        onMore={(button) => openMixMenuFromButton(button, mix)}
        onContextMenu={(event) => openMixMenuAt(event, mix)}
        menuLabel={t('common.moreOptionsFor', { name: mix.title })}
      />
    );
  };

  return (
    <div className="home">
      <section className="home-hero" aria-labelledby="home-greeting">
        <p className="home-hero__date">{todayLabel}</p>
        <h1 id="home-greeting" className="home-hero__greeting">
          {greeting}
        </h1>
        <p className="home-hero__sub">
          {t('home.librarySummary', { songs: songCountLabel(t, language, stats.trackCount) })}
          {stats.totalDurationMs > 0
            ? ` • ${t('home.listeningTime', { duration: formatLocalLongDuration(t, language, stats.totalDurationMs) })}`
            : ''}
        </p>
        <div className="quick-grid" aria-label={t('home.quickAccess')}>
          {tiles.map((tile) => {
            if (tile.kind === 'liked') {
              return (
                <QuickTile
                  key={tile.key}
                  title={t('liked.title')}
                  cover={<CoverArt kind="liked" />}
                  onOpen={() => navigate({ name: 'liked' })}
                  onPlay={playLiked}
                  playing={state.isPlaying && isContextActive('liked', 'liked', likedIds)}
                  openLabel={t('home.openLiked', { count: songCountLabel(t, language, likedCount) })}
                />
              );
            }
            if (tile.kind === 'playlist') {
              const { playlist } = tile;
              const display = localizePlaylist(playlist, t);
              return (
                <QuickTile
                  key={tile.key}
                  title={display.name}
                  cover={
                    <CoverArt
                      kind="playlist"
                      coverIds={coverIdsForPlaylist(playlist)}
                      seed={playlist.id}
                      alt={t('common.coverAlt', { name: display.name })}
                    />
                  }
                  onOpen={() => navigate({ name: 'playlist', id: playlist.id })}
                  onPlay={() => playPlaylist(playlist)}
                  onContextMenu={(event) => playlistMenu.openAt(event, playlist)}
                  playing={state.isPlaying && isContextActive('playlist', playlist.id, playlistIds(playlist))}
                />
              );
            }
            if (tile.kind === 'mix') {
              const mix = localizeMix(tile.mix, t, language);
              return (
                <QuickTile
                  key={tile.key}
                  title={mix.title}
                  cover={<CoverArt kind="mix" coverIds={mix.coverIds} seed={mix.id} alt={t('common.coverAlt', { name: mix.title })} />}
                  onOpen={() => navigate({ name: 'mix', id: mix.id })}
                  onPlay={() => playMix(mix)}
                  onContextMenu={(event) => openMixMenuAt(event, mix)}
                  playing={state.isPlaying && isContextActive('mix', mix.id, mix.trackIds)}
                />
              );
            }
            const { album } = tile;
            return (
              <QuickTile
                key={tile.key}
                title={album.title}
                cover={<CoverArt kind="album" coverId={album.coverId} seed={album.id} alt={t('common.coverAlt', { name: album.title })} />}
                onOpen={() => navigate({ name: 'album', id: album.id })}
                onPlay={() => playAlbum(album)}
                onContextMenu={(event) => albumMenu.openAt(event, album)}
                playing={state.isPlaying && isContextActive('album', album.id, album.trackIds)}
              />
            );
          })}
        </div>
      </section>

      <div className="home-filter-chips" role="group" aria-label={t('home.filter.label')}>
        {(['all', 'music', 'playlists'] as const).map((option) => (
          <button
            key={option}
            type="button"
            className={contentFilter === option ? 'side-chip is-active' : 'side-chip'}
            aria-pressed={contentFilter === option}
            onClick={() => setContentFilter(option)}
          >
            {option === 'all' ? t('home.filter.all') : option === 'music' ? t('home.filter.music') : t('home.filter.playlists')}
          </button>
        ))}
      </div>

      {contentFilter !== 'playlists' ? (
        <>
          <section
            className="home-section"
            aria-label={recentCards.length > 0 ? t('home.jumpBackIn') : t('home.recentlyAdded')}
          >
            <SectionHeader title={recentCards.length > 0 ? t('home.jumpBackIn') : t('home.recentlyAdded')} />
            <div className="card-grid">
              {recentCards.length > 0
                ? recentCards.map(renderRecentCard)
                : recentlyAddedAlbums.map((album) =>
                    renderRecentCard({ key: `album-${album.id}`, kind: 'album', album })
                  )}
            </div>
          </section>

          {recentPlayTracks.length > 0 ? (
            <section className="home-section" aria-label={t('home.recentPlays')}>
              <SectionHeader
                title={t('home.recentPlays')}
                actionLabel={t('home.showAll')}
                onAction={() => navigate({ name: 'playlist', id: 'pl_recent_plays' })}
              />
              <TrackList
                tracks={recentPlayTracks.slice(0, 5)}
                contextIds={recentPlayTracks.map((track) => track.id)}
                showAlbum
                showCover
                label={t('home.recentPlays')}
              />
            </section>
          ) : null}

          {downloadedAlbums.length > 0 ? (
            <section className="home-section" aria-label={t('home.downloadedAlbums')}>
              <SectionHeader
                title={t('home.downloadedAlbums')}
                actionLabel={t('home.showLibrary')}
                onAction={() => navigate({ name: 'library', tab: 'albums' })}
              />
              <div className="card-grid">
                {downloadedAlbums.map((album) => (
                  <MediaCard
                    key={`downloaded-${album.id}`}
                    title={album.title}
                    subtitle={`${album.artist}${album.year ? ` • ${album.year}` : ''}`}
                    cover={<CoverArt kind="album" coverId={album.coverId} seed={album.id} alt={`${album.title} cover`} />}
                    onOpen={() => navigate({ name: 'album', id: album.id })}
                    onPlay={() => playAlbum(album)}
                    playing={state.isPlaying && isContextActive('album', album.id, album.trackIds)}
                    onMore={(button) => albumMenu.openFromButton(button, album)}
                    onContextMenu={(event) => albumMenu.openAt(event, album)}
                    menuLabel={`More options for ${album.title}`}
                  />
                ))}
              </div>
            </section>
          ) : null}

          <section className="home-section" aria-label={t('home.discover.title')}>
            <div className="discover-card">
              <span className="discover-card__icon" aria-hidden="true">
                <DownloadIcon size={24} />
              </span>
              <div className="discover-card__text">
                <strong>{t('home.discover.title')}</strong>
                <span>{t('home.discover.text')}</span>
              </div>
              <button type="button" className="btn btn--outline" onClick={() => navigate({ name: 'archiveSearch' })}>
                <SearchIcon size={16} />
                {t('home.discover.button')}
              </button>
            </div>
          </section>

          {mixes.length > 0 ? (
        <section className="home-section" aria-label={t('home.madeForYou')}>
          <SectionHeader title={t('home.madeForYou')} />
          <div className="card-grid">
            {mixes.map((rawMix) => {
              const mix = localizeMix(rawMix, t, language);
              return (
                <MediaCard
                  key={mix.id}
                  title={mix.title}
                  subtitle={mix.subtitle}
                  cover={<CoverArt kind="mix" coverIds={mix.coverIds} seed={mix.id} alt={t('common.coverAlt', { name: mix.title })} />}
                  onOpen={() => navigate({ name: 'mix', id: mix.id })}
                  onPlay={() => playMix(mix)}
                  playing={state.isPlaying && isContextActive('mix', mix.id, mix.trackIds)}
                  onMore={(button) => openMixMenuFromButton(button, mix)}
                  onContextMenu={(event) => openMixMenuAt(event, mix)}
                  menuLabel={t('common.moreOptionsFor', { name: mix.title })}
                />
              );
            })}
          </div>
          <p className="home-section__note">
            <SparklesIcon size={14} /> {t('home.mixesNote')}
          </p>
        </section>
      ) : null}
        </>
      ) : null}

      {contentFilter !== 'music' ? (
        playlists.length > 0 ? (
        <section className="home-section" aria-label={t('home.yourPlaylists')}>
          <SectionHeader
            title={t('home.yourPlaylists')}
            actionLabel={t('home.showAll')}
            onAction={() => navigate({ name: 'library', tab: 'playlists' })}
          />
          <div className="card-grid">
            {playlists.slice(0, 5).map((playlist) => {
              const ids = playlistIds(playlist);
              const display = localizePlaylist(playlist, t);
              return (
                <MediaCard
                  key={playlist.id}
                  title={display.name}
                  subtitle={`${t('common.playlist')} • ${songCountLabel(t, language, ids.length)}`}
                  cover={
                    <CoverArt
                      kind="playlist"
                      coverIds={coverIdsForPlaylist(playlist)}
                      seed={playlist.id}
                      alt={t('common.coverAlt', { name: display.name })}
                    />
                  }
                  onOpen={() => navigate({ name: 'playlist', id: playlist.id })}
                  onPlay={() => playPlaylist(playlist)}
                  playing={state.isPlaying && isContextActive('playlist', playlist.id, ids)}
                  onMore={(button) => playlistMenu.openFromButton(button, playlist.id)}
                  onContextMenu={(event) => playlistMenu.openAt(event, playlist)}
                  menuLabel={t('common.moreOptionsFor', { name: display.name })}
                />
              );
            })}
          </div>
        </section>
      ) : (
        <section className="home-create" aria-label={t('home.createPlaylist')}>
          <span className="home-create__icon" aria-hidden="true">
            <PlusIcon size={22} />
          </span>
          <div className="home-create__text">
            <strong>{t('home.createTitle')}</strong>
            <span>{t('home.createText')}</span>
          </div>
          <button type="button" className="btn btn--outline" onClick={() => openModal({ type: 'createPlaylist' })}>
            {t('home.createPlaylist')}
          </button>
        </section>
        )
      ) : null}
    </div>
  );
}
