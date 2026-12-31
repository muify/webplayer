import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent } from 'react';
import type { Route } from '../../shared/types';
import { ContextMenu } from './components/ContextMenu';
import { FolderPlusIcon } from './components/Icons';
import { ModalHost } from './components/Modals';
import { MobileNav } from './components/MobileNav';
import { NowPlayingPanel } from './components/NowPlayingPanel';
import type { NowPlayingTab } from './components/NowPlayingPanel';
import { PlaybackBar } from './components/PlaybackBar';
import { PremiumModal } from './components/PremiumModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { HomeScreen } from './screens/HomeScreen';

const AlbumScreen = lazy(() => import('./screens/AlbumScreen').then((module) => ({ default: module.AlbumScreen })));
const ArchiveScreen = lazy(() => import('./screens/ArchiveScreen').then((module) => ({ default: module.ArchiveScreen })));
const ArchiveSearchScreen = lazy(() =>
  import('./screens/ArchiveSearchScreen').then((module) => ({ default: module.ArchiveSearchScreen }))
);
const ArtistCollectionScreen = lazy(() =>
  import('./screens/ArtistCollectionScreen').then((module) => ({ default: module.ArtistCollectionScreen }))
);
const ArtistScreen = lazy(() => import('./screens/ArtistScreen').then((module) => ({ default: module.ArtistScreen })));
const DownloadsScreen = lazy(() =>
  import('./screens/DownloadsScreen').then((module) => ({ default: module.DownloadsScreen }))
);
const LibraryScreen = lazy(() => import('./screens/LibraryScreen').then((module) => ({ default: module.LibraryScreen })));
const LikedScreen = lazy(() => import('./screens/LikedScreen').then((module) => ({ default: module.LikedScreen })));
const MixScreen = lazy(() => import('./screens/MixScreen').then((module) => ({ default: module.MixScreen })));
const PlaylistScreen = lazy(() =>
  import('./screens/PlaylistScreen').then((module) => ({ default: module.PlaylistScreen }))
);
const SearchScreen = lazy(() => import('./screens/SearchScreen').then((module) => ({ default: module.SearchScreen })));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen').then((module) => ({ default: module.SettingsScreen })));
import { useLibrary } from './state/library';
import { useNavigation } from './state/navigation';
import { usePlayer } from './state/player';
import { useToast } from './state/toast';
import { useUI } from './state/ui';
import { cx, heroTopFor } from './utils';
import { useI18n } from './i18n';

function heroColorForRoute(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#1f4d3a';
    case 'search':
      return '#183f36';
    case 'library':
      return '#1c4234';
    case 'liked':
      return '#2c2a6b';
    case 'settings':
      return '#1b3a2d';
    case 'mix':
      return heroTopFor(route.id);
    case 'playlist':
    case 'album':
    case 'artist':
      return heroTopFor(route.id);
    case 'collection':
      return heroTopFor(route.artistId);
    case 'archive':
      return heroTopFor(route.identifier);
    case 'archiveSearch':
      return '#173f4a';
    case 'downloads':
      return '#163a32';
    default:
      return '#1f4d3a';
  }
}

function ScreenRouter() {
  const { route } = useNavigation();
  switch (route.name) {
    case 'home':
      return <HomeScreen />;
    case 'search':
      return <SearchScreen />;
    case 'library':
      return <LibraryScreen />;
    case 'playlist':
      return <PlaylistScreen key={route.id} playlistId={route.id} />;
    case 'liked':
      return <LikedScreen />;
    case 'album':
      return <AlbumScreen key={route.id} albumId={route.id} />;
    case 'artist':
      return <ArtistScreen key={route.id} artistId={route.id} />;
    case 'collection':
      return <ArtistCollectionScreen key={`${route.artistId}-${route.kind}`} artistId={route.artistId} kind={route.kind} />;
    case 'archive':
      return <ArchiveScreen key={route.identifier} identifier={route.identifier} />;
    case 'archiveSearch':
      return <ArchiveSearchScreen initialQuery={route.query} />;
    case 'downloads':
      return <DownloadsScreen />;
    case 'mix':
      return <MixScreen key={route.id} mixId={route.id} />;
    case 'settings':
      return <SettingsScreen />;
    default:
      return <HomeScreen />;
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.closest('[role="slider"], [role="textbox"]')) return true;
  return false;
}

function isActivatableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.closest(
      'button, a, summary, [role="button"], [role="link"], [role="switch"], [role="checkbox"], [role="tab"], [role="menuitem"]'
    ) !== null
  );
}

const NOW_PLAYING_STORAGE_KEY = 'muify.nowPlayingOpen';

export function AppShell() {
  const { route, scrollToTopSignal } = useNavigation();
  const { addFolders } = useLibrary();
  const { togglePlay } = usePlayer();
  const { contextMenu, closeContextMenu } = useUI();
  const { toast } = useToast();
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);

  const [nowOpen, setNowOpen] = useState<boolean>(() => {
    if (window.innerWidth <= 820) return false;
    try {
      const saved = window.localStorage.getItem(NOW_PLAYING_STORAGE_KEY);
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      // localStorage may be unavailable; fall through to the viewport default
    }
    return window.innerWidth >= 1240;
  });
  const [nowTab, setNowTab] = useState<NowPlayingTab>('queue');
  const [premiumModal, setPremiumModal] = useState<{ open: boolean; tab: 'account' | 'premium' }>({
    open: false,
    tab: 'account'
  });

  useEffect(() => {
    const onOpenAuth = () => setPremiumModal({ open: true, tab: 'account' });
    window.addEventListener('muify:open-auth', onOpenAuth);
    if (window.muifyWeb) {
      window.muifyWeb.openAuthModal = onOpenAuth;
      window.muifyWeb.openPremiumModal = () => setPremiumModal({ open: true, tab: 'premium' });
    }
    return () => {
      window.removeEventListener('muify:open-auth', onOpenAuth);
      if (!window.muifyWeb) return;
      window.muifyWeb.openAuthModal = undefined;
      window.muifyWeb.openPremiumModal = undefined;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(NOW_PLAYING_STORAGE_KEY, nowOpen ? '1' : '0');
    } catch {
      // ignore
    }
  }, [nowOpen]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
  }, [route, scrollToTopSignal]);

  // Space toggles playback whenever focus is not in a typing field, slider,
  // open dialog or context menu.
  const contextMenuRef = useRef(false);
  contextMenuRef.current = contextMenu !== null;
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' && event.key !== ' ') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.defaultPrevented) return;
      if (isTypingTarget(event.target)) return;
      if (isActivatableTarget(event.target)) return;
      if (document.querySelector('dialog[open]')) return;
      if (contextMenuRef.current) return;
      event.preventDefault();
      if (!event.repeat) togglePlay();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay]);

  const handleOpenQueue = () => {
    if (nowOpen && nowTab === 'queue') {
      setNowOpen(false);
      return;
    }
    setNowTab('queue');
    setNowOpen(true);
  };

  // Drag and drop folders/files anywhere in the window to add them.
  const [dragActive, setDragActive] = useState(false);
  const dragDepthRef = useRef(0);
  const hasFiles = (event: ReactDragEvent) => Array.from(event.dataTransfer.types).includes('Files');

  const handleDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };
  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const handleDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };
  const handleDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const files = Array.from(event.dataTransfer.files);
    const paths = files
      .map((file) => {
        try {
          return window.muify.getPathForFile(file);
        } catch {
          return '';
        }
      })
      .filter((value) => value.length > 0);
    if (paths.length === 0) {
      toast(t('app.drop.error'), 'error');
      return;
    }
    void addFolders(paths);
  };

  return (
    <div
      className={cx('app', nowOpen && 'has-now-playing')}
      style={{ '--hero-top': heroColorForRoute(route) } as CSSProperties}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="app-body">
        <Sidebar />
        <main className="main-panel panel" id="main-content">
          <TopBar
            onOpenAuth={() => setPremiumModal({ open: true, tab: 'account' })}
            onOpenPremium={() => setPremiumModal({ open: true, tab: 'premium' })}
          />
          <div className="main-scroll" ref={scrollRef} id="main-scroll">
            <Suspense
              fallback={
                <div className="screen-loading" role="status" aria-live="polite">
                  <span className="spinner" aria-hidden="true" />
                  {t('common.loading')}
                </div>
              }
            >
              <ScreenRouter />
            </Suspense>
          </div>
        </main>
        {nowOpen ? (
          <NowPlayingPanel tab={nowTab} onTabChange={setNowTab} onClose={() => setNowOpen(false)} />
        ) : null}
      </div>
      <PlaybackBar
        panelOpen={nowOpen}
        panelTab={nowTab}
        onTogglePanel={() => setNowOpen((open) => !open)}
        onOpenQueue={handleOpenQueue}
      />
      <MobileNav onCloseNowPlaying={() => { if (window.innerWidth <= 820) setNowOpen(false); }} />
      <PremiumModal
        open={premiumModal.open}
        initialTab={premiumModal.tab}
        onClose={() => setPremiumModal((prev) => ({ ...prev, open: false }))}
      />
      {dragActive ? (
        // ui-craft-detect-ignore-next-line — drag-and-drop overlay, not a dialog
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay__card">
            <img src="./icons/muify-icon.svg" alt="" width={64} height={64} draggable={false} />
            <FolderPlusIcon size={34} />
            <p className="drop-overlay__title">{t('app.drop.title')}</p>
            <p className="drop-overlay__text">{t('app.drop.text')}</p>
          </div>
        </div>
      ) : null}
      {contextMenu ? <ContextMenu menu={contextMenu} onClose={closeContextMenu} /> : null}
      <ModalHost />
    </div>
  );
}
