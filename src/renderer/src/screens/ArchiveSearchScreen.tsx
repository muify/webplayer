import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ArchiveSearchItem } from '../../../shared/archive';
import { EmptyState } from '../components/EmptyState';
import { CoverArt } from '../components/CoverArt';
import { AlertIcon, ExternalLinkIcon, SearchIcon, ShieldIcon } from '../components/Icons';
import { useLibrary } from '../state/library';
import { useNavigation } from '../state/navigation';
import { useToast } from '../state/toast';
import { cleanErrorMessage } from '../utils';
import { useI18n } from '../i18n';
import { formatNumber } from '../i18n/format';
import { localizeBackendMessage } from '../i18n/backend';

export function ArchiveSearchScreen({ initialQuery }: { initialQuery?: string }) {
  const { t, language } = useI18n();
  const { settings } = useLibrary();
  const { navigate } = useNavigation();
  const { toast } = useToast();
  const [query, setQuery] = useState(initialQuery ?? '');
  const [results, setResults] = useState<ArchiveSearchItem[] | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = t('title.archive');
  }, [t]);

  const search = async (rawQuery: string, pageNumber: number, append = false) => {
    const q = rawQuery.trim();
    if (q.length < 2) {
      toast(t('archiveSearch.minChars'), 'info');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await window.muify.searchArchive(q, { page: pageNumber, rows: 24 });
      setResults((current) => (append && current ? [...current, ...items] : items));
      setPage(pageNumber);
    } catch (reason) {
      setError(localizeBackendMessage(t, language, cleanErrorMessage(reason, t('archiveSearch.errorFallback'))));
      if (!append) setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void search(query, 1, false);
  };

  useEffect(() => {
    if (initialQuery && initialQuery.trim().length >= 2) void search(initialQuery, 1, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  return (
    <div className="screen archive-search-screen">
      <header className="page-head">
        <div>
          <p className="eyebrow">{t('archiveSearch.eyebrow')}</p>
          <h1 className="page-title">{t('archiveSearch.title')}</h1>
          <p className="page-sub">{t('archiveSearch.sub')}</p>
        </div>
        <span className="source-status source-status--connected">
          <span className="source-status__dot" aria-hidden="true" />
          {settings.includeRestrictedLicenses ? t('archiveSearch.restrictedOn') : t('archiveSearch.ccOnly')}
        </span>
      </header>

      <form className="archive-search-form" onSubmit={handleSubmit} role="search">
        <SearchIcon size={20} className="picker-search__icon" />
        <input
          className="input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('archiveSearch.placeholder')}
          aria-label={t('archiveSearch.aria')}
          spellCheck={false}
          data-autofocus
        />
        <button type="submit" className="btn btn--primary" disabled={loading || query.trim().length < 2}>
          {loading ? t('common.searching') : t('archiveSearch.search')}
        </button>
      </form>

      {error ? (
        <div className="settings-callout settings-callout--error" role="alert">
          <span className="settings-callout__icon" aria-hidden="true">
            <AlertIcon size={20} />
          </span>
          <div>
            <strong>{t('archiveSearch.errorTitle')}</strong>
            <p>{error}</p>
          </div>
        </div>
      ) : null}

      {results === null && !loading && !error ? (
        <EmptyState
          icon={<ShieldIcon size={28} />}
          title={t('archiveSearch.emptyTitle')}
          description={t('archiveSearch.emptyDescription')}
        />
      ) : null}

      {results !== null && results.length === 0 && !loading ? (
        <EmptyState
          compact
          icon={<SearchIcon size={26} />}
          title={t('archiveSearch.noResultsTitle', { query: query.trim() })}
          description={t('archiveSearch.noResultsDescription')}
        />
      ) : null}

      {results && results.length > 0 ? (
        <>
          <ul className="archive-search-results" aria-label={t('search.archiveReleases')}>
            {results.map((item) => (
              <li key={item.identifier} className="archive-search-card">
                <CoverArt kind="album" coverUrl={item.coverUrl} seed={item.identifier} className="archive-search-card__art" alt="" />
                <div className="archive-search-card__body">
                  <strong>{item.title}</strong>
                  <span>
                    {item.creator || t('common.unknownCreator')}
                    {item.year ? ` · ${item.year}` : ''}
                  </span>
                  <span className="archive-search-card__meta">
                    <span className="source-badge source-badge--archive">{item.licenseLabel}</span>
                    {item.downloads > 0 ? t('archiveSearch.downloads', { count: formatNumber(language, item.downloads) }) : ''}
                  </span>
                </div>
                <div className="archive-search-card__actions">
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => navigate({ name: 'archive', identifier: item.identifier })}
                  >
                    {t('archiveSearch.viewRelease')}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => void window.muify.openWebUrl(item.pageUrl)}
                    aria-label={t('archiveSearch.openAria', { title: item.title })}
                    title={t('archiveSearch.openTitle')}
                  >
                    <ExternalLinkIcon size={15} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="archive-search-more">
            <button
              type="button"
              className="btn btn--outline"
              disabled={loading}
              onClick={() => void search(query, page + 1, true)}
            >
              {loading ? t('common.loading') : t('archiveSearch.loadMore')}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
