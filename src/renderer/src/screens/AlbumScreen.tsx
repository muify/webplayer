import { useEffect, useMemo, useRef, useState } from 'react';
import { artistIdFor, normalizeText, resolveTracks } from '../../../shared/library';
import { DetailActions } from '../components/DetailActions';
import { CoverArt } from '../components/CoverArt';
import { AlbumCard } from '../components/LibraryCards';
import { useAlbumMenu } from '../components/menus';
import { DownloadIcon, RefreshIcon } from '../components/Icons';
import { NotFound } from '../components/NotFound';
import { SectionHeader } from '../components/Cards';
import { TrackList } from '../components/TrackList';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { usePlayer } from '../state/player';
import { useToast } from '../state/toast';
import { useI18n } from '../i18n';
import { formatLocalLongDuration, formatNumber, songCountLabel } from '../i18n/format';

const STALE_MS = 7 * 24 * 60 * 60 * 1000;

function canonicalAlbumKey(title: string): string {
  return normalizeText(
    title
      .replace(/&amp;/gi, '&')
      .replace(/\s*[-–—]\s*(single|ep)\s*$/i, '')
      .replace(/\s*[([][^)\]]*\b(feat\.?|ft\.?|featuring)\b[^)\]]*[)\]]/gi, '')
      .replace(/[^a-z0-9\u0600-\u06ff]+/gi, ' ')
  );
}

function canonicalTrackKey(discNumber: number | null | undefined, title: string): string {
  return `${discNumber || 1}|${normalizeText(title.replace(/&amp;/gi, '&').replace(/[^a-z0-9\u0600-\u06ff]+/gi, ' '))}`;
}

export function AlbumScreen({ albumId }: { albumId: string }) {
  const { t, language } = useI18n();
  const {
    albums,
    tracksById,
    enrichment,
    isTrackPlayable,
    hasLocalFile,
    ensureAlbumTracklist,
    downloadMissingTracks,
    cloud
  } = useLibrary();
  const { enrichmentProgress } = useActivity();
  const { state, currentTrack, playContext, togglePlay, shufflePlay } = usePlayer();
  const { navigate } = useNavigation();
  const { toast } = useToast();
  const albumMenu = useAlbumMenu();
  const profile = enrichment.albums[albumId] ?? null;
  const album = useMemo(() => {
    const found = albums.find((item) => item.id === albumId);
    if (found) return found;
    if (profile) {
      return {
        id: albumId,
        title: profile.title || albumId,
        artist: profile.artistName || '',
        albumArtist: profile.artistName || '',
        year: profile.year ?? null,
        genre: profile.genres?.[0] ?? null,
        coverId: profile.coverId ?? null,
        trackIds: [],
        durationMs: 0,
        addedAt: profile.enrichedAt || 0
      };
    }
    return undefined;
  }, [albums, albumId, profile]);
  const requestedRef = useRef<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!album) return;
    if (requestedRef.current === album.id) return;
    requestedRef.current = album.id;
    void ensureAlbumTracklist(album.id);
  }, [album, ensureAlbumTracklist]);

  useEffect(() => {
    if (album) document.title = `${album.title} • ${album.artist} • Muify`;
  }, [album]);

  const tracks = useMemo(() => {
    if (!album) return [];
    const raw = resolveTracks(album.trackIds, tracksById);
    const byKey = new Map<string, (typeof raw)[number]>();
    for (const track of raw) {
      const key = canonicalTrackKey(track.discNumber, track.title);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, track);
        continue;
      }
      const exScore = (hasLocalFile(existing) ? 100 : 0) + (existing.cloud?.audioAvailable ? 10 : 0) + (existing.durationMs > 0 ? 1 : 0);
      const newScore = (hasLocalFile(track) ? 100 : 0) + (track.cloud?.audioAvailable ? 10 : 0) + (track.durationMs > 0 ? 1 : 0);
      if (newScore > exScore) byKey.set(key, track);
    }
    return Array.from(byKey.values());
  }, [album, tracksById, hasLocalFile]);

  const allAlbums = albums;
  const moreByArtist = useMemo(() => {
    if (!album) return [];
    const currentKey = canonicalAlbumKey(album.title);
    const candidates = allAlbums
      .filter(
        (item) =>
          item.id !== album.id &&
          artistIdFor(item.albumArtist || item.artist) === artistIdFor(album.albumArtist || album.artist) &&
          canonicalAlbumKey(item.title) !== currentKey
      )
      .slice()
      .sort((a, b) => (b.trackIds.length - a.trackIds.length) || ((b.year ?? 0) - (a.year ?? 0)));
    const seen = new Set<string>();
    const deduped: typeof candidates = [];
    for (const item of candidates) {
      const key = canonicalAlbumKey(item.title);
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
      if (deduped.length >= 6) break;
    }
    return deduped;
  }, [album, allAlbums]);

  if (!album) {
    return (
      <NotFound title={t('album.notFoundTitle')} message={t('album.notFoundMessage')} />
    );
  }

  const ids = tracks.map((track) => track.id);
  const playableIds = tracks.filter((track) => isTrackPlayable(track)).map((track) => track.id);
  const hasSignInStreamable = !cloud.hasToken && tracks.some((track) => !hasLocalFile(track) && track.cloud?.audioAvailable);
  const missingIds = tracks.filter((track) => !hasLocalFile(track) && !track.cloud?.audioAvailable).map((track) => track.id);
  const offlineMissingIds = cloud.hasToken ? tracks.filter((track) => !hasLocalFile(track)).map((track) => track.id) : missingIds;
  const recentInput = { type: 'album' as const, id: album.id };
  const recent = state.recentlyPlayed[0] ?? null;
  const active = Boolean(recent && recent.type === 'album' && recent.id === album.id && currentTrack && playableIds.includes(currentTrack.id));
  const playing = active && state.isPlaying;
  const durationMs = Math.max(profile?.tracklist.reduce((total, entry) => total + entry.durationMs, 0) ?? 0, tracks.reduce((total, track) => total + track.durationMs, 0));
  const completing = enrichmentProgress.running && enrichmentProgress.currentLabel === (album.title || profile?.title || '');
  const stale = profile ? Date.now() - (profile.tracklistUpdatedAt || profile.enrichedAt) > STALE_MS : false;
  const genres = profile?.genres && profile.genres.length > 0 ? profile.genres : album.genre ? [album.genre] : [];

  const handlePlay = () => {
    if (playableIds.length === 0) {
      if (hasSignInStreamable) {
        window.dispatchEvent(new Event('muify:open-auth'));
        toast(t('player.signInToStreamHint', { title: tracks[0]?.title || album.title }), 'info');
      }
      return;
    }
    if (active) togglePlay();
    else playContext(playableIds, { recent: recentInput });
  };
  const handleShuffle = () => {
    if (playableIds.length === 0) return;
    shufflePlay(playableIds, { recent: recentInput });
  };
  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    const result = await ensureAlbumTracklist(album.id, true);
    setRefreshing(false);
    if (result) {
      toast(
        result.added > 0 || result.updated > 0
          ? `${t('album.updated')}${
              result.added > 0
                ? t('album.updatedAdded', { count: formatNumber(language, result.added) })
                : ''
            }${result.updated > 0 ? t('album.updatedUpdated', { count: formatNumber(language, result.updated) }) : ''}.`
          : t('album.metadataRefreshed'),
        'success'
      );
    }
  };

  const albumArtist = album.albumArtist || album.artist;

  return (
    <div className="screen detail-screen album-screen">
      <header className="detail-hero">
        <CoverArt
          kind="album"
          coverId={album.coverId ?? profile?.coverId ?? null}
          coverUrl={profile?.coverUrl ?? null}
          seed={album.id}
          className="detail-hero__art"
          alt={t('common.coverAlt', { name: album.title })}
        />
        <div className="detail-hero__info">
          <p className="detail-hero__type">{profile?.albumType ? profile.albumType : t('album.type')}</p>
          <h1 className="detail-hero__title">{album.title}</h1>
          <p className="detail-hero__meta">
            <button
              type="button"
              className="text-link detail-hero__artist"
              onClick={() => navigate({ name: 'artist', id: artistIdFor(albumArtist) })}
              title={t('album.goToArtist', { artist: albumArtist })}
            >
              {albumArtist || t('common.unknownArtist')}
            </button>
            {album.year || profile?.year ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{album.year ?? profile?.year}</span>
              </>
            ) : null}
            {profile?.releaseDate ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{profile.releaseDate}</span>
              </>
            ) : null}
            <span className="dot" aria-hidden="true">•</span>
            <span>{songCountLabel(t, language, tracks.length)}</span>
            {durationMs > 0 ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{formatLocalLongDuration(t, language, durationMs)}</span>
              </>
            ) : null}
            {missingIds.length > 0 ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span className="album-missing-note">{t('playlist.notDownloaded', { count: missingIds.length })}</span>
              </>
            ) : null}
          </p>
          {genres.length > 0 || profile?.label ? (
            <p className="detail-hero__meta album-meta-tags">
              {profile?.label ? <span>{profile.label}</span> : null}
              {profile?.label && genres.length > 0 ? <span className="dot" aria-hidden="true">•</span> : null}
              {genres.map((genre) => (
                <span key={genre} className="meta-chip">
                  {genre}
                </span>
              ))}
            </p>
          ) : null}
          {profile?.description ? <p className="detail-hero__desc album-description">{profile.description}</p> : null}
          {completing ? (
            <p className="album-status" role="status">
              <span className="spinner" aria-hidden="true" /> {t('album.loadingTracklist')}
            </p>
          ) : stale ? (
            <p className="album-status album-status--stale">{t('album.stale')}</p>
          ) : null}
        </div>
      </header>

      <DetailActions
        active={active}
        playing={playing}
        canPlay={playableIds.length > 0 || hasSignInStreamable}
        onPlay={handlePlay}
        onShuffle={handleShuffle}
        onMore={(button) => albumMenu.openFromButton(button, album)}
        moreLabel={t('common.moreOptionsFor', { name: album.title })}
      >
        {offlineMissingIds.length > 0 ? (
          <button
            type="button"
            className="btn btn--outline detail-actions__add"
            onClick={() => void downloadMissingTracks(offlineMissingIds)}
          >
            <DownloadIcon size={18} />
            {t('playlist.downloadMissing', { count: offlineMissingIds.length })}
          </button>
        ) : null}
        <button type="button" className="btn btn--ghost detail-actions__add" onClick={() => void handleRefresh()} disabled={refreshing || completing}>
          <RefreshIcon size={18} className={refreshing || completing ? 'spin' : undefined} />
          {refreshing ? t('common.loading') : t('album.refreshMetadata')}
        </button>
      </DetailActions>

      <div className="detail-body">
        <TrackList
          tracks={tracks}
          contextIds={ids}
          recent={recentInput}
          showCover={false}
          numberMode="track"
          label={t('album.songsLabel', { title: album.title })}
        />

        {moreByArtist.length > 0 ? (
          <section className="home-section" aria-label={t('album.moreBy', { artist: albumArtist })}>
            <SectionHeader title={t('album.moreBy', { artist: albumArtist })} />
            <div className="card-grid">
              {moreByArtist.map((other) => (
                <AlbumCard key={other.id} album={other} />
              ))}
            </div>
          </section>
        ) : null}

        {profile?.sources && profile.sources.length > 0 ? (
          <p className="detail-source-note">{t('album.metadataFrom', { sources: profile.sources.join(', ') })}</p>
        ) : null}
      </div>
    </div>
  );
}
