import { useEffect, useMemo, useRef, useState } from 'react';
import { compareText, normalizeText, resolveTracks } from '../../../shared/library';
import { SectionHeader } from '../components/Cards';
import { DetailActions } from '../components/DetailActions';
import { CoverArt } from '../components/CoverArt';
import { EmptyState } from '../components/EmptyState';
import {
  AlbumIcon,
  DownloadIcon,
  ExternalLinkIcon,
  HeartIcon,
  MicIcon,
  RefreshIcon,
  SearchIcon
} from '../components/Icons';
import { AlbumCard } from '../components/LibraryCards';
import { useArtistMenu } from '../components/menus';
import { NotFound } from '../components/NotFound';
import { TrackList } from '../components/TrackList';
import { useActivity } from '../state/activity';
import { useLibrary } from '../state/library';
import { useNavigation, useSearch } from '../state/navigation';
import { usePlayer } from '../state/player';
import { safeWebLink } from '../utils';
import { useI18n } from '../i18n';
import { albumCountLabel, formatNumber, songCountLabel } from '../i18n/format';

export function ArtistScreen({ artistId }: { artistId: string }) {
  const { t, language } = useI18n();
  const {
    artists,
    albums,
    tracksById,
    enrichment,
    enrichArtist,
    ensureCatalogAlbum,
    isLiked,
    isTrackPlayable,
    hasLocalFile,
    downloadMissingTracks,
    history
  } = useLibrary();
  const { enrichmentProgress } = useActivity();
  const { state, currentTrack, playContext, togglePlay, shufflePlay } = usePlayer();
  const { navigate } = useNavigation();
  const { openSearch } = useSearch();
  const artistMenu = useArtistMenu();
  const profile = enrichment.artists[artistId] ?? null;
  const decodedName = useMemo(() => {
    if (!artistId.startsWith('artist:')) return '';
    try {
      return decodeURIComponent(artistId.slice('artist:'.length)).replace(/\b\w/g, (ch) => ch.toUpperCase());
    } catch {
      return '';
    }
  }, [artistId]);
  const artist = useMemo(() => {
    const found = artists.find((item) => item.id === artistId);
    if (found) return found;
    if (profile || artistId.startsWith('artist:')) {
      return {
        id: artistId,
        name: profile?.name || decodedName || artistId,
        trackIds: [],
        albumIds: [],
        coverId: profile?.coverId ?? null,
        genre: profile?.genres?.[0] ?? null,
        durationMs: 0,
        addedAt: profile?.enrichedAt || 0
      };
    }
    return undefined;
  }, [artists, artistId, profile, decodedName]);
  const requestedRef = useRef<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showAllPopular, setShowAllPopular] = useState(false);

  useEffect(() => {
    if (!artist) return;
    if (requestedRef.current === artist.id) return;
    requestedRef.current = artist.id;
    void enrichArtist(artist.id, artist.name);
  }, [artist, enrichArtist]);

  useEffect(() => {
    if (artist) document.title = `${artist.name} • Muify`;
  }, [artist]);

  const tracks = useMemo(() => (artist ? resolveTracks(artist.trackIds, tracksById) : []), [artist, tracksById]);
  const artistAlbums = useMemo(() => {
    if (!artist) return [];
    const ids = new Set(artist.albumIds);
    const fold = (title: string) =>
      normalizeText(
        title
          .replace(/&amp;/gi, '&')
          .replace(/\s*[-–—]\s*(single|ep)\s*$/i, '')
          .replace(/\s*[([][^)\]]*\b(feat\.?|ft\.?|featuring)\b[^)\]]*[)\]]/gi, '')
          .replace(/[^a-z0-9\u0600-\u06ff]+/gi, ' ')
      );
    const candidates = albums
      .filter((album) => ids.has(album.id))
      .slice()
      .sort((a, b) => (b.trackIds.length - a.trackIds.length) || ((b.year ?? 9999) - (a.year ?? 9999)) || compareText(a.title, b.title));
    const seen = new Set<string>();
    return candidates.filter((album) => {
      const key = fold(album.title) || album.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [artist, albums]);

  // Background auto-fill while the Cloud Archive finishes crawling a newly clicked artist.
  useEffect(() => {
    if (!artist) return;
    const hasAlbums = artistAlbums.length > 0 || (profile?.discography?.length ?? 0) > 0;
    if (tracks.length > 0 && hasAlbums) return;
    const timers = [8000, 20000].map((delay) =>
      window.setTimeout(() => {
        void enrichArtist(artist.id, artist.name, true);
      }, delay)
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [artist, artistAlbums.length, profile?.discography?.length, tracks.length, enrichArtist]);

  if (!artist) {
    return (
      <NotFound title={t('artist.notFoundTitle')} message={t('artist.notFoundMessage')} />
    );
  }

  const playableIds = tracks.filter((track) => isTrackPlayable(track)).map((track) => track.id);
  const missingIds = tracks.filter((track) => !hasLocalFile(track)).map((track) => track.id);
  const likedTracks = tracks.filter((track) => isLiked(track.id));
  const downloadedTracks = tracks.filter((track) => hasLocalFile(track));
  const recentInput = { type: 'artist' as const, id: artist.id };
  const recent = state.recentlyPlayed[0] ?? null;
  const active = Boolean(recent && recent.type === 'artist' && recent.id === artist.id && currentTrack && playableIds.includes(currentTrack.id));
  const playing = active && state.isPlaying;
  const enriching = enrichmentProgress.running && enrichmentProgress.currentLabel === artist.name;
  const genres = profile?.genres && profile.genres.length > 0 ? profile.genres : artist.genre ? [artist.genre] : [];
  const bio = profile?.bio || profile?.shortBio || '';

  const popularTracks = useMemo(() => {
    const scored = tracks
      .map((track, index) => ({
        track,
        score: (history.playCounts[track.id] ?? 0) * 10 + (isLiked(track.id) ? 3 : 0) - index * 0.001
      }))
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.track);
    return showAllPopular ? scored : scored.slice(0, 5);
  }, [history.playCounts, isLiked, showAllPopular, tracks]);

  const localAlbumKeys = useMemo(
    () => new Set(artistAlbums.map((album) => normalizeText(album.title))),
    [artistAlbums]
  );
  const discography = useMemo(() => {
    const releases = (profile?.discography ?? []).slice(0, 40);
    const seen = new Set<string>();
    return releases.filter((release) => {
      const key = `${normalizeText(release.title)}:${release.year ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [profile?.discography]);

  const handlePlay = () => {
    if (playableIds.length === 0) return;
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
    await enrichArtist(artist.id, artist.name, true);
    setRefreshing(false);
  };

  const sourceLinks = profile?.sourceUrls ? Object.entries(profile.sourceUrls) : [];

  return (
    <div className="screen detail-screen artist-screen">
      <header className="detail-hero detail-hero--artist">
        <CoverArt
          kind="artist"
          coverId={artist.coverId ?? profile?.coverId ?? null}
          coverUrl={profile?.imageUrl ?? null}
          seed={artist.id}
          className="detail-hero__art detail-hero__art--round"
          alt={`${artist.name}`}
        />
        <div className="detail-hero__info">
          <p className="detail-hero__type">{t('artist.type')}</p>
          <h1 className="detail-hero__title">{artist.name}</h1>
          <p className="detail-hero__meta">
            <span>{songCountLabel(t, language, tracks.length)}</span>
            <span className="dot" aria-hidden="true">•</span>
            <span>{albumCountLabel(t, language, artistAlbums.length)}</span>
            {profile?.country || profile?.area ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{profile.area || profile.country}</span>
              </>
            ) : null}
            {profile?.formedYear ? (
              <>
                <span className="dot" aria-hidden="true">•</span>
                <span>{t('artist.formed', { year: profile.formedYear })}</span>
              </>
            ) : null}
          </p>
          {genres.length > 0 ? (
            <p className="detail-hero__meta artist-genres">
              {genres.map((genre) => (
                <span key={genre} className="meta-chip">
                  {genre}
                </span>
              ))}
            </p>
          ) : null}
          {bio ? <p className="detail-hero__desc artist-bio">{bio}</p> : null}
          {profile?.members && profile.members.length > 0 ? (
            <p className="detail-hero__meta artist-members">
              <strong>{t('artist.members')}</strong> {profile.members.slice(0, 12).join(', ')}
              {profile.members.length > 12 ? ` ${t('artist.moreMembers', { count: formatNumber(language, profile.members.length - 12) })}` : ''}
            </p>
          ) : null}
          {sourceLinks.length > 0 ? (
            <div className="artist-source-links">
              {sourceLinks.slice(0, 4).map(([name, url]) => (
                <button key={name} type="button" className="btn btn--ghost btn--sm" onClick={() => safeWebLink(url)}>
                  <ExternalLinkIcon size={14} />
                  {name}
                </button>
              ))}
            </div>
          ) : null}
          {enriching ? (
            <p className="album-status" role="status">
              <span className="spinner" aria-hidden="true" /> {t('artist.loadingProfile')}
            </p>
          ) : null}
        </div>
      </header>

      <DetailActions
        active={active}
        playing={playing}
        canPlay={playableIds.length > 0}
        onPlay={handlePlay}
        onShuffle={handleShuffle}
        onMore={(button) => artistMenu.openFromButton(button, artist)}
        moreLabel={t('common.moreOptionsFor', { name: artist.name })}
      >
        <button
          type="button"
          className="btn btn--outline detail-actions__add"
          disabled={missingIds.length === 0}
          onClick={() => void downloadMissingTracks(missingIds.length > 0 ? missingIds : tracks.map((track) => track.id))}
        >
          <DownloadIcon size={18} />
          {missingIds.length > 0 ? t('artist.downloadBestCount', { count: missingIds.length }) : t('artist.downloadBest')}
        </button>
        <button type="button" className="btn btn--ghost detail-actions__add" onClick={() => void handleRefresh()} disabled={refreshing || enriching}>
          <RefreshIcon size={18} className={refreshing || enriching ? 'spin' : undefined} />
          {refreshing ? t('common.refreshing') : t('artist.refreshInfo')}
        </button>
      </DetailActions>

      <div className="detail-body">
        <section className="artist-collection-bars" aria-label={t('artist.collections')}>
          <button
            type="button"
            className="artist-stat-bar artist-stat-bar--liked"
            onClick={() => navigate({ name: 'collection', artistId: artist.id, kind: 'liked' })}
          >
            <span className="artist-stat-bar__icon" aria-hidden="true">
              <HeartIcon size={20} filled />
            </span>
            <span className="artist-stat-bar__text">
              <strong>{likedTracks.length}</strong>
              <span>{t('artist.likedByYou')}</span>
            </span>
          </button>
          <button
            type="button"
            className="artist-stat-bar artist-stat-bar--downloaded"
            onClick={() => navigate({ name: 'collection', artistId: artist.id, kind: 'downloaded' })}
          >
            <span className="artist-stat-bar__icon" aria-hidden="true">
              <DownloadIcon size={20} />
            </span>
            <span className="artist-stat-bar__text">
              <strong>{downloadedTracks.length}</strong>
              <span>{t('artist.downloadedOnComputer')}</span>
            </span>
          </button>
        </section>

        {tracks.length > 0 ? (
          <section className="artist-tracks" aria-label={t('artist.popularAria', { name: artist.name })}>
            <SectionHeader
              title={t('artist.popular')}
              actionLabel={
                tracks.length > 5
                  ? showAllPopular
                    ? t('artist.showTop5')
                    : t('artist.showAllCount', { count: formatNumber(language, tracks.length) })
                  : undefined
              }
              onAction={tracks.length > 5 ? () => setShowAllPopular((value) => !value) : undefined}
            />
            <TrackList
              tracks={popularTracks}
              contextIds={tracks.map((track) => track.id)}
              recent={recentInput}
              showAlbum
              showCover
              label={t('artist.popularAria', { name: artist.name })}
            />
          </section>
        ) : (
          <EmptyState
            compact
            icon={<MicIcon size={26} />}
            title={t('artist.noTracksTitle')}
            description={t('artist.noTracksDescription')}
            actions={
              <button type="button" className="btn btn--outline" onClick={() => openSearch({ query: artist.name })}>
                <SearchIcon size={18} />
                {t('artist.searchFor', { name: artist.name })}
              </button>
            }
          />
        )}

        {artistAlbums.length > 0 ? (
          <section className="home-section" aria-label={t('artist.albumsBy', { name: artist.name })}>
            <SectionHeader title={t('artist.discography')} />
            <div className="card-grid">
              {artistAlbums.slice(0, 40).map((album) => (
                <AlbumCard key={album.id} album={album} />
              ))}
            </div>
          </section>
        ) : null}

        {discography.length > 0 ? (
          <section className="home-section" aria-label={t('artist.discographyAria', { name: artist.name })}>
            <SectionHeader title={t('artist.releases')} actionLabel={t('artist.fromMetadata')} />
            <ul className="discography-list">
              {discography.map((release) => {
                const owned = localAlbumKeys.has(normalizeText(release.title));
                const localAlbumId = release.albumId ?? artistAlbums.find((album) => normalizeText(album.title) === normalizeText(release.title))?.id ?? null;
                return (
                  <li key={`${release.mbid ?? release.title}-${release.year ?? ''}`} className="discography-row">
                    <span className="discography-row__icon" aria-hidden="true">
                      <AlbumIcon size={18} />
                    </span>
                    <span className="discography-row__text">
                      <strong>{release.title}</strong>
                      <span>
                        {release.year ?? release.releaseDate?.slice(0, 4) ?? t('common.unknownYear')} · {release.albumType || t('common.release')}
                        {owned ? ` · ${t('artist.inYourLibrary')}` : ''}
                      </span>
                    </span>
                    {localAlbumId ? (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => {
                          if (albums.some((album) => album.id === localAlbumId)) {
                            navigate({ name: 'album', id: localAlbumId });
                            return;
                          }
                          void ensureCatalogAlbum({
                            providerId: 'muify-cloud',
                            providerItemId: release.albumId ?? localAlbumId,
                            title: release.title,
                            artistName: artist.name,
                            year: release.year ?? null,
                            releaseDate: release.releaseDate ?? null,
                            albumType: release.albumType || 'album',
                            coverUrl: release.coverUrl ?? null,
                            trackCount: release.trackCount ?? null,
                            label: null,
                            genres: [],
                            tags: [],
                            mbid: release.mbid ?? null,
                            description: null,
                            sourceUrl: null,
                            externalIds: {},
                            tracks: [],
                            sources: []
                          }).then((targetId) => {
                            if (targetId) navigate({ name: 'album', id: targetId });
                          });
                        }}
                      >
                        {t('common.open')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => openSearch({ query: `${artist.name} ${release.title}`.trim() })}
                      >
                        <SearchIcon size={14} />
                        {t('artist.find')}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {profile?.sources && profile.sources.length > 0 ? (
          <p className="detail-source-note">{t('artist.detailsFrom', { sources: profile.sources.join(', ') })}</p>
        ) : null}
      </div>
    </div>
  );
}
