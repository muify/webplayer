import { useEffect, useMemo } from 'react';
import { playlistDurationMs, resolveTracks } from '../../../shared/library';
import { DetailActions } from '../components/DetailActions';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import { DownloadIcon, HeartIcon, SearchIcon } from '../components/Icons';
import { TrackList } from '../components/TrackList';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { usePlayer } from '../state/player';
import { useI18n } from '../i18n';
import { formatLocalLongDuration, songCountLabel } from '../i18n/format';

const LIKED_RECENT = { type: 'liked' as const, id: 'liked' };

export function LikedScreen() {
  const { t, language } = useI18n();
  const { tracksById, playlistsData, isTrackPlayable, hasLocalFile, downloadMissingTracks } = useLibrary();
  const { state, currentTrack, playContext, togglePlay, shufflePlay } = usePlayer();
  const { navigate } = useNavigation();

  useEffect(() => {
    document.title = t('title.liked');
  }, [t]);

  const tracks = useMemo(
    () => resolveTracks(playlistsData.likedTrackIds, tracksById),
    [playlistsData.likedTrackIds, tracksById]
  );
  const ids = tracks.map((track) => track.id);
  const playableIds = tracks.filter((track) => isTrackPlayable(track)).map((track) => track.id);
  const missingIds = tracks.filter((track) => !hasLocalFile(track)).map((track) => track.id);
  const durationMs = playlistDurationMs(ids, tracksById);
  const recent = state.recentlyPlayed[0] ?? null;
  const active = Boolean(recent && recent.type === 'liked' && currentTrack && playableIds.includes(currentTrack.id));
  const playing = active && state.isPlaying;

  const handlePlay = () => {
    if (playableIds.length === 0) return;
    if (active) togglePlay();
    else playContext(playableIds, { recent: LIKED_RECENT });
  };
  const handleShuffle = () => {
    if (playableIds.length === 0) return;
    shufflePlay(playableIds, { recent: LIKED_RECENT });
  };

  return (
    <div className="screen detail-screen liked-screen">
      <header className="detail-hero">
        <CoverArt kind="liked" className="detail-hero__art" alt={t('common.coverAlt', { name: t('liked.title') })} />
        <div className="detail-hero__info">
          <p className="detail-hero__type">{t('common.playlist')}</p>
          <h1 className="detail-hero__title">{t('liked.title')}</h1>
          <p className="detail-hero__desc">{t('liked.description')}</p>
          <p className="detail-hero__meta">
            <span>{t('playlist.madeByYou')}</span>
            <span className="dot" aria-hidden="true">•</span>
            <span>{songCountLabel(t, language, ids.length)}</span>
            {ids.length > 0 ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{formatLocalLongDuration(t, language, durationMs)}</span>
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
      </DetailActions>

      <div className="detail-body">
        {tracks.length > 0 ? (
          <TrackList
            tracks={tracks}
            contextIds={ids}
            recent={LIKED_RECENT}
            showAlbum
            showDateAdded
            showCover
            label={t('liked.title')}
          />
        ) : (
          <EmptyState
            compact
            className="detail-empty"
            icon={<HeartIcon size={28} />}
            title={t('liked.emptyTitle')}
            description={t('liked.emptyDescription')}
            actions={
              <button type="button" className="btn btn--primary" onClick={() => navigate({ name: 'search' })}>
                <SearchIcon size={18} />
                {t('liked.findSongs')}
              </button>
            }
          />
        )}
      </div>
    </div>
  );
}
