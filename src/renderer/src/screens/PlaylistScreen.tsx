import { useEffect, useMemo, useState } from 'react';
import { playlistCoverIds, playlistDurationMs, resolveTracks } from '../../../shared/library';
import type { PlaylistSortMode } from '../../../shared/playlists';
import { DetailActions } from '../components/DetailActions';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { DownloadIcon, MusicNoteIcon, PinIcon, PlusIcon, SearchIcon } from '../components/Icons';
import { usePlaylistMenu } from '../components/menus';
import { NotFound } from '../components/NotFound';
import { TrackList } from '../components/TrackList';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { usePlayer } from '../state/player';
import { useUI } from '../state/ui';
import { useI18n } from '../i18n';
import type { TFunction } from '../i18n';
import { formatLocalLongDuration, songCountLabel } from '../i18n/format';
import { localizePlaylist } from '../i18n/helpers';

function sortOptions(t: TFunction): Array<{ value: PlaylistSortMode; label: string }> {
  return [
    { value: 'added', label: t('playlist.sort.added') },
    { value: 'title', label: t('playlist.sort.title') },
    { value: 'artist', label: t('playlist.sort.artist') },
    { value: 'album', label: t('playlist.sort.album') },
    { value: 'duration', label: t('playlist.sort.duration') }
  ];
}

export function PlaylistScreen({ playlistId }: { playlistId: string }) {
  const { t, language } = useI18n();
  const {
    playlists,
    tracksById,
    isTrackPlayable,
    hasLocalFile,
    downloadMissingTracks,
    sortPlaylist,
    movePlaylistTrack
  } = useLibrary();
  const { state, currentTrack, playContext, togglePlay, shufflePlay } = usePlayer();
  const { navigate } = useNavigation();
  const { openModal } = useUI();
  const playlistMenu = usePlaylistMenu();
  const playlist = playlists.find((item) => item.id === playlistId);
  const [sortMode, setSortMode] = useState<PlaylistSortMode>('added');
  const [reorder, setReorder] = useState(false);

  useEffect(() => {
    if (playlist) document.title = `${localizePlaylist(playlist, t).name} • Muify`;
    setReorder(false);
  }, [playlist, t]);

  const tracks = useMemo(
    () => (playlist ? resolveTracks(playlist.trackIds, tracksById) : []),
    [playlist, tracksById]
  );

  if (!playlist) {
    return (
      <NotFound title={t('playlist.notFoundTitle')} message={t('playlist.notFoundMessage')} />
    );
  }

  const playableIds = tracks.filter((track) => isTrackPlayable(track)).map((track) => track.id);
  const missingIds = tracks.filter((track) => !hasLocalFile(track)).map((track) => track.id);
  const durationMs = playlistDurationMs(playlist.trackIds, tracksById);
  const recent = state.recentlyPlayed[0] ?? null;
  const active = Boolean(recent && recent.type === 'playlist' && recent.id === playlist.id && currentTrack && playableIds.includes(currentTrack.id));
  const playing = active && state.isPlaying;
  const coverIds = playlistCoverIds(playlist, tracksById);
  const recentInput = { type: 'playlist' as const, id: playlist.id };
  const editable = !playlist.system;
  const display = localizePlaylist(playlist, t);

  const handlePlay = () => {
    if (playableIds.length === 0) return;
    if (active) togglePlay();
    else playContext(playableIds, { recent: recentInput });
  };
  const handleShuffle = () => {
    if (playableIds.length === 0) return;
    shufflePlay(playableIds, { recent: recentInput });
  };
  const handleReorder = (fromVisible: number, toVisible: number) => {
    if (!editable) return;
    const fromTrack = tracks[fromVisible];
    const toTrack = tracks[toVisible];
    if (!fromTrack || !toTrack) return;
    const fromIndex = playlist.trackIds.indexOf(fromTrack.id);
    const toIndex = playlist.trackIds.indexOf(toTrack.id);
    if (fromIndex >= 0 && toIndex >= 0) void movePlaylistTrack(playlist.id, fromIndex, toIndex);
  };

  return (
    <div className="screen detail-screen">
      <header className="detail-hero">
        <CoverArt
          kind="playlist"
          coverIds={coverIds}
          seed={playlist.id}
          className="detail-hero__art"
          alt={t('common.coverAlt', { name: display.name })}
        />
        <div className="detail-hero__info">
          <p className="detail-hero__type">
            {playlist.system ? t('playlist.type.system') : t('playlist.type.user')}
            {playlist.pinned ? (
              <span className="pin-badge">
                <PinIcon size={12} /> {t('common.pinned')}
              </span>
            ) : null}
          </p>
          <h1 className="detail-hero__title">{display.name}</h1>
          {display.description ? <p className="detail-hero__desc">{display.description}</p> : null}
          <p className="detail-hero__meta">
            <span>{playlist.system ? t('playlist.madeBySystem') : t('playlist.madeByYou')}</span>
            <span className="dot" aria-hidden="true">•</span>
            <span>{songCountLabel(t, language, tracks.length)}</span>
            {tracks.length > 0 ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{formatLocalLongDuration(t, language, durationMs)}</span>
              </>
            ) : null}
            {missingIds.length > 0 ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{t('playlist.notDownloaded', { count: missingIds.length })}</span>
              </>
            ) : null}
          </p>
        </div>
      </header>

      <DetailActions
        active={active}
        playing={playing}
        canPlay={playableIds.length > 0}
        onPlay={handlePlay}
        onShuffle={handleShuffle}
        onMore={(button) => playlistMenu.openFromButton(button, playlist.id)}
        moreLabel={t('common.moreOptionsFor', { name: display.name })}
      >
        {missingIds.length > 0 ? (
          <button
            type="button"
            className="btn btn--outline detail-actions__add"
            onClick={() => void downloadMissingTracks(missingIds)}
          >
            <DownloadIcon size={18} />
            {t('playlist.downloadMissing', { count: missingIds.length })}
          </button>
        ) : null}
        {editable ? (
          <>
            <button
              type="button"
              className="btn btn--outline detail-actions__add"
              onClick={() => openModal({ type: 'addTracks', playlistId: playlist.id })}
            >
              <PlusIcon size={18} />
              {t('playlist.addTracks')}
            </button>
            {tracks.length > 1 ? (
              <button
                type="button"
                className={reorder ? 'btn btn--primary detail-actions__add' : 'btn btn--ghost detail-actions__add'}
                onClick={() => setReorder((value) => !value)}
                aria-pressed={reorder}
              >
                {reorder ? t('common.done') : t('playlist.sortReorder')}
              </button>
            ) : null}
          </>
        ) : null}
      </DetailActions>

      {editable && reorder ? (
        <div className="playlist-reorder-bar" role="status">
          <span>{t('playlist.reorderHint')}</span>
          <label className="playlist-sort-select">
            <span>{t('playlist.sortBy')}</span>
            <select
              className="input input--compact"
              value={sortMode}
              onChange={(event) => {
                const mode = event.target.value as PlaylistSortMode;
                setSortMode(mode);
                void sortPlaylist(playlist.id, mode);
              }}
            >
              {sortOptions(t).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      <div className="detail-body">
        {tracks.length > 0 ? (
          <TrackList
            tracks={tracks}
            contextIds={tracks.map((track) => track.id)}
            recent={recentInput}
            playlistId={editable ? playlist.id : undefined}
            showAlbum
            showDateAdded
            showCover
            label={t('playlist.songsLabel', { name: display.name })}
            reorderable={editable && reorder}
            onReorder={editable && reorder ? handleReorder : undefined}
          />
        ) : (
          <EmptyState
            compact
            className="detail-empty"
            icon={<MusicNoteIcon size={28} />}
            title={playlist.system ? t('playlist.emptySystem') : t('playlist.emptyUser')}
            description={
              playlist.system
                ? playlist.id === 'pl_recent_plays'
                  ? t('playlist.emptyRecent')
                  : playlist.id === 'pl_local_files'
                    ? t('playlist.emptyLocal')
                    : t('playlist.emptyAuto')
                : t('playlist.emptyUserDescription')
            }
            actions={
              editable ? (
                <>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => openModal({ type: 'addTracks', playlistId: playlist.id })}
                  >
                    <PlusIcon size={18} />
                    {t('playlist.addTracks')}
                  </button>
                  <button type="button" className="btn btn--outline" onClick={() => navigate({ name: 'search' })}>
                    <SearchIcon size={18} />
                    {t('playlist.searchLibrary')}
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn--primary" onClick={() => navigate({ name: 'home' })}>
                  {t('playlist.goHome')}
                </button>
              )
            }
          />
        )}
      </div>
    </div>
  );
}
