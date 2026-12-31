import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ContextMenuState, MenuActionItem } from '../state/ui';
import { cx } from '../utils';
import { useT } from '../i18n';

interface ContextMenuProps {
  menu: ContextMenuState;
  onClose: () => void;
}

export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const t = useT();
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [position, setPosition] = useState({ x: menu.x, y: menu.y, ready: false });

  useLayoutEffect(() => {
    const node = menuRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const margin = 8;
    let x = Math.max(margin, Math.min(menu.x, window.innerWidth - rect.width - margin));
    let y = menu.y;
    if (y + rect.height > window.innerHeight - margin) {
      const candidate = y - rect.height - 12;
      y = candidate >= margin ? candidate : Math.max(margin, window.innerHeight - rect.height - margin);
    }
    setPosition({ x, y, ready: true });
  }, [menu]);

  useEffect(() => {
    const first = itemRefs.current.find((item) => item && !item.disabled);
    if (first) first.focus({ preventScroll: true });
    else menuRef.current?.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    const handleResize = () => onClose();
    window.addEventListener('resize', handleResize);
    window.addEventListener('blur', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('blur', handleResize);
    };
  }, [onClose]);

  const focusItem = useCallback((direction: 1 | -1 | 'first' | 'last') => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item) && !item!.disabled);
    if (items.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const currentIndex = items.findIndex((item) => item === active);
    let nextIndex: number;
    if (direction === 'first') nextIndex = 0;
    else if (direction === 'last') nextIndex = items.length - 1;
    else if (currentIndex < 0) nextIndex = direction === 1 ? 0 : items.length - 1;
    else nextIndex = (currentIndex + direction + items.length) % items.length;
    items[nextIndex].focus({ preventScroll: true });
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusItem(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusItem(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusItem('first');
    } else if (event.key === 'End') {
      event.preventDefault();
      focusItem('last');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      const trigger = menu.trigger;
      onClose();
      if (trigger && document.contains(trigger)) {
        window.requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
      }
    } else if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
    }
  };

  const activate = (item: MenuActionItem) => {
    if (item.disabled) return;
    const trigger = menu.trigger;
    onClose();
    item.onSelect();
    // If the action didn't open a modal or navigate away, keep keyboard users
    // anchored on the control that opened the menu.
    window.requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"]')) return;
      if (document.activeElement === document.body && trigger && document.contains(trigger)) {
        trigger.focus({ preventScroll: true });
      }
    });
  };

  let itemIndex = 0;

  return createPortal(
    <div
      className="context-menu-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onWheel={onClose}
      onContextMenu={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div
        ref={menuRef}
        className="context-menu"
        role="menu"
        aria-label={t('common.options')}
        tabIndex={-1}
        style={{ left: position.x, top: position.y, visibility: position.ready ? 'visible' : 'hidden' }}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        {menu.items.map((item, index) => {
          if (item.type === 'separator') {
            return <div key={`separator-${index}`} className="context-menu__separator" role="separator" />;
          }
          const currentIndex = itemIndex;
          itemIndex += 1;
          return (
            <button
              key={`${item.label}-${index}`}
              ref={(node) => {
                itemRefs.current[currentIndex] = node;
              }}
              type="button"
              role="menuitem"
              className={cx('context-menu__item', item.danger && 'context-menu__item--danger')}
              disabled={item.disabled}
              onClick={() => activate(item)}
            >
              {item.icon ? (
                <span className="context-menu__icon" aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              <span className="context-menu__label">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>,
    document.body
  );
}
