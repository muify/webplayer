import { useEffect, useMemo } from 'react';
import { playlistDurationMs, resolveTracks } from '../../../shared/library';
import { DetailActions } from '../components/DetailActions';
import { CoverArt } from '../components/CoverArt';
import { NotFound } from '../components/NotFound';
import { TrackList } from '../components/TrackList';
import { useLibrary } from '../state/library';
import { usePlayer } from '../state/player';
import { useI18n } from '../i18n';
import { formatLocalLongDuration, songCountLabel } from '../i18n/format';
import { localizeMix } from '../i18n/helpers';

export function MixScreen({ mixId }: { mixId: string }) {
  const { t, language } = useI18n();
  const { mixes, tracksById } = useLibrary();
  const { state, currentTrack, playContext, togglePlay, shufflePlay } = usePlayer();
  const rawMix = mixes.find((item) => item.id === mixId);
  const mix = rawMix ? localizeMix(rawMix, t, language) : undefined;

  useEffect(() => {
    if (mix) document.title = `${mix.title} • Muify`;
  }, [mix]);

  const tracks = useMemo(() => (mix ? resolveTracks(mix.trackIds, tracksById) : []), [mix, tracksById]);

  if (!mix) {
    return (
      <NotFound title={t('mix.notFoundTitle')} message={t('mix.notFoundMessage')} />
    );
  }

  const ids = tracks.map((track) => track.id);
  const recentInput = { type: 'mix' as const, id: mix.id };
  const recent = state.recentlyPlayed[0] ?? null;
  const active = Boolean(recent && recent.type === 'mix' && recent.id === mix.id && currentTrack && ids.includes(currentTrack.id));
  const playing = active && state.isPlaying;
  const durationMs = playlistDurationMs(ids, tracksById);

  const handlePlay = () => {
    if (ids.length === 0) return;
    if (active) togglePlay();
    else playContext(ids, { recent: recentInput });
  };
  const handleShuffle = () => {
    if (ids.length === 0) return;
    shufflePlay(ids, { recent: recentInput });
  };

  return (
    <div className="screen detail-screen mix-screen">
      <header className="detail-hero">
        <CoverArt
          kind="mix"
          coverIds={mix.coverIds}
          seed={mix.id}
          className="detail-hero__art"
          alt={t('common.coverAlt', { name: mix.title })}
        />
        <div className="detail-hero__info">
          <p className="detail-hero__type">{t('mix.type')}</p>
          <h1 className="detail-hero__title">{mix.title}</h1>
          <p className="detail-hero__desc">{mix.description}</p>
          <p className="detail-hero__meta">
            <span>{t('mix.builtOnComputer')}</span>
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
        canPlay={ids.length > 0}
        onPlay={handlePlay}
        onShuffle={handleShuffle}
      />

      <div className="detail-body">
        <TrackList
          tracks={tracks}
          contextIds={ids}
          recent={recentInput}
          showAlbum
          showCover
          label={t('mix.songsLabel', { title: mix.title })}
        />
      </div>
    </div>
  );
}
