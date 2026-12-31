import { useI18n } from '../i18n';
import { useNavigation } from '../state/navigation';
import { cx } from '../utils';
import { DownloadIcon, HomeIcon, LibraryIcon, SearchIcon, SettingsIcon } from './Icons';

export function MobileNav({ onCloseNowPlaying }: { onCloseNowPlaying?: () => void }) {
  const { t, language } = useI18n();
  const isFa = language === 'fa';
  const { route, navigate } = useNavigation();

  const go = (target: Parameters<typeof navigate>[0]) => {
    onCloseNowPlaying?.();
    navigate(target);
  };

  const items = [
    {
      key: 'home',
      label: t('nav.home'),
      active: route.name === 'home',
      icon: <HomeIcon size={22} />,
      onClick: () => go({ name: 'home' })
    },
    {
      key: 'search',
      label: t('nav.search'),
      active: route.name === 'search' || route.name === 'archiveSearch' || route.name === 'archive',
      icon: <SearchIcon size={22} />,
      onClick: () => go({ name: 'search' })
    },
    {
      key: 'library',
      label: isFa ? 'کتابخانه' : 'Library',
      active: route.name === 'library' || route.name === 'playlist' || route.name === 'liked',
      icon: <LibraryIcon size={22} />,
      onClick: () => go({ name: 'library' })
    },
    {
      key: 'downloads',
      label: t('nav.downloads'),
      active: route.name === 'downloads',
      icon: <DownloadIcon size={22} />,
      onClick: () => go({ name: 'downloads' })
    },
    {
      key: 'settings',
      label: isFa ? 'تنظیمات' : 'Settings',
      active: route.name === 'settings',
      icon: <SettingsIcon size={22} />,
      onClick: () => go({ name: 'settings' })
    }
  ];

  return (
    <nav className="mobile-nav" aria-label={isFa ? 'ناوبری موبایل' : 'Mobile navigation'}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className={cx('mobile-nav__item', item.active && 'is-active')}
          aria-current={item.active ? 'page' : undefined}
          onClick={item.onClick}
        >
          {item.icon}
          <span className="mobile-nav__label">{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
