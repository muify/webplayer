import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigation } from './navigation';

export interface MenuActionItem {
  type?: 'item';
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export interface MenuSeparator {
  type: 'separator';
}

export type MenuItem = MenuActionItem | MenuSeparator;

export interface ContextMenuState {
  x: number;
  y: number;
  items: MenuItem[];
  trigger: HTMLElement | null;
}

export type ModalState =
  | { type: 'createPlaylist'; addTrackId?: string }
  | { type: 'editPlaylist'; playlistId: string }
  | { type: 'deletePlaylist'; playlistId: string }
  | { type: 'addToPlaylist'; trackId: string }
  | { type: 'addTracks'; playlistId: string }
  | { type: 'removeFolder'; folderPath: string }
  | { type: 'directUrl'; attachTrackId?: string; title?: string; artist?: string; album?: string }
  | { type: 'legalSources'; trackId: string }
  | { type: 'torrents'; query?: string }
  | { type: 'trackInfo'; trackId: string };

interface UIContextValue {
  contextMenu: ContextMenuState | null;
  openContextMenu: (position: { x: number; y: number }, items: MenuItem[], trigger?: HTMLElement | null) => void;
  openContextMenuAtElement: (element: HTMLElement, items: MenuItem[]) => void;
  closeContextMenu: () => void;
  modal: ModalState | null;
  openModal: (modal: ModalState) => void;
  closeModal: () => void;
}

const UIContext = createContext<UIContextValue | null>(null);

export function useUI(): UIContextValue {
  const value = useContext(UIContext);
  if (!value) throw new Error('useUI must be used inside UIProvider');
  return value;
}

export function UIProvider({ children }: { children: ReactNode }) {
  const { route } = useNavigation();
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);

  const closeContextMenu = useCallback(() => {
    setContextMenu((current) => {
      if (current?.trigger && document.contains(current.trigger)) {
        // Return focus to the trigger only when focus was lost to the closing menu.
        const active = document.activeElement;
        if (!active || active === document.body || active.closest('.context-menu')) {
          window.setTimeout(() => {
            try {
              current.trigger?.focus({ preventScroll: true });
            } catch {
              // ignore
            }
          }, 0);
        }
      }
      return null;
    });
  }, []);

  const openContextMenu = useCallback(
    (position: { x: number; y: number }, items: MenuItem[], trigger: HTMLElement | null = null) => {
      if (items.length === 0) return;
      setContextMenu({ x: position.x, y: position.y, items, trigger });
    },
    []
  );

  const openContextMenuAtElement = useCallback((element: HTMLElement, items: MenuItem[]) => {
    const rect = element.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    const x = rtl
      ? Math.min(window.innerWidth - 252, Math.max(8, rect.left))
      : Math.min(window.innerWidth - 252, Math.max(8, rect.right - 236));
    const y = rect.bottom + 6;
    setContextMenu({ x, y, items, trigger: element });
  }, []);

  const closeModal = useCallback(() => setModal(null), []);
  const openModal = useCallback((next: ModalState) => {
    setContextMenu(null);
    setModal(next);
  }, []);

  // Close transient overlays when the route changes.
  useEffect(() => {
    setContextMenu(null);
    setModal(null);
  }, [route]);

  const value = useMemo<UIContextValue>(
    () => ({
      contextMenu,
      openContextMenu,
      openContextMenuAtElement,
      closeContextMenu,
      modal,
      openModal,
      closeModal
    }),
    [contextMenu, openContextMenu, openContextMenuAtElement, closeContextMenu, modal, openModal, closeModal]
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}
