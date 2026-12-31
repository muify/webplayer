import { useEffect, useState } from 'react';
import { coverIdForUrl } from '../../../shared/covers';
import { resolveCoverUrl, resolveCoverUrlAsync } from '../../../web/media-resolver';
import { HeartIcon, SparklesIcon } from './Icons';
import { coverGradientStyle, cx } from '../utils';

export type CoverKind = 'track' | 'album' | 'artist' | 'playlist' | 'liked' | 'mix' | 'folder';

export interface CoverArtProps {
  kind: CoverKind;
  coverId?: string | null;
  /** Remote cover URL; converted to a cache id when no coverId is stored yet. */
  coverUrl?: string | null;
  /** For playlists and mixes: up to four covers rendered as a 2x2 collage. */
  coverIds?: string[];
  seed?: string;
  alt?: string;
  className?: string;
  rounded?: 'square' | 'circle';
  eager?: boolean;
}

function CoverImage({ coverId, className, eager = false }: { coverId: string; className?: string; eager?: boolean }) {
  const [src, setSrc] = useState<string | null>(() => resolveCoverUrl(coverId));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const sync = resolveCoverUrl(coverId);
    if (sync) {
      setSrc(sync);
      setFailed(false);
      return;
    }
    let cancelled = false;
    void resolveCoverUrlAsync(coverId).then((resolved) => {
      if (!cancelled) setSrc(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [coverId]);

  if (failed || !src) {
    return <span className={cx('cover-art__cell cover-art__cell--missing', className)} style={coverGradientStyle(coverId)} />;
  }
  return (
    <img
      className={cx('cover-art__img', className)}
      src={src}
      alt=""
      draggable={false}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

export function CoverArt({
  kind,
  coverId = null,
  coverUrl,
  coverIds,
  seed,
  alt = '',
  className,
  rounded = 'square',
  eager = false
}: CoverArtProps) {
  const directCover = coverUrl && /^(https?:\/\/|data:|blob:|\.\/|\/)/i.test(coverUrl) ? coverUrl : null;
  const resolvedCoverId = coverId ?? directCover ?? (coverUrl ? coverIdForUrl(coverUrl) : null);
  const circular = kind === 'artist' || rounded === 'circle';
  const rootClass = cx('cover-art', circular && 'cover-art--circle', className);

  if (kind === 'liked') {
    return (
      <span className={rootClass} role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        <span className="cover-art__liked" aria-hidden="true">
          <HeartIcon filled size={24} className="cover-art__liked-heart" />
        </span>
      </span>
    );
  }

  const uniqueCovers = (coverIds ?? []).filter((id, index, list) => Boolean(id) && list.indexOf(id) === index);
  if (uniqueCovers.length >= 2) {
    const cells = [0, 1, 2, 3].map((index) => uniqueCovers[index % uniqueCovers.length]);
    return (
      <span className={rootClass} role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        <span className="cover-art__collage" aria-hidden="true">
          {cells.map((id, index) => (
            <CoverImage key={`${id}-${index}`} coverId={id} />
          ))}
        </span>
      </span>
    );
  }

  const singleCover = uniqueCovers[0] ?? resolvedCoverId;
  if (singleCover) {
    return (
      <span className={rootClass} role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        <CoverImage key={singleCover} coverId={singleCover} eager={eager} />
      </span>
    );
  }

  const gradientSeed = seed ?? `${kind}-${coverId ?? 'muify'}`;
  return (
    <span
      className={cx(rootClass, 'cover-art--fallback')}
      style={coverGradientStyle(gradientSeed)}
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
    >
      {kind === 'mix' ? (
        <SparklesIcon className="cover-art__glyph" size={24} />
      ) : (
        <img className="cover-art__brand-note" src="./icons/muify-note-white-64.png" alt="" draggable={false} aria-hidden="true" />
      )}
    </span>
  );
}
