import { useNavigation } from '../state/navigation';
import { EmptyState } from './EmptyState';
import { SearchIcon } from './Icons';
import { useT } from '../i18n';

export function NotFound({ title, message }: { title: string; message: string }) {
  const t = useT();
  const { navigate, goBack, canGoBack } = useNavigation();
  return (
    <div className="screen not-found-screen">
      <EmptyState
        icon={<SearchIcon size={30} />}
        eyebrow={t('common.notFound')}
        title={title}
        description={message}
        actions={
          <>
            <button type="button" className="btn btn--primary btn--lg" onClick={() => navigate({ name: 'home' })}>
              {t('nav.goHome')}
            </button>
            {canGoBack ? (
              <button type="button" className="btn btn--outline btn--lg" onClick={goBack}>
                {t('common.goBack')}
              </button>
            ) : null}
          </>
        }
      />
    </div>
  );
}
